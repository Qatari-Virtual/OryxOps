"""A pilot's own Live Fleet figures from the flight log (docs/my-statistics-spec.md).

Infinite Flight data: calculated on request, never stored or logged.
"""

from __future__ import annotations

from collections import Counter
from datetime import date, timedelta

from sqlalchemy.ext.asyncio import AsyncSession

from app.services.statistics import city_pair, get_statistics_source

PERIODS = {"last_30_days": 30, "last_90_days": 90, "last_180_days": 180}
DEFAULT_PERIOD = "last_180_days"
TOP_SHOWN = 5


def _hours(seconds: float) -> float:
    return round(seconds / 3600.0, 1)


def _top(counts: Counter) -> list[tuple]:
    return sorted(counts.items(), key=lambda item: (-item[1], item[0]))[:TOP_SHOWN]


def _named(counts: Counter) -> list[dict]:
    return [{"name": name, "flights": flights} for name, flights in _top(counts)]


def _record(leg, seconds: float) -> dict:
    return {
        "departure": leg.origin,
        "arrival": leg.destination,
        "date": leg.departed.date(),
        "hours": _hours(seconds),
    }


def _months(flown: list, today: date) -> list[dict]:
    if not flown:
        return []
    flights: Counter = Counter()
    seconds: Counter = Counter()
    # Months as one running number, so stepping over a year end is plain addition.
    for leg, own in flown:
        number = leg.departed.year * 12 + leg.departed.month - 1
        flights[number] += 1
        seconds[number] += own
    return [
        {
            "month": f"{number // 12}-{number % 12 + 1:02d}",
            "flights": flights[number],
            "hours": _hours(seconds[number]),
        }
        for number in range(min(flights), today.year * 12 + today.month)
    ]


def _days(flown: list, start: date, today: date) -> list[dict]:
    flights: Counter = Counter()
    seconds: Counter = Counter()
    for leg, own in flown:
        flights[leg.departed.date()] += 1
        seconds[leg.departed.date()] += own
    return [
        {"date": day, "flights": flights[day], "hours": _hours(seconds[day])}
        for day in (start + timedelta(days=n) for n in range((today - start).days + 1))
    ]


async def my_statistics(db: AsyncSession, if_user_id: str | None, period: str, today: date) -> dict:
    if period not in PERIODS:
        raise ValueError(f"unknown period '{period}'; expected one of {tuple(PERIODS)}")
    user_id = (if_user_id or "").strip().lower()
    if not user_id:
        return {"linked": False}

    start = today - timedelta(days=PERIODS[period] - 1)
    window = await get_statistics_source("if_flight_log").fleet_legs(db, period, start, today)
    flown = [(leg, leg.pilots[user_id]) for leg in window.legs if user_id in leg.pilots]

    routes: Counter = Counter()
    returns: Counter = Counter()
    aircraft: Counter = Counter()
    airports: Counter = Counter()
    airframes: Counter = Counter()
    for leg, _ in flown:
        if leg.origin and leg.destination:
            pair = city_pair(leg.origin, leg.destination)
            routes[pair] += 1
            returns[pair] += leg.origin == pair[1]
        airports.update({code for code in (leg.origin, leg.destination) if code})
        if leg.aircraft is not None:
            aircraft[leg.aircraft.name] += 1
            airframes[leg.aircraft.registration] += 1

    departures = Counter(leg.departed.hour for leg, _ in flown)
    total = sum(own for _, own in flown)
    landed = sorted(
        ((leg, own) for leg, own in flown if own and leg.arrived), key=lambda item: (item[1], item[0].departed)
    )
    return {
        "linked": True,
        "complete": window.meta["complete"] and not window.history_incomplete,
        "fetched_at": window.meta["fetched_at"],
        "expires_at": window.meta["expires_at"],
        "flights": len(flown),
        "hours": _hours(total),
        "average_hours": _hours(total / len(flown)) if flown else 0.0,
        "airports": len(airports),
        "routes": len(routes),
        "aircraft_types": len(aircraft),
        "top_routes": [
            {"departure": d, "arrival": a, "flights": n, "return_flights": returns[(d, a)]}
            for (d, a), n in _top(routes)
        ],
        "top_aircraft": _named(aircraft),
        "top_airports": _named(airports),
        "top_registrations": _named(airframes),
        "longest": _record(*landed[-1]) if landed else None,
        "shortest": _record(*landed[0]) if landed else None,
        "months": _months(flown, today),
        "days": _days(flown, start, today),
        "departure_hours": [departures[hour] for hour in range(24)],
    }
