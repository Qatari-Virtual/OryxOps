"""Staff statistics service (TASK-8.4, part of #190).

Period resolution, the shared filter model, the statistics source abstraction
and the PIREP-backed source, aggregated in SQL with a 5-minute in-memory cache.
The Infinite Flight flight-log source implements the same source interface in
``flight_log_statistics.py`` (in memory only). See docs/staff-statistics-spec.md.

Counting rules (short form, long form in the spec):
- Only accepted PIREPs count (``pireps.status = 1``).
- A flight is a distinct (flightnum, departure, arrival, date) identity, so a
  dual-pilot filing (two rows, same identity) counts once per route and once
  per each pilot.
- ``pireps.flighttime`` is seconds with the VA multiplier already applied:
  every hour figure is a *credited hour*, never a block hour.
- No ``if_aircraft_id`` / ``if_flight_id`` columns exist and none are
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

from sqlalchemy import case, distinct, func, literal, or_, select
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

#: Flight numbers that identify no specific flight: the manual EFB placeholder
#: "CM" and Oryxie's unknown-frame "FLEET". Rows filed under them never merge;
#: each row is its own flight (docs/staff-statistics-spec.md §1.4).
GENERIC_FLIGHTNUMS = ("CM", "FLEET")

HUB_AIRPORT = "OTHH"


def city_pair(departure: str, arrival: str) -> tuple[str, str]:
    """The one name for both directions of a route: the hub first, else A to Z."""
    if arrival == HUB_AIRPORT or (departure != HUB_AIRPORT and arrival < departure):
        return arrival, departure
    return departure, arrival


def _city_pair_columns(fr: Any) -> tuple[Any, Any]:
    """``city_pair`` in SQL."""
    swapped = or_(fr.c.farr == HUB_AIRPORT, (fr.c.fdep != HUB_AIRPORT) & (fr.c.farr < fr.c.fdep))
    return case((swapped, fr.c.farr), else_=fr.c.fdep), case((swapped, fr.c.fdep), else_=fr.c.farr)

#: Guard rails for custom ranges (docs/staff-statistics-spec.md §2). Dates
#: before the VA's first year are rejected outright (and used to overflow the
#: previous-period arithmetic), and ranges are capped at about two years so
#: per-day figures stay bounded. Adjust VA_FIRST_YEAR if the archive goes
#: back further.
VA_FIRST_YEAR = 2019
MAX_CUSTOM_RANGE_DAYS = 731

CREDITED_HOUR_LABEL = "credited_hour"

CREDITED_HOURS_NOTE = (
    "pireps.flighttime is stored in seconds with the VA multiplier already "
    "applied (OryxOps writes 1.5x, halved per pilot on dual-pilot flights); "
    "these are credited hours, not block hours."
)


class UnknownStatisticsSource(ValueError):
    """Raised when a source name is not in the registry."""


class StatisticsSourceUnavailable(LookupError):
    """Raised when a source cannot be read right now (Infinite Flight, OryxGate)."""


class StatisticsRangeRefused(ValueError):
    """Raised when a source refuses a period it does not serve (answers 400)."""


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
        if date_from.year < VA_FIRST_YEAR:
            raise ValueError(f"from must not be before {VA_FIRST_YEAR}, the VA's first year")
        if (date_to - date_from).days + 1 > MAX_CUSTOM_RANGE_DAYS:
            raise ValueError(
                f"custom range must not exceed {MAX_CUSTOM_RANGE_DAYS} days (about two years)"
            )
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

    The router reads the capability attributes below and never branches on a
    source's name.
    """

    name: str
    label: str
    hours_unit: str
    hours_note: str
    #: Figure method names this source can calculate.
    figures: frozenset[str]
    csv_export: bool = False
    response_headers: dict[str, str] = {}
    #: Figure name -> response model, where the items differ from the PIREP ones.
    envelope_models: dict[str, Any] = {}

    async def aircraft_by_day(
        self, db: AsyncSession, period: ResolvedPeriod, filters: StatsFilters, *, page: int, page_size: int
    ) -> FigurePage:
        """Flights of each fleet aircraft on each date of the period."""
        raise NotImplementedError

    async def weekday_hours(
        self, db: AsyncSession, period: ResolvedPeriod, filters: StatsFilters
    ) -> FigurePage:
        """Takeoffs and landings by weekday and UTC hour."""
        raise NotImplementedError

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
        """Never or least flown QR routes, taken from the ``routes`` table."""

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


