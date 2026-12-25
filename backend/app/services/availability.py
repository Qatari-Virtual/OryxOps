"""Availability query service combining OryxGate live/stopped state with local DB claims."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Iterable

from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.live_models import LiveAircraft, LiveFlightBooking, LiveFlightSchedule
from app.schemas.telemetry import OryxGateMeta
from app.services.oryxgate import OryxGateClient

_INACTIVE_BOOKING_STATUSES = frozenset(
    {"cancelled", "completed", "no_show", "reassigned", "released", "auto_released"}
)
_RECENT_RELEASE_WINDOW = timedelta(hours=24)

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
    schedule_id: int
    flight_number: str | None = None
    departure: str
    arrival: str
    scheduled_departure: datetime
    scheduled_arrival: datetime


class AvailableAircraftOut(BaseModel):
    aircraft_id: str | None = None
    registration: str
    aircraft_icao: str | None = None
    aircraft_name: str | None = None
    category: str
    current_airport: str | None = None
    home_base: str | None = None
    state: str | None = None
    is_on_ground: bool | None = None
    is_stopped: bool | None = None
    released_from_stopped: bool = False
    next_schedule: NextScheduleOut | None = None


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


def _is_active_booking(booking: LiveFlightBooking) -> bool:
    status_norm = (booking.status or "").strip().lower()
    if status_norm in _INACTIVE_BOOKING_STATUSES:
        return False
    if booking.released_at is not None:
        return False
    return booking.departure_pilot_id is not None or booking.arrival_pilot_id is not None


def _is_recent_auto_release(booking: LiveFlightBooking, now: datetime) -> bool:
    if booking.released_at is None or booking.released_by is not None:
        return False
    released_at = booking.released_at
    if released_at.tzinfo is None:
        released_at = released_at.replace(tzinfo=timezone.utc)
    return (now - released_at) <= _RECENT_RELEASE_WINDOW


def pick_next_schedule(
    schedules: Iterable[LiveFlightSchedule],
    bookings_by_schedule: dict[int, list[LiveFlightBooking]],
    now: datetime,
) -> LiveFlightSchedule | None:
    """Return an aircraft's next schedule from its approved, unfinished ones in departure order.

    A schedule past its departure time counts only while it is booked or right after a guard
    released it, so that another pilot can take over the flight.
    """
    for schedule in schedules:
        departure = schedule.scheduled_departure
        if departure.tzinfo is None:
            departure = departure.replace(tzinfo=timezone.utc)
        if departure > now or any(
            _is_active_booking(b) or _is_recent_auto_release(b, now)
            for b in bookings_by_schedule.get(schedule.id, [])
        ):
            return schedule
    return None


def _matches_search(item: AvailableAircraftOut, needle: str) -> bool:
    haystack: Iterable[str | None] = (
        item.registration,
        item.aircraft_icao,
        item.aircraft_name,
        item.current_airport,
        item.home_base,
        item.next_schedule.departure if item.next_schedule else None,
        item.next_schedule.arrival if item.next_schedule else None,
        item.next_schedule.flight_number if item.next_schedule else None,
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
    """Return available aircraft whose next scheduled leg is unclaimed."""
    live_fleet = await oryxgate.get_live_fleet()
    stopped_fleet = await oryxgate.get_stopped_fleet()

    stopped_tod_by_id: dict[str, bool] = {}
    stopped_tod_by_reg: dict[str, bool] = {}
    for stopped in stopped_fleet.stopped_aircraft:
        is_tod = bool(stopped.stopped_at_tod)
        if stopped.aircraft_id:
            stopped_tod_by_id[stopped.aircraft_id] = is_tod
        if stopped.registration:
            stopped_tod_by_reg[stopped.registration.strip().upper()] = is_tod

    db_aircraft_res = await db.execute(
        select(LiveAircraft).options(selectinload(LiveAircraft.aircraft_type))
    )
    db_aircraft_list = list(db_aircraft_res.scalars().all())
    db_by_reg = {
        ac.registration.strip().upper(): ac
        for ac in db_aircraft_list
        if getattr(ac, "registration", None)
    }
    db_by_if_id = {
        ac.if_aircraft_id: ac
        for ac in db_aircraft_list
        if getattr(ac, "if_aircraft_id", None)
    }

    schedules_res = await db.execute(
        select(LiveFlightSchedule)
        .where(
            LiveFlightSchedule.status == "approved",
            LiveFlightSchedule.actual_arrival.is_(None),
        )
        .order_by(LiveFlightSchedule.scheduled_departure.asc())
    )
    schedules_by_ac: dict[int, list[LiveFlightSchedule]] = {}
    schedule_ids: list[int] = []
    for sched in schedules_res.scalars().all():
        schedules_by_ac.setdefault(sched.aircraft_id, []).append(sched)
        schedule_ids.append(sched.id)

    bookings_res = await db.execute(
        select(LiveFlightBooking).where(LiveFlightBooking.schedule_id.in_(schedule_ids))
    )
    bookings_by_schedule: dict[int, list[LiveFlightBooking]] = {}
    for booking in bookings_res.scalars().all():
        bookings_by_schedule.setdefault(booking.schedule_id, []).append(booking)

    now = datetime.now(timezone.utc)
    category_norm = category.strip().lower() if category and category.strip() else None
    search_norm = search.strip().upper() if search and search.strip() else None
    hub_norm = hub.strip().upper() if hub and hub.strip() else None

    available: list[AvailableAircraftOut] = []
    for og_ac in live_fleet.aircraft:
        reg = (og_ac.registration or "").strip().upper()
        if not reg:
            continue

        db_ac = db_by_reg.get(reg) or (
            db_by_if_id.get(og_ac.aircraft_id) if og_ac.aircraft_id else None
        )

        if db_ac is None or getattr(db_ac, "current_pilot_id", None) is not None:
            continue

        # Pilots pick staff schedules, so an aircraft without one is not available.
        next_sched = pick_next_schedule(
            schedules_by_ac.get(db_ac.id, []), bookings_by_schedule, now
        )
        if next_sched is None:
            continue
        sched_bookings = bookings_by_schedule.get(next_sched.id, [])

        if any(_is_active_booking(b) for b in sched_bookings):
            continue

        released_from_stopped = bool(
            getattr(og_ac, "released_from_stopped", False)
            or (og_ac.aircraft_id and stopped_tod_by_id.get(og_ac.aircraft_id))
            or stopped_tod_by_reg.get(reg)
            or any(_is_recent_auto_release(b, now) for b in sched_bookings)
        )

        ac_type = getattr(db_ac, "aircraft_type", None)
        icao = getattr(ac_type, "icao", None) or getattr(og_ac, "icao", None)
        ac_name = getattr(ac_type, "name", None) or getattr(og_ac, "aircraft_name", None)
        livery = getattr(ac_type, "liveryname", None) or getattr(og_ac, "livery_name", None)
        resolved_category = getattr(og_ac, "category", None) or classify_aircraft_category(
            icao, ac_name, livery
        )

        current_airport = getattr(db_ac, "current_airport", None)
        home_base = getattr(db_ac, "home_base", None)

        next_sched_out = NextScheduleOut(
            schedule_id=next_sched.id,
            flight_number=next_sched.flight_number,
            departure=next_sched.departure,
            arrival=next_sched.arrival,
            scheduled_departure=next_sched.scheduled_departure,
            scheduled_arrival=next_sched.scheduled_arrival,
        )

        item = AvailableAircraftOut(
            aircraft_id=og_ac.aircraft_id,
            registration=reg,
            aircraft_icao=icao,
            aircraft_name=ac_name,
            category=resolved_category,
            current_airport=current_airport,
            home_base=home_base,
            state=og_ac.state,
            is_on_ground=og_ac.is_on_ground,
            is_stopped=og_ac.is_stopped,
            released_from_stopped=released_from_stopped,
            next_schedule=next_sched_out,
        )

        if category_norm and item.category.lower() != category_norm:
            continue
        if hub_norm and (item.current_airport or item.home_base or "").strip().upper() != hub_norm:
            continue
        if search_norm and not _matches_search(item, search_norm):
            continue

        available.append(item)

    return AvailableFleetResponse(
        count=len(available),
        aircraft=available,
        meta=live_fleet.meta,
    )
