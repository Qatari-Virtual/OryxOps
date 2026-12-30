"""Staff statistics service (TASK-8.4, part of #190).

Period resolution, the shared filter model, the statistics source abstraction
and the PIREP-backed source, aggregated in SQL with a 5-minute in-memory cache.
The Infinite Flight flight-log source (OryxGate #108, GATE-12) will implement
the same source interface later. See docs/staff-statistics-spec.md.

Counting rules (short form, long form in the spec):
- Only accepted PIREPs count (``pireps.status = 1``).
- A flight is a distinct (flightnum, departure, arrival, date) identity, so a
  dual-pilot filing (two rows, same identity) counts once per route and once
  per each pilot.
- ``pireps.flighttime`` is seconds with the VA multiplier already applied:
  every hour figure is a *credited hour*, never a block hour.
- No ``if_aircraft_id`` / ``if_flight_id`` columns exist yet (#189) and none are
  queried here; aircraft utilisation matches fleet registrations in
  ``pireps.flightnum``.
"""

from __future__ import annotations

import time
from abc import ABC, abstractmethod
from collections import OrderedDict
from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Any

from sqlalchemy import String, distinct, func, literal, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.live_models import Aircraft, LiveAircraft, Pilot, Pirep, Route

# ---------------------------------------------------------------------------
# Vocabulary shared with the API layer
# ---------------------------------------------------------------------------

PERIOD_LABELS = (
    "this_week",
    "last_7_days",
    "this_month",
    "last_30_days",
    "last_90_days",
    "year",
    "custom",
)
DEFAULT_PERIOD = "last_30_days"

OPERATIONS = ("all", "passenger", "cargo")
CODESHARE_MODES = ("all", "own", "codeshare")
LEADERBOARD_ORDERS = ("hours", "flights", "routes", "aircraft_types")
UTILISATION_ORDERS = ("hours", "flights", "registration")

ACCEPTED_STATUS = 1
PENDING_STATUS = 0

#: Source that is designed for (OryxGate #108) but not implemented yet.
DEFERRED_SOURCE = "if_flight_log"

CREDITED_HOUR_LABEL = "credited_hour"

CREDITED_HOURS_NOTE = (
    "pireps.flighttime is stored in seconds with the VA multiplier already "
    "applied (OryxOps writes 1.5x, halved per pilot on dual-pilot flights); "
    "these are credited hours, not block hours."
)


class UnknownStatisticsSource(ValueError):
    """Raised when a source name is not in the registry."""


class StatisticsSourceUnavailable(LookupError):
    """Raised when a designed source has not landed yet (OryxGate #108)."""


# ---------------------------------------------------------------------------
# Periods (UTC, weeks start Monday)
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class ResolvedPeriod:
    """Current and previous period windows. Previous = equal length, immediately before."""

    label: str
    start: date
    end: date
    prev_start: date
    prev_end: date

    @property
    def length_days(self) -> int:
        return (self.end - self.start).days + 1

    def key(self) -> tuple[str, str, str, str, str]:
        return (
            self.label,
            self.start.isoformat(),
            self.end.isoformat(),
            self.prev_start.isoformat(),
            self.prev_end.isoformat(),
        )


def resolve_period(
    label: str,
    today: date,
    date_from: date | None = None,
    date_to: date | None = None,
) -> ResolvedPeriod:
    """Resolve a period label (or explicit custom range) against ``today`` (UTC).

    The previous period is the equal-length window immediately before the
    current one, so partial calendar periods (week/month/year to date) compare
    against the matching days of the previous period.
    """
    if label == "custom":
        if date_from is None or date_to is None:
            raise ValueError("period=custom requires from and to dates")
        if date_from > date_to:
            raise ValueError("from must not be after to")
        start, end = date_from, date_to
    elif label == "this_week":
        start, end = today - timedelta(days=today.weekday()), today
    elif label == "last_7_days":
        start, end = today - timedelta(days=6), today
    elif label == "this_month":
        start, end = today.replace(day=1), today
    elif label == "last_30_days":
        start, end = today - timedelta(days=29), today
    elif label == "last_90_days":
        start, end = today - timedelta(days=89), today
    elif label == "year":
        start, end = today.replace(month=1, day=1), today
    else:
        raise ValueError(f"unknown period '{label}'; expected one of {PERIOD_LABELS}")

    length = timedelta(days=(end - start).days + 1)
    return ResolvedPeriod(label=label, start=start, end=end, prev_start=start - length, prev_end=end - length)


