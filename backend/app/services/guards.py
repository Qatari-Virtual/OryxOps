"""Takeoff timers and stopped flights. OryxGate watches and releases them; OryxOps follows."""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.live_models import LiveAircraft, LiveFlightBooking, LiveFlightSchedule, Pilot
from app.schemas.monitors import MonitorData
from app.services.oryxgate import OryxGateClient, OryxGateError

logger = logging.getLogger(__name__)

# Not yet recovered, released or finished.
OPEN_LIFECYCLES = ("monitoring", "warned")
# The most OryxGate returns at once, last changed first.
_MAX_MONITORS = 500

_INACTIVE_BOOKING_STATUSES = frozenset(
    {"cancelled", "completed", "no_show", "reassigned", "released", "auto_released"}
)


async def open_monitors(oryxgate: OryxGateClient) -> list[MonitorData]:
    """Every running takeoff timer and stopped flight that nobody has taken over."""
    found = await asyncio.gather(
        *(
            oryxgate.get_monitors(lifecycle=lifecycle, limit=_MAX_MONITORS)
            for lifecycle in OPEN_LIFECYCLES
        )
    )
    return [monitor for data in found for monitor in data.monitors if monitor.schedule_id]


async def open_takeoff_monitors(oryxgate: OryxGateClient) -> dict[str, MonitorData]:
    """Running takeoff timers by schedule ID; empty when OryxGate cannot say."""
    try:
        monitors = await open_monitors(oryxgate)
    except OryxGateError as exc:
        logger.warning("Takeoff deadlines are unavailable: %s", exc)
        return {}
    return {m.schedule_id: m for m in monitors if m.monitor_type == "takeoff"}


def timer_start(monitor: MonitorData) -> datetime | None:
    """When the timer started, as naive UTC."""
    started = monitor.timer_started_at
    if started is None or started.tzinfo is None:
        return started
    return started.astimezone(timezone.utc).replace(tzinfo=None)


def time_limit(monitor: MonitorData) -> timedelta | None:
    return timedelta(hours=monitor.limit_hours) if monitor.limit_hours is not None else None


def deadline_of(monitor: MonitorData) -> datetime | None:
    """When OryxGate acts on the monitor, as naive UTC."""
    started, limit = timer_start(monitor), time_limit(monitor)
    return started + limit if started is not None and limit is not None else None


async def takeoff_deadline(oryxgate: OryxGateClient, schedule_id: str | None) -> datetime | None:
    """The deadline OryxGate enforces on this schedule, as naive UTC; None when it has no timer."""
    if not schedule_id:
        return None
    try:
        monitor = await oryxgate.get_monitor(schedule_id)
    except OryxGateError as exc:
        logger.info("No takeoff deadline for schedule %s: %s", schedule_id, exc)
        return None
    running = monitor.monitor_type == "takeoff" and monitor.lifecycle in OPEN_LIFECYCLES
    return deadline_of(monitor) if running else None


def _is_active_booking(booking: LiveFlightBooking) -> bool:
    status_norm = (booking.status or "").strip().lower()
    if status_norm in _INACTIVE_BOOKING_STATUSES:
        return False
    if booking.released_at is not None:
        return False
    return booking.departure_pilot_id is not None or booking.arrival_pilot_id is not None


async def release_local_claim(db: AsyncSession, ac: LiveAircraft, now: datetime) -> None:
    """Free the aircraft and its bookings in our own tables. ``now`` is naive UTC."""
    ac.current_pilot_id = None
    schedules = await db.execute(
        select(LiveFlightSchedule).where(LiveFlightSchedule.aircraft_id == ac.id)
    )
    schedule_ids = [schedule.id for schedule in schedules.scalars().all()]
    if not schedule_ids:
        return
    bookings = await db.execute(
        select(LiveFlightBooking).where(LiveFlightBooking.schedule_id.in_(schedule_ids))
    )
    for booking in bookings.scalars().all():
        if _is_active_booking(booking):
            booking.status = "released"
            booking.released_at = now
            booking.released_by = None


async def _ended_schedules(oryxgate: OryxGateClient) -> set[str]:
    """Schedules whose crew OryxGate took off."""
    ended = await oryxgate.get_monitors(lifecycle="unassigned", limit=_MAX_MONITORS)
    return {monitor.schedule_id for monitor in ended.monitors if monitor.schedule_id}


async def _crews(oryxgate: OryxGateClient) -> dict[str, set[str]]:
    """Infinite Flight user IDs (lowercase) of the crew of every schedule, flown ones too."""
    data = await oryxgate.get_fleet_schedules(include_inactive=True)
    return {
        leg.id: {member.user_id.strip().lower() for member in leg.crew if member.user_id}
        for leg in data.schedules
        if leg.id
    }


