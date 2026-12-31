"""Atomic airframe claim and release service coordinating local DB locks with OryxGate."""

from __future__ import annotations

import asyncio
import logging
import math
import re
from functools import partial
from datetime import datetime, timezone
from types import SimpleNamespace

from fastapi import HTTPException, status
from pydantic import BaseModel
from sqlalchemy import or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.guard_alert import GroundTakeoffMonitorState
from app.models.live_models import LiveAircraft, LiveFlightBooking, LiveFlightSchedule, Pilot
from app.schemas.telemetry import OrganizationScheduleData
from app.services.booking_limit import check_booking_limit, lock_claims
from app.services.round_trips import TAKEOVER_AFTER_SECONDS, round_trips
from app.services.oryxgate import (
    OryxGateClient,
    OryxGateConflictError,
    OryxGateError,
    OryxGateNotFoundError,
    OryxGateTimeoutError,
)

logger = logging.getLogger(__name__)

_INACTIVE_BOOKING_STATUSES = frozenset(
    {"cancelled", "completed", "no_show", "reassigned", "released", "auto_released"}
)


class ClaimAirframeRequest(BaseModel):
    schedule_id: int | str | None = None
    # Infinite Flight schedules of one round trip, in flying order
    schedule_ids: list[str] | None = None
    callsign: str | None = None
    origin_icao: str | None = None
    destination_icao: str | None = None


class ClaimAirframeResponse(BaseModel):
    aircraft_id: str
    registration: str
    pilot_id: int
    assigned_pilot_if_user_id: str
    schedule_id: str | None = None
    status: str = "CLAIMED"


class ReleaseAirframeRequest(BaseModel):
    schedule_id: int | str | None = None
    reason: str | None = None


class ReleaseAirframeResponse(BaseModel):
    aircraft_id: str
    registration: str
    status: str = "AVAILABLE"
    released_schedule_id: str | None = None
    released_at: datetime
    released_by: int
    audit_logged: bool = True


async def _resolve_aircraft(db: AsyncSession, aircraft_id: str) -> LiveAircraft:
    cleaned = aircraft_id.strip()
    conditions = [
        LiveAircraft.if_aircraft_id == cleaned,
        LiveAircraft.registration == cleaned.upper(),
    ]
    if cleaned.isdigit():
        conditions.append(LiveAircraft.id == int(cleaned))

    res = await db.execute(select(LiveAircraft).where(or_(*conditions)))
    candidates = list(res.scalars().all())

    for ac in candidates:
        if cleaned.isdigit() and ac.id == int(cleaned):
            return ac
        if ac.if_aircraft_id == cleaned or (ac.registration or "").strip().upper() == cleaned.upper():
            return ac

    raise HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail=f"Aircraft '{aircraft_id}' not found",
    )


def _is_active_booking(booking: LiveFlightBooking) -> bool:
    status_norm = (booking.status or "").strip().lower()
    if status_norm in _INACTIVE_BOOKING_STATUSES:
        return False
    if booking.released_at is not None:
        return False
    return booking.departure_pilot_id is not None or booking.arrival_pilot_id is not None


_RETRY_AFTER = re.compile(r"retry_after=([\d.]+)s")
_LONGEST_WAIT_SECONDS = 35


def _retry_after(exc: OryxGateError) -> float | None:
    """Seconds OryxGate says to wait when Infinite Flight is rate limiting it."""
    match = _RETRY_AFTER.search(str(exc))
    return float(match.group(1)) if match else None


async def _patiently(call):
    """Run an OryxGate call, waiting out one short rate limit."""
    try:
        return await call()
    except OryxGateError as exc:
        delay = _retry_after(exc)
        if delay is None or delay > _LONGEST_WAIT_SECONDS:
            raise
        await asyncio.sleep(delay)
        return await call()


def _claim_failure(exc: OryxGateError) -> tuple[int, str]:
    delay = _retry_after(exc)
    if delay is not None:
        return (
            status.HTTP_429_TOO_MANY_REQUESTS,
            f"Infinite Flight is busy. Try again in {math.ceil(delay)} seconds.",
        )
    if isinstance(exc, OryxGateConflictError):
        return status.HTTP_409_CONFLICT, str(exc)
    if isinstance(exc, OryxGateTimeoutError):
        return status.HTTP_504_GATEWAY_TIMEOUT, str(exc)
    return status.HTTP_502_BAD_GATEWAY, str(exc)


