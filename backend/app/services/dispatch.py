"""Booking of 1 or 2 staff schedules with takeoff deadline and dispatch briefing (TASK-6.6, 7.14)."""

from __future__ import annotations

import json
import logging
import math
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path

from fastapi import HTTPException, status
from pydantic import BaseModel
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.guard_alert import GroundTakeoffMonitorState
from app.models.live_models import (
    Aircraft,
    LiveAircraft,
    LiveFlightBooking,
    LiveFlightSchedule,
    Pilot,
)
from app.schemas.telemetry import ClaimAircraftData
from app.services.assignment import (
    _is_active_booking,
    close_takeoff_monitors,
)
from app.services.booking_service import AIRCRAFT_JSON_MAPPING
from app.services.efb_service import calculate_flight_direction
from app.services.oryxgate import (
    OryxGateClient,
    OryxGateConflictError,
    OryxGateError,
    OryxGateNotFoundError,
    OryxGateTimeoutError,
)

logger = logging.getLogger(__name__)

MAX_LEGS = 2

# A flight can be booked once it departs at least this long before the takeoff deadline ends.
TAKEOFF_MARGIN_HOURS = 1

# Planning assumptions for the briefing; the real load is only known at dispatch.
PLANNING_LOAD_PERCENT = 80
CONTINGENCY_FACTOR = 1.05
RESERVE_HOURS = 0.5
FUEL_ROUNDING_KG = 100

# kg per hour. Same figures as FUEL_BURN_RATES in frontend/src/pages/Operations.tsx, plus the 787s.
FUEL_BURN_KG_PER_HOUR = {
    "A319": 2200,
    "A320": 2450,
    "A321": 2700,
    "A330": 5500,
    "A332": 5500,
    "A333": 5500,
    "A339": 5500,
    "A340": 5800,
    "A359": 5800,
    "A35K": 5800,
    "B777": 6800,
    "B772": 6800,
    "B77W": 6800,
    "B77L": 6800,
    "B77F": 6800,
    "B788": 5000,
    "B789": 5500,
    "A380": 11500,
    "A388": 11500,
}
DEFAULT_FUEL_BURN_KG_PER_HOUR = 2400

_AIRCRAFT_PROFILES_PATH = Path(__file__).resolve().parents[1] / "assets" / "aircrafts.json"


class CreateBookingRequest(BaseModel):
    schedule_ids: list[int]


class BriefingLeg(BaseModel):
    booking_id: int
    schedule_id: int
    route_id: int | None = None
    callsign: str
    dep_icao: str
    arr_icao: str
    cruise_flight_level: str | None = None
    ete_minutes: int
    ete: str
    block_fuel_kg: int


class DispatchBriefing(BaseModel):
    """Booking summary. Flight figures at this level describe the first leg."""

    aircraft_id: str
    registration: str
    aircraft_icao: str
    callsign: str
    route: str
    cruise_flight_level: str | None = None
    ete_minutes: int
    ete: str
    block_fuel_kg: int
    booked_at: datetime
    takeoff_deadline_at: datetime | None = None
    legs: list[BriefingLeg]


@dataclass
class _Leg:
    schedule: LiveFlightSchedule
    booking: LiveFlightBooking


def _error(status_code: int, detail: str) -> HTTPException:
    return HTTPException(status_code=status_code, detail=detail)


# ----------------------------------------------------------------------
# Briefing figures
# ----------------------------------------------------------------------


@lru_cache(maxsize=1)
def _aircraft_profiles() -> dict:
    return json.loads(_AIRCRAFT_PROFILES_PATH.read_text(encoding="utf-8"))


def cruise_flight_level(aircraft_icao: str, dep_icao: str, arr_icao: str) -> str | None:
    """Planned cruise level for the type and direction, or None when the type has no profile."""
    profile = _aircraft_profiles().get(AIRCRAFT_JSON_MAPPING.get(aircraft_icao, aircraft_icao), {})
    levels = profile.get("performance_data", {}).get("cruise_profile", {})
    for entry in levels.get(calculate_flight_direction(dep_icao, arr_icao), []):
        low, high = entry["load_range"]
        if low <= PLANNING_LOAD_PERCENT <= high:
            return entry["altitude"]
    return None


