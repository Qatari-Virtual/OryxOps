"""Guard alerts, Discord pilot reminder, and force-release endpoints."""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.fleet_ops import get_oryxgate_client
from app.core.database import get_db
from app.core.dependencies import get_current_pilot
from app.models.live_models import LiveAircraft, Permission, Pilot, StaffRole
from app.schemas.monitors import MonitorAck, MonitorData
from app.schemas.telemetry import OrganizationScheduleData
from app.services.discord_service import format_pilot_mention, send_fleet_log_webhook
from app.services.guards import OPEN_LIFECYCLES, deadline_of, open_monitors, release_local_claim
from app.services.oryxgate import (
    OryxGateClient,
    OryxGateError,
    OryxGateNotFoundError,
    OryxGateTimeoutError,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/v1/guards", tags=["guards"])

REMINDER_COOLDOWN = timedelta(minutes=10)
# OryxGate monitor type to alert ID prefix, alert type and status
_ALERT_KINDS = {
    "stopped": ("tod", "stopped_at_tod", "StoppedAlert"),
    "takeoff": ("takeoff", "takeoff_deadline_expired", "TakeoffDeadline"),
}
_STAFF_CALLSIGNS = frozenset({"QRV001", "QRV002", "QRV003", "QRV004", "QRV008"})
_STAFF_PERMISSIONS = frozenset({"admin", "staff", "manager", "executive", "scheduler"})


# Two reminders for one alert at the same moment must not both reach the pilot.
_reminding = asyncio.Lock()


class GuardAlertOut(BaseModel):
    alert_id: str
    alert_type: str
    aircraft_id: str
    registration: str
    pilot_id: int | None = None
    pilot_callsign: str | None = None
    status: str
    escalates_at: datetime | None = None
    seconds_remaining: int = 0
    last_reminded_at: datetime | None = None


class GuardAlertsResponse(BaseModel):
    count: int
    alerts: list[GuardAlertOut] = Field(default_factory=list)


class RemindResponse(BaseModel):
    alert_id: str
    sent: bool
    reminded_at: datetime
    cooldown_seconds: int = 600


class ForceReleaseResponse(BaseModel):
    alert_id: str
    aircraft_id: str
    registration: str
    status: str = "AVAILABLE"
    released_at: datetime
    released_by: int


async def _is_staff_or_admin(db: AsyncSession, pilot: Pilot) -> bool:
    clean_callsign = (pilot.callsign or "").strip().upper()
    if clean_callsign in _STAFF_CALLSIGNS:
        return True

    role_res = await db.execute(
        select(StaffRole).where(StaffRole.user_id == pilot.id).limit(1)
    )
    if role_res.scalar_one_or_none() is not None:
        return True

    perm_res = await db.execute(
        select(Permission)
        .where(Permission.userid == pilot.id, Permission.name.in_(_STAFF_PERMISSIONS))
        .limit(1)
    )
    return perm_res.scalar_one_or_none() is not None


async def _load_pilot_maps(db: AsyncSession) -> tuple[dict[int, Pilot], dict[str, Pilot]]:
    pilots_res = await db.execute(select(Pilot))
    pilots = list(pilots_res.scalars().all())
    by_id = {p.id: p for p in pilots}
    by_if_id = {p.ifuserid.strip().lower(): p for p in pilots if getattr(p, "ifuserid", None)}
    return by_id, by_if_id


async def _load_aircraft_maps(
    db: AsyncSession,
) -> tuple[dict[str, LiveAircraft], dict[str, LiveAircraft]]:
    ac_res = await db.execute(select(LiveAircraft))
    aircraft = list(ac_res.scalars().all())
    by_if_id = {ac.if_aircraft_id: ac for ac in aircraft if getattr(ac, "if_aircraft_id", None)}
    by_reg = {
        ac.registration.strip().upper(): ac
        for ac in aircraft
        if getattr(ac, "registration", None)
    }
    return by_if_id, by_reg


def _resolve_pilot_for_crew(
    ac: LiveAircraft | None,
    crew_ids: list[str],
    pilots_by_id: dict[int, Pilot],
    pilots_by_if_id: dict[str, Pilot],
) -> Pilot | None:
    if ac and getattr(ac, "current_pilot_id", None) in pilots_by_id:
        return pilots_by_id[ac.current_pilot_id]
    for if_id in crew_ids:
        if if_id in pilots_by_if_id:
            return pilots_by_if_id[if_id]
    return None


def _gateway_error(exc: OryxGateError) -> HTTPException:
    code = (
        status.HTTP_504_GATEWAY_TIMEOUT
        if isinstance(exc, OryxGateTimeoutError)
        else status.HTTP_502_BAD_GATEWAY
    )
    return HTTPException(status_code=code, detail=str(exc))


async def _legs_by_id(oryxgate: OryxGateClient) -> dict[str, OrganizationScheduleData]:
    """Callsign, route and crew per schedule, which monitors do not carry."""
    try:
        data = await oryxgate.get_fleet_schedules()
    except OryxGateError as exc:
        logger.warning("Guard alerts have no crew details: %s", exc)
        return {}
    return {leg.id: leg for leg in data.schedules if leg.id}


def _crew_ids(leg: OrganizationScheduleData | None) -> list[str]:
    return [m.user_id.strip().lower() for m in leg.crew if m.user_id] if leg else []


def _registration(monitor: MonitorData) -> str:
    return (monitor.registration or "").strip().upper()


def _as_utc(moment: datetime | None) -> datetime | None:
    if moment is None or moment.tzinfo is not None:
        return moment
    return moment.replace(tzinfo=timezone.utc)


async def _find_monitor(oryxgate: OryxGateClient, alert_id: str) -> MonitorData:
    """The open monitor behind an alert ID such as ``tod:<schedule>`` or ``takeoff:<schedule>``."""
    prefix, _, schedule_id = alert_id.strip().partition(":")
    try:
        monitor = await oryxgate.get_monitor(schedule_id) if schedule_id else None
    except OryxGateNotFoundError:
        monitor = None
    except OryxGateError as exc:
        raise _gateway_error(exc) from exc
    if (
        monitor is None
        or monitor.lifecycle not in OPEN_LIFECYCLES
        or _ALERT_KINDS.get(monitor.monitor_type or "", ("",))[0] != prefix
    ):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Guard alert '{alert_id}' not found",
        )
    # The caller addresses it by this ID, whatever the response holds.
    return monitor.model_copy(update={"schedule_id": schedule_id})