async def schedules_for_claim(oryxgate: OryxGateClient) -> list[OrganizationScheduleData]:
    """Every schedule, closed ones too, to count what a pilot holds. No answer means no claim."""
    try:
        data = await _patiently(partial(oryxgate.get_fleet_schedules, include_inactive=True))
    except OryxGateError as exc:
        code, detail = _claim_failure(exc)
        if code != status.HTTP_429_TOO_MANY_REQUESTS:
            logger.warning("Could not read schedules to check the booking limit: %s", exc)
            detail = "Your booked aircraft could not be checked, so nothing was claimed. Try again shortly."
        raise HTTPException(status_code=code, detail=detail) from exc
    return data.schedules


async def take_over_flight(
    oryxgate: OryxGateClient, pilot: Pilot, registration: str
) -> ClaimAirframeResponse:
    """Replace the crew of a flight that has been stopped long enough."""
    if_user_id = (getattr(pilot, "ifuserid", None) or "").strip()
    if not if_user_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Pilot Infinite Flight user ID is required to claim an airframe",
        )

    wanted = registration.strip().upper()
    try:
        fleet = await _patiently(oryxgate.get_stopped_fleet)
        held = next(
            (s for s in fleet.stopped_aircraft if (s.registration or "").upper() == wanted), None
        )
        if held is None or (held.stopped_duration_seconds or 0) < TAKEOVER_AFTER_SECONDS:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="This flight cannot be taken over: it has not been stopped for 6 hours.",
            )
        gate_res = await _patiently(
            partial(oryxgate.takeover_aircraft, registration, pilot_if_user_id=if_user_id)
        )
    except OryxGateError as exc:
        code, detail = _claim_failure(exc)
        raise HTTPException(status_code=code, detail=detail) from exc

    logger.info(
        "AUDIT flight_taken_over registration=%s pilot_id=%s schedule_id=%s",
        wanted,
        pilot.id,
        gate_res.schedule_id,
    )
    return ClaimAirframeResponse(
        aircraft_id=gate_res.aircraft_id,
        registration=gate_res.registration,
        pilot_id=pilot.id,
        assigned_pilot_if_user_id=gate_res.assigned_pilot_if_user_id,
        schedule_id=gate_res.schedule_id,
        status=gate_res.status,
    )


async def claim_round_trip(
    db: AsyncSession,
    oryxgate: OryxGateClient,
    pilot: Pilot,
    registration: str,
    schedule_ids: list[str],
) -> ClaimAirframeResponse:
    """Join the crew of every leg of an offered round trip, or of none.

    The crew list in Infinite Flight is the only record.
    """
    if_user_id = (getattr(pilot, "ifuserid", None) or "").strip()
    if not if_user_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Pilot Infinite Flight user ID is required to claim an airframe",
        )

    await lock_claims(db, pilot.id)
    schedules = await schedules_for_claim(oryxgate)
    wanted = registration.strip().upper()
    mine = [s for s in schedules if (s.registration or "").strip().upper() == wanted]
    offered = [[leg.id for leg in legs] for _, legs in round_trips(wanted, mine)]
    if schedule_ids not in offered:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="These routes are no longer available",
        )
    check_booking_limit(schedules, if_user_id, registration)

    claimed: list[str] = []
    try:
        # As Oryxie does: the trip moves ahead of unclaimed flights before anyone joins it.
        await _patiently(
            partial(oryxgate.reorder_aircraft_schedules, registration, schedule_ids=schedule_ids)
        )
        for schedule_id in schedule_ids:
            gate_res = await _patiently(
                partial(
                    oryxgate.claim_aircraft,
                    registration,
                    pilot_if_user_id=if_user_id,
                    schedule_id=schedule_id,
                )
            )
            claimed.append(schedule_id)
    except OryxGateError as exc:
        stuck = False
        for schedule_id in claimed:
            try:
                await _patiently(
                    partial(
                        oryxgate.release_aircraft,
                        registration,
                        pilot_if_user_id=if_user_id,
                        schedule_id=schedule_id,
                    )
                )
            except OryxGateError:
                stuck = True
                logger.exception(
                    "Could not undo claim registration=%s schedule_id=%s", registration, schedule_id
                )
        code, detail = _claim_failure(exc)
        if stuck:
            detail += " Part of the trip is still yours: check My Scheduled Flights."
        raise HTTPException(status_code=code, detail=detail) from exc

    logger.info(
        "AUDIT round_trip_claimed registration=%s pilot_id=%s schedule_ids=%s",
        registration,
        pilot.id,
        ",".join(claimed),
    )
    return ClaimAirframeResponse(
        aircraft_id=gate_res.aircraft_id,
        registration=gate_res.registration,
        pilot_id=pilot.id,
        assigned_pilot_if_user_id=gate_res.assigned_pilot_if_user_id,
        schedule_id=claimed[0],
        status=gate_res.status,
    )


