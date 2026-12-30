"""A pilot's current airframe and legs, read from the live Infinite Flight crew assignment."""

from __future__ import annotations

import csv
from datetime import datetime, timedelta
from functools import lru_cache
from pathlib import Path

from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.guard_alert import GroundTakeoffMonitorState
from app.models.live_models import Aircraft, Pilot, Route
from app.schemas.telemetry import OrganizationScheduleData
from app.services.oryxgate import OryxGateClient, OryxGateError

AIRPORTS_CSV = Path(__file__).resolve().parents[1] / "assets" / "airports.csv"


class AssignmentLegOut(BaseModel):
    schedule_id: str | None = None
    callsign: str | None = None
    origin_icao: str | None = None
    destination_icao: str | None = None
    origin_city: str | None = None
    origin_country: str | None = None
    destination_city: str | None = None
    destination_country: str | None = None
    duration_seconds: int | None = None
    # Timed legs only
    scheduled_departure_utc: str | None = None
    # Only on the leg being flown (ISO 8601 UTC)
    takeoff_at: str | None = None
    # Left in the air; see docs/pilot-operations-domain.md
    stopped: bool = False


class AssignmentOut(BaseModel):
    aircraft_id: str | None = None
    registration: str
    aircraft_icao: str | None = None
    aircraft_name: str | None = None
    livery_name: str | None = None
    # Two legs or more, until the takeoff guard closes its monitor (ISO 8601 UTC)
    takeoff_deadline_at: str | None = None
    legs: list[AssignmentLegOut] = Field(default_factory=list)


class MyAssignmentResponse(BaseModel):
    linked: bool
    # One per airframe the pilot holds crew on.
    assignments: list[AssignmentOut] = Field(default_factory=list)


def _in_flying_order(legs: list[OrganizationScheduleData]) -> list[OrganizationScheduleData]:
    """Schedules have no times: swap two only when the chain is unambiguous."""
    if len(legs) > 2:
        return sorted(legs, key=lambda leg: leg.sequence or 0)
    if len(legs) == 2:
        first, second = legs
        if (
            second.destination_icao == first.origin_icao
            and first.destination_icao != second.origin_icao
        ):
            return [second, first]
    return legs


def _city(municipality: str | None) -> str | None:
    """The city alone: the airport list adds districts, as in `Paris (Roissy-en-France)`."""
    return (municipality or "").split("(")[0].strip() or None


@lru_cache(maxsize=1)
def _airports() -> dict[str, tuple[str | None, str | None]]:
    """ICAO code to (city, ISO country)."""
    if not AIRPORTS_CSV.exists():
        return {}
    airports: dict[str, tuple[str | None, str | None]] = {}
    with AIRPORTS_CSV.open("r", encoding="utf-8") as handle:
        for row in csv.DictReader(handle):
            place = (_city(row.get("municipality")), row.get("iso_country") or None)
            for key in (row.get("icao_code"), row.get("ident")):
                if key:
                    airports.setdefault(key.strip().upper(), place)
    return airports


async def _aircraft_type(db: AsyncSession, oryxgate: OryxGateClient, registration: str):
    """The Crew Center aircraft row matching the airframe's live livery."""
    try:
        fleet = await oryxgate.get_live_fleet()
    except OryxGateError:
        return None
    livery_id = next(
        (
            ac.livery_content_id
            for ac in fleet.aircraft
            if (ac.registration or "").strip().upper() == registration
        ),
        None,
    )
    if not livery_id:
        return None
    result = await db.execute(
        select(Aircraft).where(func.lower(Aircraft.ifliveryid) == livery_id.lower())
    )
    return next(iter(result.scalars().all()), None)


async def _route_duration(db: AsyncSession, leg: OrganizationScheduleData) -> int | None:
    result = await db.execute(
        select(Route).where(Route.dep == leg.origin_icao, Route.arr == leg.destination_icao)
    )
    routes = list(result.scalars().all())
    callsign = (leg.callsign or "").strip().upper()
    match = next(
        (
            route
            for route in routes
            if callsign in [n.strip().upper() for n in (route.fltnum or "").split(",")]
        ),
        routes[0] if routes else None,
    )
    return match.duration if match else None


