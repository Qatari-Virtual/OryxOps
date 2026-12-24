"""Automated fleet-protection guards using existing MySQL tables and OryxGate."""

from __future__ import annotations

import json
import logging
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.guard_alert import (
    GuardAlert,
    GroundTakeoffMonitorState,
    StoppedFlightIncident,
)
from app.models.live_models import LiveAircraft, LiveFlightBooking, LiveFlightSchedule
from app.schemas.telemetry import PilotFlightHistoryItem
from app.services.oryxgate import OryxGateClient, OryxGateError, OryxGateNotFoundError

logger = logging.getLogger(__name__)

STOPPED_ALERT_GRACE = timedelta(minutes=15)
ESCALATED_UNASSIGN_GRACE = timedelta(minutes=30)

_INACTIVE_BOOKING_STATUSES = frozenset(
    {"cancelled", "completed", "no_show", "reassigned", "released", "auto_released"}
)
_CLOSABLE_INCIDENT_LIFECYCLES = frozenset({"monitoring", "TODHold", "StoppedAlert", "Escalated"})


@dataclass(frozen=True)
class StoppedGuardSummary:
    tod_hold: int = 0
    stopped_alert: int = 0
    escalated_unassign: int = 0
    resolved: int = 0
    alerts: list[GuardAlert] = field(default_factory=list)


@dataclass(frozen=True)
class TakeoffGuardSummary:
    checked_groups: int = 0
    released_bookings: int = 0
    preserved_groups: int = 0
    alerts: list[GuardAlert] = field(default_factory=list)


@dataclass(frozen=True)
class GuardCycleSummary:
    stopped: StoppedGuardSummary
    takeoff: TakeoffGuardSummary


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _naive_utc(dt: datetime) -> datetime:
    return _ensure_utc(dt).replace(tzinfo=None)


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


def _parse_crew_ids(crew_json: str | None) -> list[str]:
    if not crew_json:
        return []
    try:
        parsed = json.loads(crew_json)
    except (TypeError, ValueError):
        return []
    if not isinstance(parsed, list):
        return []
    return [str(item).strip() for item in parsed if item and str(item).strip()]