async def claim_airframe(
    db: AsyncSession,
    oryxgate: OryxGateClient,
    pilot: Pilot,
    aircraft_id: str,
    *,
    schedule_id: int | str | None = None,
    callsign: str | None = None,
    origin_icao: str | None = None,
    destination_icao: str | None = None,
) -> ClaimAirframeResponse:
    """Atomically claim an airframe in the local DB and register the claim with OryxGate."""
    resolved_if_user_id = (getattr(pilot, "ifuserid", None) or "").strip()
    if not resolved_if_user_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Pilot Infinite Flight user ID is required to claim an airframe",
        )

    await lock_claims(db, pilot.id)
    ac = await _resolve_aircraft(db, aircraft_id)

    schedules_res = await db.execute(
        select(LiveFlightSchedule)
        .where(
            LiveFlightSchedule.aircraft_id == ac.id,
            LiveFlightSchedule.status == "approved",
            LiveFlightSchedule.actual_arrival.is_(None),
        )
        .order_by(LiveFlightSchedule.scheduled_departure.asc())
    )
    schedules = list(schedules_res.scalars().all())
    target_schedule: LiveFlightSchedule | None = None
    if schedule_id is not None and str(schedule_id).isdigit():
        target_id = int(schedule_id)
        target_schedule = next((s for s in schedules if s.id == target_id), None)
    elif schedules:
        target_schedule = schedules[0]

    if target_schedule is not None:
        bookings_res = await db.execute(
            select(LiveFlightBooking).where(LiveFlightBooking.schedule_id == target_schedule.id)
        )
        if any(_is_active_booking(b) for b in bookings_res.scalars().all()):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Aircraft next scheduled route is already claimed",
            )

    check_booking_limit(
        await schedules_for_claim(oryxgate), resolved_if_user_id, ac.registration, ac.if_aircraft_id
    )

    lock_result = await db.execute(
        update(LiveAircraft)
        .where(LiveAircraft.id == ac.id, LiveAircraft.current_pilot_id.is_(None))
        .values(current_pilot_id=pilot.id)
    )
    if lock_result.rowcount == 0:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Aircraft '{ac.registration}' is already claimed by another pilot",
        )

    if target_schedule is not None:
        db.add(
            LiveFlightBooking(
                schedule_id=target_schedule.id,
                departure_pilot_id=pilot.id,
                status="booked",
                booked_at=datetime.now(timezone.utc),
            )
        )

    registration_or_id = ac.if_aircraft_id or ac.registration
    # OryxGate only knows Infinite Flight schedule IDs, so never send the local one.
    uses_target = target_schedule is not None and (
        schedule_id is None or str(schedule_id).isdigit()
    )
    if uses_target:
        resolved_schedule_id = target_schedule.if_schedule_id
    else:
        resolved_schedule_id = str(schedule_id) if schedule_id is not None else None

    try:
        gate_res = await oryxgate.claim_aircraft(
            registration_or_id,
            pilot_if_user_id=resolved_if_user_id,
            schedule_id=resolved_schedule_id,
            callsign=callsign or (target_schedule.flight_number if target_schedule else None),
            origin_icao=origin_icao or (target_schedule.departure if target_schedule else None),
            destination_icao=destination_icao or (target_schedule.arrival if target_schedule else None),
        )
    except OryxGateConflictError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        ) from exc
    except OryxGateTimeoutError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
            detail=str(exc),
        ) from exc
    except OryxGateError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc

    if uses_target:
        target_schedule.if_schedule_id = target_schedule.if_schedule_id or gate_res.schedule_id
    await db.commit()
    logger.info(
        "AUDIT airframe_claimed aircraft_id=%s registration=%s pilot_id=%s schedule_id=%s",
        ac.id,
        ac.registration,
        pilot.id,
        gate_res.schedule_id or resolved_schedule_id,
    )

    return ClaimAirframeResponse(
        aircraft_id=gate_res.aircraft_id,
        registration=gate_res.registration or ac.registration,
        pilot_id=pilot.id,
        assigned_pilot_if_user_id=gate_res.assigned_pilot_if_user_id,
        schedule_id=gate_res.schedule_id or resolved_schedule_id,
        status=gate_res.status,
    )


async def close_takeoff_monitors(db: AsyncSession, ac: LiveAircraft, now: datetime) -> None:
    """Close the aircraft's open takeoff monitors so an old deadline cannot hit a later booking."""
    naive_now = now.astimezone(timezone.utc).replace(tzinfo=None) if now.tzinfo else now
    matches = [GroundTakeoffMonitorState.registration == ac.registration]
    if ac.if_aircraft_id:
        matches.append(GroundTakeoffMonitorState.aircraft_id == ac.if_aircraft_id)
    await db.execute(
        update(GroundTakeoffMonitorState)
        .where(or_(*matches), GroundTakeoffMonitorState.unassigned.is_(False))
        .values(unassigned=True, unassigned_at=naive_now, updated_at=naive_now)
    )