# ---------------------------------------------------------------------------
# Filters
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class StatsFilters:
    """PIREP-level filters shared by every figure (docs/staff-statistics-spec.md §3)."""

    aircraft_type_id: int | None = None
    airport: str | None = None
    operation: str = "all"
    codeshare: str = "all"

    def __post_init__(self) -> None:
        if self.operation not in OPERATIONS:
            raise ValueError(f"operation must be one of {OPERATIONS}")
        if self.codeshare not in CODESHARE_MODES:
            raise ValueError(f"codeshare must be one of {CODESHARE_MODES}")
        if self.airport is not None:
            object.__setattr__(self, "airport", self.airport.strip().upper())

    def key(self) -> tuple[Any, ...]:
        return (self.aircraft_type_id, self.airport, self.operation, self.codeshare)


# ---------------------------------------------------------------------------
# Result shape
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class FigurePage:
    """One page of a figure plus its total row count and figure-level extras."""

    items: list[dict[str, Any]]
    total: int
    extra: dict[str, Any] = field(default_factory=dict)


# ---------------------------------------------------------------------------
# In-memory cache (5-minute TTL per issue #190)
# ---------------------------------------------------------------------------

_CACHE_TTL_SECONDS = 300.0
_CACHE_MAX_ENTRIES = 512
_cache: "OrderedDict[tuple[Any, ...], tuple[float, FigurePage]]" = OrderedDict()


def clear_statistics_cache() -> None:
    """Drop every cached figure (tests and operational resets)."""
    _cache.clear()


def _cache_get(key: tuple[Any, ...]) -> FigurePage | None:
    hit = _cache.get(key)
    if hit is None:
        return None
    stored_at, value = hit
    if time.monotonic() - stored_at > _CACHE_TTL_SECONDS:
        _cache.pop(key, None)
        return None
    return value


def _cache_put(key: tuple[Any, ...], value: FigurePage) -> None:
    _cache[key] = (time.monotonic(), value)
    while len(_cache) > _CACHE_MAX_ENTRIES:
        _cache.popitem(last=False)


# ---------------------------------------------------------------------------
# Source abstraction
# ---------------------------------------------------------------------------


class StatisticsSource(ABC):
    """One statistics data source. Figures are shapes, not SQL.

    The PIREP source is implemented here; the Infinite Flight flight-log source
    (OryxGate #108) implements the same methods later, fetching on demand and
    filling ``fetched_at`` / ``complete`` / ``data_starts_on`` from the
    gateway's metadata while obeying the Infinite Flight data rules.
    """

    name: str
    label: str

    @abstractmethod
    async def response_metadata(self, db: AsyncSession, period: ResolvedPeriod) -> dict[str, Any]:
        """Envelope metadata: ``data_starts_on``, ``complete``, ``fetched_at``."""

    @abstractmethod
    async def route_ranking(
        self,
        db: AsyncSession,
        period: ResolvedPeriod,
        filters: StatsFilters,
        *,
        page: int,
        page_size: int,
    ) -> FigurePage:
        """Most-flown city pairs."""

    @abstractmethod
    async def route_gaps(
        self,
        db: AsyncSession,
        period: ResolvedPeriod,
        filters: StatsFilters,
        *,
        page: int,
        page_size: int,
    ) -> FigurePage:
        """Never or least flown routes, taken from the ``routes`` table."""

    @abstractmethod
    async def flights_per_day(
        self,
        db: AsyncSession,
        period: ResolvedPeriod,
        filters: StatsFilters,
        *,
        page: int,
        page_size: int,
    ) -> FigurePage:
        """Flights per UTC date in the period, zero days gap-filled."""

    @abstractmethod
    async def pilot_leaderboard(
        self,
        db: AsyncSession,
        period: ResolvedPeriod,
        filters: StatsFilters,
        *,
        order_by: str,
        page: int,
        page_size: int,
    ) -> FigurePage:
        """Pilot activity ranking."""

    @abstractmethod
    async def aircraft_utilisation(
        self,
        db: AsyncSession,
        period: ResolvedPeriod,
        filters: StatsFilters,
        *,
        order_by: str,
        page: int,
        page_size: int,
    ) -> FigurePage:
        """Fleet utilisation, every ``live_aircraft`` row included."""