@router.get("/alerts", response_model=GuardAlertsResponse)
async def list_guard_alerts(
    _pilot: Pilot = Depends(get_current_pilot),
    db: AsyncSession = Depends(get_db),
    oryxgate: OryxGateClient = Depends(get_oryxgate_client),
) -> GuardAlertsResponse:
    """Stopped flights and running takeoff timers that OryxGate watches."""
    try:
        monitors = [m for m in await open_monitors(oryxgate) if m.monitor_type in _ALERT_KINDS]
    except OryxGateError as exc:
        raise _gateway_error(exc) from exc
    if not monitors:
        return GuardAlertsResponse(count=0)

    now = datetime.now(timezone.utc)
    legs = await _legs_by_id(oryxgate)
    pilots_by_id, pilots_by_if_id = await _load_pilot_maps(db)
    ac_by_if_id, ac_by_reg = await _load_aircraft_maps(db)

    alerts: list[GuardAlertOut] = []
    for monitor in monitors:
        prefix, alert_type, alert_status = _ALERT_KINDS[monitor.monitor_type]
        reg = _registration(monitor)
        ac = ac_by_if_id.get(monitor.aircraft_id) or ac_by_reg.get(reg)
        crew_ids = _crew_ids(legs.get(monitor.schedule_id))
        pilot = _resolve_pilot_for_crew(ac, crew_ids, pilots_by_id, pilots_by_if_id)
        escalates_at = _as_utc(deadline_of(monitor))
        alerts.append(
            GuardAlertOut(
                alert_id=f"{prefix}:{monitor.schedule_id}",
                alert_type=alert_type,
                aircraft_id=monitor.aircraft_id or reg,
                registration=reg,
                pilot_id=pilot.id if pilot else None,
                pilot_callsign=pilot.callsign if pilot else None,
                status=alert_status,
                escalates_at=escalates_at,
                seconds_remaining=(
                    max(0, int((escalates_at - now).total_seconds())) if escalates_at else 0
                ),
                last_reminded_at=_as_utc(monitor.warning_sent_at),
            )
        )

    return GuardAlertsResponse(count=len(alerts), alerts=alerts)


