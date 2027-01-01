"""Staff statistics endpoints (TASK-8.4, part of #190).

Staff-only figures over accepted PIREPs: route ranking, never/least flown
routes, flights per day, pilot leaderboard and aircraft utilisation, with
filters, paging and CSV export. See docs/staff-statistics-spec.md for the full
contract and counting rules (credited hours, dual-pilot flights, cargo and
codeshare attribution). ``source=if_flight_log`` calculates from the Infinite
Flight flight log: in memory only, never exported (``no-store``).
"""

from __future__ import annotations

import csv
import io
from datetime import date, datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import JSONResponse, StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.dependencies import get_current_staff
from app.models.live_models import Pilot
from app.schemas.statistics import (
    AircraftUtilisationEnvelope,
    FlightLogAircraftByDayEnvelope,
    FlightLogWeekdayHoursEnvelope,
    FlightsPerDayEnvelope,
    PilotLeaderboardEnvelope,
    RouteGapsEnvelope,
    RouteRankingEnvelope,
)
from app.services.statistics import (
    CODESHARE_MODES,
    DEFAULT_PERIOD,
    LEADERBOARD_ORDERS,
    OPERATIONS,
    UTILISATION_ORDERS,
    FigurePage,
    ResolvedPeriod,
    StatsFilters,
    StatisticsRangeRefused,
    StatisticsSourceUnavailable,
    UnknownStatisticsSource,
    get_statistics_source,
    resolve_period,
)
from app.services.flight_log_statistics import FlightLogStatisticsSource  # registers itself

router = APIRouter(prefix="/v1/staff/stats", tags=["staff-stats"])

FORMATS = ("json", "csv")
#: CSV exports the full filtered result, not one page; bounded for safety.
CSV_MAX_ROWS = 10_000

#: Characters that can start a spreadsheet formula. Any string cell beginning
#: with one of these is prefixed with an apostrophe so Excel and friends can
#: never execute user data (OWASP CSV injection guidance).
_CSV_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")

CSV_COLUMNS: dict[str, list[str]] = {
    "routes-ranking": [
        "departure",
        "arrival",
        "flights",
        "return_flights",
        "credited_hours",
        "pilots",
        "prev_flights",
        "prev_credited_hours",
        "prev_pilots",
        "scheduled",
        "codeshare",
    ],
    "routes-gaps": [
        "route_id",
        "fltnum",
        "departure",
        "arrival",
        "codeshare",
        "flights",
        "credited_hours",
        "pilots",
        "prev_flights",
        "prev_credited_hours",
        "ever_flown",
    ],
    "flights-per-day": [
        "date",
        "flights",
        "credited_hours",
        "pilots",
        "prev_flights",
        "prev_credited_hours",
    ],
    "pilots-leaderboard": [
        "pilot_id",
        "callsign",
        "name",
        "flights",
        "credited_hours",
        "routes",
        "aircraft_types",
        "prev_flights",
        "prev_credited_hours",
        "newly_active",
    ],
    "aircraft-utilisation": [
        "aircraft_id",
        "registration",
        "aircraft_type_id",
        "aircraft_type_icao",
        "aircraft_type_name",
        "flights",
        "credited_hours",
        "pilots",
        "days_flown",
        "days_idle",
        "prev_flights",
        "prev_credited_hours",
    ],
}


def _utc_today() -> date:
    return datetime.now(timezone.utc).date()


