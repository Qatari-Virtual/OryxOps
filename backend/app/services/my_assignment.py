"""A pilot's current airframe and legs, read from the live Infinite Flight crew assignment."""

from __future__ import annotations

import csv
from functools import lru_cache
from pathlib import Path

from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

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


class AssignmentOut(BaseModel):
    aircraft_id: str | None = None
    registration: str
    aircraft_icao: str | None = None
    aircraft_name: str | None = None
    livery_name: str | None = None
    legs: list[AssignmentLegOut] = Field(default_factory=list)


class MyAssignmentResponse(BaseModel):
    linked: bool
    assignment: AssignmentOut | None = None


def _in_flying_order(legs: list[OrganizationScheduleData]) -> list[OrganizationScheduleData]:
    """Schedules have no times: swap only when the chain is unambiguous."""
    if len(legs) == 2:
        first, second = legs
        if (
            second.destination_icao == first.origin_icao
            and first.destination_icao != second.origin_icao
        ):
            return [second, first]
    return legs


@lru_cache(maxsize=1)
def _airports() -> dict[str, tuple[str | None, str | None]]:
    """ICAO code to (city, ISO country)."""
    if not AIRPORTS_CSV.exists():
        return {}
    airports: dict[str, tuple[str | None, str | None]] = {}
    with AIRPORTS_CSV.open("r", encoding="utf-8") as handle:
        for row in csv.DictReader(handle):
            place = (row.get("municipality") or None, row.get("iso_country") or None)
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


async def _leg_out(db: AsyncSession, leg: OrganizationScheduleData) -> AssignmentLegOut:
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

    registration = mine[0].registration.strip().upper()
    legs = _in_flying_order(
        [s for s in mine if s.registration.strip().upper() == registration][:2]
    )

    aircraft = await _aircraft_type(db, oryxgate, registration)

    return MyAssignmentResponse(
        linked=True,
        assignment=AssignmentOut(
            aircraft_id=legs[0].aircraft_id,
            registration=registration,
            aircraft_icao=aircraft.icao if aircraft else None,
            aircraft_name=aircraft.name if aircraft else None,
            livery_name=aircraft.liveryname if aircraft else None,
            legs=[await _leg_out(db, leg) for leg in legs],
        ),
    )
