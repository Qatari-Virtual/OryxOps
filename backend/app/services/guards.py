"""Automated fleet-protection guards (Stopped-at-TOD and 2-Leg Takeoff-Deadline)."""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.guard_alert import GuardAlert
from app.models.live_models import LiveAircraft, LiveFlightBooking, LiveFlightSchedule, Pilot
from app.services.oryxgate import OryxGateClient

logger = logging.getLogger(__name__)

STOPPED_ALERT_GRACE = timedelta(minutes=15)
ESCALATED_UNASSIGN_GRACE = timedelta(minutes=30)

_INACTIVE_BOOKING_STATUSES = frozenset(
    {"cancelled", "completed", "no_show", "reassigned", "released", "auto_released"}
)


@dataclass(frozen=True)
class StoppedGuardSummary:
    tod_hold: int = 0
    stopped_alert: int = 0
    escalated_unassign: int = 0
    resolved: int = 0


@dataclass(frozen=True)
class TakeoffGuardSummary:
    checked_groups: int = 0
    released_bookings: int = 0
    preserved_groups: int = 0


@dataclass(frozen=True)
class GuardCycleSummary:
    stopped: StoppedGuardSummary
    takeoff: TakeoffGuardSummary


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _is_active_booking(booking: LiveFlightBooking) -> bool:
    status_norm = (booking.status or "").strip().lower()
    if status_norm in _INACTIVE_BOOKING_STATUSES:
        return False
    if booking.released_at is not None:
        return False
    return booking.departure_pilot_id is not None or booking.arrival_pilot_id is not None


def _stopped_duration(stopped, now: datetime) -> timedelta:
    if stopped.stopped_duration_seconds is not None:
        return timedelta(seconds=max(0.0, float(stopped.stopped_duration_seconds)))
    if stopped.stopped_since:
        try:
            since_dt = datetime.fromisoformat(stopped.stopped_since.replace("Z", "+00:00"))
            return max(timedelta(0), now - _ensure_utc(since_dt))
        except ValueError:
            pass
    return timedelta(0)


async def _release_local_aircraft_and_bookings(
    db: AsyncSession,
    ac: LiveAircraft,
    now: datetime,
    *,
    schedule_ids: set[int] | None = None,
) -> int:
    ac.current_pilot_id = None

    if schedule_ids is None:
        sched_res = await db.execute(
            select(LiveFlightSchedule).where(LiveFlightSchedule.aircraft_id == ac.id)
        )
        schedule_ids = {s.id for s in sched_res.scalars().all() if s.aircraft_id == ac.id}

    if not schedule_ids:
        return 0

    bookings_res = await db.execute(
        select(LiveFlightBooking).where(LiveFlightBooking.schedule_id.in_(schedule_ids))
    )
    released_count = 0
    for booking in bookings_res.scalars().all():
        if booking.schedule_id in schedule_ids and _is_active_booking(booking):
            booking.status = "released"
            booking.released_at = now
            booking.released_by = None
            released_count += 1
    return released_count


