"""Endpoints behind the analytics pages (docs/staff-operations-spec.md section 6)."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.staff_ops import get_oryxgate_client
from app.api.staff_stats import _utc_today
from app.core.database import get_db
from app.core.dependencies import get_current_staff
from app.models.live_models import Pilot
from app.services import statistics_detail as detail
from app.services.flight_log_statistics import MAX_DATA_AGE
from app.services.live_fleet import _point
from app.services.oryxgate import OryxGateClient, OryxGateError, OryxGateNotFoundError
from app.services.statistics import (
    DEFAULT_PERIOD,
    ResolvedPeriod,
    StatisticsRangeRefused,
    StatisticsSourceUnavailable,
    StatsFilters,
    city_pair,
    get_statistics_source,
    resolve_period,
)

router = APIRouter(prefix="/v1/staff/stats", tags=["staff-analytics"], dependencies=[Depends(get_current_staff)])


@dataclass
class Window:
    period: ResolvedPeriod
    filters: StatsFilters


def window(
    period: str = Query(DEFAULT_PERIOD),
    date_from: date | None = Query(None, alias="from"),
    date_to: date | None = Query(None, alias="to"),
    aircraft_type_id: int | None = Query(None),
    airport: str | None = Query(None),
    operation: str = Query("all"),
    codeshare: str = Query("all"),
) -> Window:
    try:
        return Window(
            resolve_period(period, _utc_today(), date_from, date_to),
            StatsFilters(aircraft_type_id=aircraft_type_id, airport=airport, operation=operation, codeshare=codeshare),
        )
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc


@router.get("/aircraft-types")
async def read_aircraft_types(db: AsyncSession = Depends(get_db)):
    """The types PIREPs were filed with, for the type filter."""
    return {"items": await detail.pirep_types(db)}


@router.get("/routes/airport-weekday")
async def read_airport_weekday(at: Window = Depends(window), db: AsyncSession = Depends(get_db)):
    return {"items": await detail.airport_weekday(db, at.period, at.filters)}


MAP_ROUTES = 300


@router.get("/routes/map")
async def read_route_map(
    response: Response,
    source: str = Query("pireps"),
    hour_from: int | None = Query(None, ge=0, le=23),
    hour_to: int | None = Query(None, ge=0, le=23),
    at: Window = Depends(window),
    db: AsyncSession = Depends(get_db),
):
    """City pairs with their airport positions, for drawing as lines."""
    if (hour_from is None) != (hour_to is None):
        raise HTTPException(400, "Give both hours, or neither.")
    hours = None if hour_from is None else (hour_from, hour_to)
    meta: dict = {}
    if source == "pireps":
        if hours is not None:
            raise HTTPException(400, "PIREPs record no departure time. Use the flight log to filter by time.")
        counts = await detail.route_counts(db, at.period, at.filters)
    elif source == "if_flight_log":
        response.headers["Cache-Control"] = "no-store"
        try:
            counts, meta = await get_statistics_source(source).route_counts(db, at.period, at.filters, hours)
        except StatisticsSourceUnavailable as exc:
            raise HTTPException(503, str(exc)) from exc
        except StatisticsRangeRefused as exc:
            raise HTTPException(400, str(exc)) from exc
    else:
        raise HTTPException(400, "Unknown source.")

    # One line for both directions of a route.
    pairs: dict[tuple[str, str], list[int]] = {}  # flights, of which return
    for (departure, arrival), flights in counts.items():
        pair = city_pair(departure, arrival)
        figures = pairs.setdefault(pair, [0, 0])
        figures[0] += flights
        if departure == pair[1]:
            figures[1] += flights

    items, unplaced = [], 0
    for (departure, arrival), (flights, returned) in sorted(pairs.items(), key=lambda i: (-i[1][0], i[0])):
        start, end = _point(departure), _point(arrival)
        if start is None or end is None:
            unplaced += flights
            continue
        items.append(
            {
                "departure": departure,
                "arrival": arrival,
                "flights": flights,
                "return_flights": returned,
                "from": start,
                "to": end,
            }
        )
    fetched_at = meta.get("fetched_at")
    return {
        "items": items[:MAP_ROUTES],
        "total": len(items),
        "unplaced_flights": unplaced,
        "complete": meta.get("complete", True),
        "data_starts_on": meta.get("data_starts_on"),
        "fetched_at": fetched_at,
        "expires_at": fetched_at + MAX_DATA_AGE if fetched_at else None,
    }


@router.get("/routes/detail")
async def read_route_detail(
    departure: str, arrival: str, at: Window = Depends(window), db: AsyncSession = Depends(get_db)
):
    return await detail.route_detail(db, at.period, at.filters, departure.upper(), arrival.upper())


@router.get("/pilots/inactive")
async def read_inactive_pilots(at: Window = Depends(window), db: AsyncSession = Depends(get_db)):
    return {"items": await detail.inactive_pilots(db, at.period, at.filters)}


@router.get("/pilots/{pilot_id}/detail")
async def read_pilot_detail(pilot_id: int, at: Window = Depends(window), db: AsyncSession = Depends(get_db)):
    result = await detail.pilot_detail(db, at.period, at.filters, pilot_id)
    if result is None:
        raise HTTPException(404, "Pilot not found.")
    return result


@router.get("/aircraft/pirep-days")
async def read_aircraft_days(at: Window = Depends(window), db: AsyncSession = Depends(get_db)):
    return {"items": await detail.aircraft_days(db, at.period, at.filters)}


@router.get("/aircraft/{registration}/flights")
async def read_aircraft_flights(
    registration: str,
    response: Response,
    db: AsyncSession = Depends(get_db),
    oryxgate: OryxGateClient = Depends(get_oryxgate_client),
):
    """Recent flights from the Infinite Flight flight log. Held in memory only; never cached downstream."""
    response.headers["Cache-Control"] = "no-store"
    try:
        log = await oryxgate.get_aircraft_flight_log(registration, page=1, page_size=25)
    except OryxGateNotFoundError as exc:
        raise HTTPException(404, "Aircraft not found.") from exc
    except OryxGateError as exc:
        # The error may quote flight data, so it is not passed on.
        raise HTTPException(503, "The flight log cannot be read right now.") from exc

    # Matched in Python: flight-log ids never go into SQL, where a query log would record them.
    rows = await db.execute(
        select(Pilot.callsign, Pilot.ifuserid).where(Pilot.ifuserid.is_not(None)).order_by(Pilot.id.desc())
    )
    # Duplicate accounts: the lowest pilot id wins.
    callsigns = {user_id.strip().lower(): callsign for callsign, user_id in rows.all()}
    return {
        "registration": log.registration,
        "fetched_at": log.fetched_at,
        "expires_at": log.fetched_at + MAX_DATA_AGE,
        "flights": [
            {
                "departure": flight.origin_icao,
                "arrival": flight.destination_icao,
                "departed_at": flight.actual_departure_utc,
                "block_hours": (
                    None if flight.flight_time_minutes is None else round(flight.flight_time_minutes / 60, 1)
                ),
                "pilots": [
                    {
                        "callsign": callsigns.get(t.user_id.lower(), "Unknown pilot"),
                        "block_hours": round(t.flight_time_seconds / 3600, 1),
                    }
                    for t in flight.pilot_flight_times
                ],
            }
            for flight in log.flights
            if flight.actual_departure_utc is not None and (flight.status or "") != "Cancelled"
        ],
    }