async def _release_local_aircraft_and_bookings(
    db: AsyncSession,
    ac: LiveAircraft,
    now: datetime,
) -> int:
    ac.current_pilot_id = None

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
            booking.released_at = _naive_utc(now)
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
    """Poll OryxGate /fleet/stopped and transition TODHold -> StoppedAlert -> EscalatedUnassign."""
    current_time = _ensure_utc(now or datetime.now(timezone.utc))
    stopped_fleet = await oryxgate.get_stopped_fleet()

    ac_res = await db.execute(select(LiveAircraft))
    all_aircraft = list(ac_res.scalars().all())
    ac_by_if_id = {
        ac.if_aircraft_id: ac for ac in all_aircraft if getattr(ac, "if_aircraft_id", None)
    }
    ac_by_org_id = {
        ac.if_organization_aircraft_id: ac
        for ac in all_aircraft
        if getattr(ac, "if_organization_aircraft_id", None)
    }
    ac_by_reg = {
        ac.registration.strip().upper(): ac
        for ac in all_aircraft
        if getattr(ac, "registration", None)
    }

    incidents_res = await db.execute(select(StoppedFlightIncident))
    incidents_by_sched_id: dict[str, StoppedFlightIncident] = {
        inc.schedule_id: inc for inc in incidents_res.scalars().all()
    }

    tod_hold = 0
    stopped_alert = 0
    escalated_unassign = 0
    resolved = 0
    alerts: list[GuardAlert] = []
    seen_sched_ids: set[str] = set()

    for item in stopped_fleet.stopped_aircraft:
        if not item.stopped_at_tod:
            continue

        reg = (item.registration or "").strip().upper()
        ac = (
            (ac_by_if_id.get(item.aircraft_id) if item.aircraft_id else None)
            or (ac_by_org_id.get(item.aircraft_id) if item.aircraft_id else None)
            or (ac_by_reg.get(reg) if reg else None)
        )
        if ac is None and not reg:
            continue

        lookup_reg = reg or ac.registration.strip().upper()
        duration = _stopped_duration(item, current_time)
        pilot_if_id = item.last_pilot.user_id if item.last_pilot else None
        gate_target = (
            (ac.if_aircraft_id if ac else None)
            or item.aircraft_id
            or lookup_reg
        )
        sched_id = (
            (item.active_schedule.id if item.active_schedule and item.active_schedule.id else None)
            or f"tod:{lookup_reg}"
        )
        seen_sched_ids.add(sched_id)
        existing = incidents_by_sched_id.get(sched_id)

        if existing is None or existing.lifecycle in ("completed", "claimed"):
            pilot_id = ac.current_pilot_id if ac else None
            if duration >= unassign_grace:
                target_lifecycle = "Escalated"
                await oryxgate.release_aircraft(
                    gate_target,
                    pilot_if_user_id=pilot_if_id,
                    reason="stopped_at_tod_escalated",
                )
                if ac is not None:
                    await _release_local_aircraft_and_bookings(db, ac, current_time)
                escalated_unassign += 1
                alerts.append(
                    GuardAlert(
                        alert_type="stopped_at_tod",
                        aircraft_id=str(gate_target),
                        pilot_id=pilot_id,
                        escalates_at=current_time,
                        status="EscalatedUnassign",
                    )
                )
            elif duration >= alert_grace:
                target_lifecycle = "StoppedAlert"
                remaining = max(timedelta(0), unassign_grace - duration)
                stopped_alert += 1
                alerts.append(
                    GuardAlert(
                        alert_type="stopped_at_tod",
                        aircraft_id=str(gate_target),
                        pilot_id=pilot_id,
                        escalates_at=current_time + remaining,
                        status="StoppedAlert",
                    )
                )
            else:
                target_lifecycle = "TODHold"
                remaining_to_alert = max(timedelta(0), alert_grace - duration)
                tod_hold += 1
                alerts.append(
                    GuardAlert(
                        alert_type="stopped_at_tod",
                        aircraft_id=str(gate_target),
                        pilot_id=pilot_id,
                        escalates_at=current_time + remaining_to_alert,
                        status="TODHold",
                    )
                )

            callsign_val = (
                item.active_schedule.callsign
                if item.active_schedule and item.active_schedule.callsign
                else lookup_reg
            )
            origin_val = (
                item.active_schedule.origin_icao
                if item.active_schedule and item.active_schedule.origin_icao
                else "OTHH"
            )
            dest_val = (
                item.active_schedule.destination_icao
                if item.active_schedule and item.active_schedule.destination_icao
                else "OTHH"
            )
            crew_json_val = json.dumps([pilot_if_id] if pilot_if_id else [])

            if existing is None:
                inc = StoppedFlightIncident(
                    schedule_id=sched_id,
                    aircraft_id=str(item.aircraft_id or (ac.if_aircraft_id if ac else lookup_reg)),
                    registration=lookup_reg,
                    callsign=callsign_val,
                    origin_icao=origin_val,
                    destination_icao=dest_val,
                    original_crew_json=crew_json_val,
                    stopped_since=_naive_utc(current_time - duration),
                    lifecycle=target_lifecycle,
                    updated_at=_naive_utc(current_time),
                )
                db.add(inc)
                incidents_by_sched_id[sched_id] = inc
            else:
                existing.aircraft_id = str(item.aircraft_id or (ac.if_aircraft_id if ac else lookup_reg))
                existing.registration = lookup_reg
                existing.callsign = callsign_val
                existing.origin_icao = origin_val
                existing.destination_icao = dest_val
                existing.original_crew_json = crew_json_val
                existing.stopped_since = _naive_utc(current_time - duration)
                existing.lifecycle = target_lifecycle
                existing.updated_at = _naive_utc(current_time)
            continue

        pilot_id = ac.current_pilot_id if ac else None
        if existing.lifecycle == "Escalated":
            escalated_unassign += 1
            alerts.append(
                GuardAlert(
                    alert_type="stopped_at_tod",
                    aircraft_id=str(gate_target),
                    pilot_id=pilot_id,
                    escalates_at=current_time,
                    status="EscalatedUnassign",
                )
            )
            continue

        if existing.lifecycle in ("monitoring", "TODHold") and duration >= alert_grace:
            existing.lifecycle = "StoppedAlert"
            existing.updated_at = _naive_utc(current_time)

        if existing.lifecycle == "StoppedAlert" and duration >= unassign_grace:
            await oryxgate.release_aircraft(
                gate_target,
                pilot_if_user_id=pilot_if_id,
                reason="stopped_at_tod_escalated",
            )
            if ac is not None:
                await _release_local_aircraft_and_bookings(db, ac, current_time)
            existing.lifecycle = "Escalated"
            existing.updated_at = _naive_utc(current_time)
            escalated_unassign += 1
            alerts.append(
                GuardAlert(
                    alert_type="stopped_at_tod",
                    aircraft_id=str(gate_target),
                    pilot_id=pilot_id,
                    escalates_at=current_time,
                    status="EscalatedUnassign",
                )
            )
        elif existing.lifecycle == "StoppedAlert":
            stopped_alert += 1
            alerts.append(
                GuardAlert(
                    alert_type="stopped_at_tod",
                    aircraft_id=str(gate_target),
                    pilot_id=pilot_id,
                    escalates_at=current_time + max(timedelta(0), unassign_grace - duration),
                    status="StoppedAlert",
                )
            )
        else:
            tod_hold += 1
            alerts.append(
                GuardAlert(
                    alert_type="stopped_at_tod",
                    aircraft_id=str(gate_target),
                    pilot_id=pilot_id,
                    escalates_at=current_time + max(timedelta(0), alert_grace - duration),
                    status="TODHold",
                )
            )

    for sched_key, inc in incidents_by_sched_id.items():
        if sched_key not in seen_sched_ids and inc.lifecycle in _CLOSABLE_INCIDENT_LIFECYCLES:
            inc.lifecycle = "completed"
            inc.updated_at = _naive_utc(current_time)
            resolved += 1

    await db.commit()
    return StoppedGuardSummary(
        tod_hold=tod_hold,
        stopped_alert=stopped_alert,
        escalated_unassign=escalated_unassign,
        resolved=resolved,
        alerts=alerts,
    )