def _norm_flightnum() -> Any:
    """Trimmed, upper-cased flight number; '' for NULL."""
    return func.coalesce(func.upper(func.trim(Pirep.flightnum)), "")


def _generic_flightnum_cond() -> Any:
    """CM, FLEET and blank flight numbers identify no specific flight."""
    norm = _norm_flightnum()
    return or_(norm == "", norm.in_(GENERIC_FLIGHTNUMS))


def _flight_rows(
    clauses: list[Any],
    *,
    join_live_aircraft: bool = False,
    extra_clauses: list[Any] | None = None,
) -> Any:
    """Derived table: one row per accepted PIREP plus its flight contribution.

    A flight is an identity group (flight number, departure, arrival, UTC
    date). Generic flight numbers (CM, FLEET, NULL/blank) never merge: each
    row is its own flight. A specific identity merges the rows of one shared
    flight (a dual-pilot filing is one flight) but not one pilot's repeat
    filings: the identity counts the maximum rows filed by a single pilot in
    it. Aggregates therefore sum ``flight_contribution`` per group; the pilot
    leaderboard instead counts rows, since every row a pilot filed is one of
    their flights.
    """
    where = [*clauses, *(extra_clauses or [])]
    norm = _norm_flightnum()
    generic = _generic_flightnum_cond()
    # Generic rows partition by their own id so nothing ever merges with them;
    # specific rows carry NULL, which partitions as one value per identity.
    generic_row = case((generic, Pirep.id), else_=None)

    inner_cols = [
        Pirep.id.label("pid"),
        norm.label("fnum"),
        Pirep.departure.label("fdep"),
        Pirep.arrival.label("farr"),
        Pirep.date.label("fdate"),
        Pirep.pilotid.label("fpilotid"),
        Pirep.aircraftid.label("facid"),
        Pirep.flighttime.label("ftime"),
        generic_row.label("generic_row"),
        func.count()
        .over(
            partition_by=[
                norm,
                Pirep.departure,
                Pirep.arrival,
                Pirep.date,
                Pirep.pilotid,
                generic_row,
            ]
        )
        .label("rows_per_pilot"),
    ]
    if join_live_aircraft:
        inner_cols.append(LiveAircraft.id.label("faid"))

    inner = select(*inner_cols).where(*where).select_from(Pirep)
    if join_live_aircraft:
        inner = inner.join(LiveAircraft, _registration_match())
    level1 = inner.subquery("flight_pilot_rows")

    identity_partition = [
        level1.c.fnum,
        level1.c.fdep,
        level1.c.farr,
        level1.c.fdate,
        level1.c.generic_row,
    ]
    level2_cols = [
        level1.c.pid,
        level1.c.fnum,
        level1.c.fdep,
        level1.c.farr,
        level1.c.fdate,
        level1.c.fpilotid,
        level1.c.facid,
        level1.c.ftime,
        level1.c.generic_row,
        func.max(level1.c.rows_per_pilot)
        .over(partition_by=identity_partition)
        .label("identity_flights"),
        func.row_number()
        .over(partition_by=identity_partition, order_by=level1.c.pid)
        .label("identity_row"),
    ]
    if join_live_aircraft:
        level2_cols.append(level1.c.faid)
    level2 = select(*level2_cols).subquery("flight_identity_rows")

    level3_cols = [
        level2.c.pid,
        level2.c.fnum,
        level2.c.fdep,
        level2.c.farr,
        level2.c.fdate,
        level2.c.fpilotid,
        level2.c.facid,
        level2.c.ftime,
        case((level2.c.identity_row == 1, level2.c.identity_flights), else_=0).label(
            "flight_contribution"
        ),
    ]
    if join_live_aircraft:
        level3_cols.append(level2.c.faid)
    return select(*level3_cols).subquery("flight_rows")


