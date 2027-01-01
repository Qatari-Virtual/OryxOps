"""Every airframe and what can be claimed on it.

Live state from OryxGate, takeoff windows from Oryxie's monitor. The claimable
trips follow Oryxie's "See Available Flights".
"""

from __future__ import annotations

import asyncio
import csv
import logging
import math
from datetime import datetime, timedelta, timezone
from functools import lru_cache

from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import is_staff
from app.models.guard_alert import GroundTakeoffMonitorState
from app.models.live_models import Pilot, Route
from app.schemas.telemetry import (
    ActiveScheduleData,
    FlightPlanItemData,
    FlightRoutePointData,
    LiveAircraft,
    OrganizationScheduleData,
)
from app.services.availability import (
    _RETIRED_REGISTRATIONS,
    NextScheduleOut,
    TripOut,
    _place,
    _types_by_livery,
    classify_aircraft_category,
)
from app.services.my_assignment import AIRPORTS_CSV
from app.services.oryxgate import OryxGateClient, OryxGateError, calculate_great_circle_progress
from app.services.pilot_utils import ifc_avatar_url
from app.services.round_trips import TAKEOVER_AFTER_SECONDS, hubs_for, open_queue, round_trips

# A parked aircraft further than this from any airport has no known airport.
_AIRPORT_RADIUS_KM = 10.0
# Staff keep this many flights scheduled ahead of every aircraft.
_SCHEDULES_AHEAD = 6
# Flights whose path is read from OryxGate at once.
_PATHS_AT_ONCE = 5
# The flown trail on the map, and what ends it: taxiing before takeoff, or a hole in the track.
_TAXI_KNOTS = 40.0
_TRAIL_GAP_NM = 100.0
# Above this a hole in the track is still the same flight.
_CRUISE_FEET = 10000.0

logger = logging.getLogger(__name__)

# [longitude, latitude], the order maps draw in.
Point = tuple[float, float]


class AirportOut(BaseModel):
    code: str
    city: str | None = None
    country: str | None = None


class FlightPilotOut(BaseModel):
    callsign: str | None = None
    name: str | None = None
    avatar_url: str | None = None
    is_you: bool = False


class FlightOut(NextScheduleOut):
    # The flight in the air now
    current: bool = False
    # How far along it is by position, while flying
    progress_percent: float | None = None
    departure_position: Point | None = None
    arrival_position: Point | None = None
    pilots: list[FlightPilotOut] = Field(default_factory=list)


class FleetAircraftOut(BaseModel):
    registration: str
    aircraft_icao: str | None = None
    aircraft_name: str | None = None
    livery_name: str | None = None
    manufacturer: str | None = None
    category: str
    state: str  # ground | flying | stopped
    position: str  # hub | away | inbound | outbound | enroute | unknown
    latitude: float | None = None
    longitude: float | None = None
    altitude: float | None = None
    ground_speed: float | None = None
    heading: float | None = None
    # Parked aircraft only
    is_hangared: bool = False
    airport: AirportOut | None = None
    ground_since: str | None = None
    stopped_since: str | None = None
    # A crewed aircraft that has not taken off (ISO 8601 UTC)
    claimed_since: str | None = None
    takeoff_deadline_at: str | None = None
    stopped_at_tod: bool = False
    stopped_for: str | None = None
    last_pilot: str | None = None
    last_pilot_avatar_url: str | None = None
    # Each can be claimed as a whole. A stopped aircraft has its current flight only.
    trips: list[TripOut] = Field(default_factory=list)
    # For staff only: how many more flights to create
    schedules_needed: int | None = None
    flights: list[FlightOut] = Field(default_factory=list)


class LiveFleetResponse(BaseModel):
    count: int
    aircraft: list[FleetAircraftOut] = Field(default_factory=list)


class FlightPathOut(BaseModel):
    registration: str
    # The filed plan, from the departure on
    plan: list[Point] = Field(default_factory=list)
    # Flown since takeoff, ending at the aircraft
    flown: list[Point] = Field(default_factory=list)


