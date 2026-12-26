"""Which routes can be claimed together. Mirrors Oryxie's request-flight rules."""

from __future__ import annotations

from app.schemas.telemetry import OrganizationScheduleData

_CLOSED_STATUSES = frozenset({"cancelled", "arrived", "completed"})
_MAX_LEGS = 6
# A stopped flight is left to its pilot this long before others may take it.
TAKEOVER_AFTER_SECONDS = 6 * 3600

# Kept in step with Oryxie's cogs/airline_hubs.py. Anything else is Qatar Airways.
_HUBS_BY_REGISTRATION = {
    "BLRO": ("VHHH",),
    "ECORE": ("LEMD",),
    "IFKSKI": ("EGLL",),
    "IFMPSK": ("SBGR", "SBBR"),
    "IFFXQK": ("RJTT",),
    "VHZNF": ("YSSY",),
    "N762AN": ("KJFK", "KPHL", "KPHX", "KCLT", "KMIA", "KDFW", "KLAX"),
    "N302NY": ("KJFK", "KPHL", "KPHX", "KCLT", "KMIA", "KDFW", "KLAX"),
}


def hubs_for(registration: str) -> tuple[str, ...]:
    return _HUBS_BY_REGISTRATION.get(registration.upper().replace("-", ""), ("OTHH",))


def open_queue(schedules: list[OrganizationScheduleData]) -> list[OrganizationScheduleData]:
    """The aircraft's routes still to be flown, in order."""
    return [
        leg
        for leg in sorted(schedules, key=lambda s: s.sequence or 0)
        if (leg.status or "").strip().lower() not in _CLOSED_STATUSES
    ]


def round_trips(
    registration: str, schedules: list[OrganizationScheduleData]
) -> list[tuple[int, list[OrganizationScheduleData]]]:
    """Claimable rotations as (crewed routes flown before it, legs).

    A rotation is a chain of connected routes with no crew, up to the first one
    that reaches the hub or returns to where it started. It is usually two legs;
    cargo can take four. A chain that never gets back is not offered.
    """
    hubs = hubs_for(registration)
    queue = open_queue(schedules)
    trips: list[tuple[int, list[OrganizationScheduleData]]] = []
    seen: set[tuple[str, ...]] = set()
    ahead = index = 0

    while index < len(queue):
        first = queue[index]
        index += 1
        if first.crew:
            ahead += 1
            continue
        if not first.origin_icao or not first.destination_icao:
            continue

        home = (*hubs, first.origin_icao)
        legs, end = [first], index
        while legs[-1].destination_icao not in home and len(legs) < _MAX_LEGS and end < len(queue):
            leg = queue[end]
            if leg.crew or leg.origin_icao != legs[-1].destination_icao or not leg.destination_icao:
                break
            legs.append(leg)
            end += 1
        if legs[-1].destination_icao not in home:
            continue
        index = end

        # The same rotation later in the week is offered once.
        key = tuple(f"{leg.callsign}:{leg.origin_icao}:{leg.destination_icao}" for leg in legs)
        if key not in seen:
            seen.add(key)
            trips.append((ahead, legs))

    return trips
