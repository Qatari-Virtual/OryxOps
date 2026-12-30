"""Staff Schedule Planner: an aircraft's queue, the routes it may fly, and publishing.

Specification: docs/staff-operations-spec.md section 5.
"""

from __future__ import annotations

import asyncio
import logging
import re
import time
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone

from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.live_models import Aircraft, Pirep, Route, RouteAircraft
from app.schemas.telemetry import LiveAircraft, OrganizationScheduleData
from app.services.availability import _place, _types_by_livery, classify_aircraft_category
from app.services.live_fleet import _nearest_airport, _normalize, _pilots_by_if_id
from app.services.oryxgate import OryxGateClient, OryxGateTimeoutError
from app.services.round_trips import hubs_for, open_queue
from app.services.staff_ops import _callsigns, _parse_utc

logger = logging.getLogger(__name__)

MAX_LEGS = 12
PASSENGER_FLIGHT_TYPE = 1
_IN_PROGRESS = frozenset({"taxiingtorunway", "inflight", "diverted", "taxiingtoparking"})


class PlannerError(Exception):
    """A request the planner refuses, with the HTTP status that says why."""

    def __init__(self, status_code: int, message: str) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.message = message


class PlannerAircraft(BaseModel):
    registration: str
    aircraft_name: str | None = None
    aircraft_icao: str | None = None
    state: str
    airport: str | None = None
    hubs: list[str]


class PlannerLeg(BaseModel):
    schedule_id: str
    flight_number: str | None = None
    departure: str
    arrival: str
    departure_city: str | None = None
    departure_country: str | None = None
    arrival_city: str | None = None
    arrival_country: str | None = None
    scheduled_departure: str | None = None
    scheduled_arrival: str | None = None
    crew: list[str] = Field(default_factory=list)
    open: bool


class PlannerRoute(BaseModel):
    id: int
    flight_numbers: list[str]
    departure: str
    arrival: str
    departure_city: str | None = None
    departure_country: str | None = None
    arrival_city: str | None = None
    arrival_country: str | None = None
    duration: int
    codeshare: bool = False
    featured: bool = False
    times_flown: int = 0
    last_flown: date | None = None


class PlannerResponse(BaseModel):
    aircraft: PlannerAircraft
    queue: list[PlannerLeg]
    routes: list[PlannerRoute]


class PublishLeg(BaseModel):
    route_id: int
    callsign: str = Field(min_length=1, max_length=32)
    departure_utc: datetime | None = None


class PublishRequest(BaseModel):
    known_schedule_ids: list[str] = Field(default_factory=list)
    legs: list[PublishLeg] = Field(min_length=1, max_length=MAX_LEGS)


class PublishedLeg(BaseModel):
    # Position in the request.
    index: int
    status: str
    schedule_id: str | None = None
    detail: str | None = None


class PublishResponse(BaseModel):
    legs: list[PublishedLeg]
    warnings: list[str] = Field(default_factory=list)


class TimesRequest(BaseModel):
    departure_utc: datetime | None = None
    arrival_utc: datetime | None = None


def _utc(value: datetime) -> datetime:
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


def _iso(value: datetime) -> str:
    return _utc(value).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _flight_numbers(fltnum: str | None) -> list[str]:
    return [part.upper() for part in re.split(r"[,;/\s]+", fltnum or "") if part]


def _status(leg: OrganizationScheduleData) -> str:
    return re.sub(r"[^a-z]", "", (leg.status or "").lower())


def _is_open(leg: OrganizationScheduleData) -> bool:
    return not leg.crew and _status(leg) not in _IN_PROGRESS


async def _airframe(oryxgate: OryxGateClient, registration: str) -> LiveAircraft:
    wanted = _normalize(registration)
    for aircraft in (await oryxgate.get_live_fleet()).aircraft:
        if _normalize(aircraft.registration) == wanted:
            return aircraft
    raise PlannerError(404, "Aircraft not found.")


async def _type_of(db: AsyncSession, aircraft: LiveAircraft) -> Aircraft:
    livery = (aircraft.livery_content_id or "").lower()
    row = (await _types_by_livery(db, {livery} if livery else set())).get(livery)
    if row is None:
        raise PlannerError(409, "This aircraft has no Crew Center type, so it has no routes.")
    if classify_aircraft_category(row.icao, row.name, row.liveryname) == "Cargo":
        raise PlannerError(409, "Cargo aircraft are scheduled in the cargo flow.")
    return row