class FleetPathsResponse(BaseModel):
    paths: list[FlightPathOut] = Field(default_factory=list)


def _normalize(registration: str | None) -> str:
    return (registration or "").upper().replace("-", "").strip()


@lru_cache(maxsize=1)
def _airport_grid() -> dict[tuple[int, int], list[tuple[float, float, str]]]:
    """Airports with an ICAO code, in one-degree cells."""
    grid: dict[tuple[int, int], list[tuple[float, float, str]]] = {}
    if not AIRPORTS_CSV.exists():
        return grid
    with AIRPORTS_CSV.open("r", encoding="utf-8") as handle:
        for row in csv.DictReader(handle):
            code = (row.get("icao_code") or row.get("ident") or "").strip().upper()
            if len(code) != 4 or not (row.get("type") or "").endswith("_airport"):
                continue
            if row["type"] == "closed_airport":
                continue
            try:
                lat, lon = float(row["latitude_deg"]), float(row["longitude_deg"])
            except (KeyError, TypeError, ValueError):
                continue
            grid.setdefault((math.floor(lat), math.floor(lon)), []).append((lat, lon, code))
    return grid


@lru_cache(maxsize=1)
def _airport_coords() -> dict[str, tuple[float, float]]:
    return {code: (lat, lon) for cell in _airport_grid().values() for lat, lon, code in cell}


def _point(code: str | None) -> Point | None:
    coords = _airport_coords().get(code or "")
    return (coords[1], coords[0]) if coords else None


def _progress(leg: OrganizationScheduleData, ac: LiveAircraft) -> float | None:
    coords = _airport_coords()
    origin, destination = coords.get(leg.origin_icao), coords.get(leg.destination_icao)
    position = ac.telemetry
    if not origin or not destination or not position or position.latitude is None or position.longitude is None:
        return None
    progress = calculate_great_circle_progress(*origin, *destination, position.latitude, position.longitude)
    return round(progress.progress_percent, 1)


def _nearest_airport(latitude: float | None, longitude: float | None) -> AirportOut | None:
    if latitude is None or longitude is None:
        return None
    grid = _airport_grid()
    shrink = math.cos(math.radians(latitude))
    best: tuple[float, str] | None = None
    for row in (-1, 0, 1):
        for column in (-1, 0, 1):
            cell = (math.floor(latitude) + row, math.floor(longitude) + column)
            for lat, lon, code in grid.get(cell, ()):
                distance = 111.2 * math.hypot(lat - latitude, (lon - longitude) * shrink)
                if distance <= _AIRPORT_RADIUS_KM and (best is None or distance < best[0]):
                    best = (distance, code)
    if best is None:
        return None
    city, country = _place(best[1])
    return AirportOut(code=best[1], city=city, country=country)


def _manufacturer(icao: str | None, name: str | None) -> str | None:
    code = (icao or "").upper()
    if code.startswith(("A", "BCS")):
        return "Airbus"
    if code.startswith("B"):
        return "Boeing"
    if code.startswith("MD"):
        return "McDonnell Douglas"
    words = (name or "").split()
    return words[0] if words else None