async def _resolve_inputs(
    *,
    source_name: str,
    period_label: str,
    date_from: date | None,
    date_to: date | None,
    aircraft_type_id: int | None,
    airport: str | None,
    operation: str,
    codeshare: str,
    response_format: str,
    order_by: str | None = None,
    order_values: tuple[str, ...] | None = None,
    figure_name: str,
) -> tuple:
    """Validate query parameters and resolve the source, period and filters."""
    if response_format not in FORMATS:
        raise HTTPException(400, f"format must be one of {FORMATS}")
    if operation not in OPERATIONS:
        raise HTTPException(400, f"operation must be one of {OPERATIONS}")
    if codeshare not in CODESHARE_MODES:
        raise HTTPException(400, f"codeshare must be one of {CODESHARE_MODES}")
    if order_by is not None and order_values is not None and order_by not in order_values:
        raise HTTPException(400, f"order_by must be one of {order_values}")

    try:
        source = get_statistics_source(source_name)
    except UnknownStatisticsSource as exc:
        raise HTTPException(400, str(exc)) from exc

    if figure_name not in source.figures:
        raise HTTPException(400, f"this figure is not available for source={source.name}")
    if response_format == "csv" and not source.csv_export:
        raise HTTPException(400, f"CSV export is not allowed for source={source.name}")

    try:
        period = resolve_period(period_label, _utc_today(), date_from, date_to)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc

    try:
        filters = StatsFilters(
            aircraft_type_id=aircraft_type_id,
            airport=airport,
            operation=operation,
            codeshare=codeshare,
        )
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc

    return source, period, filters


def _page_params(response_format: str, page: int, page_size: int) -> tuple[int, int]:
    """CSV streams the whole filtered result instead of one page."""
    if response_format == "csv":
        return 1, CSV_MAX_ROWS
    return page, page_size


def _envelope(
    *,
    source,
    period: ResolvedPeriod,
    filters: StatsFilters,
    order_by: str | None,
    page: int,
    page_size: int,
    figure: FigurePage,
    metadata: dict,
) -> dict:
    total_pages = -(-figure.total // page_size) if page_size else 0
    envelope: dict = {
        "source": source.name,
        "source_label": source.label,
        **metadata,
        "hours_unit": source.hours_unit,
        "hours_note": source.hours_note,
        "period": {
            "label": period.label,
            "start": period.start,
            "end": period.end,
        },
        "previous_period": {
            "label": period.label,
            "start": period.prev_start,
            "end": period.prev_end,
        },
        "filters": {
            "aircraft_type_id": filters.aircraft_type_id,
            "airport": filters.airport,
            "operation": filters.operation,
            "codeshare": filters.codeshare,
            "order_by": order_by,
        },
        "page": page,
        "page_size": page_size,
        "total": figure.total,
        "total_pages": total_pages,
        "items": figure.items,
        **figure.extra,
    }
    return envelope


def _csv_safe_cell(value: Any) -> Any:
    """Neutralise spreadsheet formula injection: prefix a leading apostrophe
    onto any string cell that could otherwise start a formula."""
    if isinstance(value, str) and value[:1] in _CSV_FORMULA_PREFIXES:
        return f"'{value}"
    return value


def _csv_response(items: list[dict], columns: list[str], figure_slug: str) -> StreamingResponse:
    buffer = io.StringIO()
    buffer.write("﻿")  # BOM so Excel opens UTF-8 correctly
    writer = csv.DictWriter(
        buffer, fieldnames=columns, extrasaction="ignore", lineterminator="\n"
    )
    writer.writeheader()
    for item in items:
        writer.writerow(
            {column: _csv_safe_cell(item.get(column, "")) for column in columns}
        )
    return StreamingResponse(
        iter([buffer.getvalue()]),
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="staff-stats-{figure_slug}.csv"'
        },
    )


async def _respond(
    *,
    source,
    period: ResolvedPeriod,
    filters: StatsFilters,
    order_by: str | None,
    page: int,
    page_size: int,
    response_format: str,
    figure_slug: str,
    figure: FigurePage,
    figure_name: str,
    db: AsyncSession,
):
    if response_format == "csv":
        return _csv_response(figure.items, CSV_COLUMNS[figure_slug], figure_slug)
    metadata = await source.response_metadata(db, period)
    envelope = _envelope(
        source=source,
        period=period,
        filters=filters,
        order_by=order_by,
        page=page,
        page_size=page_size,
        figure=figure,
        metadata=metadata,
    )
    model = source.envelope_models.get(figure_name)
    if model is None:
        return envelope
    return JSONResponse(
        model.model_validate(envelope).model_dump(mode="json"), headers=source.response_headers
    )