def estimate_block_fuel_kg(aircraft_icao: str, ete_minutes: int) -> int:
    """Trip burn plus contingency and final reserve, rounded up."""
    burn = FUEL_BURN_KG_PER_HOUR.get(aircraft_icao, DEFAULT_FUEL_BURN_KG_PER_HOUR)
    fuel = burn * (ete_minutes / 60) * CONTINGENCY_FACTOR + burn * RESERVE_HOURS
    return math.ceil(fuel / FUEL_ROUNDING_KG) * FUEL_ROUNDING_KG


def _callsign(schedule: LiveFlightSchedule, pilot: Pilot) -> str:
    return schedule.flight_number or pilot.callsign


def _briefing_leg(leg: _Leg, pilot: Pilot, aircraft_icao: str) -> BriefingLeg:
    schedule = leg.schedule
    flight_time = schedule.scheduled_arrival - schedule.scheduled_departure
    ete_minutes = round(flight_time.total_seconds() / 60)
    return BriefingLeg(
        booking_id=leg.booking.id,
        schedule_id=schedule.id,
        route_id=schedule.route_id,
        callsign=_callsign(schedule, pilot),
        dep_icao=schedule.departure,
        arr_icao=schedule.arrival,
        cruise_flight_level=cruise_flight_level(
            aircraft_icao, schedule.departure, schedule.arrival
        ),
        ete_minutes=ete_minutes,
        ete=f"{ete_minutes // 60:02d}:{ete_minutes % 60:02d}",
        block_fuel_kg=estimate_block_fuel_kg(aircraft_icao, ete_minutes),
    )


# ----------------------------------------------------------------------
# Validation
# ----------------------------------------------------------------------


