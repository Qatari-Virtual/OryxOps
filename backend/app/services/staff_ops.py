"""The Staff Operations Board: the day's operation in one response.

One server-side join of the OryxGate live fleet and fleet schedules with the
Crew Center aircraft types and PIREP dates. Specification:
docs/staff-operations-spec.md.
"""

from __future__ import annotations

import re
from datetime import date, datetime, timedelta, timezone

from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.live_models import LiveSetting, Pirep
from app.schemas.telemetry import OrganizationScheduleData
from app.services.availability import (
    _RETIRED_REGISTRATIONS,
    _place,
    _types_by_livery,
    classify_aircraft_category,
)
from app.services.live_fleet import (
    AirportOut,
    _manufacturer,
    _nearest_airport,
    _normalize,
    _pilots_by_if_id,
    _position,
)
from app.services.oryxgate import OryxGateClient
from app.services.round_trips import open_queue

# Flags in urgency order; the most urgent one sorts the row (spec 2.2).
FLAG_ORDER = ("stopped", "chain_broken", "no_routes", "needs_bookings", "few_routes")
# `live_settings` key; below this many open legs the aircraft has few routes.
FEW_ROUTES_SETTING = "ops_few_routes_threshold"
FEW_ROUTES_DEFAULT = 2
# A timed leg with no crew departing this soon needs bookings.
NEEDS_BOOKINGS_WINDOW = timedelta(hours=24)
# Shown for a crew member whose pilot row and IFC name are both missing.
UNKNOWN_PILOT = "Unknown pilot"
# Statuses of a leg the aircraft is already flying or taxiing (normalized: lower case, letters only).
_IN_PROGRESS_STATUSES = frozenset({"taxiingtorunway", "inflight", "taxiingtoparking"})


class StaffLegOut(BaseModel):
    """One leg of the queue, with who holds it."""

    schedule_id: str | None = None
    flight_number: str | None = None
    departure: str
    arrival: str
    departure_city: str | None = None
    departure_country: str | None = None
    arrival_city: str | None = None
    arrival_country: str | None = None
    crew: list[str] = Field(default_factory=list)
    # ISO 8601 UTC, timed legs only (OryxGate #107).
    scheduled_departure: str | None = None


class StaffTodayLegOut(StaffLegOut):
    registration: str
    scheduled_departure: str
    needs_bookings: bool = False


class StaffAircraftOut(BaseModel):
    registration: str
    aircraft_icao: str | None = None
    aircraft_name: str | None = None
    livery_name: str | None = None
    manufacturer: str | None = None
    category: str
    state: str
    position: str
    airport: AirportOut | None = None
    is_hangared: bool = False
    open_legs: int = 0
    claimed_legs: int = 0
    # Callsigns (IFC name as fallback) holding any open leg, in queue order.
    crew: list[str] = Field(default_factory=list)
    next_leg: StaffLegOut | None = None
    # In urgency order (FLAG_ORDER).
    flags: list[str] = Field(default_factory=list)
    # Whole days since the newest accepted PIREP on this airframe (registration match).
    days_since_last_pirep: int | None = None


class StaffSummaryOut(BaseModel):
    aircraft_total: int = 0
    available: int = 0
    flying: int = 0
    stopped: int = 0
    without_routes: int = 0
    open_legs: int = 0
    claimed_legs: int = 0


class StaffOperationsResponse(BaseModel):
    summary: StaffSummaryOut
    aircraft: list[StaffAircraftOut] = Field(default_factory=list)
    # Timed legs departing today, in time order. Empty until OryxGate #107.
    today_legs: list[StaffTodayLegOut] = Field(default_factory=list)


def _parse_utc(value: str | None) -> datetime | None:
    """An ISO 8601 timestamp as aware UTC; naive text is taken as UTC."""
    if not value:
        return None
    text = value.strip()
    if text.endswith(("Z", "z")):
        text = text[:-1] + "+00:00"
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError:
        return None
    return parsed.replace(tzinfo=timezone.utc) if parsed.tzinfo is None else parsed.astimezone(timezone.utc)


async def _few_routes_threshold(db: AsyncSession) -> int:
    result = await db.execute(
        select(LiveSetting).where(LiveSetting.setting_key == FEW_ROUTES_SETTING)
    )
    setting = result.scalar_one_or_none()
    try:
        return int(str(setting.setting_value).strip())
    except (AttributeError, TypeError, ValueError):
        return FEW_ROUTES_DEFAULT