async def _takeoff_deadline(
    db: AsyncSession, legs: list[OrganizationScheduleData]
) -> str | None:
    """The deadline the takeoff guard enforces on a multi-leg assignment."""
    if len(legs) < 2:
        return None
    result = await db.execute(
        select(GroundTakeoffMonitorState).where(
            GroundTakeoffMonitorState.schedule_id.in_([leg.id for leg in legs if leg.id]),
            GroundTakeoffMonitorState.unassigned.is_(False),
        )
    )
    deadlines = [
        monitor.assigned_since + timedelta(hours=int(monitor.takeoff_limit_hours))
        for monitor in result.scalars().all()
    ]
    # Stored as naive UTC.
    return f"{min(deadlines).isoformat()}Z" if deadlines else None


async def _active_takeoff(oryxgate: OryxGateClient, if_user_id: str):
    """The pilot's flight in the air, per OryxGate's logbook."""
    try:
        data = await oryxgate.get_pilot_flights(if_user_id, limit=5)
    except OryxGateError:
        return None
    return next((f for f in data.flights if f.is_active and f.takeoff_at), None)


async def _stopped_flights(oryxgate: OryxGateClient) -> dict[str, str | None]:
    """The schedule each stopped airframe was flying, by registration."""
    try:
        data = await oryxgate.get_stopped_fleet()
    except OryxGateError:
        return {}
    return {
        _plain(item.registration): item.active_schedule.id if item.active_schedule else None
        for item in data.stopped_aircraft
    }


def _plain(registration: str | None) -> str:
    return (registration or "").upper().replace("-", "").strip()


def _takeoff_of(flight, leg: OrganizationScheduleData) -> str | None:
    if flight is None:
        return None
    same_route = (flight.origin_icao, flight.destination_icao) == (
        leg.origin_icao,
        leg.destination_icao,
    )
    other_airframe = bool(flight.aircraft_id and leg.aircraft_id) and (
        flight.aircraft_id.lower() != leg.aircraft_id.lower()
    )
    return flight.takeoff_at if same_route and not other_airframe else None


async def _leg_out(
    db: AsyncSession, leg: OrganizationScheduleData, flight=None, stopped: bool = False
) -> AssignmentLegOut:
    airports = _airports()
    origin = airports.get((leg.origin_icao or "").upper(), (None, None))
    destination = airports.get((leg.destination_icao or "").upper(), (None, None))
    return AssignmentLegOut(
        schedule_id=leg.id,
        callsign=leg.callsign,
        origin_icao=leg.origin_icao,
        destination_icao=leg.destination_icao,
        origin_city=origin[0],
        origin_country=origin[1],
        destination_city=destination[0],
        destination_country=destination[1],
        duration_seconds=await _route_duration(db, leg),
        scheduled_departure_utc=getattr(leg, "scheduled_departure_utc", None),
        takeoff_at=_takeoff_of(flight, leg),
        stopped=stopped,
    )


async def get_my_assignment(
    db: AsyncSession,
    oryxgate: OryxGateClient,
    pilot: Pilot,
) -> MyAssignmentResponse:
    if_user_id = (pilot.ifuserid or "").strip().lower()
    if not if_user_id:
        return MyAssignmentResponse(linked=False)

    data = await oryxgate.get_fleet_schedules()
    mine = [
        schedule
        for schedule in data.schedules
        if schedule.registration
        and any((member.user_id or "").lower() == if_user_id for member in schedule.crew)
    ]
    if not mine:
        return MyAssignmentResponse(linked=True)

    by_registration: dict[str, list[OrganizationScheduleData]] = {}
    for schedule in mine:
        by_registration.setdefault(schedule.registration.strip().upper(), []).append(schedule)

    # The pilot's own id as stored: OryxGate matches it exactly.
    flight = await _active_takeoff(oryxgate, (pilot.ifuserid or "").strip())

    stopped = await _stopped_flights(oryxgate)

    assignments = []
    for registration, schedules in by_registration.items():
        legs = _in_flying_order(schedules)
        aircraft = await _aircraft_type(db, oryxgate, registration)
        left = None
        if _plain(registration) in stopped:
            named = stopped[_plain(registration)]
            left = next((leg for leg in legs if leg.id == named), legs[0])
        assignments.append(
            AssignmentOut(
                aircraft_id=legs[0].aircraft_id,
                registration=registration,
                aircraft_icao=aircraft.icao if aircraft else None,
                aircraft_name=aircraft.name if aircraft else None,
                livery_name=aircraft.liveryname if aircraft else None,
                takeoff_deadline_at=await _takeoff_deadline(db, legs),
                legs=[await _leg_out(db, leg, flight, leg is left) for leg in legs],
            )
        )
    # The most urgent takeoff first; the rest keep OryxGate's order.
    assignments.sort(key=lambda a: a.takeoff_deadline_at or "~")

    return MyAssignmentResponse(linked=True, assignments=assignments)
