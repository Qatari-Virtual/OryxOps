"""Live-fleet statistics from the Infinite Flight flight log (#190).

Data rules (https://infiniteflight.com/guide/developer-reference/api-rules/usage-and-data-rules):
the log and every figure calculated from it stay in memory. Nothing here
writes to a database, file or log, nothing runs in the background, and the one
cached item (the parsed sweep) is removed at most one hour after the gateway
fetched it from Infinite Flight. See docs/staff-statistics-spec.md §8.
"""

from __future__ import annotations

import asyncio
import time
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.live_models import Aircraft, LiveAircraft, Pilot, Route
from app.schemas.flight_log import FleetFlightsData
from app.schemas.statistics import (
    FlightLogAircraftByDayEnvelope,
    FlightLogFlightsPerDayEnvelope,
    FlightLogLeaderboardEnvelope,
    FlightLogRouteRankingEnvelope,
    FlightLogUtilisationEnvelope,
    FlightLogWeekdayHoursEnvelope,
)
from app.services.oryxgate import OryxGateClient, OryxGateError
from app.services.statistics import (
    city_pair,
    FigurePage,
    ResolvedPeriod,
    StatisticsRangeRefused,
    StatisticsSource,
    StatisticsSourceUnavailable,
    StatsFilters,
    register_statistics_source,
)

#: Hard limit of the data rules, counted from the Infinite Flight fetch.
MAX_DATA_AGE = timedelta(hours=1)
#: How long a reusable sweep is kept (issue #190: 5 minutes).
CACHE_TTL_SECONDS = 300.0
_CACHE_MAX_ENTRIES = 4
#: ``since`` is the start of the previous period; the live log is not read further back.
MAX_SINCE_DAYS = 180

BLOCK_HOURS_NOTE = (
    "Infinite Flight flight log: real block hours, no VA multiplier. A flight counts "
    "on its departure date (UTC); cancelled and crashed flights are not counted; "
    "flights still in the air are."
)

_UNAVAILABLE = "The Infinite Flight flight log is unavailable right now. Use source=pireps."
_TOO_OLD = (
    f"The Infinite Flight flight log only covers the last {MAX_SINCE_DAYS} days "
    "(the previous period's start counts). Use source=pireps for older periods."
)

_monotonic = time.monotonic


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _aware(value: datetime) -> datetime:
    """Naive timestamps are UTC (gateway contract)."""
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


@dataclass(frozen=True)
class _Snapshot:
    data: FleetFlightsData
    fetched_at: datetime | None


# since -> (monotonic deadline, snapshot, eviction timer)
_cache: dict[str, tuple[float, _Snapshot, asyncio.TimerHandle]] = {}
# since -> the one fetch in progress; concurrent requests await it instead of fetching again.
_inflight: dict[str, asyncio.Task] = {}


def _evict(since: str) -> None:
    entry = _cache.pop(since, None)
    if entry is not None:
        entry[2].cancel()


def _evict_expired() -> None:
    now = _monotonic()
    for since in [key for key, entry in _cache.items() if entry[0] <= now]:
        _evict(since)


def clear_flight_log_cache() -> None:
    for since in list(_cache):
        _evict(since)
    _inflight.clear()


def _store(since: str, snapshot: _Snapshot, ttl: float) -> None:
    _evict(since)
    while len(_cache) >= _CACHE_MAX_ENTRIES:
        _evict(next(iter(_cache)))
    # The timer removes the entry on time even if nobody asks again.
    timer = asyncio.get_running_loop().call_later(ttl, _evict, since)
    _cache[since] = (_monotonic() + ttl, snapshot, timer)