@router.post("/{alert_id}/remind", response_model=RemindResponse)
async def remind_guard_pilot(
    alert_id: str,
    _pilot: Pilot = Depends(get_current_pilot),
    db: AsyncSession = Depends(get_db),
    oryxgate: OryxGateClient = Depends(get_oryxgate_client),
) -> RemindResponse:
    """Send a Discord reminder to the pilot, at most once in 10 minutes."""
    async with _reminding:
        now = datetime.now(timezone.utc)
        monitor = await _find_monitor(oryxgate, alert_id)
        reminded_at = _as_utc(monitor.warning_sent_at)
        if reminded_at is not None and now - reminded_at < REMINDER_COOLDOWN:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Reminder cooldown active (10 minutes between reminders)",
            )

        leg = (await _legs_by_id(oryxgate)).get(monitor.schedule_id)
        pilots_by_id, pilots_by_if_id = await _load_pilot_maps(db)
        ac_by_if_id, ac_by_reg = await _load_aircraft_maps(db)
        reg = _registration(monitor)
        ac = ac_by_if_id.get(monitor.aircraft_id) or ac_by_reg.get(reg)
        target = _resolve_pilot_for_crew(ac, _crew_ids(leg), pilots_by_id, pilots_by_if_id)
        mention = format_pilot_mention(target)

        flight = f"{reg} ({leg.callsign})" if leg and leg.callsign else reg
        if monitor.monitor_type == "stopped":
            route = f" ({leg.origin_icao} -> {leg.destination_icao})" if leg else ""
            msg = f"Stopped Flight Reminder: {flight} is stopped in flight{route}. {mention}"
        else:
            place = f" at {monitor.parked_icao}" if monitor.parked_icao else ""
            msg = f"Takeoff Deadline Reminder: {flight}{place} has not taken off yet. {mention}"

        if not await send_fleet_log_webhook(db, msg):
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Discord reminder delivery failed",
            )
        try:
            await oryxgate.ack_monitor(monitor.schedule_id, MonitorAck(warning_sent_at=now))
        except OryxGateError as exc:
            # The pilot has the reminder; an error here would only make staff send it again.
            logger.warning("OryxGate did not store the reminder for %s: %s", alert_id, exc)

    return RemindResponse(
        alert_id=alert_id,
        sent=True,
        reminded_at=now,
        cooldown_seconds=int(REMINDER_COOLDOWN.total_seconds()),
    )


@router.post("/{alert_id}/force-release", response_model=ForceReleaseResponse)
async def force_release_guard_alert(
    alert_id: str,
    pilot: Pilot = Depends(get_current_pilot),
    db: AsyncSession = Depends(get_db),
    oryxgate: OryxGateClient = Depends(get_oryxgate_client),
) -> ForceReleaseResponse:
    """Immediately release a guarded airframe (staff/admin or assigned pilot only)."""
    now = datetime.now(timezone.utc)
    monitor = await _find_monitor(oryxgate, alert_id)

    ac_by_if_id, ac_by_reg = await _load_aircraft_maps(db)
    reg = _registration(monitor)
    ac = ac_by_if_id.get(monitor.aircraft_id) or ac_by_reg.get(reg)
    crew_ids = _crew_ids((await _legs_by_id(oryxgate)).get(monitor.schedule_id))

    is_owner = (
        (ac is not None and ac.current_pilot_id == pilot.id)
        or (bool(getattr(pilot, "ifuserid", None)) and pilot.ifuserid.strip().lower() in crew_ids)
    )
    if not is_owner and not await _is_staff_or_admin(db, pilot):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only staff/admin or the assigned pilot can force-release this airframe",
        )

    try:
        await oryxgate.release_monitor(monitor.schedule_id, reason="force_release")
    except OryxGateNotFoundError:
        logger.info("%s is already released in OryxGate; clearing the local claim", reg)
    except OryxGateError as exc:
        raise _gateway_error(exc) from exc

    if ac is not None:
        await release_local_claim(db, ac, now.replace(tzinfo=None))
    await db.commit()
    logger.info(
        "AUDIT guard_force_release alert_id=%s registration=%s released_by=%s",
        alert_id,
        reg,
        pilot.id,
    )

    return ForceReleaseResponse(
        alert_id=alert_id,
        aircraft_id=(ac.if_aircraft_id if ac else None) or monitor.aircraft_id or reg,
        registration=reg,
        status="AVAILABLE",
        released_at=now,
        released_by=pilot.id,
    )