async def _allowed_routes(db: AsyncSession, type_id: int) -> dict[int, Route]:
    result = await db.execute(
        select(Route)
        .join(RouteAircraft, RouteAircraft.routeid == Route.id)
        .where(RouteAircraft.aircraftid == type_id)
    )
    return {route.id: route for route in result.scalars().all()}


async def _flown(db: AsyncSession) -> dict[tuple[str, str], tuple[int, date | None]]:
    result = await db.execute(
        select(Pirep.departure, Pirep.arrival, func.count(Pirep.id), func.max(Pirep.date))
        .where(Pirep.status == 1)
        .group_by(Pirep.departure, Pirep.arrival)
    )
    return {
        ((dep or "").upper(), (arr or "").upper()): (count, last)
        for dep, arr, count, last in result.all()
    }


async def _queue(oryxgate: OryxGateClient, registration: str) -> list[OrganizationScheduleData]:
    return open_queue((await oryxgate.get_aircraft_schedules(registration)).schedules)


def _places(departure: str, arrival: str) -> dict[str, str | None]:
    departure_city, departure_country = _place(departure)
    arrival_city, arrival_country = _place(arrival)
    return {
        "departure_city": departure_city,
        "departure_country": departure_country,
        "arrival_city": arrival_city,
        "arrival_country": arrival_country,
    }


async def get_planner(db: AsyncSession, oryxgate: OryxGateClient, registration: str) -> PlannerResponse:
    aircraft = await _airframe(oryxgate, registration)
    row = await _type_of(db, aircraft)
    reg = aircraft.registration.strip().upper()
    queue = await _queue(oryxgate, reg)
    pilots = await _pilots_by_if_id(
        db, {m.user_id.lower() for leg in queue for m in leg.crew if m.user_id}
    )
    flown = await _flown(db)

    state = "stopped" if aircraft.is_stopped else ("ground" if aircraft.is_on_ground else "flying")
    airport = None
    if state == "ground":
        telemetry = aircraft.telemetry
        nearest = _nearest_airport(
            telemetry.latitude if telemetry else None,
            telemetry.longitude if telemetry else None,
        )
        airport = nearest.code if nearest else aircraft.next_departure_icao

    legs = []
    for leg in queue:
        if not leg.id:
            continue
        departure, arrival = _parse_utc(leg.scheduled_departure_utc), _parse_utc(leg.scheduled_arrival_utc)
        legs.append(
            PlannerLeg(
                schedule_id=leg.id,
                flight_number=leg.callsign,
                departure=leg.origin_icao or "",
                arrival=leg.destination_icao or "",
                scheduled_departure=_iso(departure) if departure else None,
                scheduled_arrival=_iso(arrival) if arrival else None,
                crew=_callsigns(leg, pilots),
                open=_is_open(leg),
                **_places(leg.origin_icao or "", leg.destination_icao or ""),
            )
        )

    routes = []
    for route in (await _allowed_routes(db, row.id)).values():
        dep, arr = (route.dep or "").upper(), (route.arr or "").upper()
        count, last = flown.get((dep, arr), (0, None))
        routes.append(
            PlannerRoute(
                id=route.id,
                flight_numbers=_flight_numbers(route.fltnum),
                departure=dep,
                arrival=arr,
                duration=route.duration or 0,
                codeshare=bool(route.codeshare),
                featured=bool(route.featured),
                times_flown=count,
                last_flown=last,
                **_places(dep, arr),
            )
        )
    routes.sort(key=lambda r: (not r.featured, r.departure, r.arrival))

    return PlannerResponse(
        aircraft=PlannerAircraft(
            registration=reg,
            aircraft_name=row.name,
            aircraft_icao=row.icao,
            state=state,
            airport=airport,
            hubs=list(hubs_for(reg)),
        ),
        queue=legs,
        routes=routes,
    )


async def route_aircraft(
    db: AsyncSession, oryxgate: OryxGateClient, departure: str, arrival: str
) -> list[str]:
    result = await db.execute(
        select(RouteAircraft.aircraftid)
        .join(Route, Route.id == RouteAircraft.routeid)
        .where(Route.dep == departure.upper(), Route.arr == arrival.upper())
    )
    allowed = set(result.scalars().all())
    fleet = (await oryxgate.get_live_fleet()).aircraft
    types = await _types_by_livery(
        db, {ac.livery_content_id.lower() for ac in fleet if ac.livery_content_id}
    )
    registrations = []
    for aircraft in fleet:
        row = types.get((aircraft.livery_content_id or "").lower())
        if row is None or row.id not in allowed or not aircraft.registration:
            continue
        if classify_aircraft_category(row.icao, row.name, row.liveryname) != "Cargo":
            registrations.append(aircraft.registration.strip().upper())
    return sorted(registrations)