async def release_expired_claims(
    db: AsyncSession,
    oryxgate: OryxGateClient,
    *,
    pilot_id: int | None = None,
    aircraft_id: int | None = None,
    booking_id: int | None = None,
) -> None:
    """Drop the claims that OryxGate ended because the aircraft did not take off in time.

    OryxGate cannot change our tables, so this runs before bookings are listed, made or
    dispatched and before a claim. It looks at the bookings of this pilot, on this aircraft or
    with this ID, or at all of them. Commits.

    Legs booked together are one claim, and OryxGate only knows the pilot as crew of the first.
    So they all stay while the pilot is crew of any of them, or when OryxGate does not know one
    of them. An ended timer alone proves nothing: it may be older than the booking.
    """
    wanted = []
    if pilot_id is not None:
        wanted += [
            LiveFlightBooking.departure_pilot_id == pilot_id,
            LiveFlightBooking.arrival_pilot_id == pilot_id,
        ]
    if aircraft_id is not None:
        wanted.append(LiveFlightSchedule.aircraft_id == aircraft_id)
    if booking_id is not None:
        wanted.append(LiveFlightBooking.id == booking_id)
    booked = [LiveFlightBooking.status == "booked", LiveFlightBooking.released_at.is_(None)]
    aircraft = (
        select(LiveFlightSchedule.aircraft_id)
        .join(LiveFlightBooking, LiveFlightBooking.schedule_id == LiveFlightSchedule.id)
        .where(*booked, *([or_(*wanted)] if wanted else []))
    )
    # Every leg of those bookings, also one that is dispatched or flown.
    rows = await db.execute(
        select(
            LiveFlightBooking.id,
            LiveFlightBooking.status,
            LiveFlightBooking.departure_pilot_id,
            LiveFlightBooking.arrival_pilot_id,
            LiveFlightBooking.booked_at,
            LiveFlightSchedule.aircraft_id,
            LiveFlightSchedule.if_schedule_id,
        )
        .join(LiveFlightSchedule, LiveFlightSchedule.id == LiveFlightBooking.schedule_id)
        .where(
            LiveFlightSchedule.aircraft_id.in_(aircraft),
            LiveFlightBooking.released_at.is_(None),
            LiveFlightBooking.status.not_in(_INACTIVE_BOOKING_STATUSES - {"completed"}),
        )
    )
    claims: dict[tuple, list] = {}
    for row in rows.all():
        key = (row.aircraft_id, row.departure_pilot_id, row.arrival_pilot_id, row.booked_at)
        claims.setdefault(key, []).append(row)
    if not claims:
        return
    try:
        ended = await _ended_schedules(oryxgate)
        expired = [
            legs
            for legs in claims.values()
            if any(leg.status == "booked" and leg.if_schedule_id in ended for leg in legs)
        ]
        if not expired:
            return
        crews = await _crews(oryxgate)
    except OryxGateError as exc:
        logger.warning("Expired claims are unknown: %s", exc)
        return

    pilot_ids = {
        p for (leg, *_) in expired for p in (leg.departure_pilot_id, leg.arrival_pilot_id) if p
    }
    pilots = await db.execute(select(Pilot.id, Pilot.ifuserid).where(Pilot.id.in_(pilot_ids)))
    if_ids = {pilot.id: (pilot.ifuserid or "").strip().lower() for pilot in pilots.all()}
    for legs in expired:
        holders = {legs[0].departure_pilot_id, legs[0].arrival_pilot_id} - {None}
        holder_ids = {if_ids.get(pilot) for pilot in holders}
        on_legs = [crews.get(leg.if_schedule_id) for leg in legs if leg.if_schedule_id]
        if any(crew is None or crew & holder_ids for crew in on_legs):
            continue
        await _release_claim(db, legs[0].aircraft_id, {leg.id for leg in legs}, holders)
    await db.commit()


async def _release_claim(
    db: AsyncSession, aircraft_id: int, booking_ids: set[int], holders: set[int]
) -> None:
    """Free these bookings, and the aircraft unless another pilot has it by now."""
    # End the snapshot, then lock: the aircraft may have been claimed again meanwhile.
    await db.commit()
    locked = await db.execute(
        select(LiveAircraft)
        .where(LiveAircraft.id == aircraft_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    ac = locked.scalar_one_or_none()
    found = await db.execute(
        select(LiveFlightBooking)
        .where(LiveFlightBooking.id.in_(booking_ids))
        .execution_options(populate_existing=True)
    )
    bookings = list(found.scalars().all())
    if ac is None or not any(booking.status == "booked" for booking in bookings):
        return
    now = datetime.now(timezone.utc).replace(tzinfo=None, microsecond=0)
    for booking in bookings:
        if _is_active_booking(booking):
            booking.status = "released"
            booking.released_at = now
            booking.released_by = None
    if ac.current_pilot_id in holders:
        ac.current_pilot_id = None
    logger.info("AUDIT expired_claim_cleared registration=%s", ac.registration)