async def _last_pirep_by_airframe(db: AsyncSession, registrations: set[str]) -> dict[str, date]:
    """The newest accepted PIREP date per airframe, keyed by normalized registration.

    PIREPs carry the registration in `flightnum`, compared upper case with hyphens removed.
    Accepted means Approved (status 1).
    """
    if not registrations:
        return {}
    flight = func.replace(func.upper(func.trim(Pirep.flightnum)), "-", "")
    result = await db.execute(
        select(Pirep.flightnum, func.max(Pirep.date))
        .where(Pirep.status == 1, Pirep.date.is_not(None), flight.in_(registrations))
        .group_by(Pirep.flightnum)
    )
    latest: dict[str, date] = {}
    for flightnum, day in result.all():
        key = _normalize(flightnum)
        if key in registrations and day is not None and (key not in latest or day > latest[key]):
            latest[key] = day
    return latest


def _callsigns(leg: OrganizationScheduleData, pilots: dict) -> list[str]:
    """Who holds the leg: the callsign, else the IFC name, else a placeholder."""
    names = []
    for member in leg.crew:
        row = pilots.get((member.user_id or "").lower())
        name = row.callsign if row is not None else member.username
        names.append(name or UNKNOWN_PILOT)
    return names


def _needs_booking_soon(leg: OrganizationScheduleData, now: datetime) -> bool:
    """An uncrewed timed leg departing within the next 24 hours, whatever the UTC date."""
    departure = _parse_utc(leg.scheduled_departure_utc)
    return (
        departure is not None
        and not leg.crew
        and now < departure <= now + NEEDS_BOOKINGS_WINDOW
    )


def _leg_out(
    leg: OrganizationScheduleData, crew: list[str], timed_departure: str | None = None
) -> StaffLegOut:
    departure_city, departure_country = _place(leg.origin_icao)
    arrival_city, arrival_country = _place(leg.destination_icao)
    return StaffLegOut(
        schedule_id=leg.id,
        flight_number=leg.callsign,
        departure=leg.origin_icao or "",
        arrival=leg.destination_icao or "",
        departure_city=departure_city,
        departure_country=departure_country,
        arrival_city=arrival_city,
        arrival_country=arrival_country,
        crew=crew,
        scheduled_departure=timed_departure,
    )


def _chain_broken(
    state: str, airport: AirportOut | None, queue: list[OrganizationScheduleData]
) -> bool:
    """The first leg must start where a ground aircraft stands, and legs must connect.

    A first leg already in progress that ends where the aircraft now stands has
    been flown: its origin no longer matters, but the legs after it still connect.
    """
    if state == "ground" and airport is not None and queue:
        first = queue[0]
        status = re.sub(r"[^a-z]", "", (first.status or "").lower())
        landed_here = status in _IN_PROGRESS_STATUSES and first.destination_icao == airport.code
        if not landed_here and first.origin_icao and first.origin_icao != airport.code:
            return True
    for previous, leg in zip(queue, queue[1:]):
        if (
            previous.destination_icao
            and leg.origin_icao
            and leg.origin_icao != previous.destination_icao
        ):
            return True
    return False


def _urgency(row: StaffAircraftOut) -> tuple[int, str]:
    if not row.flags:
        return (len(FLAG_ORDER), row.registration)
    return (min(FLAG_ORDER.index(flag) for flag in row.flags), row.registration)