# ---------------------------------------------------------------------------
# PIREP source: SQL helpers
# ---------------------------------------------------------------------------


def _flightnum_upper() -> Any:
    return func.upper(func.trim(Pirep.flightnum))


def _cargo_expr() -> Any:
    """Cargo callsigns: ``QC<digits> <registration>`` or default ``QTR8<manifest>``."""
    upper = _flightnum_upper()
    return or_(upper.like("QC%"), upper.like("QTR8%"))


def _codeshare_exists() -> Any:
    """A PIREP is codeshare flying when a codeshare route row matches its city pair."""
    return (
        select(Route.id)
        .where(Route.dep == Pirep.departure, Route.arr == Pirep.arrival, Route.codeshare != 0)
        .exists()
    )


def _pirep_clauses(
    start: date,
    end: date,
    filters: StatsFilters,
    *,
    include_codeshare: bool = True,
) -> list[Any]:
    """WHERE clauses for accepted PIREPs inside a window with filters applied."""
    clauses: list[Any] = [
        Pirep.status == ACCEPTED_STATUS,
        Pirep.date >= start,
        Pirep.date <= end,
    ]
    if filters.aircraft_type_id is not None:
        clauses.append(Pirep.aircraftid == filters.aircraft_type_id)
    if filters.airport:
        clauses.append(or_(Pirep.departure == filters.airport, Pirep.arrival == filters.airport))
    if filters.operation == "cargo":
        clauses.append(_cargo_expr())
    elif filters.operation == "passenger":
        # NULL flight numbers cannot match the cargo pattern; keep them here.
        clauses.append(or_(Pirep.flightnum.is_(None), ~_cargo_expr()))
    if include_codeshare and filters.codeshare == "codeshare":
        clauses.append(_codeshare_exists())
    elif include_codeshare and filters.codeshare == "own":
        clauses.append(~_codeshare_exists())
    return clauses


def _flight_identity() -> Any:
    """A flight = distinct (flightnum, departure, arrival, date) among accepted PIREPs."""
    flightnum = func.coalesce(func.trim(Pirep.flightnum), "")
    return (
        flightnum.concat("|")
        .concat(Pirep.departure)
        .concat("|")
        .concat(Pirep.arrival)
        .concat("|")
        .concat(func.cast(Pirep.date, String))
    )


def _pair_key() -> Any:
    return Pirep.departure.concat("|").concat(Pirep.arrival)


def _credited_hours(seconds: Any) -> float:
    return round(float(seconds or 0) / 3600.0, 1)


# ---------------------------------------------------------------------------
# PIREP source implementation
# ---------------------------------------------------------------------------