async def enforce_stopped_at_tod_guard(
    db: AsyncSession,
    oryxgate: OryxGateClient,
    *,
    now: datetime | None = None,
    alert_grace: timedelta = STOPPED_ALERT_GRACE,
    unassign_grace: timedelta = ESCALATED_UNASSIGN_GRACE,
) -> StoppedGuardSummary:
    """Poll OryxGate /fleet/stopped and run TODHold -> StoppedAlert -> EscalatedUnassign."""
    current_time = _ensure_utc(now or datetime.now(timezone.utc))
    stopped_fleet = await oryxgate.get_stopped_fleet()

    ac_res = await db.execute(select(LiveAircraft))
    all_aircraft = list(ac_res.scalars().all())
    ac_by_id = {ac.id: ac for ac in all_aircraft}
    ac_by_if_id = {ac.if_aircraft_id: ac for ac in all_aircraft if ac.if_aircraft_id}
    ac_by_reg = {ac.registration.strip().upper(): ac for ac in all_aircraft if ac.registration}

    alerts_res = await db.execute(
        select(GuardAlert).where(
            GuardAlert.alert_type == "stopped_at_tod",
            GuardAlert.status != "Resolved",
        )
    )
    active_alerts_by_ac_id: dict[int, GuardAlert] = {}
    for alert in alerts_res.scalars().all():
        if alert.alert_type == "stopped_at_tod" and alert.status not in ("Resolved", "EscalatedUnassign"):
            active_alerts_by_ac_id[alert.aircraft_id] = alert

    tod_hold = 0
    stopped_alert = 0
    escalated_unassign = 0
    resolved = 0
    seen_ac_ids: set[int] = set()

    for item in stopped_fleet.stopped_aircraft:
        if not item.stopped_at_tod:
            continue

        reg = (item.registration or "").strip().upper()
        ac = (
            (ac_by_if_id.get(item.aircraft_id) if item.aircraft_id else None)
            or (ac_by_reg.get(reg) if reg else None)
        )
        if ac is None:
            continue

        seen_ac_ids.add(ac.id)
        duration = _stopped_duration(item, current_time)
        existing = active_alerts_by_ac_id.get(ac.id)
        pilot_if_id = item.last_pilot.user_id if item.last_pilot else None

        if existing is None:
            if duration >= unassign_grace:
                pilot_id = ac.current_pilot_id
                await oryxgate.release_aircraft(
                    ac.if_aircraft_id or ac.registration,
                    pilot_if_user_id=pilot_if_id,
                    reason="stopped_at_tod_escalated",
                )
                await _release_local_aircraft_and_bookings(db, ac, current_time)
                db.add(
                    GuardAlert(
                        alert_type="stopped_at_tod",
                        aircraft_id=ac.id,
                        pilot_id=pilot_id,
                        escalates_at=current_time,
                        status="EscalatedUnassign",
                        resolved_at=current_time,
                    )
                )
                escalated_unassign += 1
            elif duration >= alert_grace:
                remaining = max(timedelta(0), unassign_grace - duration)
                db.add(
                    GuardAlert(
                        alert_type="stopped_at_tod",
                        aircraft_id=ac.id,
                        pilot_id=ac.current_pilot_id,
                        escalates_at=current_time + remaining,
                        status="StoppedAlert",
                    )
                )
                stopped_alert += 1
            else:
                remaining_to_alert = max(timedelta(0), alert_grace - duration)
                db.add(
                    GuardAlert(
                        alert_type="stopped_at_tod",
                        aircraft_id=ac.id,
                        pilot_id=ac.current_pilot_id,
                        escalates_at=current_time + remaining_to_alert,
                        status="TODHold",
                    )
                )
                tod_hold += 1
            continue

        if existing.status == "TODHold" and (
            duration >= alert_grace
            or (existing.escalates_at is not None and current_time >= _ensure_utc(existing.escalates_at))
        ):
            existing.status = "StoppedAlert"
            existing.escalates_at = current_time + max(timedelta(0), unassign_grace - duration)

        if existing.status == "StoppedAlert" and (
            duration >= unassign_grace
            or (existing.escalates_at is not None and current_time >= _ensure_utc(existing.escalates_at))
        ):
            await oryxgate.release_aircraft(
                ac.if_aircraft_id or ac.registration,
                pilot_if_user_id=pilot_if_id,
                reason="stopped_at_tod_escalated",
            )
            await _release_local_aircraft_and_bookings(db, ac, current_time)
            existing.status = "EscalatedUnassign"
            existing.resolved_at = current_time
            escalated_unassign += 1
        elif existing.status == "StoppedAlert":
            stopped_alert += 1
        elif existing.status == "TODHold":
            tod_hold += 1

    for ac_id, alert in active_alerts_by_ac_id.items():
        if ac_id not in seen_ac_ids and ac_id in ac_by_id:
            alert.status = "Resolved"
            alert.resolved_at = current_time
            resolved += 1

    await db.commit()
    return StoppedGuardSummary(
        tod_hold=tod_hold,
        stopped_alert=stopped_alert,
        escalated_unassign=escalated_unassign,
        resolved=resolved,
    )