async def get_staff_operations(
    db: AsyncSession, oryxgate: OryxGateClient
) -> StaffOperationsResponse:
    live = await oryxgate.get_live_fleet()
    stopped = {
        _normalize(item.registration): item
        for item in (await oryxgate.get_stopped_fleet()).stopped_aircraft
    }
    schedules: dict[str, list[OrganizationScheduleData]] = {}
    for leg in (await oryxgate.get_fleet_schedules()).schedules:
        schedules.setdefault(_normalize(leg.registration), []).append(leg)

    airframes = [
        ac
        for ac in live.aircraft
        if _normalize(ac.registration) and _normalize(ac.registration) not in _RETIRED_REGISTRATIONS
    ]
    types = await _types_by_livery(
        db, {ac.livery_content_id.lower() for ac in airframes if ac.livery_content_id}
    )
    pilots = await _pilots_by_if_id(
        db,
        {
            member.user_id.lower()
            for queue in schedules.values()
            for leg in queue
            for member in leg.crew
            if member.user_id
        },
    )
    threshold = await _few_routes_threshold(db)
    last_pirep = await _last_pirep_by_airframe(
        db, {_normalize(ac.registration) for ac in airframes}
    )

    now = datetime.now(timezone.utc)
    today = now.date()
    fleet: list[StaffAircraftOut] = []
    today_legs: list[tuple[datetime, StaffTodayLegOut]] = []

    for ac in airframes:
        reg = _normalize(ac.registration)
        registration = ac.registration.strip().upper()
        held = stopped.get(reg)
        state = (
            "stopped"
            if held is not None or ac.is_stopped
            else ("ground" if ac.is_on_ground else "flying")
        )
        queue = open_queue(schedules.get(reg, []))
        open_legs = len(queue)
        claimed = sum(1 for leg in queue if leg.crew)

        telemetry = ac.telemetry
        latitude = telemetry.latitude if telemetry else None
        longitude = telemetry.longitude if telemetry else None
        airport = _nearest_airport(latitude, longitude) if state == "ground" else None
        # A hangared aircraft without a position is where its next flight leaves from.
        if state == "ground" and (latitude is None or longitude is None):
            if code := ac.next_departure_icao:
                city, country = _place(code)
                airport = AirportOut(code=code, city=city, country=country)
        current = None
        if state != "ground":
            current = (held.active_schedule if held else None) or ac.active_schedule

        row = types.get((ac.livery_content_id or "").lower())
        icao = row.icao if row else None
        name = row.name if row else None
        crew: list[str] = []
        for leg in queue:
            for callsign in _callsigns(leg, pilots):
                if callsign not in crew:
                    crew.append(callsign)

        departure = _parse_utc(queue[0].scheduled_departure_utc) if queue else None
        next_leg = (
            _leg_out(
                queue[0],
                _callsigns(queue[0], pilots),
                departure.isoformat().replace("+00:00", "Z") if departure else None,
            )
            if queue
            else None
        )

        flags: list[str] = []
        if state == "stopped":
            flags.append("stopped")
        if _chain_broken(state, airport, queue):
            flags.append("chain_broken")
        if open_legs == 0:
            flags.append("no_routes")
        else:
            # Over the whole queue, not today's list: the 24 hours run past midnight UTC.
            if claimed == 0 or any(_needs_booking_soon(leg, now) for leg in queue):
                flags.append("needs_bookings")
            if open_legs < threshold:
                flags.append("few_routes")

        last_flight = last_pirep.get(reg)
        fleet.append(
            StaffAircraftOut(
                registration=registration,
                aircraft_icao=icao,
                aircraft_name=name,
                livery_name=row.liveryname if row else None,
                manufacturer=_manufacturer(icao, name),
                category=classify_aircraft_category(icao, name, row.liveryname if row else None),
                state=state,
                position=_position(state, registration, airport, current),
                airport=airport,
                is_hangared=bool(ac.is_hangared),
                open_legs=open_legs,
                claimed_legs=claimed,
                crew=crew,
                next_leg=next_leg,
                flags=flags,
                days_since_last_pirep=(today - last_flight).days if last_flight is not None else None,
            )
        )

        for leg in queue:
            departure = _parse_utc(leg.scheduled_departure_utc)
            if departure is None or departure.date() != today:
                continue
            leg_crew = _callsigns(leg, pilots)
            today_legs.append(
                (
                    departure,
                    StaffTodayLegOut(
                        **_leg_out(
                            leg, leg_crew, departure.isoformat().replace("+00:00", "Z")
                        ).model_dump(),
                        registration=registration,
                        needs_bookings=_needs_booking_soon(leg, now),
                    ),
                )
            )

    fleet.sort(key=_urgency)
    today_legs.sort(key=lambda item: item[0])
    return StaffOperationsResponse(
        summary=StaffSummaryOut(
            aircraft_total=len(fleet),
            available=sum(1 for row in fleet if row.state == "ground"),
            flying=sum(1 for row in fleet if row.state == "flying"),
            stopped=sum(1 for row in fleet if row.state == "stopped"),
            without_routes=sum(1 for row in fleet if row.open_legs == 0),
            open_legs=sum(row.open_legs for row in fleet),
            claimed_legs=sum(row.claimed_legs for row in fleet),
        ),
        aircraft=fleet,
        today_legs=[leg for _, leg in today_legs],
    )
