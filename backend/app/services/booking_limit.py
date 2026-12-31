"""How many aircraft a pilot may hold at once. Mirrors Oryxie's request-flight limit (TASK-7.22).

Aircraft are counted, not flights. The crew lists in Infinite Flight are the only record.
"""

from __future__ import annotations

from dataclasses import dataclass

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.live_models import Pilot
from app.schemas.telemetry import OrganizationScheduleData

# Oryxie's schedule statuses 6, 7, 9 and 11 under the names OryxGate gives them.
# OryxGate also treats "Completed" as closed.
_NOT_COUNTED = frozenset({"inflight", "diverted", "cancelled", "arrived", "completed"})

# Available Fleet looks for this to tell the limit from a claim lost to another pilot.
LIMIT_REACHED = "Booking limit reached"


@dataclass(frozen=True)
class HeldAircraft:
    aircraft_id: str
    registration: str


def _plain(value: str | None) -> str:
    return (value or "").strip().lower().replace("-", "").replace("_", "")


def _is_return_leg(previous: OrganizationScheduleData, leg: OrganizationScheduleData) -> bool:
    there = (_plain(previous.origin_icao), _plain(previous.destination_icao))
    back = (_plain(leg.destination_icao), _plain(leg.origin_icao))
    return all(there) and there == back


def held_aircraft(
    schedules: list[OrganizationScheduleData], if_user_id: str | None
) -> list[HeldAircraft]:
    """Aircraft with a flight the pilot is crew of and has yet to fly, return legs left out.

    ``schedules`` must include the closed ones: a return leg is known by the leg before it,
    which may already be flown.
    """
    pilot = (if_user_id or "").strip().lower()
    if not pilot:
        return []

    by_aircraft: dict[str, list[OrganizationScheduleData]] = {}
    for leg in schedules:
        if key := _plain(leg.aircraft_id) or _plain(leg.registration):
            by_aircraft.setdefault(key, []).append(leg)

    held = []
    for legs in by_aircraft.values():
        legs.sort(key=lambda leg: float("inf") if leg.sequence is None else leg.sequence)
        for index, leg in enumerate(legs):
            if (
                _plain(leg.status) not in _NOT_COUNTED
                and any((member.user_id or "").strip().lower() == pilot for member in leg.crew)
                and not (index and _is_return_leg(legs[index - 1], leg))
            ):
                held.append(
                    HeldAircraft(
                        aircraft_id=leg.aircraft_id or "",
                        registration=(leg.registration or leg.aircraft_id or "").strip().upper(),
                    )
                )
                break
    return sorted(held, key=lambda aircraft: aircraft.registration)


def check_booking_limit(
    schedules: list[OrganizationScheduleData], if_user_id: str, *claiming: str | None
) -> None:
    """Refuse a claim that would put the pilot over the limit.

    ``claiming`` is the registration and ID of the aircraft being claimed. It is left out of
    the count, so more legs can be added to an aircraft the pilot already holds.
    """
    wanted = {_plain(ref) for ref in claiming if ref}
    others = [
        aircraft.registration
        for aircraft in held_aircraft(schedules, if_user_id)
        if not wanted & {_plain(aircraft.registration), _plain(aircraft.aircraft_id)}
    ]
    limit = settings.max_booked_aircraft
    if len(others) >= limit:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"{LIMIT_REACHED}: you can hold {limit} aircraft at once and already have "
                f"{', '.join(others)}. Fly or release one first."
            ),
        )


async def lock_claims(db: AsyncSession, pilot_id: int) -> None:
    """Let a pilot claim one aircraft at a time, so two claims cannot both pass the limit.

    Held until the transaction ends, which must be after OryxGate has the new crew.
    """
    # Authentication already read from this session. End that transaction so later checks
    # take their MySQL REPEATABLE READ snapshot after the lock, not before it.
    await db.commit()
    try:
        await db.execute(select(Pilot.id).where(Pilot.id == pilot_id).with_for_update())
    except OperationalError as exc:
        # MySQL gives up waiting for the lock after a while.
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Another claim of yours is still running. Try again shortly.",
        ) from exc