def _warnings(registration: str, start: str | None, legs: list[tuple[str, str]]) -> list[str]:
    """Spec 5.1: warned, never blocked."""
    warnings = []
    at = start
    for departure, arrival in legs:
        if at and departure != at:
            warnings.append(f"{departure}-{arrival} does not start at {at}.")
        at = arrival
    if legs[-1][1] not in hubs_for(registration):
        warnings.append("The chain does not end at a hub, so pilots may not be offered it.")
    return warnings


def _same_leg(queued: OrganizationScheduleData, wanted: dict) -> bool:
    return (
        (queued.callsign or "").upper() == wanted["callsign"]
        and (queued.origin_icao or "").upper() == wanted["origin_icao"]
        and (queued.destination_icao or "").upper() == wanted["destination_icao"]
        and _parse_utc(queued.scheduled_departure_utc)
        == _parse_utc(wanted.get("scheduled_departure_utc"))
    )


# The gateway may still be creating legs after OryxOps gave up waiting.
RETRY_AFTER_TIMEOUT_SECONDS = 90.0
# One publish per aircraft at a time; OryxGate locks only its own create step.
_publish_locks: defaultdict[str, asyncio.Lock] = defaultdict(asyncio.Lock)
_unsettled: dict[str, float] = {}


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _require_future(departure: datetime, label: str) -> None:
    if _utc(departure) < _now() - timedelta(minutes=5):
        raise PlannerError(422, f"{label}the departure is in the past.")


async def publish(
    db: AsyncSession,
    oryxgate: OryxGateClient,
    registration: str,
    request: PublishRequest,
    by: str,
) -> PublishResponse:
    aircraft = await _airframe(oryxgate, registration)
    row = await _type_of(db, aircraft)
    reg = aircraft.registration.strip().upper()
    routes = await _allowed_routes(db, row.id)

    wanted: list[tuple[int, dict]] = []
    for index, leg in enumerate(request.legs):
        route = routes.get(leg.route_id)
        if route is None:
            raise PlannerError(422, f"Leg {index + 1}: this aircraft type may not fly that route.")
        body = {
            "callsign": leg.callsign.strip().upper(),
            "origin_icao": (route.dep or "").upper(),
            "destination_icao": (route.arr or "").upper(),
            "flight_type": PASSENGER_FLIGHT_TYPE,
            "is_timeless": leg.departure_utc is None,
        }
        if leg.departure_utc is not None:
            if not route.duration:
                raise PlannerError(422, f"Leg {index + 1}: the route has no duration to time it with.")
            _require_future(leg.departure_utc, f"Leg {index + 1}: ")
            departure = _utc(leg.departure_utc)
            body["scheduled_departure_utc"] = _iso(departure)
            body["scheduled_arrival_utc"] = _iso(departure + timedelta(seconds=route.duration))
        wanted.append((index, body))

    # Timed legs go in time order; timeless legs keep their places.
    timed = iter(
        sorted(
            (item for item in wanted if not item[1]["is_timeless"]),
            key=lambda item: item[1]["scheduled_departure_utc"],
        )
    )
    ordered = [item if item[1]["is_timeless"] else next(timed) for item in wanted]

    async with _publish_locks[reg]:
        if time.monotonic() - _unsettled.get(reg, float("-inf")) < RETRY_AFTER_TIMEOUT_SECONDS:
            raise PlannerError(
                409, "The last publish may still be running. Check the queue in a minute or two."
            )
        queue = await _queue(oryxgate, reg)
        known = set(request.known_schedule_ids)
        new_in_queue = [leg for leg in queue if leg.id not in known]
        results: dict[int, PublishedLeg] = {}
        to_create: list[tuple[int, dict]] = []
        for index, body in ordered:
            match = next((leg for leg in new_in_queue if _same_leg(leg, body)), None)
            if match is None:
                to_create.append((index, body))
            else:
                new_in_queue.remove(match)
                results[index] = PublishedLeg(index=index, status="already_there", schedule_id=match.id)

        if to_create:
            try:
                reported = await oryxgate.create_aircraft_schedules(
                    reg, legs=[body for _, body in to_create]
                )
            except OryxGateTimeoutError:
                _unsettled[reg] = time.monotonic()
                raise
            by_position = {item.get("index"): item for item in reported}
            for position, (index, body) in enumerate(to_create):
                item = by_position.get(position)
                if item is None:
                    results[index] = PublishedLeg(
                        index=index, status="failed", detail="Not attempted: an earlier leg failed."
                    )
                    continue
                created = item.get("status") == "created"
                results[index] = PublishedLeg(
                    index=index,
                    status="created" if created else "failed",
                    schedule_id=item.get("schedule_id"),
                    detail=None if created else item.get("detail"),
                )
                if created:
                    logger.info(
                        "planner: %s added %s %s-%s to %s (schedule %s)",
                        by, body["callsign"], body["origin_icao"], body["destination_icao"],
                        reg, item.get("schedule_id"),
                    )

    # Where the chain starts: the queue without the legs this request had already added.
    mine = {leg.schedule_id for leg in results.values() if leg.status == "already_there"}
    before = [leg for leg in queue if leg.id not in mine]
    start = before[-1].destination_icao if before else None
    return PublishResponse(
        legs=[results[index] for index in sorted(results)],
        warnings=_warnings(reg, start, [(b["origin_icao"], b["destination_icao"]) for _, b in ordered]),
    )