def _naive_utc(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed.astimezone(timezone.utc).replace(tzinfo=None) if parsed.tzinfo else parsed


def _position(
    state: str, registration: str, airport: AirportOut | None, current: OrganizationScheduleData | None
) -> str:
    hubs = hubs_for(registration)
    if state == "ground":
        if airport is None:
            return "unknown"
        return "hub" if airport.code in hubs else "away"
    if current is None:
        return "unknown"
    if current.destination_icao in hubs:
        return "inbound"
    if current.origin_icao in hubs:
        return "outbound"
    return "enroute"


async def _pilots_by_if_id(db: AsyncSession, if_ids: set[str]) -> dict[str, Pilot]:
    if not if_ids:
        return {}
    result = await db.execute(select(Pilot).where(func.lower(Pilot.ifuserid).in_(if_ids)))
    return {row.ifuserid.lower(): row for row in result.scalars().all() if row.ifuserid}


async def _routes_by_pair(db: AsyncSession, origins: set[str]) -> dict[tuple[str, str], list[Route]]:
    if not origins:
        return {}
    result = await db.execute(select(Route).where(Route.dep.in_(origins)))
    pairs: dict[tuple[str, str], list[Route]] = {}
    for route in result.scalars().all():
        pairs.setdefault((route.dep, route.arr), []).append(route)
    return pairs


def _duration(
    routes: dict[tuple[str, str], list[Route]], leg: OrganizationScheduleData | ActiveScheduleData
) -> int | None:
    """The route with this flight number, else any route between the two airports."""
    options = routes.get((leg.origin_icao, leg.destination_icao), [])
    callsign = (leg.callsign or "").strip().upper()
    match = next(
        (r for r in options if callsign in [n.strip().upper() for n in (r.fltnum or "").split(",")]),
        options[0] if options else None,
    )
    return match.duration if match else None


async def get_live_fleet_overview(
    db: AsyncSession, oryxgate: OryxGateClient, pilot: Pilot
) -> LiveFleetResponse:
    live = await oryxgate.get_live_fleet()
    stopped = {
        _normalize(item.registration): item
        for item in (await oryxgate.get_stopped_fleet()).stopped_aircraft
    }
    schedules: dict[str, list[OrganizationScheduleData]] = {}
    crews: dict[str, set[str]] = {}
    for leg in (await oryxgate.get_fleet_schedules()).schedules:
        crews[leg.id or ""] = {m.user_id for m in leg.crew if m.user_id}
        schedules.setdefault(_normalize(leg.registration), []).append(leg)

    airframes: list[LiveAircraft] = [
        ac
        for ac in live.aircraft
        if _normalize(ac.registration) and _normalize(ac.registration) not in _RETIRED_REGISTRATIONS
    ]
    legs = [leg for queue in schedules.values() for leg in queue]
    types = await _types_by_livery(
        db, {ac.livery_content_id.lower() for ac in airframes if ac.livery_content_id}
    )
    pilots = await _pilots_by_if_id(
        db, {m.user_id.lower() for leg in legs for m in leg.crew if m.user_id}
    )
    # A stopped flight may no longer be among the schedules.
    active = [s.active_schedule for s in stopped.values()] + [ac.active_schedule for ac in airframes]
    routes = await _routes_by_pair(
        db, {leg.origin_icao for leg in [*legs, *active] if leg and leg.origin_icao}
    )
    monitors = list(
        (
            await db.execute(
                select(GroundTakeoffMonitorState).where(GroundTakeoffMonitorState.unassigned.is_(False))
            )
        )
        .scalars()
        .all()
    )
    monitor_by_schedule = {m.schedule_id: m for m in monitors}
    monitor_by_registration = {_normalize(m.registration): m for m in monitors}
    staff = await is_staff(db, pilot)
    my_if_id = (getattr(pilot, "ifuserid", None) or "").strip().lower()

    def leg_out(leg: OrganizationScheduleData | ActiveScheduleData) -> NextScheduleOut:
        departure_city, departure_country = _place(leg.origin_icao)
        arrival_city, arrival_country = _place(leg.destination_icao)
        return NextScheduleOut(
            schedule_id=leg.id,
            flight_number=leg.callsign,
            departure=leg.origin_icao,
            arrival=leg.destination_icao,
            departure_city=departure_city,
            departure_country=departure_country,
            arrival_city=arrival_city,
            arrival_country=arrival_country,
            duration_seconds=_duration(routes, leg),
            scheduled_departure_utc=getattr(leg, "scheduled_departure_utc", None),
        )

    def flight_out(leg: OrganizationScheduleData, current: bool, progress: float | None) -> FlightOut:
        crew = []
        for member in leg.crew:
            if_id = (member.user_id or "").lower()
            row = pilots.get(if_id)
            crew.append(
                FlightPilotOut(
                    callsign=row.callsign if row else None,
                    name=row.name if row else member.username,
                    avatar_url=ifc_avatar_url(row.ifc if row else member.username),
                    is_you=bool(my_if_id) and if_id == my_if_id,
                )
            )
        return FlightOut(
            **leg_out(leg).model_dump(),
            current=current,
            progress_percent=progress,
            departure_position=_point(leg.origin_icao),
            arrival_position=_point(leg.destination_icao),
            pilots=crew,
        )

    fleet: list[FleetAircraftOut] = []
    for ac in airframes:
        reg = _normalize(ac.registration)
        registration = ac.registration.strip().upper()
        held = stopped.get(reg)
        if held is not None or ac.is_stopped:
            state = "stopped"
        else:
            state = "ground" if ac.is_on_ground else "flying"

        queue = [
            leg for leg in open_queue(schedules.get(reg, [])) if leg.origin_icao and leg.destination_icao
        ]
        current = None
        if state != "ground":
            active = (held.active_schedule if held else None) or ac.active_schedule
            current = next((leg for leg in queue if active and leg.id == active.id), None)
            if current is not None:
                queue = [current] + [leg for leg in queue if leg is not current]

        telemetry = ac.telemetry
        airport = (
            _nearest_airport(telemetry.latitude, telemetry.longitude)
            if state == "ground" and telemetry
            else None
        )
        latitude = telemetry.latitude if telemetry else None
        longitude = telemetry.longitude if telemetry else None
        # A hangared aircraft without a position is where OryxGate says its next flight leaves from.
        if state == "ground" and (latitude is None or longitude is None):
            code = ac.next_departure_icao
            if point := _point(code):
                longitude, latitude = point
                city, country = _place(code)
                airport = AirportOut(code=code, city=city, country=country)
        ground_since = ac.on_ground_since if state == "ground" else None

        claimed_since = deadline = None
        if state == "ground" and queue and queue[0].crew:
            monitor = monitor_by_schedule.get(queue[0].id) or monitor_by_registration.get(reg)
            if monitor is not None:
                # Stored as naive UTC. Oryxie does not start the window before the aircraft parked.
                start = max(monitor.assigned_since, _naive_utc(ground_since) or monitor.assigned_since)
                claimed_since = f"{monitor.assigned_since.isoformat()}Z"
                limit = timedelta(hours=int(monitor.takeoff_limit_hours))
                deadline = f"{(start + limit).isoformat()}Z"

        trips: list[TripOut] = []
        if state == "stopped":
            flight = (held.active_schedule or ac.active_schedule) if held else None
            if flight and (held.stopped_duration_seconds or 0) >= TAKEOVER_AFTER_SECONDS:
                crew = crews.get(flight.id or "", set())
                last = held.last_pilot
                # A crew without the last pilot means someone already took it over.
                taken = crew and last and last.user_id and last.user_id not in crew
                if not taken and flight.origin_icao and flight.destination_icao:
                    trips = [TripOut(legs=[leg_out(flight)])]
        elif state == "ground":
            trips = [
                TripOut(flights_ahead=ahead, legs=[leg_out(leg) for leg in rotation])
                for ahead, rotation in round_trips(registration, schedules.get(reg, []))
                if all(leg.origin_icao and leg.destination_icao for leg in rotation)
            ]

        last_pilot = ((held.last_pilot if held else None) or ac.pilot) if state == "stopped" else None
        row = types.get((ac.livery_content_id or "").lower())
        icao = row.icao if row else None
        name = row.name if row else None
        livery = row.liveryname if row else None
        fleet.append(
            FleetAircraftOut(
                registration=registration,
                aircraft_icao=icao,
                aircraft_name=name,
                livery_name=livery,
                manufacturer=_manufacturer(icao, name),
                category=classify_aircraft_category(icao, name, livery),
                state=state,
                position=_position(state, registration, airport, current),
                latitude=latitude,
                longitude=longitude,
                altitude=telemetry.altitude if telemetry else None,
                ground_speed=telemetry.ground_speed if telemetry else None,
                heading=telemetry.heading if telemetry else None,
                airport=airport,
                is_hangared=bool(ac.is_hangared),
                ground_since=ground_since,
                stopped_since=held.stopped_since if held else None,
                claimed_since=claimed_since,
                takeoff_deadline_at=deadline,
                stopped_at_tod=bool(held and held.stopped_at_tod),
                stopped_for=held.stopped_display_time if held else None,
                last_pilot=last_pilot.username if last_pilot else None,
                last_pilot_avatar_url=ifc_avatar_url(last_pilot.username) if last_pilot else None,
                trips=trips,
                schedules_needed=(
                    max(0, _SCHEDULES_AHEAD - sum(leg is not current for leg in queue)) if staff else None
                ),
                flights=[
                    flight_out(
                        leg,
                        leg is current,
                        _progress(leg, ac) if leg is current and state == "flying" else None,
                    )
                    for leg in queue
                ],
            )
        )

    fleet.sort(key=lambda item: item.registration)
    return LiveFleetResponse(count=len(fleet), aircraft=fleet)


def _plan_points(items: list[FlightPlanItemData]) -> list[Point]:
    points: list[Point] = []
    for item in items:
        # A procedure holds its waypoints and has no position of its own.
        if item.children:
            points.extend(_plan_points(item.children))
        elif item.latitude is not None and item.longitude is not None and (item.latitude or item.longitude):
            points.append((item.longitude, item.latitude))
    return points


def _miles(a: Point, b: Point) -> float:
    lon1, lat1, lon2, lat2 = map(math.radians, (*a, *b))
    half = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 6880.13 * math.asin(min(1.0, math.sqrt(half)))


def _trail(points: list[FlightRoutePointData], position: Point | None) -> list[Point]:
    """The track since takeoff, ending at the aircraft."""
    trail = [position] if position else []
    altitude: float | None = None
    for point in reversed(points):
        if point.ground_speed < _TAXI_KNOTS:
            break
        here = (point.longitude, point.latitude)
        lowest = min(point.altitude, point.altitude if altitude is None else altitude)
        if trail and lowest < _CRUISE_FEET and _miles(trail[-1], here) > _TRAIL_GAP_NM:
            break
        trail.append(here)
        altitude = point.altitude
    return trail[::-1] if len(trail) > 1 else []


async def get_fleet_paths(oryxgate: OryxGateClient) -> FleetPathsResponse:
    """Flight plan and flown track of every airborne aircraft."""
    live = await oryxgate.get_live_fleet()
    limit = asyncio.Semaphore(_PATHS_AT_ONCE)
    # A flight on AP+ is in no session; any open one serves its track.
    sessions = [ac.multiplayer for ac in live.aircraft if ac.multiplayer and ac.multiplayer.session_id]
    any_session = next(
        (m.session_id for m in sessions if "expert" in (m.session_name or "").lower()),
        sessions[0].session_id if sessions else None,
    )

    async def path(ac: LiveAircraft) -> FlightPathOut:
        registration = ac.registration.strip().upper()
        multiplayer = ac.multiplayer
        flight_id = multiplayer.flight_id if multiplayer else None
        session_id = (multiplayer.session_id if multiplayer else None) or any_session
        out = FlightPathOut(registration=registration)
        async with limit:
            if flight_id:
                try:
                    out.plan = _plan_points((await oryxgate.get_flight_plan(flight_id)).items)
                except OryxGateError as exc:
                    logger.warning("No flight plan for flight %s: %s", flight_id, exc)
            track_id = flight_id or ac.aircraft_id
            if track_id:
                telemetry = ac.telemetry
                position = (
                    (telemetry.longitude, telemetry.latitude)
                    if telemetry and telemetry.longitude is not None and telemetry.latitude is not None
                    else None
                )
                try:
                    track = await oryxgate.get_flight_route(track_id, session_id=session_id)
                    out.flown = _trail(track.points, position)
                except OryxGateError as exc:
                    logger.warning("No track for flight %s: %s", track_id, exc)
        return out

    paths = await asyncio.gather(
        *(
            path(ac)
            for ac in live.aircraft
            if ac.registration
            and _normalize(ac.registration) not in _RETIRED_REGISTRATIONS
            and not ac.is_on_ground
            and not ac.is_stopped
        )
    )
    return FleetPathsResponse(paths=paths)