class PirepStatisticsSource(StatisticsSource):
    """Every figure, aggregated in SQL from accepted PIREPs."""

    name = "pireps"
    label = "Accepted PIREPs"

    # -- envelope ------------------------------------------------------

    async def response_metadata(self, db: AsyncSession, period: ResolvedPeriod) -> dict[str, Any]:
        starts = await db.execute(
            select(func.min(Pirep.date)).where(Pirep.status == ACCEPTED_STATUS)
        )
        data_starts_on = starts.scalar_one_or_none()
        window_start = min(period.start, period.prev_start)
        window_end = max(period.end, period.prev_end)
        pending = await db.execute(
            select(
                select(Pirep.id)
                .where(
                    Pirep.status == PENDING_STATUS,
                    Pirep.date >= window_start,
                    Pirep.date <= window_end,
                )
                .exists()
            )
        )
        return {
            "data_starts_on": data_starts_on,
            "complete": pending.scalar_one() == 0,
            "fetched_at": None,
        }

    # -- figures -------------------------------------------------------

    async def route_ranking(
        self,
        db: AsyncSession,
        period: ResolvedPeriod,
        filters: StatsFilters,
        *,
        page: int,
        page_size: int,
    ) -> FigurePage:
        key = (self.name, "route_ranking", period.key(), filters.key(), page, page_size)
        cached = _cache_get(key)
        if cached is not None:
            return cached
        value = await self._route_ranking(db, period, filters, page=page, page_size=page_size)
        _cache_put(key, value)
        return value

    async def _route_ranking(
        self,
        db: AsyncSession,
        period: ResolvedPeriod,
        filters: StatsFilters,
        *,
        page: int,
        page_size: int,
    ) -> FigurePage:
        clauses = _pirep_clauses(period.start, period.end, filters)
        flights = func.count(distinct(_flight_identity()))
        seconds = func.sum(Pirep.flighttime)
        pilots = func.count(distinct(Pirep.pilotid))

        rows = await db.execute(
            select(Pirep.departure, Pirep.arrival, flights, seconds, pilots)
            .where(*clauses)
            .group_by(Pirep.departure, Pirep.arrival)
            .order_by(flights.desc(), seconds.desc(), Pirep.departure.asc(), Pirep.arrival.asc())
            .limit(page_size)
            .offset((page - 1) * page_size)
        )
        total_res = await db.execute(
            select(func.count(distinct(_pair_key()))).where(*clauses)
        )
        total = total_res.scalar_one()

        route_meta = await self._route_metadata(db)
        prev_map = await self._pair_aggregates(
            db, period.prev_start, period.prev_end, filters
        )

        items: list[dict[str, Any]] = []
        for departure, arrival, flight_count, seconds_sum, pilot_count in rows.all():
            prev = prev_map.get((departure, arrival), (0, 0, 0))
            meta = route_meta.get((departure, arrival), {"ids": [], "numbers": [], "codeshare": False})
            items.append(
                {
                    "departure": departure,
                    "arrival": arrival,
                    "flights": flight_count,
                    "credited_hours": _credited_hours(seconds_sum),
                    "pilots": pilot_count,
                    "prev_flights": prev[0],
                    "prev_credited_hours": _credited_hours(prev[1]),
                    "prev_pilots": prev[2],
                    "scheduled": bool(meta["ids"]),
                    "codeshare": meta["codeshare"],
                    "route_ids": meta["ids"],
                    "route_numbers": meta["numbers"],
                }
            )
        return FigurePage(items=items, total=total)

    async def route_gaps(
        self,
        db: AsyncSession,
        period: ResolvedPeriod,
        filters: StatsFilters,
        *,
        page: int,
        page_size: int,
    ) -> FigurePage:
        key = (self.name, "route_gaps", period.key(), filters.key(), page, page_size)
        cached = _cache_get(key)
        if cached is not None:
            return cached
        value = await self._route_gaps(db, period, filters, page=page, page_size=page_size)
        _cache_put(key, value)
        return value

    async def _route_gaps(
        self,
        db: AsyncSession,
        period: ResolvedPeriod,
        filters: StatsFilters,
        *,
        page: int,
        page_size: int,
    ) -> FigurePage:
        route_stmt = select(Route).order_by(Route.id)
        if filters.codeshare == "own":
            route_stmt = route_stmt.where(Route.codeshare == 0)
        elif filters.codeshare == "codeshare":
            route_stmt = route_stmt.where(Route.codeshare != 0)
        routes_res = await db.execute(route_stmt)
        routes = routes_res.scalars().all()

        # The codeshare filter applies to the route rows here, not the PIREPs.
        current_map = await self._pair_aggregates(
            db,
            period.start,
            period.end,
            filters,
            include_codeshare=False,
        )
        prev_map = await self._pair_aggregates(
            db,
            period.prev_start,
            period.prev_end,
            filters,
            include_codeshare=False,
        )
        ever_map = await self._pair_aggregates(db, None, None, StatsFilters())

        items: list[dict[str, Any]] = []
        for route in routes:
            pair = (route.dep, route.arr)
            current = current_map.get(pair, (0, 0, 0))
            prev = prev_map.get(pair, (0, 0, 0))
            ever = ever_map.get(pair, (0, 0, 0))
            items.append(
                {
                    "route_id": route.id,
                    "fltnum": route.fltnum,
                    "departure": route.dep,
                    "arrival": route.arr,
                    "codeshare": bool(route.codeshare),
                    "flights": current[0],
                    "credited_hours": _credited_hours(current[1]),
                    "pilots": current[2],
                    "prev_flights": prev[0],
                    "prev_credited_hours": _credited_hours(prev[1]),
                    "ever_flown": ever[0] > 0,
                }
            )
        items.sort(
            key=lambda i: (
                i["flights"],
                i["credited_hours"],
                i["departure"],
                i["arrival"],
                i["route_id"],
            )
        )
        total = len(items)
        start = (page - 1) * page_size
        return FigurePage(items=items[start : start + page_size], total=total)

    async def flights_per_day(
        self,
        db: AsyncSession,
        period: ResolvedPeriod,
        filters: StatsFilters,
        *,
        page: int,
        page_size: int,
    ) -> FigurePage:
        key = (self.name, "flights_per_day", period.key(), filters.key(), page, page_size)
        cached = _cache_get(key)
        if cached is not None:
            return cached
        value = await self._flights_per_day(db, period, filters, page=page, page_size=page_size)
        _cache_put(key, value)
        return value

    async def _flights_per_day(
        self,
        db: AsyncSession,
        period: ResolvedPeriod,
        filters: StatsFilters,
        *,
        page: int,
        page_size: int,
    ) -> FigurePage:
        def day_query(start: date, end: date) -> Any:
            clauses = _pirep_clauses(start, end, filters)
            return (
                select(
                    Pirep.date,
                    func.count(distinct(_flight_identity())),
                    func.sum(Pirep.flighttime),
                    func.count(distinct(Pirep.pilotid)),
                )
                .where(*clauses)
                .group_by(Pirep.date)
            )

        current_rows = await db.execute(day_query(period.start, period.end))
        current = {
            row[0]: (row[1], row[2], row[3]) for row in current_rows.all()
        }
        prev_rows = await db.execute(day_query(period.prev_start, period.prev_end))
        prev = {row[0]: (row[1], row[2]) for row in prev_rows.all()}

        shift = timedelta(days=period.length_days)
        items: list[dict[str, Any]] = []
        day = period.start
        while day <= period.end:
            flights, seconds, pilots = current.get(day, (0, 0, 0))
            prev_flights, prev_seconds = prev.get(day - shift, (0, 0))
            items.append(
                {
                    "date": day,
                    "flights": flights,
                    "credited_hours": _credited_hours(seconds),
                    "pilots": pilots,
                    "prev_flights": prev_flights,
                    "prev_credited_hours": _credited_hours(prev_seconds),
                }
            )
            day += timedelta(days=1)
        total = len(items)
        start = (page - 1) * page_size
        return FigurePage(items=items[start : start + page_size], total=total)

    async def pilot_leaderboard(
        self,
        db: AsyncSession,
        period: ResolvedPeriod,
        filters: StatsFilters,
        *,
        order_by: str,
        page: int,
        page_size: int,
    ) -> FigurePage:
        key = (
            self.name,
            "pilot_leaderboard",
            period.key(),
            filters.key(),
            order_by,
            page,
            page_size,
        )
        cached = _cache_get(key)
        if cached is not None:
            return cached
        value = await self._pilot_leaderboard(
            db, period, filters, order_by=order_by, page=page, page_size=page_size
        )
        _cache_put(key, value)
        return value

    async def _pilot_leaderboard(
        self,
        db: AsyncSession,
        period: ResolvedPeriod,
        filters: StatsFilters,
        *,
        order_by: str,
        page: int,
        page_size: int,
    ) -> FigurePage:
        clauses = _pirep_clauses(period.start, period.end, filters)
        flights = func.count(distinct(_flight_identity()))
        seconds = func.sum(Pirep.flighttime)
        routes = func.count(distinct(_pair_key()))
        types = func.count(distinct(Pirep.aircraftid))

        order_column = {
            "hours": seconds,
            "flights": flights,
            "routes": routes,
            "aircraft_types": types,
        }[order_by]

        rows = await db.execute(
            select(Pirep.pilotid, Pilot.callsign, Pilot.name, flights, seconds, routes, types)
            .join(Pilot, Pilot.id == Pirep.pilotid)
            .where(*clauses)
            .group_by(Pirep.pilotid, Pilot.callsign, Pilot.name)
            .order_by(order_column.desc(), Pirep.pilotid.asc())
            .limit(page_size)
            .offset((page - 1) * page_size)
        )
        total_res = await db.execute(
            select(func.count(distinct(Pirep.pilotid))).where(*clauses)
        )
        total = total_res.scalar_one()

        prev_clauses = _pirep_clauses(period.prev_start, period.prev_end, filters)
        prev_rows = await db.execute(
            select(
                Pirep.pilotid,
                func.count(distinct(_flight_identity())),
                func.sum(Pirep.flighttime),
            )
            .where(*prev_clauses)
            .group_by(Pirep.pilotid)
        )
        prev_map = {row[0]: (row[1], row[2]) for row in prev_rows.all()}

        items: list[dict[str, Any]] = []
        for pilot_id, callsign, name, flight_count, seconds_sum, route_count, type_count in rows.all():
            prev_flights, prev_seconds = prev_map.get(pilot_id, (0, 0))
            items.append(
                {
                    "pilot_id": pilot_id,
                    "callsign": callsign,
                    "name": name,
                    "flights": flight_count,
                    "credited_hours": _credited_hours(seconds_sum),
                    "routes": route_count,
                    "aircraft_types": type_count,
                    "prev_flights": prev_flights,
                    "prev_credited_hours": _credited_hours(prev_seconds),
                    "newly_active": prev_flights == 0,
                }
            )
        return FigurePage(items=items, total=total)

    async def aircraft_utilisation(
        self,
        db: AsyncSession,
        period: ResolvedPeriod,
        filters: StatsFilters,
        *,
        order_by: str,
        page: int,
        page_size: int,
    ) -> FigurePage:
        key = (
            self.name,
            "aircraft_utilisation",
            period.key(),
            filters.key(),
            order_by,
            page,
            page_size,
        )
        cached = _cache_get(key)
        if cached is not None:
            return cached
        value = await self._aircraft_utilisation(
            db, period, filters, order_by=order_by, page=page, page_size=page_size
        )
        _cache_put(key, value)
        return value

    async def _aircraft_utilisation(
        self,
        db: AsyncSession,
        period: ResolvedPeriod,
        filters: StatsFilters,
        *,
        order_by: str,
        page: int,
        page_size: int,
    ) -> FigurePage:
        fleet_rows = await db.execute(
            select(
                LiveAircraft.id,
                LiveAircraft.registration,
                LiveAircraft.aircraft_type_id,
                Aircraft.icao,
                Aircraft.name,
            )
            .join(Aircraft, Aircraft.id == LiveAircraft.aircraft_type_id)
            .order_by(LiveAircraft.id)
        )
        fleet = fleet_rows.all()

        def matched_query(start: date, end: date) -> Any:
            clauses = _pirep_clauses(start, end, filters)
            return (
                select(
                    LiveAircraft.id,
                    func.count(distinct(_flight_identity())),
                    func.sum(Pirep.flighttime),
                    func.count(distinct(Pirep.pilotid)),
                    func.count(distinct(Pirep.date)),
                )
                .select_from(Pirep)
                .join(LiveAircraft, self._registration_match())
                .where(*clauses)
                .group_by(LiveAircraft.id)
            )

        current_rows = await db.execute(matched_query(period.start, period.end))
        current = {row[0]: (row[1], row[2], row[3], row[4]) for row in current_rows.all()}
        prev_rows = await db.execute(matched_query(period.prev_start, period.prev_end))
        prev = {row[0]: (row[1], row[2]) for row in prev_rows.all()}

        unmatched_rows = await db.execute(
            select(func.count(distinct(_flight_identity())), func.sum(Pirep.flighttime))
            .where(
                *_pirep_clauses(period.start, period.end, filters),
                ~select(LiveAircraft.id).where(self._registration_match()).exists(),
            )
        )
        unmatched_flights, unmatched_seconds = unmatched_rows.one()

        period_days = period.length_days
        items: list[dict[str, Any]] = []
        for aircraft_id, registration, type_id, type_icao, type_name in fleet:
            flights, seconds, pilots, days_flown = current.get(aircraft_id, (0, 0, 0, 0))
            prev_flights, prev_seconds = prev.get(aircraft_id, (0, 0))
            items.append(
                {
                    "aircraft_id": aircraft_id,
                    "registration": registration,
                    "aircraft_type_id": type_id,
                    "aircraft_type_icao": type_icao,
                    "aircraft_type_name": type_name,
                    "flights": flights,
                    "credited_hours": _credited_hours(seconds),
                    "pilots": pilots,
                    "days_flown": days_flown,
                    "days_idle": max(0, period_days - days_flown),
                    "prev_flights": prev_flights,
                    "prev_credited_hours": _credited_hours(prev_seconds),
                }
            )
        if order_by == "registration":
            items.sort(key=lambda i: (i["registration"], i["aircraft_id"]))
        else:
            metric = {"hours": "credited_hours", "flights": "flights"}[order_by]
            items.sort(key=lambda i: (-i[metric], i["aircraft_id"]))

        total = len(items)
        start = (page - 1) * page_size
        extra: dict[str, Any] = {}
        if unmatched_flights:
            extra["unmatched"] = {
                "flights": unmatched_flights,
                "credited_hours": _credited_hours(unmatched_seconds),
            }
        return FigurePage(items=items[start : start + page_size], total=total, extra=extra)

    # -- helpers -------------------------------------------------------

    @staticmethod
    def _registration_match() -> Any:
        """A PIREP belongs to a live aircraft when its trimmed, upper-cased
        flight number equals the registration or ends with " <registration>"
        (the cargo callsign form ``QC<digits> <registration>``)."""
        flightnum = _flightnum_upper()
        registration = func.upper(LiveAircraft.registration)
        return or_(
            flightnum == registration,
            flightnum.like(literal("% ").concat(registration)),
        )

    async def _pair_aggregates(
        self,
        db: AsyncSession,
        start: date | None,
        end: date | None,
        filters: StatsFilters,
        *,
        include_codeshare: bool = True,
    ) -> dict[tuple[str, str], tuple[int, int, int]]:
        """(departure, arrival) -> (flights, seconds, pilots) over a window."""
        clauses: list[Any] = [Pirep.status == ACCEPTED_STATUS]
        if start is not None:
            clauses.append(Pirep.date >= start)
        if end is not None:
            clauses.append(Pirep.date <= end)
        if filters.aircraft_type_id is not None:
            clauses.append(Pirep.aircraftid == filters.aircraft_type_id)
        if filters.airport:
            clauses.append(or_(Pirep.departure == filters.airport, Pirep.arrival == filters.airport))
        if filters.operation == "cargo":
            clauses.append(_cargo_expr())
        elif filters.operation == "passenger":
            clauses.append(or_(Pirep.flightnum.is_(None), ~_cargo_expr()))
        if include_codeshare and filters.codeshare == "codeshare":
            clauses.append(_codeshare_exists())
        elif include_codeshare and filters.codeshare == "own":
            clauses.append(~_codeshare_exists())

        rows = await db.execute(
            select(
                Pirep.departure,
                Pirep.arrival,
                func.count(distinct(_flight_identity())),
                func.sum(Pirep.flighttime),
                func.count(distinct(Pirep.pilotid)),
            )
            .where(*clauses)
            .group_by(Pirep.departure, Pirep.arrival)
        )
        return {
            (row[0], row[1]): (row[2], row[3], row[4]) for row in rows.all()
        }

    async def _route_metadata(self, db: AsyncSession) -> dict[tuple[str, str], dict[str, Any]]:
        """(dep, arr) -> route ids, flight number strings and codeshare flag."""
        rows = await db.execute(select(Route).order_by(Route.id))
        meta: dict[tuple[str, str], dict[str, Any]] = {}
        for route in rows.scalars().all():
            pair = (route.dep, route.arr)
            entry = meta.setdefault(pair, {"ids": [], "numbers": [], "codeshare": False})
            entry["ids"].append(route.id)
            if route.fltnum:
                entry["numbers"].append(route.fltnum)
            if route.codeshare:
                entry["codeshare"] = True
        return meta


# ---------------------------------------------------------------------------
# Registry
# ---------------------------------------------------------------------------

_SOURCES: dict[str, StatisticsSource] = {}


def register_statistics_source(source: StatisticsSource) -> None:
    _SOURCES[source.name] = source


register_statistics_source(PirepStatisticsSource())


def get_statistics_source(name: str) -> StatisticsSource:
    """Look a source up by name, with clear errors for unknown/deferred ones."""
    try:
        return _SOURCES[name]
    except KeyError as exc:
        if name == DEFERRED_SOURCE:
            raise StatisticsSourceUnavailable(
                "Source 'if_flight_log' (Infinite Flight flight log) is not "
                "available yet; it arrives with Qatari-Virtual/OryxGate#108 "
                "(GATE-12). Use source=pireps."
            ) from exc
        raise UnknownStatisticsSource(
            f"unknown statistics source '{name}'; available: {sorted(_SOURCES)}"
        ) from exc
