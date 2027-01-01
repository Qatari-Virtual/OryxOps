"""A pilot's own figures from their accepted PIREPs (docs/my-statistics-spec.md)."""

from __future__ import annotations

from collections import Counter
from datetime import date

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.live_models import Aircraft, LiveAircraft, Pirep
from app.services.statistics import ACCEPTED_STATUS, _credited_hours, city_pair, resolve_period

PERIODS = ("all", "year", "last_90_days", "last_30_days")
TOP_SHOWN = 5
MONTHS_SHOWN = 12


def _top(counts: Counter) -> list[tuple]:
    return sorted(counts.items(), key=lambda item: (-item[1], item[0]))[:TOP_SHOWN]


def _named(counts: Counter) -> list[dict]:
    return [{"name": name, "flights": flights} for name, flights in _top(counts)]


def _record(row) -> dict:
    return {
        "departure": row.departure,
        "arrival": row.arrival,
        "date": row.date,
        "hours": _credited_hours(row.flighttime),
    }


def _months(rows, today: date) -> list[dict]:
    dated = [row for row in rows if row.date and row.date <= today]
    if not dated:
        return []
    first = min(row.date for row in dated)
    # Months as one running number, so stepping over a year end is plain addition.
    current = today.year * 12 + today.month - 1
    start = max(first.year * 12 + first.month - 1, current - MONTHS_SHOWN + 1)
    flights: Counter = Counter()
    seconds: Counter = Counter()
    for row in dated:
        number = row.date.year * 12 + row.date.month - 1
        flights[number] += 1
        seconds[number] += row.flighttime or 0
    return [
        {
            "month": f"{number // 12}-{number % 12 + 1:02d}",
            "flights": flights[number],
            "credited_hours": _credited_hours(seconds[number]),
        }
        for number in range(start, current + 1)
    ]


async def my_statistics(db: AsyncSession, pilot_id: int, period: str, today: date) -> dict:
    if period not in PERIODS:
        raise ValueError(f"unknown period '{period}'; expected one of {PERIODS}")
    clauses = [Pirep.pilotid == pilot_id, Pirep.status == ACCEPTED_STATUS]
    if period != "all":
        window = resolve_period(period, today)
        clauses += [Pirep.date >= window.start, Pirep.date <= window.end]
    rows = (
        await db.execute(
            select(
                Pirep.departure,
                Pirep.arrival,
                Pirep.date,
                Pirep.flighttime,
                Pirep.fuelused,
                Pirep.flightnum,
                Aircraft.name.label("aircraft"),
            )
            .outerjoin(Aircraft, Aircraft.id == Pirep.aircraftid)
            .where(*clauses)
            .order_by(Pirep.date, Pirep.id)
        )
    ).all()
    registrations = [
        registration.upper()
        for registration in (await db.execute(select(LiveAircraft.registration))).scalars()
    ]

    routes: Counter = Counter()
    returns: Counter = Counter()
    aircraft: Counter = Counter()
    airports: Counter = Counter()
    airframes: Counter = Counter()
    for row in rows:
        if row.departure and row.arrival:
            pair = city_pair(row.departure, row.arrival)
            routes[pair] += 1
            returns[pair] += row.departure == pair[1]
        airports.update({code for code in (row.departure, row.arrival) if code})
        if row.aircraft:
            aircraft[row.aircraft] += 1
        number = (row.flightnum or "").strip().upper()
        airframes.update(r for r in registrations if number == r or number.endswith(f" {r}"))

    seconds = sum(row.flighttime or 0 for row in rows)
    timed = [row for row in rows if row.flighttime]
    return {
        "flights": len(rows),
        "credited_hours": _credited_hours(seconds),
        "average_hours": _credited_hours(seconds / len(timed)) if timed else 0.0,
        "fuel_used": sum(row.fuelused or 0 for row in rows),
        "airports": len(airports),
        "routes": len(routes),
        "top_routes": [
            {"departure": d, "arrival": a, "flights": n, "return_flights": returns[(d, a)]}
            for (d, a), n in _top(routes)
        ],
        "top_aircraft": _named(aircraft),
        "top_airports": _named(airports),
        "top_registrations": _named(airframes),
        "longest": _record(max(timed, key=lambda row: row.flighttime)) if timed else None,
        "shortest": _record(min(timed, key=lambda row: row.flighttime)) if timed else None,
        "months": _months(rows, today),
    }