async def _fetch_snapshot(client_factory: Any, since: str) -> _Snapshot:
    try:
        async with client_factory() as gateway:
            data = await gateway.get_fleet_flights(since)
    except OryxGateError:
        raise StatisticsSourceUnavailable(_UNAVAILABLE) from None

    stamps = [_aware(a.fetched_at) for a in data.aircraft]
    if data.oldest_fetched_at is not None:
        stamps.append(_aware(data.oldest_fetched_at))
    fetched_at = min(stamps, default=None)
    snapshot = _Snapshot(data=data, fetched_at=fetched_at)

    if fetched_at is None:
        return snapshot
    remaining = (fetched_at + MAX_DATA_AGE - _utc_now()).total_seconds()
    if remaining <= 0:
        raise StatisticsSourceUnavailable(_UNAVAILABLE)
    # Kept only when nothing but the page limit is missing: a sweep with any other
    # missing aircraft is not kept, so asking again reads those aircraft.
    reasons = {missing.reason for missing in data.missing_aircraft}
    complete = data.complete and not reasons
    if complete or reasons == {"page_limit"}:
        _store(since, snapshot, min(CACHE_TTL_SECONDS, remaining))
    return snapshot


async def _load_snapshot(client_factory: Any, since: str) -> _Snapshot:
    _evict_expired()
    cached = _cache.get(since)
    if cached is not None:
        return cached[1]

    loop = asyncio.get_running_loop()
    task = _inflight.get(since)
    if task is None or task.done() or task.get_loop() is not loop:
        task = loop.create_task(_fetch_snapshot(client_factory, since))
        _inflight[since] = task

        def _forget(done: asyncio.Task, key: str = since) -> None:
            if _inflight.get(key) is done:
                del _inflight[key]

        task.add_done_callback(_forget)
    # Shielded: a caller that goes away does not cancel the fetch the others wait for.
    return await asyncio.shield(task)


# ---------------------------------------------------------------------------
# Sweep -> legs
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class _Leg:
    aircraft: Any | None  # live_aircraft row
    origin: str | None
    destination: str | None
    departed: datetime
    arrived: datetime | None
    seconds: float
    pilots: dict[str, float]  # IF user id -> seconds in control


@dataclass(frozen=True)
class _Window:
    legs: list[_Leg]
    previous: list[_Leg]
    fleet: list[Any]
    read: set[str]  # registration keys whose log was read
    partial: set[str]  # registration keys read only newest-first (page_limit)
    oldest: dict[str, date]  # registration key -> departure date of the oldest flight returned
    history_incomplete: bool  # an aircraft was not read or only partly: previous period unknown
    meta: dict[str, Any]


def _reg_key(registration: str | None) -> str:
    return (registration or "").replace("-", "").strip().upper()


def _hours(seconds: float) -> float:
    return round(seconds / 3600.0, 1)


def _total_hours(legs: list[_Leg]) -> float:
    return _hours(sum(leg.seconds for leg in legs))


def _pilot_ids(legs: list[_Leg]) -> set[str]:
    return {user_id for leg in legs for user_id in leg.pilots}


def _city_pairs(legs: list) -> dict:
    """``_pairs`` with both directions of a route under one key."""
    merged: dict = defaultdict(list)
    for (origin, destination), flown in _pairs(legs).items():
        merged[city_pair(origin, destination)].extend(flown)
    return merged


def _pairs(legs: list[_Leg]) -> dict[tuple[str, str], list[_Leg]]:
    grouped: dict[tuple[str, str], list[_Leg]] = defaultdict(list)
    for leg in legs:
        if leg.origin and leg.destination:
            grouped[(leg.origin, leg.destination)].append(leg)
    return grouped


def _days(period: ResolvedPeriod) -> list[date]:
    return [period.start + timedelta(days=n) for n in range(period.length_days)]


def _by_day(legs: list[_Leg]) -> dict[date, list[_Leg]]:
    grouped: dict[date, list[_Leg]] = defaultdict(list)
    for leg in legs:
        grouped[leg.departed.date()].append(leg)
    return grouped


def _by_aircraft(legs: list[_Leg]) -> dict[int, list[_Leg]]:
    grouped: dict[int, list[_Leg]] = defaultdict(list)
    for leg in legs:
        if leg.aircraft is not None:
            grouped[leg.aircraft.id].append(leg)
    return grouped