def _fr_pair_key(fr: Any) -> Any:
    return fr.c.fdep.concat("|").concat(fr.c.farr)


def _registration_match() -> Any:
    """A PIREP belongs to a live aircraft when its trimmed, upper-cased
    flight number equals the registration or ends with " <registration>"
    (the cargo callsign form ``QC<digits> <registration>``)."""
    flightnum = func.upper(func.trim(Pirep.flightnum))
    registration = func.upper(LiveAircraft.registration)
    return or_(
        flightnum == registration,
        flightnum.like(literal("% ").concat(registration)),
    )


def _credited_hours(seconds: Any) -> float:
    return round(float(seconds or 0) / 3600.0, 1)


# ---------------------------------------------------------------------------
# PIREP source implementation
# ---------------------------------------------------------------------------


class PirepStatisticsSource(StatisticsSource):
    """Every figure, aggregated in SQL from accepted PIREPs."""

    name = "pireps"
    label = "Accepted PIREPs"
    hours_unit = CREDITED_HOUR_LABEL
    hours_note = CREDITED_HOURS_NOTE
    figures = frozenset(
        {"route_ranking", "route_gaps", "flights_per_day", "pilot_leaderboard", "aircraft_utilisation"}
    )
    csv_export = True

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
        def pair_query(start: date, end: date) -> tuple[Any, Any]:
            fr = _flight_rows(_pirep_clauses(start, end, filters))
            first, second = _city_pair_columns(fr)
            query = select(
                first.label("first"),
                second.label("second"),
                func.sum(fr.c.flight_contribution).label("flights"),
                func.sum(fr.c.ftime).label("seconds"),
                func.count(distinct(fr.c.fpilotid)).label("pilots"),
                func.sum(case((fr.c.fdep == second, fr.c.flight_contribution), else_=0)).label("return_flights"),
            ).group_by(first, second)
            return query, fr

        query, _ = pair_query(period.start, period.end)
        ranked = query.subquery("city_pairs")
        rows = await db.execute(
            select(ranked)
            .order_by(
                ranked.c.flights.desc(), ranked.c.seconds.desc(), ranked.c.first.asc(), ranked.c.second.asc()
            )
            .limit(page_size)
            .offset((page - 1) * page_size)
        )
        total = (await db.execute(select(func.count()).select_from(ranked))).scalar_one()

        route_meta = await self._route_metadata(db)
        previous_query, _ = pair_query(period.prev_start, period.prev_end)
        prev_map = {(row.first, row.second): row for row in (await db.execute(previous_query)).all()}

        items: list[dict[str, Any]] = []
        for row in rows.all():
            pair = (row.first, row.second)
            prev = prev_map.get(pair)
            # Route rows of either direction.
            metas = [route_meta[key] for key in (pair, pair[::-1]) if key in route_meta]
            ids = sorted({i for meta in metas for i in meta["ids"]})
            items.append(
                {
                    "departure": row.first,
                    "arrival": row.second,
                    "flights": row.flights,
                    "return_flights": row.return_flights,
                    "credited_hours": _credited_hours(row.seconds),
                    "pilots": row.pilots,
                    "prev_flights": prev.flights if prev else 0,
                    "prev_credited_hours": _credited_hours(prev.seconds if prev else 0),
                    "prev_pilots": prev.pilots if prev else 0,
                    "scheduled": bool(ids),
                    "codeshare": any(meta["codeshare"] for meta in metas),
                    "route_ids": ids,
                    "route_numbers": list(dict.fromkeys(n for meta in metas for n in meta["numbers"])),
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
        # Only QR flight numbers; `fltnum` may list several, comma-separated.
        route_stmt = (
            select(Route)
            .where(or_(Route.fltnum.ilike("%QR%"), Route.fltnum.ilike("%QTR%")))
            .order_by(Route.id)
        )
        if filters.codeshare == "own":
            route_stmt = route_stmt.where(Route.codeshare == 0)
        elif filters.codeshare == "codeshare":
            route_stmt = route_stmt.where(Route.codeshare != 0)
        if filters.airport:
            # The airport filter limits which route rows are listed at all.
            route_stmt = route_stmt.where(
                or_(Route.dep == filters.airport, Route.arr == filters.airport)
            )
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
            fr = _flight_rows(_pirep_clauses(start, end, filters))
            return (
                select(
                    fr.c.fdate,
                    func.sum(fr.c.flight_contribution),
                    func.sum(fr.c.ftime),
                    func.count(distinct(fr.c.fpilotid)),
                )
                .group_by(fr.c.fdate)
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
        fr = _flight_rows(clauses)
        # Every row a pilot filed is one of their flights (a dual-pilot flight
        # files one row per pilot; repeat filings file one row each).
        flights = func.count()
        seconds = func.sum(fr.c.ftime)
        routes = func.count(distinct(_fr_pair_key(fr)))
        types = func.count(distinct(fr.c.facid))

        order_column = {
            "hours": seconds,
            "flights": flights,
            "routes": routes,
            "aircraft_types": types,
        }[order_by]

        rows = await db.execute(
            select(fr.c.fpilotid, Pilot.callsign, Pilot.name, flights, seconds, routes, types)
            .join(Pilot, Pilot.id == fr.c.fpilotid)
            .group_by(fr.c.fpilotid, Pilot.callsign, Pilot.name)
            .order_by(order_column.desc(), fr.c.fpilotid.asc())
            .limit(page_size)
            .offset((page - 1) * page_size)
        )
        total_res = await db.execute(select(func.count(distinct(fr.c.fpilotid))))
        total = total_res.scalar_one()

        prev_clauses = _pirep_clauses(period.prev_start, period.prev_end, filters)
        prev_fr = _flight_rows(prev_clauses)
        prev_rows = await db.execute(
            select(
                prev_fr.c.fpilotid,
                func.count(),
                func.sum(prev_fr.c.ftime),
            )
            .group_by(prev_fr.c.fpilotid)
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
            fr = _flight_rows(
                _pirep_clauses(start, end, filters), join_live_aircraft=True
            )
            return (
                select(
                    fr.c.faid,
                    func.sum(fr.c.flight_contribution),
                    func.sum(fr.c.ftime),
                    func.count(distinct(fr.c.fpilotid)),
                    func.count(distinct(fr.c.fdate)),
                )
                .group_by(fr.c.faid)
            )

        current_rows = await db.execute(matched_query(period.start, period.end))
        current = {row[0]: (row[1], row[2], row[3], row[4]) for row in current_rows.all()}
        prev_rows = await db.execute(matched_query(period.prev_start, period.prev_end))
        prev = {row[0]: (row[1], row[2]) for row in prev_rows.all()}

        unmatched_fr = _flight_rows(
            _pirep_clauses(period.start, period.end, filters),
            extra_clauses=[~select(LiveAircraft.id).where(_registration_match()).exists()],
        )
        unmatched_rows = await db.execute(
            select(func.sum(unmatched_fr.c.flight_contribution), func.sum(unmatched_fr.c.ftime))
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

        fr = _flight_rows(clauses)
        rows = await db.execute(
            select(
                fr.c.fdep,
                fr.c.farr,
                func.sum(fr.c.flight_contribution),
                func.sum(fr.c.ftime),
                func.count(distinct(fr.c.fpilotid)),
            )
            .group_by(fr.c.fdep, fr.c.farr)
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
    """Look a source up by name, with a clear error for unknown ones."""
    try:
        return _SOURCES[name]
    except KeyError as exc:
        raise UnknownStatisticsSource(
            f"unknown statistics source '{name}'; available: {sorted(_SOURCES)}"
        ) from exc