async def _calculate(figure_call):
    """Run a figure; a source that cannot be read answers 503."""
    try:
        return await figure_call
    except StatisticsSourceUnavailable as exc:
        raise HTTPException(503, str(exc)) from exc
    except StatisticsRangeRefused as exc:
        raise HTTPException(400, str(exc)) from exc


@router.get("/routes/ranking", response_model=RouteRankingEnvelope)
async def get_route_ranking(
    db: AsyncSession = Depends(get_db),
    staff: Pilot = Depends(get_current_staff),
    source: str = Query("pireps"),
    period: str = Query(DEFAULT_PERIOD),
    date_from: date | None = Query(None, alias="from"),
    date_to: date | None = Query(None, alias="to"),
    aircraft_type_id: int | None = Query(None),
    airport: str | None = Query(None),
    operation: str = Query("all"),
    codeshare: str = Query("all"),
    response_format: str = Query("json", alias="format"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
):
    """Most-flown city pairs from accepted PIREPs, with previous-period comparison."""
    source_obj, period_obj, filters = await _resolve_inputs(
        source_name=source,
        period_label=period,
        date_from=date_from,
        date_to=date_to,
        aircraft_type_id=aircraft_type_id,
        airport=airport,
        operation=operation,
        codeshare=codeshare,
        response_format=response_format,
        figure_name="route_ranking",
    )
    eff_page, eff_page_size = _page_params(response_format, page, page_size)
    figure = await _calculate(source_obj.route_ranking(
        db, period_obj, filters, page=eff_page, page_size=eff_page_size
    ))
    return await _respond(
        source=source_obj,
        period=period_obj,
        filters=filters,
        order_by=None,
        page=page,
        page_size=page_size,
        response_format=response_format,
        figure_slug="routes-ranking",
        figure=figure,
        figure_name="route_ranking",
        db=db,
    )


@router.get("/routes/gaps", response_model=RouteGapsEnvelope)
async def get_route_gaps(
    db: AsyncSession = Depends(get_db),
    staff: Pilot = Depends(get_current_staff),
    source: str = Query("pireps"),
    period: str = Query(DEFAULT_PERIOD),
    date_from: date | None = Query(None, alias="from"),
    date_to: date | None = Query(None, alias="to"),
    aircraft_type_id: int | None = Query(None),
    airport: str | None = Query(None),
    operation: str = Query("all"),
    codeshare: str = Query("all"),
    response_format: str = Query("json", alias="format"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
):
    """Never or least flown QR routes, taken from the routes table, least flown first."""
    source_obj, period_obj, filters = await _resolve_inputs(
        source_name=source,
        period_label=period,
        date_from=date_from,
        date_to=date_to,
        aircraft_type_id=aircraft_type_id,
        airport=airport,
        operation=operation,
        codeshare=codeshare,
        response_format=response_format,
        figure_name="route_gaps",
    )
    eff_page, eff_page_size = _page_params(response_format, page, page_size)
    figure = await _calculate(source_obj.route_gaps(
        db, period_obj, filters, page=eff_page, page_size=eff_page_size
    ))
    return await _respond(
        source=source_obj,
        period=period_obj,
        filters=filters,
        order_by=None,
        page=page,
        page_size=page_size,
        response_format=response_format,
        figure_slug="routes-gaps",
        figure=figure,
        figure_name="route_gaps",
        db=db,
    )


@router.get("/flights-per-day", response_model=FlightsPerDayEnvelope)
async def get_flights_per_day(
    db: AsyncSession = Depends(get_db),
    staff: Pilot = Depends(get_current_staff),
    source: str = Query("pireps"),
    period: str = Query(DEFAULT_PERIOD),
    date_from: date | None = Query(None, alias="from"),
    date_to: date | None = Query(None, alias="to"),
    aircraft_type_id: int | None = Query(None),
    airport: str | None = Query(None),
    operation: str = Query("all"),
    codeshare: str = Query("all"),
    response_format: str = Query("json", alias="format"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=366),
):
    """Flights per UTC date in the period, zero-flight days gap-filled."""
    source_obj, period_obj, filters = await _resolve_inputs(
        source_name=source,
        period_label=period,
        date_from=date_from,
        date_to=date_to,
        aircraft_type_id=aircraft_type_id,
        airport=airport,
        operation=operation,
        codeshare=codeshare,
        response_format=response_format,
        figure_name="flights_per_day",
    )
    eff_page, eff_page_size = _page_params(response_format, page, page_size)
    figure = await _calculate(source_obj.flights_per_day(
        db, period_obj, filters, page=eff_page, page_size=eff_page_size
    ))
    return await _respond(
        source=source_obj,
        period=period_obj,
        filters=filters,
        order_by=None,
        page=page,
        page_size=page_size,
        response_format=response_format,
        figure_slug="flights-per-day",
        figure=figure,
        figure_name="flights_per_day",
        db=db,
    )


@router.get("/pilots/leaderboard", response_model=PilotLeaderboardEnvelope)
async def get_pilot_leaderboard(
    db: AsyncSession = Depends(get_db),
    staff: Pilot = Depends(get_current_staff),
    source: str = Query("pireps"),
    period: str = Query(DEFAULT_PERIOD),
    date_from: date | None = Query(None, alias="from"),
    date_to: date | None = Query(None, alias="to"),
    aircraft_type_id: int | None = Query(None),
    airport: str | None = Query(None),
    operation: str = Query("all"),
    codeshare: str = Query("all"),
    order_by: str = Query("hours"),
    response_format: str = Query("json", alias="format"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
):
    """Pilot activity leaderboard; a dual-pilot flight counts once per each pilot."""
    source_obj, period_obj, filters = await _resolve_inputs(
        source_name=source,
        period_label=period,
        date_from=date_from,
        date_to=date_to,
        aircraft_type_id=aircraft_type_id,
        airport=airport,
        operation=operation,
        codeshare=codeshare,
        response_format=response_format,
        figure_name="pilot_leaderboard",
        order_by=order_by,
        order_values=LEADERBOARD_ORDERS,
    )
    eff_page, eff_page_size = _page_params(response_format, page, page_size)
    figure = await _calculate(source_obj.pilot_leaderboard(
        db, period_obj, filters, order_by=order_by, page=eff_page, page_size=eff_page_size
    ))
    return await _respond(
        source=source_obj,
        period=period_obj,
        filters=filters,
        order_by=order_by,
        page=page,
        page_size=page_size,
        response_format=response_format,
        figure_slug="pilots-leaderboard",
        figure=figure,
        figure_name="pilot_leaderboard",
        db=db,
    )


@router.get("/aircraft/utilisation", response_model=AircraftUtilisationEnvelope)
async def get_aircraft_utilisation(
    db: AsyncSession = Depends(get_db),
    staff: Pilot = Depends(get_current_staff),
    source: str = Query("pireps"),
    period: str = Query(DEFAULT_PERIOD),
    date_from: date | None = Query(None, alias="from"),
    date_to: date | None = Query(None, alias="to"),
    aircraft_type_id: int | None = Query(None),
    airport: str | None = Query(None),
    operation: str = Query("all"),
    codeshare: str = Query("all"),
    order_by: str = Query("hours"),
    response_format: str = Query("json", alias="format"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
):
    """Fleet utilisation by matching a live registration in pireps.flightnum."""
    source_obj, period_obj, filters = await _resolve_inputs(
        source_name=source,
        period_label=period,
        date_from=date_from,
        date_to=date_to,
        aircraft_type_id=aircraft_type_id,
        airport=airport,
        operation=operation,
        codeshare=codeshare,
        response_format=response_format,
        figure_name="aircraft_utilisation",
        order_by=order_by,
        order_values=UTILISATION_ORDERS,
    )
    eff_page, eff_page_size = _page_params(response_format, page, page_size)
    figure = await _calculate(source_obj.aircraft_utilisation(
        db, period_obj, filters, order_by=order_by, page=eff_page, page_size=eff_page_size
    ))
    return await _respond(
        source=source_obj,
        period=period_obj,
        filters=filters,
        order_by=order_by,
        page=page,
        page_size=page_size,
        response_format=response_format,
        figure_slug="aircraft-utilisation",
        figure=figure,
        figure_name="aircraft_utilisation",
        db=db,
    )


@router.get("/aircraft/by-day", response_model=FlightLogAircraftByDayEnvelope)
async def get_aircraft_by_day(
    db: AsyncSession = Depends(get_db),
    staff: Pilot = Depends(get_current_staff),
    source: str = Query(FlightLogStatisticsSource.name),
    period: str = Query(DEFAULT_PERIOD),
    date_from: date | None = Query(None, alias="from"),
    date_to: date | None = Query(None, alias="to"),
    aircraft_type_id: int | None = Query(None),
    airport: str | None = Query(None),
    operation: str = Query("all"),
    codeshare: str = Query("all"),
    response_format: str = Query("json", alias="format"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
):
    """Each fleet aircraft's flights on each date (flight log only)."""
    source_obj, period_obj, filters = await _resolve_inputs(
        source_name=source,
        period_label=period,
        date_from=date_from,
        date_to=date_to,
        aircraft_type_id=aircraft_type_id,
        airport=airport,
        operation=operation,
        codeshare=codeshare,
        response_format=response_format,
        figure_name="aircraft_by_day",
    )
    figure = await _calculate(source_obj.aircraft_by_day(
        db, period_obj, filters, page=page, page_size=page_size
    ))
    return await _respond(
        source=source_obj,
        period=period_obj,
        filters=filters,
        order_by=None,
        page=page,
        page_size=page_size,
        response_format=response_format,
        figure_slug="aircraft-by-day",
        figure=figure,
        figure_name="aircraft_by_day",
        db=db,
    )


@router.get("/weekday-hours", response_model=FlightLogWeekdayHoursEnvelope)
async def get_weekday_hours(
    db: AsyncSession = Depends(get_db),
    staff: Pilot = Depends(get_current_staff),
    source: str = Query(FlightLogStatisticsSource.name),
    period: str = Query(DEFAULT_PERIOD),
    date_from: date | None = Query(None, alias="from"),
    date_to: date | None = Query(None, alias="to"),
    aircraft_type_id: int | None = Query(None),
    airport: str | None = Query(None),
    operation: str = Query("all"),
    codeshare: str = Query("all"),
    response_format: str = Query("json", alias="format"),
):
    """Takeoffs and landings by weekday and UTC hour, all 168 cells (flight log only)."""
    source_obj, period_obj, filters = await _resolve_inputs(
        source_name=source,
        period_label=period,
        date_from=date_from,
        date_to=date_to,
        aircraft_type_id=aircraft_type_id,
        airport=airport,
        operation=operation,
        codeshare=codeshare,
        response_format=response_format,
        figure_name="weekday_hours",
    )
    figure = await _calculate(source_obj.weekday_hours(db, period_obj, filters))
    return await _respond(
        source=source_obj,
        period=period_obj,
        filters=filters,
        order_by=None,
        page=1,
        page_size=figure.total,
        response_format=response_format,
        figure_slug="weekday-hours",
        figure=figure,
        figure_name="weekday_hours",
        db=db,
    )