def _unmatched_airframes(legs: list[_Leg]) -> dict[str, Any]:
    unmatched = [leg for leg in legs if leg.aircraft is None]
    if not unmatched:
        return {}
    return {"unmatched": {"flights": len(unmatched), "block_hours": _total_hours(unmatched)}}


def _aircraft_row(aircraft: Any, window: _Window) -> dict[str, Any]:
    key = _reg_key(aircraft.registration)
    return {
        "aircraft_id": aircraft.id,
        "registration": aircraft.registration,
        "aircraft_type_id": aircraft.aircraft_type_id,
        "aircraft_type_icao": aircraft.icao,
        "aircraft_type_name": aircraft.name,
        "data_read": key in window.read,
        "partial": key in window.partial,
    }


def _known_day(window: _Window, key: str, day: date) -> bool:
    """False for a partial aircraft's days before the oldest flight the log returned."""
    if key not in window.partial:
        return True
    oldest = window.oldest.get(key)
    return oldest is not None and day >= oldest


def _prev(window: _Window, value: Any) -> Any:
    """Previous-period figures are null, not zero, while any aircraft's history is missing."""
    return None if window.history_incomplete else value


class FlightLogStatisticsSource(StatisticsSource):
    """Figures calculated on request from OryxGate's fleet flight log."""

    name = "if_flight_log"
    label = "Infinite Flight flight log"
    hours_unit = "block_hour"
    hours_note = BLOCK_HOURS_NOTE
    # No route gaps: "never flown" cannot be read from a window of one fleet's log.
    figures = frozenset(
        {
            "route_ranking",
            "flights_per_day",
            "pilot_leaderboard",
            "aircraft_utilisation",
            "aircraft_by_day",
            "weekday_hours",
        }
    )
    csv_export = False
    response_headers = {"Cache-Control": "no-store"}
    envelope_models = {
        "route_ranking": FlightLogRouteRankingEnvelope,
        "flights_per_day": FlightLogFlightsPerDayEnvelope,
        "pilot_leaderboard": FlightLogLeaderboardEnvelope,
        "aircraft_utilisation": FlightLogUtilisationEnvelope,
        "aircraft_by_day": FlightLogAircraftByDayEnvelope,
        "weekday_hours": FlightLogWeekdayHoursEnvelope,
    }

    def __init__(self, client_factory: Any = OryxGateClient) -> None:
        self.client_factory = client_factory

    async def response_metadata(self, db: AsyncSession, period: ResolvedPeriod) -> dict[str, Any]:
        # Completeness and freshness belong to the sweep a figure was built
        # from, so each figure carries them in ``FigurePage.extra``.
        return {}

    async def route_gaps(self, db, period, filters, *, page, page_size) -> FigurePage:
        raise NotImplementedError

    async def _window(
        self, db: AsyncSession, period: ResolvedPeriod, filters: StatsFilters
    ) -> _Window:
        if (_utc_now().date() - period.prev_start).days > MAX_SINCE_DAYS:
            raise StatisticsRangeRefused(_TOO_OLD)
        snapshot = await _load_snapshot(
            self.client_factory, f"{period.prev_start.isoformat()}T00:00:00Z"
        )
        data = snapshot.data

        fleet = (
            await db.execute(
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
        ).all()
        by_registration = {_reg_key(row.registration): row for row in fleet}
        codeshare_pairs: set[tuple[str, str]] = set()
        if filters.codeshare != "all":
            rows = await db.execute(select(Route.dep, Route.arr).where(Route.codeshare != 0))
            codeshare_pairs = {(dep, arr) for dep, arr in rows.all()}

        legs: list[_Leg] = []
        previous: list[_Leg] = []
        seen: set[str] = set()
        read: set[str] = set()
        oldest: dict[str, date] = {}
        for entry in data.aircraft:
            # A null registration matches no fleet aircraft: its legs are unmatched.
            key = _reg_key(entry.registration)
            aircraft = by_registration.get(key) if key else None
            if key:
                read.add(key)
                departures = [
                    _aware(f.actual_departure_utc).date()
                    for f in entry.flights
                    if f.actual_departure_utc is not None
                ]
                if departures:
                    oldest[key] = min(departures)
            for flight in entry.flights:
                if flight.status == "Cancelled":
                    continue
                # A leg that never took off has no id or departure: it is not a flight.
                if flight.flight_id is None or flight.actual_departure_utc is None:
                    continue
                if flight.flight_id in seen:
                    continue
                seen.add(flight.flight_id)
                departed = _aware(flight.actual_departure_utc)
                day = departed.date()
                if period.start <= day <= period.end:
                    target = legs
                elif period.prev_start <= day <= period.prev_end:
                    target = previous
                else:
                    continue

                origin = (flight.origin_icao or "").upper() or None
                destination = (flight.destination_icao or "").upper() or None
                if filters.aircraft_type_id is not None and (
                    aircraft is None or aircraft.aircraft_type_id != filters.aircraft_type_id
                ):
                    continue
                if filters.airport and filters.airport not in (origin, destination):
                    continue
                if filters.operation != "all":
                    cargo = (flight.callsign or "").strip().upper().startswith(("QC", "QTR8"))
                    if cargo != (filters.operation == "cargo"):
                        continue
                if filters.codeshare != "all":
                    shared = (origin, destination) in codeshare_pairs
                    if shared != (filters.codeshare == "codeshare"):
                        continue

                pilots = {member.user_id.lower(): 0.0 for member in flight.crew}
                for spell in flight.pilot_flight_times:
                    user_id = spell.user_id.lower()
                    pilots[user_id] = pilots.get(user_id, 0.0) + spell.flight_time_seconds
                target.append(
                    _Leg(
                        aircraft=aircraft,
                        origin=origin,
                        destination=destination,
                        departed=departed,
                        arrived=_aware(flight.actual_arrival_utc) if flight.actual_arrival_utc else None,
                        seconds=(flight.flight_time_minutes or 0) * 60.0,
                        pilots=pilots,
                    )
                )

        fetched_at = snapshot.fetched_at
        return _Window(
            legs=legs,
            previous=previous,
            fleet=fleet,
            read=read,
            partial={
                _reg_key(missing.registration)
                for missing in data.missing_aircraft
                if _reg_key(missing.registration) in read
            },
            oldest=oldest,
            history_incomplete=bool(data.missing_aircraft),
            meta={
                "data_starts_on": data.since.date(),
                "complete": data.complete,
                "fetched_at": fetched_at,
                "expires_at": fetched_at + MAX_DATA_AGE if fetched_at else None,
                "missing_aircraft": [missing.model_dump() for missing in data.missing_aircraft],
            },
        )

    async def fleet_legs(self, db: AsyncSession, label: str, start: date, end: date) -> _Window:
        """Every live-fleet leg of one window, for figures with no previous period."""
        period = ResolvedPeriod(
            label=label, start=start, end=end, prev_start=start, prev_end=start - timedelta(days=1)
        )
        return await self._window(db, period, StatsFilters())

    @staticmethod
    def _page(
        window: _Window,
        items: list[dict[str, Any]],
        page: int,
        page_size: int,
        extra: dict[str, Any] | None = None,
    ) -> FigurePage:
        start = (page - 1) * page_size
        return FigurePage(
            items=items[start : start + page_size],
            total=len(items),
            extra={**window.meta, **(extra or {})},
        )

    async def route_ranking(self, db, period, filters, *, page, page_size) -> FigurePage:
        window = await self._window(db, period, filters)
        routes: dict[tuple[str, str], list[Any]] = defaultdict(list)
        for route in (await db.execute(select(Route).order_by(Route.id))).scalars().all():
            routes[(route.dep, route.arr)].append(route)
        previous = _city_pairs(window.previous)

        items = []
        for pair, legs in _city_pairs(window.legs).items():
            before = previous.get(pair, [])
            rows = sorted(routes.get(pair, []) + routes.get(pair[::-1], []), key=lambda r: r.id)
            items.append(
                {
                    "departure": pair[0],
                    "arrival": pair[1],
                    "flights": len(legs),
                    "return_flights": sum(leg.origin == pair[1] for leg in legs),
                    "block_hours": _total_hours(legs),
                    "pilots": len(_pilot_ids(legs)),
                    "prev_flights": _prev(window, len(before)),
                    "prev_block_hours": _prev(window, _total_hours(before)),
                    "prev_pilots": _prev(window, len(_pilot_ids(before))),
                    "scheduled": bool(rows),
                    "codeshare": any(r.codeshare for r in rows),
                    "route_ids": [r.id for r in rows],
                    "route_numbers": list(dict.fromkeys(r.fltnum for r in rows if r.fltnum)),
                }
            )
        items.sort(key=lambda i: (-i["flights"], -i["block_hours"], i["departure"], i["arrival"]))
        return self._page(window, items, page, page_size)

    async def flights_per_day(self, db, period, filters, *, page, page_size) -> FigurePage:
        window = await self._window(db, period, filters)
        current, previous = _by_day(window.legs), _by_day(window.previous)
        shift = timedelta(days=period.length_days)
        items = []
        for day in _days(period):
            legs, before = current.get(day, []), previous.get(day - shift, [])
            items.append(
                {
                    "date": day,
                    "flights": len(legs),
                    "block_hours": _total_hours(legs),
                    "pilots": len(_pilot_ids(legs)),
                    "aircraft": len(_by_aircraft(legs)),
                    "prev_flights": _prev(window, len(before)),
                    "prev_block_hours": _prev(window, _total_hours(before)),
                }
            )
        return self._page(window, items, page, page_size)

    async def pilot_leaderboard(
        self, db, period, filters, *, order_by, page, page_size
    ) -> FigurePage:
        window = await self._window(db, period, filters)
        # Matched in Python: flight-log ids never go into SQL, where a database
        # error or query log would record them.
        rows = await db.execute(
            select(Pilot.id, Pilot.callsign, Pilot.name, Pilot.ifuserid)
            .where(Pilot.ifuserid.is_not(None))
            .order_by(Pilot.id.desc())
        )
        # Duplicate accounts: the lowest pilot id wins.
        pilots = {row.ifuserid.strip().lower(): row for row in rows.all()}

        def per_pilot(legs: list[_Leg]) -> dict[str, list[tuple[_Leg, float]]]:
            grouped: dict[str, list[tuple[_Leg, float]]] = defaultdict(list)
            for leg in legs:
                for user_id, seconds in leg.pilots.items():
                    grouped[user_id].append((leg, seconds))
            return grouped

        current, previous = per_pilot(window.legs), per_pilot(window.previous)
        items = []
        unmatched_ids = set()
        for user_id, flown in current.items():
            pilot = pilots.get(user_id)
            if pilot is None:
                unmatched_ids.add(user_id)
                continue
            before = previous.get(user_id, [])
            items.append(
                {
                    "pilot_id": pilot.id,
                    "callsign": pilot.callsign,
                    "name": pilot.name,
                    "flights": len(flown),
                    "block_hours": _hours(sum(s for _, s in flown)),
                    "routes": len(_pairs([leg for leg, _ in flown])),
                    "aircraft_types": len(
                        {leg.aircraft.aircraft_type_id for leg, _ in flown if leg.aircraft is not None}
                    ),
                    "prev_flights": _prev(window, len(before)),
                    "prev_block_hours": _prev(window, _hours(sum(s for _, s in before))),
                    "newly_active": _prev(window, not before),
                }
            )
        metric = {"hours": "block_hours"}.get(order_by, order_by)
        items.sort(key=lambda i: (-i[metric], i["pilot_id"]))

        extra: dict[str, Any] = {}
        if unmatched_ids:
            extra["unmatched"] = {
                "pilots": len(unmatched_ids),
                "flights": sum(len(current[u]) for u in unmatched_ids),
                "block_hours": _hours(sum(s for u in unmatched_ids for _, s in current[u])),
            }
        return self._page(window, items, page, page_size, extra)

    async def aircraft_utilisation(
        self, db, period, filters, *, order_by, page, page_size
    ) -> FigurePage:
        window = await self._window(db, period, filters)
        current, previous = _by_aircraft(window.legs), _by_aircraft(window.previous)
        items = []
        for aircraft in window.fleet:
            item = _aircraft_row(aircraft, window)
            if item["data_read"]:
                key = _reg_key(aircraft.registration)
                legs, before = current.get(aircraft.id, []), previous.get(aircraft.id, [])
                if _known_day(window, key, period.start):
                    days_flown = len(_by_day(legs))
                    item.update(
                        flights=len(legs),
                        block_hours=_total_hours(legs),
                        pilots=len(_pilot_ids(legs)),
                        days_flown=days_flown,
                        # Unknown when older flights were not read.
                        days_idle=None if item["partial"] else period.length_days - days_flown,
                    )
                else:
                    # Partial, and the log stopped before the period started: unknown, not zero.
                    item.update(
                        flights=None, block_hours=None, pilots=None, days_flown=None, days_idle=None
                    )
                item.update(
                    prev_flights=_prev(window, len(before)),
                    prev_block_hours=_prev(window, _total_hours(before)),
                )
            items.append(item)
        if order_by == "registration":
            items.sort(key=lambda i: (i["registration"], i["aircraft_id"]))
        else:
            metric = {"hours": "block_hours", "flights": "flights"}[order_by]
            # Unknown figures (null) sort after known ones.
            items.sort(
                key=lambda i: (
                    not i["data_read"],
                    i.get(metric) is None,
                    -(i.get(metric) or 0),
                    i["aircraft_id"],
                )
            )
        return self._page(window, items, page, page_size, _unmatched_airframes(window.legs))

    async def aircraft_by_day(self, db, period, filters, *, page, page_size) -> FigurePage:
        window = await self._window(db, period, filters)
        current = _by_aircraft(window.legs)
        items = []
        for aircraft in sorted(window.fleet, key=lambda a: (a.registration, a.id)):
            item = _aircraft_row(aircraft, window)
            if item["data_read"]:
                key = _reg_key(aircraft.registration)
                by_day = _by_day(current.get(aircraft.id, []))
                item["days"] = [
                    {
                        "date": day,
                        "flights": len(by_day.get(day, [])) if known else None,
                        "block_hours": _total_hours(by_day.get(day, [])) if known else None,
                    }
                    for day, known in ((day, _known_day(window, key, day)) for day in _days(period))
                ]
            items.append(item)
        return self._page(window, items, page, page_size, _unmatched_airframes(window.legs))

    async def route_counts(
        self, db, period, filters, hours: tuple[int, int] | None
    ) -> tuple[dict[tuple[str, str], int], dict]:
        """Flights per city pair, optionally only those departing within UTC ``hours``."""
        window = await self._window(db, period, filters)
        counts: dict[tuple[str, str], int] = defaultdict(int)
        for leg in window.legs:
            if not (leg.origin and leg.destination):
                continue
            if hours is not None:
                first, last = hours
                hour = leg.departed.hour
                # "22 to 02" runs over midnight.
                if not (first <= hour <= last if first <= last else hour >= first or hour <= last):
                    continue
            counts[(leg.origin, leg.destination)] += 1
        return counts, window.meta

    async def weekday_hours(self, db, period, filters) -> FigurePage:
        window = await self._window(db, period, filters)
        items = [
            {
                "weekday": weekday,
                "hour": hour,
                "departures": 0,
                "arrivals": 0,
                "prev_departures": 0,
                "prev_arrivals": 0,
            }
            for weekday in range(7)
            for hour in range(24)
        ]
        # Both counts follow the flight's departure date window.
        for prefix, legs in (("", window.legs), ("prev_", window.previous)):
            for leg in legs:
                for kind, moment in (("departures", leg.departed), ("arrivals", leg.arrived)):
                    if moment is not None:
                        items[moment.weekday() * 24 + moment.hour][prefix + kind] += 1
        if window.history_incomplete:
            for item in items:
                item["prev_departures"] = item["prev_arrivals"] = None
        return self._page(window, items, 1, len(items))


register_statistics_source(FlightLogStatisticsSource())
