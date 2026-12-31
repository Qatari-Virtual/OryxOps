"""Shared pieces of the fleet listing: trips, aircraft categories and Crew Center types."""

from __future__ import annotations

from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.live_models import Aircraft
from app.services.my_assignment import _airports

# Kept in step with Oryxie's cogs/airline_hubs.py
_RETIRED_REGISTRATIONS = frozenset({"A7BFC"})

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
    """One leg."""

    schedule_id: str | None = None
    flight_number: str | None = None
    departure: str
    arrival: str
    departure_city: str | None = None
    departure_country: str | None = None
    arrival_city: str | None = None
    arrival_country: str | None = None
    duration_seconds: int | None = None
    # ISO 8601 UTC, on timed legs only
    scheduled_departure_utc: str | None = None


class TripOut(BaseModel):
    # Crewed routes flown before this one
    flights_ahead: int = 0
    legs: list[NextScheduleOut]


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


def _place(icao: str | None) -> tuple[str | None, str | None]:
    """City and ISO country of an airport."""
    return _airports().get((icao or "").upper(), (None, None))


async def _types_by_livery(db: AsyncSession, livery_ids: set[str]) -> dict[str, Aircraft]:
    """Crew Center aircraft rows keyed by lower-case Infinite Flight livery id."""
    if not livery_ids:
        return {}
    result = await db.execute(
        select(Aircraft).where(func.lower(Aircraft.ifliveryid).in_(livery_ids))
    )
    return {row.ifliveryid.lower(): row for row in result.scalars().all()}