async def _load_schedules(
    db: AsyncSession, schedule_ids: list[int], now: datetime
) -> list[LiveFlightSchedule]:
    """Lock and return the selected schedules in flying order. All must be open for booking."""
    result = await db.execute(
        select(LiveFlightSchedule)
        .where(LiveFlightSchedule.id.in_(schedule_ids))
        .order_by(LiveFlightSchedule.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    by_id = {schedule.id: schedule for schedule in result.scalars().all()}
    missing = [str(schedule_id) for schedule_id in schedule_ids if schedule_id not in by_id]
    if missing:
        raise _error(status.HTTP_404_NOT_FOUND, f"Schedule not found: {', '.join(missing)}")

    schedules = [by_id[schedule_id] for schedule_id in schedule_ids]
    for schedule in schedules:
        if (
            schedule.status != "approved"
            or schedule.actual_departure is not None
            or schedule.actual_arrival is not None
            or schedule.scheduled_departure <= now
        ):
            raise _error(
                status.HTTP_409_CONFLICT,
                f"Schedule {schedule.departure}-{schedule.arrival} is not open for booking",
            )
    if len(schedules) == 2:
        await _check_consecutive(db, *schedules)
    _check_booking_window(schedules[0], now)
    return schedules


def _check_booking_window(first: LiveFlightSchedule, now: datetime) -> None:
    """Refuse a flight too far ahead: it would be released before it departs.

    The deadline counts from the booking, here and in Oryxie's takeoff window monitor, which
    also covers 1-leg bookings. The aircraft would also stay locked for every flight before it.
    """
    window_hours = settings.takeoff_deadline_hours - TAKEOFF_MARGIN_HOURS
    if first.scheduled_departure > now + timedelta(hours=window_hours):
        raise _error(
            status.HTTP_409_CONFLICT,
            f"Schedule {first.departure}-{first.arrival} can be booked from "
            f"{window_hours} hours before departure",
        )


async def _check_consecutive(
    db: AsyncSession, first: LiveFlightSchedule, second: LiveFlightSchedule
) -> None:
    """The second schedule must be the aircraft's next flight after the first."""
    consecutive = (
        first.aircraft_id == second.aircraft_id
        and first.arrival == second.departure
        and first.scheduled_arrival <= second.scheduled_departure
    )
    if consecutive:
        between = await db.execute(
            select(LiveFlightSchedule.id)
            .where(
                LiveFlightSchedule.aircraft_id == first.aircraft_id,
                LiveFlightSchedule.id.not_in([first.id, second.id]),
                LiveFlightSchedule.status == "approved",
                LiveFlightSchedule.scheduled_departure >= first.scheduled_departure,
                LiveFlightSchedule.scheduled_departure < second.scheduled_departure,
            )
            .limit(1)
        )
        consecutive = between.scalar_one_or_none() is None
    if not consecutive:
        raise _error(
            status.HTTP_400_BAD_REQUEST,
            "Legs are not consecutive: the second schedule must be the same aircraft's next flight",
        )


async def _claim_booking_to_replace(
    db: AsyncSession, pilot_id: int, ac: LiveAircraft
) -> tuple[LiveFlightBooking, LiveFlightSchedule] | None:
    """Return the booking made by claiming this aircraft. Any other active booking is rejected."""
    result = await db.execute(
        select(LiveFlightBooking, LiveFlightSchedule)
        .join(LiveFlightSchedule, LiveFlightSchedule.id == LiveFlightBooking.schedule_id)
        .where(
            or_(
                LiveFlightBooking.departure_pilot_id == pilot_id,
                LiveFlightBooking.arrival_pilot_id == pilot_id,
            ),
            LiveFlightBooking.released_at.is_(None),
        )
    )
    active = [(booking, sched) for booking, sched in result.all() if _is_active_booking(booking)]
    if not active:
        return None

    booking, schedule = active[0]
    # A claim books the departure only; a booking made here sets the pilot on both ends.
    made_by_claim = (
        ac.current_pilot_id == pilot_id
        and schedule.aircraft_id == ac.id
        and booking.status == "booked"
        and booking.arrival_pilot_id is None
    )
    if len(active) > 1 or not made_by_claim:
        raise _error(
            status.HTTP_409_CONFLICT,
            "You already have an active booking. Complete or release it before booking again",
        )
    return booking, schedule


async def _reject_booked_schedules(
    db: AsyncSession, schedules: list[LiveFlightSchedule]
) -> None:
    result = await db.execute(
        select(LiveFlightBooking).where(
            LiveFlightBooking.schedule_id.in_([schedule.id for schedule in schedules]),
            LiveFlightBooking.released_at.is_(None),
        )
    )
    booked = {b.schedule_id for b in result.scalars().all() if _is_active_booking(b)}
    for schedule in schedules:
        if schedule.id in booked:
            raise _error(
                status.HTTP_409_CONFLICT,
                f"Schedule {schedule.departure}-{schedule.arrival} is already booked",
            )


async def _lock_aircraft(db: AsyncSession, aircraft_id: int) -> LiveAircraft:
    """Lock the aircraft and read its current owner, which cannot change until the commit."""
    result = await db.execute(
        select(LiveAircraft)
        .where(LiveAircraft.id == aircraft_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    ac = result.scalar_one_or_none()
    if ac is None:
        raise _error(status.HTTP_404_NOT_FOUND, "The schedule's aircraft was not found")
    return ac


# ----------------------------------------------------------------------
# Persistence
# ----------------------------------------------------------------------


async def _claim_in_oryxgate(
    oryxgate: OryxGateClient,
    aircraft_ref: str,
    pilot_if_user_id: str,
    schedule: LiveFlightSchedule,
    callsign: str,
) -> ClaimAircraftData:
    try:
        return await oryxgate.claim_aircraft(
            aircraft_ref,
            pilot_if_user_id=pilot_if_user_id,
            schedule_id=schedule.if_schedule_id,
            callsign=callsign,
            origin_icao=schedule.departure,
            destination_icao=schedule.arrival,
        )
    except OryxGateConflictError as exc:
        raise _error(status.HTTP_409_CONFLICT, str(exc)) from exc
    except OryxGateNotFoundError as exc:
        raise _error(status.HTTP_404_NOT_FOUND, str(exc)) from exc
    except OryxGateTimeoutError as exc:
        raise _error(status.HTTP_504_GATEWAY_TIMEOUT, str(exc)) from exc
    except OryxGateError as exc:
        raise _error(status.HTTP_502_BAD_GATEWAY, str(exc)) from exc


async def _release_own_claim(
    oryxgate: OryxGateClient,
    aircraft_ref: str,
    pilot_if_user_id: str,
    schedule_id: str | None,
) -> str | None:
    """Give up the pilot's current OryxGate schedule, which accepts no second claim.

    Returns its ID, or None when OryxGate has no such claim and there is nothing to give up.
    """
    try:
        released = await oryxgate.release_aircraft(
            aircraft_ref,
            pilot_if_user_id=pilot_if_user_id,
            schedule_id=schedule_id,
            reason="rebooking",
        )
    except (OryxGateConflictError, OryxGateNotFoundError):
        return None
    except OryxGateTimeoutError as exc:
        raise _error(status.HTTP_504_GATEWAY_TIMEOUT, str(exc)) from exc
    except OryxGateError as exc:
        raise _error(status.HTTP_502_BAD_GATEWAY, str(exc)) from exc
    return released.released_schedule_id


async def _undo_in_oryxgate(
    oryxgate: OryxGateClient,
    aircraft_ref: str,
    pilot_if_user_id: str,
    *,
    claim: ClaimAircraftData | None,
    previous_schedule_id: str | None,
) -> None:
    """After a failed booking, drop the new claim and restore the one the pilot had before."""
    if claim is not None and claim.schedule_id == previous_schedule_id:
        return
    try:
        if claim is not None:
            await oryxgate.release_aircraft(
                aircraft_ref,
                pilot_if_user_id=pilot_if_user_id,
                schedule_id=claim.schedule_id,
                reason="booking_failed",
            )
        if previous_schedule_id is not None:
            await oryxgate.claim_aircraft(
                aircraft_ref,
                pilot_if_user_id=pilot_if_user_id,
                schedule_id=previous_schedule_id,
            )
    except OryxGateError:
        logger.exception("Could not restore %s in OryxGate after a failed booking", aircraft_ref)


async def _store_takeoff_deadline(
    db: AsyncSession,
    ac: LiveAircraft,
    claim: ClaimAircraftData,
    schedule: LiveFlightSchedule,
    callsign: str,
    pilot_if_user_id: str,
    now: datetime,
    limit_hours: int,
) -> None:
    """Upsert the monitor row read by ``enforce_takeoff_deadline_guard``."""
    await db.merge(
        GroundTakeoffMonitorState(
            schedule_id=schedule.if_schedule_id or str(schedule.id),
            aircraft_id=claim.aircraft_id,
            registration=ac.registration,
            callsign=callsign,
            origin_icao=schedule.departure,
            destination_icao=schedule.arrival,
            parked_icao=ac.current_airport,
            crew_json=json.dumps([pilot_if_user_id]),
            assigned_since=now,
            takeoff_limit_hours=limit_hours,
            warning_sent=False,
            warning_sent_at=None,
            unassigned=False,
            unassigned_at=None,
            updated_at=now,
        )
    )


async def create_schedule_booking(
    db: AsyncSession,
    oryxgate: OryxGateClient,
    pilot: Pilot,
    schedule_ids: list[int],
) -> DispatchBriefing:
    """Book 1 or 2 consecutive staff schedules and claim their aircraft in OryxGate.

    The aircraft must be free or already claimed by this pilot. In that case the new booking
    replaces the one made by the claim. Schedules are never created or moved here.
    """
    if not 1 <= len(schedule_ids) <= MAX_LEGS:
        raise _error(status.HTTP_400_BAD_REQUEST, f"Select 1 or {MAX_LEGS} consecutive schedules")
    pilot_if_user_id = (getattr(pilot, "ifuserid", None) or "").strip()
    if not pilot_if_user_id:
        raise _error(
            status.HTTP_400_BAD_REQUEST,
            "Pilot Infinite Flight user ID is required to book a flight",
        )

    aircraft_ref = ""
    previous_schedule_id: str | None = None
    # DATETIME columns have no fractional seconds, so drop them before deriving the deadline.
    now = datetime.now(timezone.utc).replace(tzinfo=None, microsecond=0)
    limit_hours = settings.takeoff_deadline_hours
    deadline = now + timedelta(hours=limit_hours) if len(schedule_ids) == 2 else None

    # Authentication already read from this session. End that transaction so the checks below
    # take their MySQL REPEATABLE READ snapshot after the locks, not before them.
    await db.commit()
    try:
        await db.execute(select(Pilot.id).where(Pilot.id == pilot.id).with_for_update())
        schedules = await _load_schedules(db, schedule_ids, now)
        ac = await _lock_aircraft(db, schedules[0].aircraft_id)
        aircraft_ref = ac.if_aircraft_id or ac.registration
        if ac.current_pilot_id not in (None, pilot.id):
            raise _error(
                status.HTTP_409_CONFLICT,
                f"Aircraft '{ac.registration}' is already claimed",
            )
        holds_claim = ac.current_pilot_id == pilot.id
        replaced = await _claim_booking_to_replace(db, pilot.id, ac)
        if replaced is not None:
            old_booking, old_schedule = replaced
            old_booking.status = "released"
            old_booking.released_at = now
            old_booking.released_by = pilot.id
            await db.flush()
        await _reject_booked_schedules(db, schedules)
        if ac.status != "parked" or ac.current_airport != schedules[0].departure:
            raise _error(
                status.HTTP_409_CONFLICT,
                f"Aircraft '{ac.registration}' is not parked at {schedules[0].departure}",
            )
        ac.current_pilot_id = pilot.id

        icao_result = await db.execute(
            select(Aircraft.icao).where(Aircraft.id == ac.aircraft_type_id)
        )
        aircraft_icao = (icao_result.scalar_one_or_none() or "").strip().upper()

        legs: list[_Leg] = []
        for schedule in schedules:
            booking = LiveFlightBooking(
                schedule_id=schedule.id,
                departure_pilot_id=pilot.id,
                arrival_pilot_id=pilot.id,
                status="booked",
                booked_at=now,
            )
            db.add(booking)
            legs.append(_Leg(schedule, booking))
        await db.flush()

        first = schedules[0]
        callsign = _callsign(first, pilot)
        if holds_claim:
            previous_schedule_id = await _release_own_claim(
                oryxgate,
                aircraft_ref,
                pilot_if_user_id,
                old_schedule.if_schedule_id if replaced is not None else None,
            )
        claim = await _claim_in_oryxgate(
            oryxgate, aircraft_ref, pilot_if_user_id, first, callsign
        )
    except Exception:
        await db.rollback()
        await _undo_in_oryxgate(
            oryxgate,
            aircraft_ref,
            pilot_if_user_id,
            claim=None,
            previous_schedule_id=previous_schedule_id,
        )
        raise

    try:
        if (
            replaced is not None
            and old_schedule is not first
            and old_schedule.if_schedule_id == claim.schedule_id
        ):
            # OryxGate reused the aircraft's active schedule, which now belongs to this leg.
            old_schedule.if_schedule_id = None
        first.if_schedule_id = first.if_schedule_id or claim.schedule_id
        await close_takeoff_monitors(db, ac, now)
        if deadline is not None:
            await _store_takeoff_deadline(
                db, ac, claim, first, callsign, pilot_if_user_id, now, limit_hours
            )
        await db.commit()
    except Exception:
        # The upstream claim exists but the booking does not.
        await db.rollback()
        await _undo_in_oryxgate(
            oryxgate,
            aircraft_ref,
            pilot_if_user_id,
            claim=claim,
            previous_schedule_id=previous_schedule_id,
        )
        raise

    logger.info(
        "AUDIT booking_created aircraft_id=%s pilot_id=%s booking_ids=%s takeoff_deadline_at=%s",
        ac.id,
        pilot.id,
        [leg.booking.id for leg in legs],
        deadline,
    )

    briefing_legs = [_briefing_leg(leg, pilot, aircraft_icao) for leg in legs]
    next_flight = briefing_legs[0]
    return DispatchBriefing(
        aircraft_id=claim.aircraft_id,
        registration=ac.registration,
        aircraft_icao=aircraft_icao,
        callsign=next_flight.callsign,
        route="-".join([first.departure, *(schedule.arrival for schedule in schedules)]),
        cruise_flight_level=next_flight.cruise_flight_level,
        ete_minutes=next_flight.ete_minutes,
        ete=next_flight.ete,
        block_fuel_kg=next_flight.block_fuel_kg,
        booked_at=now.replace(tzinfo=timezone.utc),
        takeoff_deadline_at=deadline.replace(tzinfo=timezone.utc) if deadline else None,
        legs=briefing_legs,
    )
