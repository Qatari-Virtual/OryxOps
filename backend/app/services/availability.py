"""Aircraft a pilot can take, read from OryxGate."""

from __future__ import annotations

from typing import Iterable

from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.live_models import Aircraft
from app.schemas.telemetry import ActiveScheduleData, OrganizationScheduleData, OryxGateMeta
from app.services.my_assignment import _airports, _route_duration
from app.services.oryxgate import OryxGateClient
from app.services.round_trips import TAKEOVER_AFTER_SECONDS, round_trips

# Kept in step with Oryxie's cogs/airline_hubs.py
_RETIRED_REGISTRATIONS = frozenset({"A7BFC"})

_CARGO_ICAOS = frozenset({"B77F", "B74F", "B748F", "A33F", "A332F", "B76F", "B75F", "MD11F"})
_NARROWBODY_ICAOS = frozenset(
    {
        "A318",
        "A319",
        "A320",
        "A321",
        "A20N",
        "A21N",
        "BCS1",
        "BCS3",
        "B737",
        "B738",
        "B739",
        "B38M",
        "B39M",
        "B752",
        "B753",
        "E170",
        "E175",
        "E190",
        "E195",
        "CL35",
    }
)
_WIDEBODY_ICAOS = frozenset(
    {
        "A332",
        "A333",
        "A338",
        "A339",
        "A342",
        "A343",
        "A345",
        "A346",
        "A359",
        "A35K",
        "A388",
        "B762",
        "B763",
        "B764",
        "B772",
        "B77L",
        "B77W",
        "B773",
        "B778",
        "B779",
        "B788",
        "B789",
        "B78X",
        "B744",
        "B748",
        "MD11",
    }
)


class NextScheduleOut(BaseModel):
    """One leg. OryxGate schedules carry no departure time."""

    schedule_id: str | None = None
    flight_number: str | None = None
    departure: str
    arrival: str
    departure_city: str | None = None
    departure_country: str | None = None
    arrival_city: str | None = None
    arrival_country: str | None = None
    duration_seconds: int | None = None


class TripOut(BaseModel):
    # Crewed routes flown before this one
    flights_ahead: int = 0
    legs: list[NextScheduleOut]


class AvailableAircraftOut(BaseModel):
    aircraft_id: str | None = None
    registration: str
    aircraft_icao: str | None = None
    aircraft_name: str | None = None
    livery_name: str | None = None
    category: str
    is_stopped: bool = False
    stopped_at_tod: bool = False
    stopped_for: str | None = None
    last_pilot: str | None = None
    # Each can be claimed as a whole. A stopped aircraft has its current flight only.
    trips: list[TripOut] = Field(default_factory=list)


class AvailableFleetResponse(BaseModel):
    count: int
    aircraft: list[AvailableAircraftOut] = Field(default_factory=list)
    meta: OryxGateMeta | None = None


def classify_aircraft_category(
    icao: str | None,
    name: str | None = None,
    liveryname: str | None = None,
) -> str:
    """Classify an aircraft into Widebody, Narrowbody, Cargo, or Other."""
    norm_icao = (icao or "").strip().upper()
    combined_text = f"{name or ''} {liveryname or ''}".lower()

    if (
        norm_icao in _CARGO_ICAOS
        or "cargo" in combined_text
        or "freighter" in combined_text
        or (norm_icao.endswith("F") and len(norm_icao) >= 4)
    ):
        return "Cargo"

    if norm_icao in _NARROWBODY_ICAOS or any(
        token in combined_text for token in ("a318", "a319", "a320", "a321", "a220", "737", "757")
    ):
        return "Narrowbody"

    if norm_icao in _WIDEBODY_ICAOS or any(
        token in combined_text for token in ("a330", "a340", "a350", "a380", "767", "777", "787", "747")
    ):
        return "Widebody"

    return "Other"


def _place(icao: str | None) -> tuple[str | None, str | None]:
    """City and ISO country of an airport."""
    return _airports().get((icao or "").upper(), (None, None))


async def _route_out(
    db: AsyncSession, leg: OrganizationScheduleData | ActiveScheduleData | None
) -> NextScheduleOut | None:
    if leg is None or not leg.origin_icao or not leg.destination_icao:
        return None
    origin_city, origin_country = _place(leg.origin_icao)
    city, country = _place(leg.destination_icao)
    return NextScheduleOut(
        schedule_id=leg.id,
        flight_number=leg.callsign,
        departure=leg.origin_icao,
        arrival=leg.destination_icao,
        departure_city=origin_city,
        departure_country=origin_country,
        arrival_city=city,
        arrival_country=country,
        duration_seconds=await _route_duration(db, leg),
    )


