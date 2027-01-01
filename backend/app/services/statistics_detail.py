"""PIREP figures behind the analytics pages (docs/staff-operations-spec.md section 6).

Same counting rules as ``statistics.py``: accepted PIREPs only, credited hours,
and a shared flight counts once. Each query is bounded to one period.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import timedelta
from typing import Any

from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.live_models import Aircraft, LiveAircraft, Pilot, Pirep
from app.services.statistics import (
    ResolvedPeriod,
    StatsFilters,
    _credited_hours,
    _flight_rows,
    _pirep_clauses,
    city_pair,
)

AIRPORTS_SHOWN = 15
TOP_SHOWN = 10


async def _rows(db: AsyncSession, period: ResolvedPeriod, filters: StatsFilters, *extra, live=False) -> list[Any]:
    clauses = [*_pirep_clauses(period.start, period.end, filters), *extra]
    fr = _flight_rows(clauses, join_live_aircraft=live)
    columns = [fr.c.fdep, fr.c.farr, fr.c.fdate, fr.c.fpilotid, fr.c.facid, fr.c.ftime, fr.c.flight_contribution]
    if live:
        columns.append(fr.c.faid)
    return list((await db.execute(select(*columns))).all())


def _days(period: ResolvedPeriod) -> list:
    return [period.start + timedelta(days=offset) for offset in range(period.length_days)]


def _top(counts: dict, n: int = TOP_SHOWN) -> list[tuple[Any, int]]:
    return sorted(((k, v) for k, v in counts.items() if v), key=lambda i: (-i[1], str(i[0])))[:n]


async def _pilot_names(db: AsyncSession, ids: set[int]) -> dict[int, tuple[str | None, str | None]]:
    """Callsign and name only: no other account data leaves the server."""
    if not ids:
        return {}
    result = await db.execute(select(Pilot.id, Pilot.callsign, Pilot.name).where(Pilot.id.in_(ids)))
    return {pid: (callsign, name) for pid, callsign, name in result.all()}


async def _type_names(db: AsyncSession, ids: set[int]) -> dict[int, str]:
    if not ids:
        return {}
    result = await db.execute(select(Aircraft.id, Aircraft.name).where(Aircraft.id.in_(ids)))
    return {tid: name for tid, name in result.all()}


async def pirep_types(db: AsyncSession) -> list[dict]:
    result = await db.execute(
        select(Aircraft.id, Aircraft.name)
        .where(Aircraft.id.in_(select(Pirep.aircraftid).where(Pirep.status == 1)))
        .order_by(Aircraft.name)
    )
    return [{"id": type_id, "name": name} for type_id, name in result.all()]


async def airport_weekday(db: AsyncSession, period: ResolvedPeriod, filters: StatsFilters) -> list[dict]:
    """Departures of the busiest airports by weekday, Monday first."""
    table: dict[str, list[int]] = defaultdict(lambda: [0] * 7)
    for row in await _rows(db, period, filters):
        if row.fdep:
            table[row.fdep][row.fdate.weekday()] += row.flight_contribution
    busiest = sorted(table.items(), key=lambda i: (-sum(i[1]), i[0]))[:AIRPORTS_SHOWN]
    return [{"airport": airport, "weekdays": days} for airport, days in busiest]


async def route_counts(db: AsyncSession, period: ResolvedPeriod, filters: StatsFilters) -> dict:
    counts: dict[tuple[str, str], int] = defaultdict(int)
    for row in await _rows(db, period, filters):
        if row.fdep and row.farr:
            counts[(row.fdep, row.farr)] += row.flight_contribution
    return counts


async def route_detail(
    db: AsyncSession, period: ResolvedPeriod, filters: StatsFilters, departure: str, arrival: str
) -> dict:
    both_ways = or_(
        and_(Pirep.departure == departure, Pirep.arrival == arrival),
        and_(Pirep.departure == arrival, Pirep.arrival == departure),
    )
    rows = await _rows(db, period, filters, both_ways)
    by_day: dict = defaultdict(int)
    by_type: dict = defaultdict(int)
    by_pilot: dict = defaultdict(int)
    for row in rows:
        by_day[row.fdate] += row.flight_contribution
        by_type[row.facid] += row.flight_contribution
        # Every row a pilot filed is one of their flights.
        by_pilot[row.fpilotid] += 1
    names = await _pilot_names(db, set(by_pilot))
    types = await _type_names(db, {t for t in by_type if t is not None})
    return {
        "history": [{"date": day, "flights": by_day.get(day, 0)} for day in _days(period)],
        "aircraft_types": [
            {"name": types.get(type_id, "Unknown type"), "flights": count} for type_id, count in _top(by_type)
        ],
        "pilots": [
            {"callsign": names.get(pid, (None, None))[0], "name": names.get(pid, (None, None))[1], "flights": count}
            for pid, count in _top(by_pilot)
        ],
    }


async def pilot_detail(db: AsyncSession, period: ResolvedPeriod, filters: StatsFilters, pilot_id: int) -> dict | None:
    names = await _pilot_names(db, {pilot_id})
    if pilot_id not in names:
        return None
    rows = await _rows(db, period, filters, Pirep.pilotid == pilot_id)
    by_day: dict = defaultdict(lambda: [0, 0])
    by_route: dict = defaultdict(lambda: [0, 0])  # flights, of which return
    by_type: dict = defaultdict(int)
    for row in rows:
        by_day[row.fdate][0] += 1
        by_day[row.fdate][1] += row.ftime or 0
        if row.fdep and row.farr:
            pair = city_pair(row.fdep, row.farr)
            by_route[pair][0] += 1
            by_route[pair][1] += row.fdep == pair[1]
        by_type[row.facid] += 1
    types = await _type_names(db, {t for t in by_type if t is not None})
    callsign, name = names[pilot_id]
    return {
        "callsign": callsign,
        "name": name,
        "days": [
            {"date": day, "flights": by_day[day][0], "credited_hours": _credited_hours(by_day[day][1])}
            for day in _days(period)
        ],
        "routes": [
            {"departure": d, "arrival": a, "flights": count, "return_flights": by_route[(d, a)][1]}
            for (d, a), count in _top({pair: figures[0] for pair, figures in by_route.items()})
        ],
        "aircraft_types": [
            {"name": types.get(type_id, "Unknown type"), "flights": count} for type_id, count in _top(by_type)
        ],
    }


async def inactive_pilots(db: AsyncSession, period: ResolvedPeriod, filters: StatsFilters) -> list[dict]:
    """Flew in the previous period, not in this one."""

    async def activity(start, end) -> dict[int, tuple[int, int]]:
        result = await db.execute(
            select(Pirep.pilotid, func.count(Pirep.id), func.sum(Pirep.flighttime))
            .where(*_pirep_clauses(start, end, filters))
            .group_by(Pirep.pilotid)
        )
        return {pid: (count, seconds or 0) for pid, count, seconds in result.all() if pid is not None}

    current = await activity(period.start, period.end)
    previous = await activity(period.prev_start, period.prev_end)
    gone = {pid: figures for pid, figures in previous.items() if pid not in current}
    names = await _pilot_names(db, set(gone))
    return [
        {
            "pilot_id": pid,
            "callsign": names.get(pid, (None, None))[0],
            "name": names.get(pid, (None, None))[1],
            "prev_flights": count,
            "prev_credited_hours": _credited_hours(seconds),
        }
        for pid, (count, seconds) in sorted(gone.items(), key=lambda i: (-i[1][1], i[0]))
    ]


async def aircraft_days(db: AsyncSession, period: ResolvedPeriod, filters: StatsFilters) -> list[dict]:
    """Each fleet aircraft's flights per date, for periods the flight log cannot cover."""
    cells: dict = defaultdict(lambda: [0, 0])
    for row in await _rows(db, period, filters, live=True):
        cells[(row.faid, row.fdate)][0] += row.flight_contribution
        cells[(row.faid, row.fdate)][1] += row.ftime or 0
    fleet = await db.execute(select(LiveAircraft.id, LiveAircraft.registration).order_by(LiveAircraft.registration))
    return [
        {
            "registration": registration,
            "days": [
                {
                    "date": day,
                    "flights": cells.get((aircraft_id, day), (0, 0))[0],
                    "credited_hours": _credited_hours(cells.get((aircraft_id, day), (0, 0))[1]),
                }
                for day in _days(period)
            ],
        }
        for aircraft_id, registration in fleet.all()
    ]