async def _has_two_leg_booking(
    db: AsyncSession,
    ac: LiveAircraft,
    assigned_since: datetime,
) -> bool:
    """Whether the aircraft holds a 2-leg booking: both legs are stored with the same booked_at."""
    result = await db.execute(
        select(LiveFlightBooking)
        .join(LiveFlightSchedule, LiveFlightSchedule.id == LiveFlightBooking.schedule_id)
        .where(
            LiveFlightSchedule.aircraft_id == ac.id,
            LiveFlightBooking.booked_at >= _naive_utc(assigned_since - timedelta(days=1)),
        )
    )
    bookings = list(result.scalars().all())
    booked_times = [booking.booked_at for booking in bookings]
    return any(
        _is_active_booking(booking) and booked_times.count(booking.booked_at) >= 2
        for booking in bookings
    )


def _is_booked_takeoff(
    flight: PilotFlightHistoryItem,
    monitor: GroundTakeoffMonitorState,
    ac: LiveAircraft,
    fleet_ids: set[str],
) -> bool:
    """Whether the flight is a takeoff in the booked aircraft.

    When OryxGate sends no aircraft ID, or one that is not in our fleet, the departure airport
    decides, so that a pilot who did take off does not lose the aircraft in flight.
    """
    if not flight.has_taken_off:
        return False
    if flight.aircraft_id:
        if flight.aircraft_id in (
            monitor.aircraft_id,
            ac.if_aircraft_id,
            ac.if_organization_aircraft_id,
        ):
            return True
        if flight.aircraft_id in fleet_ids:
            return False
    if flight.origin_icao:
        return flight.origin_icao.strip().upper() == monitor.origin_icao.strip().upper()
    return not flight.aircraft_id


