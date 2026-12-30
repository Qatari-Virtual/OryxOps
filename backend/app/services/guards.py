"""Takeoff timers and stopped flights. OryxGate watches and releases them; OryxOps follows."""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.live_models import LiveAircraft, LiveFlightBooking, LiveFlightSchedule
from app.schemas.monitors import MonitorData
from app.services.oryxgate import OryxGateClient, OryxGateError

logger = logging.getLogger(__name__)

# Not yet recovered, released or finished.
OPEN_LIFECYCLES = ("monitoring", "warned")

_INACTIVE_BOOKING_STATUSES = frozenset(
    {"cancelled", "completed", "no_show", "reassigned", "released", "auto_released"}
)


async def open_monitors(oryxgate: OryxGateClient) -> list[MonitorData]:
    """Every running takeoff timer and stopped flight that nobody has taken over."""
    found = await asyncio.gather(
        *(oryxgate.get_monitors(lifecycle=lifecycle) for lifecycle in OPEN_LIFECYCLES)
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


async def release_expired_claims(
    db: AsyncSession, oryxgate: OryxGateClient, pilot_id: int, aircraft_id: int | None
) -> None:
    """Drop the claims that OryxGate ended because the aircraft did not take off in time.

    OryxGate cannot change our tables, so this runs before a claim or booking and looks at what
    could block it: the bookings of this pilot and those on this aircraft. Commits.
    """
    held_by = [
        LiveFlightBooking.departure_pilot_id == pilot_id,
        LiveFlightBooking.arrival_pilot_id == pilot_id,
    ]
    if aircraft_id is not None:
        held_by.append(LiveFlightSchedule.aircraft_id == aircraft_id)
    rows = await db.execute(
        select(LiveFlightBooking.id, LiveFlightSchedule.aircraft_id, LiveFlightSchedule.if_schedule_id)
        .join(LiveFlightSchedule, LiveFlightSchedule.id == LiveFlightBooking.schedule_id)
        .where(
            LiveFlightBooking.status == "booked",
            LiveFlightBooking.released_at.is_(None),
            LiveFlightSchedule.if_schedule_id.is_not(None),
            or_(*held_by),
        )
    )
    for booking_id, booked_aircraft_id, if_schedule_id in rows.all():
        try:
            monitor = await oryxgate.get_monitor(if_schedule_id)
        except OryxGateError:
            continue
        if monitor.lifecycle != "unassigned":
            continue
        # End the snapshot, then lock: the aircraft may have been claimed again meanwhile.
        await db.commit()
        locked = await db.execute(
            select(LiveAircraft)
            .where(LiveAircraft.id == booked_aircraft_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        ac = locked.scalar_one_or_none()
        status = await db.execute(
            select(LiveFlightBooking.status).where(LiveFlightBooking.id == booking_id)
        )
        if ac is not None and status.scalar_one_or_none() == "booked":
            now = datetime.now(timezone.utc).replace(tzinfo=None, microsecond=0)
            await release_local_claim(db, ac, now)
            logger.info("AUDIT expired_claim_cleared registration=%s", ac.registration)
    await db.commit()