async def _clear_local_claim(
    db: AsyncSession,
    ac: LiveAircraft,
    pilot_id: int,
    now: datetime,
) -> None:
    ac.current_pilot_id = None
    await close_takeoff_monitors(db, ac, now)
    schedules_res = await db.execute(
        select(LiveFlightSchedule).where(LiveFlightSchedule.aircraft_id == ac.id)
    )
    schedule_ids = [s.id for s in schedules_res.scalars().all()]
    if schedule_ids:
        bookings_res = await db.execute(
            select(LiveFlightBooking).where(LiveFlightBooking.schedule_id.in_(schedule_ids))
        )
        for booking in bookings_res.scalars().all():
            if _is_active_booking(booking):
                booking.status = "released"
                booking.released_at = now
                booking.released_by = pilot_id


async def release_airframe(
    db: AsyncSession,
    oryxgate: OryxGateClient,
    pilot: Pilot,
    aircraft_id: str,
    *,
    schedule_id: int | str | None = None,
    reason: str | None = None,
) -> ReleaseAirframeResponse:
    """Release the pilot's schedules in OryxGate, then tidy up the local DB if it knows the airframe."""
    try:
        ac = await _resolve_aircraft(db, aircraft_id)
    except HTTPException:
        ac = None
    if ac is not None and ac.current_pilot_id is not None and ac.current_pilot_id != pilot.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not hold the claim for this aircraft",
        )

    registration_or_id = (ac.if_aircraft_id or ac.registration) if ac else aircraft_id.strip()
    if_user_id = (getattr(pilot, "ifuserid", None) or "").strip().lower()
    holds_local_claim = ac is not None and ac.current_pilot_id == pilot.id
    now = datetime.now(timezone.utc)

    try:
        # Matched the way My Scheduled Flights lists them, not by the local row's IF id,
        # which can be out of date.
        data = await oryxgate.get_fleet_schedules()
        wanted = {aircraft_id.strip().lower()}
        if ac is not None and ac.registration:
            wanted.add(ac.registration.strip().lower())
        mine = [
            schedule
            for schedule in data.schedules
            if schedule.id
            and wanted & {(schedule.registration or "").lower(), (schedule.aircraft_id or "").lower()}
            and if_user_id
            and any((member.user_id or "").lower() == if_user_id for member in schedule.crew)
        ]
        crewed = [schedule.id for schedule in mine]
        if mine and mine[0].registration:
            registration_or_id = mine[0].registration
        if not crewed and not holds_local_claim:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You are not assigned to this aircraft",
            )
        # One call per schedule, so both legs of a 2-leg assignment go.
        targets = [str(schedule_id)] if schedule_id is not None else crewed or [None]
        for target in targets:
            # Several legs in a row can hit Infinite Flight's rate limit, as claiming does.
            gate_res = await _patiently(
                partial(
                    oryxgate.release_aircraft,
                    registration_or_id,
                    pilot_if_user_id=getattr(pilot, "ifuserid", None),
                    schedule_id=target,
                    reason=reason,
                )
            )
    except OryxGateNotFoundError as exc:
        if ac is not None:
            await _clear_local_claim(db, ac, pilot.id, now)
            await db.commit()
            logger.info(
                "AUDIT stale_airframe_lock_cleared aircraft_id=%s registration=%s pilot_id=%s",
                ac.id,
                ac.registration,
                pilot.id,
            )
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except OryxGateConflictError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        ) from exc
    except OryxGateTimeoutError as exc:
        raise HTTPException(
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
            detail=str(exc),
        ) from exc
    except OryxGateError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc

    if ac is None:
        registration = gate_res.registration or registration_or_id.upper()
        await close_takeoff_monitors(
            db, SimpleNamespace(registration=registration, if_aircraft_id=gate_res.aircraft_id), now
        )
        await db.commit()
        logger.info(
            "AUDIT airframe_released registration=%s pilot_id=%s reason=%s",
            registration,
            pilot.id,
            reason,
        )
    else:
        await _clear_local_claim(db, ac, pilot.id, now)
        await db.commit()
        logger.info(
            "AUDIT airframe_released aircraft_id=%s registration=%s pilot_id=%s reason=%s",
            ac.id,
            ac.registration,
            pilot.id,
            reason,
        )

    return ReleaseAirframeResponse(
        aircraft_id=gate_res.aircraft_id,
        registration=gate_res.registration or (ac.registration if ac else registration),
        status=gate_res.status,
        released_schedule_id=gate_res.released_schedule_id,
        released_at=now,
        released_by=pilot.id,
        audit_logged=True,
    )