async def _lock_open_monitor(db: AsyncSession, schedule_id: str, assigned_since: datetime) -> bool:
    """Lock the monitor row; False when it was closed or restarted since it was first read."""
    result = await db.execute(
        select(GroundTakeoffMonitorState)
        .where(GroundTakeoffMonitorState.schedule_id == schedule_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    return any(
        m.schedule_id == schedule_id and not m.unassigned and m.assigned_since == assigned_since
        for m in result.scalars().all()
    )


async def enforce_takeoff_deadline_guard(
    db: AsyncSession,
    oryxgate: OryxGateClient,
    *,
    now: datetime | None = None,
) -> TakeoffGuardSummary:
    """Release 2-leg bookings whose aircraft did not take off before the deadline.

    Takeoffs come from OryxGate /pilots/{if_user_id}/flights. Monitors without a 2-leg OryxOps
    booking are skipped, because other services write to the same table.
    """
    current_time = _ensure_utc(now or datetime.now(timezone.utc))

    monitors_res = await db.execute(
        select(GroundTakeoffMonitorState).where(GroundTakeoffMonitorState.unassigned.is_(False))
    )
    monitors = list(monitors_res.scalars().all())

    ac_res = await db.execute(select(LiveAircraft))
    all_aircraft = list(ac_res.scalars().all())
    ac_by_if_id = {
        ac.if_aircraft_id: ac for ac in all_aircraft if getattr(ac, "if_aircraft_id", None)
    }
    ac_by_org_id = {
        ac.if_organization_aircraft_id: ac
        for ac in all_aircraft
        if getattr(ac, "if_organization_aircraft_id", None)
    }
    ac_by_reg = {
        ac.registration.strip().upper(): ac
        for ac in all_aircraft
        if getattr(ac, "registration", None)
    }
    fleet_ids = ac_by_if_id.keys() | ac_by_org_id.keys()

    checked_groups = 0
    released_bookings = 0
    preserved_groups = 0
    alerts: list[GuardAlert] = []

    for monitor in monitors:
        if monitor.unassigned:
            continue
        started_at = monitor.assigned_since
        assigned_since = _ensure_utc(started_at)
        deadline = assigned_since + timedelta(hours=int(monitor.takeoff_limit_hours))
        if current_time <= deadline:
            continue

        crew_ids = _parse_crew_ids(monitor.crew_json)
        reg = (monitor.registration or "").strip().upper()
        ac = (
            ac_by_if_id.get(monitor.aircraft_id)
            or ac_by_org_id.get(monitor.aircraft_id)
            or (ac_by_reg.get(reg) if reg else None)
        )
        if not crew_ids or ac is None or not await _has_two_leg_booking(db, ac, assigned_since):
            continue

        checked_groups += 1
        try:
            has_taken_off = False
            since_iso = assigned_since.isoformat()
            for if_user_id in crew_ids:
                flights_data = await oryxgate.get_pilot_flights(if_user_id, since=since_iso)
                if any(_is_booked_takeoff(f, monitor, ac, fleet_ids) for f in flights_data.flights):
                    has_taken_off = True
                    break

            if has_taken_off:
                preserved_groups += 1
                continue

            # The checks above take time: the pilot may have released the aircraft meanwhile.
            if not await _lock_open_monitor(db, monitor.schedule_id, started_at):
                await db.commit()
                continue

            try:
                await oryxgate.release_aircraft(
                    monitor.aircraft_id or monitor.registration,
                    pilot_if_user_id=crew_ids[0],
                    schedule_id=monitor.schedule_id,
                    reason="takeoff_deadline_expired",
                )
            except OryxGateNotFoundError:
                logger.info("%s is already released in OryxGate; clearing the local claim", reg)
        except OryxGateError as exc:
            # Nothing was changed locally, so the next cycle retries this booking.
            logger.warning("Takeoff deadline check failed for %s: %s", reg, exc)
            await db.commit()
            continue

        monitor.unassigned = True
        monitor.unassigned_at = _naive_utc(current_time)
        monitor.updated_at = _naive_utc(current_time)
        released_bookings += await _release_local_aircraft_and_bookings(db, ac, current_time)
        await db.commit()
        logger.info("AUDIT takeoff_deadline_released registration=%s crew=%s", reg, crew_ids)

        alerts.append(
            GuardAlert(
                alert_type="takeoff_deadline_expired",
                aircraft_id=monitor.aircraft_id,
                pilot_id=crew_ids[0],
                escalates_at=deadline,
                status="EscalatedUnassign",
            )
        )

    await db.commit()
    return TakeoffGuardSummary(
        checked_groups=checked_groups,
        released_bookings=released_bookings,
        preserved_groups=preserved_groups,
        alerts=alerts,
    )


async def run_guard_cycle(
    db: AsyncSession,
    oryxgate: OryxGateClient,
    *,
    now: datetime | None = None,
) -> GuardCycleSummary:
    """Execute one full enforcement cycle for both Stopped-at-TOD and Takeoff-Deadline guards."""
    stopped = await enforce_stopped_at_tod_guard(db, oryxgate, now=now)
    takeoff = await enforce_takeoff_deadline_guard(db, oryxgate, now=now)
    return GuardCycleSummary(stopped=stopped, takeoff=takeoff)