async def _open_leg(
    oryxgate: OryxGateClient, registration: str, schedule_id: str
) -> tuple[list[OrganizationScheduleData], int]:
    queue = await _queue(oryxgate, registration)
    for position, leg in enumerate(queue):
        if leg.id == schedule_id:
            if not _is_open(leg):
                raise PlannerError(409, "Claimed and flying legs cannot be changed.")
            return queue, position
    raise PlannerError(404, "That leg is not in this aircraft's queue.")


async def _require_plannable(db: AsyncSession, oryxgate: OryxGateClient, registration: str) -> None:
    await _type_of(db, await _airframe(oryxgate, registration))


async def change_times(
    db: AsyncSession, oryxgate: OryxGateClient, registration: str, schedule_id: str, request: TimesRequest, by: str
) -> None:
    departure, arrival = request.departure_utc, request.arrival_utc
    if (departure is None) != (arrival is None):
        raise PlannerError(422, "Give both times, or neither for a timeless leg.")
    if departure is not None and _utc(arrival) <= _utc(departure):
        raise PlannerError(422, "Arrival must be after departure.")
    if departure is not None:
        _require_future(departure, "")
    await _require_plannable(db, oryxgate, registration)
    queue, position = await _open_leg(oryxgate, registration, schedule_id)
    leg = queue[position]
    body = {
        "callsign": leg.callsign,
        "origin_icao": leg.origin_icao,
        "destination_icao": leg.destination_icao,
        "is_timeless": departure is None,
    }
    if departure is not None:
        body["scheduled_departure_utc"] = _iso(departure)
        body["scheduled_arrival_utc"] = _iso(arrival)
    await oryxgate.update_schedule(schedule_id, body)
    logger.info("planner: %s changed the times of schedule %s on %s", by, schedule_id, registration)


async def move_up(
    db: AsyncSession, oryxgate: OryxGateClient, registration: str, schedule_id: str, by: str
) -> None:
    await _require_plannable(db, oryxgate, registration)
    queue, position = await _open_leg(oryxgate, registration, schedule_id)
    # The gateway moves legs directly below the claimed block at the top.
    block = 0
    while block < len(queue) and queue[block].crew:
        block += 1
    if position <= block:
        raise PlannerError(409, "That leg is already first, or a claimed leg is in the way.")
    ahead = queue[block:position]
    if not all(_is_open(leg) and leg.id for leg in ahead):
        raise PlannerError(409, "A claimed leg is in the way.")
    order = [leg.id for leg in ahead]
    order.insert(len(order) - 1, schedule_id)
    await oryxgate.reorder_aircraft_schedules(registration, schedule_ids=order)
    logger.info("planner: %s moved schedule %s up on %s", by, schedule_id, registration)


async def remove_leg(
    db: AsyncSession, oryxgate: OryxGateClient, registration: str, schedule_id: str, by: str
) -> None:
    await _require_plannable(db, oryxgate, registration)
    await _open_leg(oryxgate, registration, schedule_id)
    await oryxgate.delete_schedule(schedule_id)
    logger.info("planner: %s deleted schedule %s from %s", by, schedule_id, registration)
