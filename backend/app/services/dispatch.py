"""1-leg / 2-leg route booking with takeoff deadline and dispatch briefing (TASK-6.6)."""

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
    LiveFlyingGroup,
    LiveGroupAircraft,
    Pilot,
    Route,
    RouteAircraft,
)
from app.schemas.telemetry import ClaimAircraftData
from app.services.assignment import (
    _is_active_booking,
    _resolve_aircraft,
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
PREFLIGHT_TIME = timedelta(minutes=60)
GROUND_TIME = timedelta(minutes=60)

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
    aircraft_id: str
    route_ids: list[int]


class BriefingLeg(BaseModel):
    booking_id: int
    schedule_id: int
    route_id: int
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
    route: Route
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


def _briefing_leg(leg: _Leg, aircraft_icao: str) -> BriefingLeg:
    ete_minutes = round((leg.route.duration or 0) / 60)  # routes.duration is in seconds
    return BriefingLeg(
        booking_id=leg.booking.id,
        schedule_id=leg.schedule.id,
        route_id=leg.route.id,
        callsign=leg.schedule.flight_number,
        dep_icao=leg.route.dep,
        arr_icao=leg.route.arr,
        cruise_flight_level=cruise_flight_level(aircraft_icao, leg.route.dep, leg.route.arr),
        ete_minutes=ete_minutes,
        ete=f"{ete_minutes // 60:02d}:{ete_minutes % 60:02d}",
        block_fuel_kg=estimate_block_fuel_kg(aircraft_icao, ete_minutes),
    )


# ----------------------------------------------------------------------
# Validation
# ----------------------------------------------------------------------


async def _load_routes(db: AsyncSession, route_ids: list[int]) -> list[Route]:
    """Lock and return the selected routes in flying order."""
    result = await db.execute(
        select(Route).where(Route.id.in_(route_ids)).order_by(Route.id).with_for_update()
    )
    by_id = {route.id: route for route in result.scalars().all()}
    missing = [str(route_id) for route_id in route_ids if route_id not in by_id]
    if missing:
        raise _error(status.HTTP_404_NOT_FOUND, f"Route not found: {', '.join(missing)}")

    routes = [by_id[route_id] for route_id in route_ids]
    if len(routes) == 2 and routes[0].arr != routes[1].dep:
        raise _error(
            status.HTTP_400_BAD_REQUEST,
            f"Legs are not consecutive: leg 1 arrives at {routes[0].arr}, "
            f"leg 2 departs from {routes[1].dep}",
        )
    return routes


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
    # A claim books the departure only; a route booking sets the pilot on both ends.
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


async def _reject_claimed_routes(db: AsyncSession, routes: list[Route]) -> None:
    result = await db.execute(
        select(LiveFlightSchedule.route_id, LiveFlightBooking)
        .join(LiveFlightBooking, LiveFlightBooking.schedule_id == LiveFlightSchedule.id)
        .where(
            LiveFlightSchedule.route_id.in_([route.id for route in routes]),
            LiveFlightSchedule.status != "cancelled",
            LiveFlightBooking.released_at.is_(None),
        )
    )
    claimed = {route_id for route_id, booking in result.all() if _is_active_booking(booking)}
    for route in routes:
        if route.id in claimed:
            raise _error(
                status.HTTP_409_CONFLICT,
                f"Route {route.dep}-{route.arr} is already claimed",
            )


async def _check_aircraft(db: AsyncSession, ac: LiveAircraft, routes: list[Route]) -> None:
    result = await db.execute(
        select(RouteAircraft.routeid).where(
            RouteAircraft.routeid.in_([route.id for route in routes]),
            RouteAircraft.aircraftid == ac.aircraft_type_id,
        )
    )
    flown = set(result.scalars().all())
    for route in routes:
        if route.id not in flown:
            raise _error(
                status.HTTP_400_BAD_REQUEST,
                f"Aircraft '{ac.registration}' does not operate {route.dep}-{route.arr}",
            )
    if ac.status != "parked" or ac.current_airport != routes[0].dep:
        raise _error(
            status.HTTP_409_CONFLICT,
            f"Aircraft '{ac.registration}' is not parked at {routes[0].dep}",
        )


# ----------------------------------------------------------------------
# Persistence
# ----------------------------------------------------------------------


async def _flying_group_id(db: AsyncSession, aircraft_id: int) -> int | None:
    """live_flight_schedule.group_id is NOT NULL: use the aircraft's group, else the first one."""
    result = await db.execute(
        select(LiveGroupAircraft.group_id)
        .where(LiveGroupAircraft.aircraft_id == aircraft_id, LiveGroupAircraft.removed_at.is_(None))
        .order_by(LiveGroupAircraft.id.desc())
        .limit(1)
    )
    group_id = result.scalar_one_or_none()
    if group_id is None:
        result = await db.execute(select(LiveFlyingGroup.id).order_by(LiveFlyingGroup.id).limit(1))
        group_id = result.scalar_one_or_none()
    return group_id


def _set_departure(schedule: LiveFlightSchedule, departure: datetime, duration: timedelta) -> None:
    schedule.scheduled_departure = departure
    schedule.scheduled_arrival = departure + duration
    schedule.week_start = departure.date() - timedelta(days=departure.weekday())


async def _schedule_for_leg(
    db: AsyncSession,
    ac: LiveAircraft,
    pilot: Pilot,
    route: Route,
    *,
    earliest_departure: datetime,
) -> LiveFlightSchedule:
    """Reuse the aircraft's approved, unflown schedule for the route, or create one.

    A reused schedule keeps its published time unless that is before ``earliest_departure``.
    """
    result = await db.execute(
        select(LiveFlightSchedule)
        .where(
            LiveFlightSchedule.aircraft_id == ac.id,
            LiveFlightSchedule.route_id == route.id,
            LiveFlightSchedule.status == "approved",
            LiveFlightSchedule.actual_departure.is_(None),
            LiveFlightSchedule.actual_arrival.is_(None),
        )
        .order_by(LiveFlightSchedule.scheduled_departure.asc())
        .limit(1)
    )
    fallback_number = (route.fltnum or "").split(",")[0].strip()[:10] or pilot.callsign
    schedule = result.scalar_one_or_none()
    if schedule is None:
        schedule = LiveFlightSchedule(
            group_id=await _flying_group_id(db, ac.id),
            aircraft_id=ac.id,
            route_id=route.id,
            departure=route.dep,
            arrival=route.arr,
            flight_number=fallback_number,
            ground_time_minutes=int(GROUND_TIME.total_seconds() // 60),
            status="approved",
            created_by=pilot.id,
        )
        _set_departure(schedule, earliest_departure, timedelta(seconds=route.duration or 0))
        db.add(schedule)
        return schedule

    schedule.flight_number = schedule.flight_number or fallback_number
    if schedule.scheduled_departure < earliest_departure:
        _set_departure(
            schedule,
            earliest_departure,
            schedule.scheduled_arrival - schedule.scheduled_departure,
        )
    return schedule


async def _claim_in_oryxgate(
    oryxgate: OryxGateClient,
    aircraft_ref: str,
    pilot_if_user_id: str,
    schedule: LiveFlightSchedule,
) -> ClaimAircraftData:
    try:
        return await oryxgate.claim_aircraft(
            aircraft_ref,
            pilot_if_user_id=pilot_if_user_id,
            schedule_id=schedule.if_schedule_id,
            callsign=schedule.flight_number,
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
            callsign=schedule.flight_number,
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


async def create_route_booking(
    db: AsyncSession,
    oryxgate: OryxGateClient,
    pilot: Pilot,
    aircraft_id: str,
    route_ids: list[int],
) -> DispatchBriefing:
    """Book 1 or 2 consecutive legs on an aircraft and claim it in OryxGate.

    The aircraft must be free or already claimed by this pilot. In that case the new booking
    replaces the one made by the claim.
    """
    if not 1 <= len(route_ids) <= MAX_LEGS:
        raise _error(status.HTTP_400_BAD_REQUEST, f"Select 1 or {MAX_LEGS} consecutive routes")
    pilot_if_user_id = (getattr(pilot, "ifuserid", None) or "").strip()
    if not pilot_if_user_id:
        raise _error(
            status.HTTP_400_BAD_REQUEST,
            "Pilot Infinite Flight user ID is required to book a flight",
        )

    ac = await _resolve_aircraft(db, aircraft_id)
    aircraft_ref = ac.if_aircraft_id or ac.registration
    previous_schedule_id: str | None = None

    # This session has already been read from. End that transaction so the checks below
    # take their MySQL REPEATABLE READ snapshot after the locks, not before them.
    await db.commit()
    try:
        await db.execute(select(Pilot.id).where(Pilot.id == pilot.id).with_for_update())
        routes = await _load_routes(db, route_ids)
        # Refreshes `ac` with the locked row, so its owner cannot change until the commit.
        await db.execute(
            select(LiveAircraft)
            .where(LiveAircraft.id == ac.id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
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
            old_booking.released_at = datetime.now(timezone.utc).replace(tzinfo=None, microsecond=0)
            old_booking.released_by = pilot.id
            await db.flush()
        await _reject_claimed_routes(db, routes)
        await _check_aircraft(db, ac, routes)
        ac.current_pilot_id = pilot.id

        icao_result = await db.execute(
            select(Aircraft.icao).where(Aircraft.id == ac.aircraft_type_id)
        )
        aircraft_icao = (icao_result.scalar_one_or_none() or "").strip().upper()

        # DATETIME columns have no fractional seconds, so drop them before deriving the deadline.
        now = datetime.now(timezone.utc).replace(tzinfo=None, microsecond=0)
        limit_hours = settings.takeoff_deadline_hours
        deadline = now + timedelta(hours=limit_hours) if len(routes) == 2 else None

        legs: list[_Leg] = []
        earliest = deadline or now + PREFLIGHT_TIME
        for route in routes:
            schedule = await _schedule_for_leg(
                db,
                ac,
                pilot,
                route,
                earliest_departure=earliest,
            )
            await db.flush()
            booking = LiveFlightBooking(
                schedule_id=schedule.id,
                departure_pilot_id=pilot.id,
                arrival_pilot_id=pilot.id,
                status="booked",
                booked_at=now,
            )
            db.add(booking)
            legs.append(_Leg(route, schedule, booking))
            earliest = schedule.scheduled_arrival + GROUND_TIME
        await db.flush()

        first = legs[0].schedule
        if holds_claim:
            previous_schedule_id = await _release_own_claim(
                oryxgate,
                aircraft_ref,
                pilot_if_user_id,
                old_schedule.if_schedule_id if replaced is not None else None,
            )
        claim = await _claim_in_oryxgate(oryxgate, aircraft_ref, pilot_if_user_id, first)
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
                db, ac, claim, first, pilot_if_user_id, now, limit_hours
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

    briefing_legs = [_briefing_leg(leg, aircraft_icao) for leg in legs]
    next_flight = briefing_legs[0]
    return DispatchBriefing(
        aircraft_id=claim.aircraft_id,
        registration=ac.registration,
        aircraft_icao=aircraft_icao,
        callsign=next_flight.callsign,
        route="-".join([routes[0].dep, *(route.arr for route in routes)]),
        cruise_flight_level=next_flight.cruise_flight_level,
        ete_minutes=next_flight.ete_minutes,
        ete=next_flight.ete,
        block_fuel_kg=next_flight.block_fuel_kg,
        booked_at=now.replace(tzinfo=timezone.utc),
        takeoff_deadline_at=deadline.replace(tzinfo=timezone.utc) if deadline else None,
        legs=briefing_legs,
    )