async def enforce_takeoff_deadline_guard(
    db: AsyncSession,
    oryxgate: OryxGateClient,
    *,
    now: datetime | None = None,
) -> TakeoffGuardSummary:
    """Release active 2-leg bookings past takeoff_deadline_at if pilot has not taken off."""
    current_time = _ensure_utc(now or datetime.now(timezone.utc))

    bookings_res = await db.execute(select(LiveFlightBooking))
    all_bookings = list(bookings_res.scalars().all())

    sched_res = await db.execute(select(LiveFlightSchedule))
    schedules_by_id = {s.id: s for s in sched_res.scalars().all()}

    ac_res = await db.execute(select(LiveAircraft))
    aircraft_by_id = {ac.id: ac for ac in ac_res.scalars().all()}

    pilots_res = await db.execute(select(Pilot))
    pilots_by_id = {p.id: p for p in pilots_res.scalars().all()}

    # Group active bookings with an expired takeoff_deadline_at by (pilot_id, aircraft_id)
    expired_groups: dict[tuple[int, int], list[LiveFlightBooking]] = {}
    for booking in all_bookings:
        if not _is_active_booking(booking):
            continue
        deadline = booking.takeoff_deadline_at
        if deadline is None or current_time <= _ensure_utc(deadline):
            continue
        sched = schedules_by_id.get(booking.schedule_id)
        pilot_id = booking.departure_pilot_id or booking.arrival_pilot_id
        if sched is None or pilot_id is None:
            continue
        expired_groups.setdefault((pilot_id, sched.aircraft_id), []).append(booking)

    checked_groups = 0
    released_bookings = 0
    preserved_groups = 0

    for (pilot_id, ac_id), group_bookings in expired_groups.items():
        pilot = pilots_by_id.get(pilot_id)
        ac = aircraft_by_id.get(ac_id)
        if pilot is None or ac is None or not getattr(pilot, "ifuserid", None):
            continue

        checked_groups += 1
        earliest_booked = min(
            (_ensure_utc(b.booked_at) for b in group_bookings if getattr(b, "booked_at", None)),
            default=current_time,
        )
        flights_data = await oryxgate.get_pilot_flights(
            pilot.ifuserid,
            since=earliest_booked.isoformat(),
        )
        if any(f.has_taken_off for f in flights_data.flights):
            preserved_groups += 1
            continue

        await oryxgate.release_aircraft(
            ac.if_aircraft_id or ac.registration,
            pilot_if_user_id=pilot.ifuserid,
            reason="takeoff_deadline_expired",
        )
        ac.current_pilot_id = None
        for booking in group_bookings:
            booking.status = "released"
            booking.released_at = current_time
            booking.released_by = None
            released_bookings += 1

        db.add(
            GuardAlert(
                alert_type="takeoff_deadline_expired",
                aircraft_id=ac.id,
                pilot_id=pilot.id,
                booking_id=group_bookings[0].id,
                escalates_at=current_time,
                status="EscalatedUnassign",
                resolved_at=current_time,
            )
        )

    await db.commit()
    return TakeoffGuardSummary(
        checked_groups=checked_groups,
        released_bookings=released_bookings,
        preserved_groups=preserved_groups,
    )


async def run_guard_cycle(
    db: AsyncSession,
    oryxgate: OryxGateClient,
    *,
    now: datetime | None = None,
) -> GuardCycleSummary:
    """Execute one full enforcement cycle for both Stopped-at-TOD and 2-Leg Takeoff guards."""
    stopped = await enforce_stopped_at_tod_guard(db, oryxgate, now=now)
    takeoff = await enforce_takeoff_deadline_guard(db, oryxgate, now=now)
    return GuardCycleSummary(stopped=stopped, takeoff=takeoff)
