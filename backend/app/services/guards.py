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
from app.services.oryxgate import OryxGateClient

logger = logging.getLogger(__name__)

STOPPED_ALERT_GRACE = timedelta(minutes=15)
ESCALATED_UNASSIGN_GRACE = timedelta(minutes=30)

_INACTIVE_BOOKING_STATUSES = frozenset(
    {"cancelled", "completed", "no_show", "reassigned", "released", "auto_released"}
)
_ACTIVE_INCIDENT_LIFECYCLES = frozenset({"monitoring", "TODHold", "StoppedAlert"})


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
    active_by_reg: dict[str, StoppedFlightIncident] = {}
    for inc in incidents_res.scalars().all():
        if inc.lifecycle in _ACTIVE_INCIDENT_LIFECYCLES:
            active_by_reg[inc.registration.strip().upper()] = inc

    tod_hold = 0
    stopped_alert = 0
    escalated_unassign = 0
    resolved = 0
    alerts: list[GuardAlert] = []
    seen_regs: set[str] = set()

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
        seen_regs.add(lookup_reg)
        duration = _stopped_duration(item, current_time)
        existing = active_by_reg.get(lookup_reg)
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

        if existing is None:
            pilot_id = ac.current_pilot_id if ac else None
            if duration >= unassign_grace:
                await oryxgate.release_aircraft(
                    gate_target,
                    pilot_if_user_id=pilot_if_id,
                    reason="stopped_at_tod_escalated",
                )
                if ac is not None:
                    await _release_local_aircraft_and_bookings(db, ac, current_time)
                db.add(
                    StoppedFlightIncident(
                        schedule_id=sched_id,
                        aircraft_id=str(item.aircraft_id or (ac.if_aircraft_id if ac else lookup_reg)),
                        registration=lookup_reg,
                        callsign=(item.active_schedule.callsign if item.active_schedule and item.active_schedule.callsign else lookup_reg),
                        origin_icao=(item.active_schedule.origin_icao if item.active_schedule and item.active_schedule.origin_icao else "OTHH"),
                        destination_icao=(item.active_schedule.destination_icao if item.active_schedule and item.active_schedule.destination_icao else "OTHH"),
                        original_crew_json=json.dumps([pilot_if_id] if pilot_if_id else []),
                        stopped_since=_naive_utc(current_time - duration),
                        lifecycle="Escalated",
                        updated_at=_naive_utc(current_time),
                    )
                )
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
                remaining = max(timedelta(0), unassign_grace - duration)
                db.add(
                    StoppedFlightIncident(
                        schedule_id=sched_id,
                        aircraft_id=str(item.aircraft_id or (ac.if_aircraft_id if ac else lookup_reg)),
                        registration=lookup_reg,
                        callsign=(item.active_schedule.callsign if item.active_schedule and item.active_schedule.callsign else lookup_reg),
                        origin_icao=(item.active_schedule.origin_icao if item.active_schedule and item.active_schedule.origin_icao else "OTHH"),
                        destination_icao=(item.active_schedule.destination_icao if item.active_schedule and item.active_schedule.destination_icao else "OTHH"),
                        original_crew_json=json.dumps([pilot_if_id] if pilot_if_id else []),
                        stopped_since=_naive_utc(current_time - duration),
                        lifecycle="StoppedAlert",
                        updated_at=_naive_utc(current_time),
                    )
                )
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
                remaining_to_alert = max(timedelta(0), alert_grace - duration)
                db.add(
                    StoppedFlightIncident(
                        schedule_id=sched_id,
                        aircraft_id=str(item.aircraft_id or (ac.if_aircraft_id if ac else lookup_reg)),
                        registration=lookup_reg,
                        callsign=(item.active_schedule.callsign if item.active_schedule and item.active_schedule.callsign else lookup_reg),
                        origin_icao=(item.active_schedule.origin_icao if item.active_schedule and item.active_schedule.origin_icao else "OTHH"),
                        destination_icao=(item.active_schedule.destination_icao if item.active_schedule and item.active_schedule.destination_icao else "OTHH"),
                        original_crew_json=json.dumps([pilot_if_id] if pilot_if_id else []),
                        stopped_since=_naive_utc(current_time - duration),
                        lifecycle="TODHold",
                        updated_at=_naive_utc(current_time),
                    )
                )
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
            continue

        pilot_id = ac.current_pilot_id if ac else None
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

    for reg_key, inc in active_by_reg.items():
        if reg_key not in seen_regs:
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


async def enforce_takeoff_deadline_guard(
    db: AsyncSession,
    oryxgate: OryxGateClient,
    *,
    now: datetime | None = None,
) -> TakeoffGuardSummary:
    """Check expired takeoff monitors against OryxGate /pilots/{if_user_id}/flights and release if not airborne."""
    current_time = _ensure_utc(now or datetime.now(timezone.utc))

    monitors_res = await db.execute(select(GroundTakeoffMonitorState))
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

    checked_groups = 0
    released_bookings = 0
    preserved_groups = 0
    alerts: list[GuardAlert] = []

    for monitor in monitors:
        if monitor.unassigned:
            continue
        assigned_since = _ensure_utc(monitor.assigned_since)
        deadline = assigned_since + timedelta(hours=int(monitor.takeoff_limit_hours))
        if current_time <= deadline:
            continue

        crew_ids = _parse_crew_ids(monitor.crew_json)
        if not crew_ids:
            continue

        checked_groups += 1
        has_taken_off = False
        since_iso = assigned_since.isoformat()
        for if_user_id in crew_ids:
            flights_data = await oryxgate.get_pilot_flights(if_user_id, since=since_iso)
            if any(f.has_taken_off for f in flights_data.flights):
                has_taken_off = True
                break

        if has_taken_off:
            preserved_groups += 1
            continue

        await oryxgate.release_aircraft(
            monitor.aircraft_id or monitor.registration,
            pilot_if_user_id=crew_ids[0],
            schedule_id=monitor.schedule_id,
            reason="takeoff_deadline_expired",
        )
        monitor.unassigned = True
        monitor.unassigned_at = _naive_utc(current_time)
        monitor.updated_at = _naive_utc(current_time)

        reg = (monitor.registration or "").strip().upper()
        ac = (
            ac_by_if_id.get(monitor.aircraft_id)
            or ac_by_org_id.get(monitor.aircraft_id)
            or (ac_by_reg.get(reg) if reg else None)
        )
        if ac is not None:
            released_bookings += await _release_local_aircraft_and_bookings(db, ac, current_time)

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