async def _types_by_livery(db: AsyncSession, livery_ids: set[str]) -> dict[str, Aircraft]:
    """Crew Center aircraft rows keyed by lower-case Infinite Flight livery id."""
    if not livery_ids:
        return {}
    result = await db.execute(
        select(Aircraft).where(func.lower(Aircraft.ifliveryid).in_(livery_ids))
    )
    return {row.ifliveryid.lower(): row for row in result.scalars().all()}


def _matches_search(item: AvailableAircraftOut, needle: str) -> bool:
    haystack: Iterable[str | None] = (
        item.registration,
        item.aircraft_icao,
        item.aircraft_name,
        *(
            value
            for trip in item.trips
            for leg in trip.legs
            for value in (leg.departure, leg.arrival, leg.flight_number)
        ),
    )
    return any(needle in val.strip().upper() for val in haystack if val)


async def get_available_fleet(
    db: AsyncSession,
    oryxgate: OryxGateClient,
    *,
    category: str | None = None,
    search: str | None = None,
    hub: str | None = None,
) -> AvailableFleetResponse:
    """Flights stopped long enough to take over, then aircraft on the ground with round trips nobody has taken.

    The same rules as Oryxie's "See Available Flights".
    """
    live = await oryxgate.get_live_fleet()
    stopped = {
        (s.registration or "").strip().upper(): s
        for s in (await oryxgate.get_stopped_fleet()).stopped_aircraft
    }
    schedules: dict[str, list[OrganizationScheduleData]] = {}
    crews: dict[str, set[str]] = {}
    for leg in (await oryxgate.get_fleet_schedules()).schedules:
        crews[leg.id or ""] = {m.user_id for m in leg.crew if m.user_id}
        schedules.setdefault((leg.registration or "").strip().upper(), []).append(leg)
    types = await _types_by_livery(
        db, {ac.livery_content_id.lower() for ac in live.aircraft if ac.livery_content_id}
    )

    available: list[AvailableAircraftOut] = []
    for ac in live.aircraft:
        reg = (ac.registration or "").strip().upper()
        if not reg or reg.replace("-", "") in _RETIRED_REGISTRATIONS:
            continue

        held = stopped.get(reg)
        is_stopped = held is not None or bool(ac.is_stopped)
        queue: list[tuple[int, list]] = []
        if is_stopped:
            if not held or (held.stopped_duration_seconds or 0) < TAKEOVER_AFTER_SECONDS:
                continue
            current = held.active_schedule or ac.active_schedule
            crew = crews.get(current.id or "", set()) if current else set()
            last = held.last_pilot
            # A crew without the last pilot means someone already took it over.
            if current is None or (crew and last and last.user_id and last.user_id not in crew):
                continue
            queue = [(0, [current])]
        elif not ac.is_on_ground:
            continue

        row = types.get((ac.livery_content_id or "").lower())
        icao = row.icao if row else None
        name = row.name if row else None
        livery = row.liveryname if row else None
        pilot = (held.last_pilot if held else None) or ac.pilot
        category_name = classify_aircraft_category(icao, name, livery)
        if not is_stopped:
            queue = round_trips(reg, schedules.get(reg, []))
            if not queue:
                continue

        trips = []
        for ahead, legs in queue:
            out = [await _route_out(db, leg) for leg in legs]
            if all(out):
                trips.append(TripOut(flights_ahead=ahead, legs=out))
        if not trips:
            continue

        available.append(
            AvailableAircraftOut(
                aircraft_id=ac.aircraft_id,
                registration=reg,
                aircraft_icao=icao,
                aircraft_name=name,
                livery_name=livery,
                category=category_name,
                is_stopped=is_stopped,
                stopped_at_tod=bool(held and held.stopped_at_tod),
                stopped_for=held.stopped_display_time if held else None,
                last_pilot=pilot.username if is_stopped and pilot else None,
                trips=trips,
            )
        )

    if category and category.strip():
        wanted = category.strip().lower()
        available = [a for a in available if a.category.lower() == wanted]
    if search and search.strip():
        needle = search.strip().upper()
        available = [a for a in available if _matches_search(a, needle)]
    if hub and hub.strip():
        airport = hub.strip().upper()
        available = [
            a for a in available if any(trip.legs[0].departure == airport for trip in a.trips)
        ]
    available.sort(
        key=lambda a: (
            not a.is_stopped,
            a.trips[0].flights_ahead if a.trips else 0,
            a.registration,
        )
    )

    return AvailableFleetResponse(count=len(available), aircraft=available, meta=live.meta)
