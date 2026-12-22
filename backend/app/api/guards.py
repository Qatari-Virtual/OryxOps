"""Guard alerts, Discord pilot reminder, and force-release endpoints."""

from __future__ import annotations

import logging
from collections.abc import AsyncIterator
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.dependencies import get_current_pilot
from app.models.guard_alert import GroundTakeoffMonitorState, StoppedFlightIncident
from app.models.live_models import LiveAircraft, Permission, Pilot, StaffRole
from app.services.discord_service import format_pilot_mention, send_fleet_log_webhook
from app.services.guards import (
    ESCALATED_UNASSIGN_GRACE,
    STOPPED_ALERT_GRACE,
    _ensure_utc,
    _naive_utc,
    _parse_crew_ids,
    _release_local_aircraft_and_bookings,
)
from app.services.oryxgate import (
    OryxGateClient,
    OryxGateError,
    OryxGateNotFoundError,
    OryxGateTimeoutError,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/v1/guards", tags=["guards"])

REMINDER_COOLDOWN = timedelta(minutes=10)
_ACTIVE_INCIDENT_LIFECYCLES = frozenset({"monitoring", "TODHold", "StoppedAlert"})
_STAFF_CALLSIGNS = frozenset({"QRV001", "QRV002", "QRV003", "QRV004", "QRV008"})
_STAFF_PERMISSIONS = frozenset({"admin", "staff", "manager", "executive", "scheduler"})


async def get_oryxgate_client() -> AsyncIterator[OryxGateClient]:
    """Provide a request-scoped OryxGateClient instance."""
    async with OryxGateClient() as client:
        yield client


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
    by_if_id = {p.ifuserid: p for p in pilots if getattr(p, "ifuserid", None)}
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


async def _resolve_alert(
    db: AsyncSession,
    alert_id: str,
) -> tuple[str, StoppedFlightIncident | GroundTakeoffMonitorState]:
    cleaned = alert_id.strip()
    if cleaned.startswith("tod:"):
        sched_id = cleaned[4:]
        kind = "tod"
    elif cleaned.startswith("takeoff:"):
        sched_id = cleaned[8:]
        kind = "takeoff"
    else:
        sched_id = cleaned
        kind = "any"

    if kind in ("tod", "any"):
        inc_res = await db.execute(
            select(StoppedFlightIncident).where(StoppedFlightIncident.schedule_id == sched_id)
        )
        for inc in inc_res.scalars().all():
            if inc.schedule_id == sched_id and inc.lifecycle in _ACTIVE_INCIDENT_LIFECYCLES:
                return "tod", inc

    if kind in ("takeoff", "any"):
        mon_res = await db.execute(
            select(GroundTakeoffMonitorState).where(GroundTakeoffMonitorState.schedule_id == sched_id)
        )
        for mon in mon_res.scalars().all():
            if mon.schedule_id == sched_id and not mon.unassigned:
                return "takeoff", mon

    raise HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail=f"Guard alert '{alert_id}' not found",
    )


@router.get("/alerts", response_model=GuardAlertsResponse)
async def list_guard_alerts(
    _pilot: Pilot = Depends(get_current_pilot),
    db: AsyncSession = Depends(get_db),
) -> GuardAlertsResponse:
    """Return active stopped-at-TOD and takeoff-deadline guard alerts with countdowns."""
    now = datetime.now(timezone.utc)
    pilots_by_id, pilots_by_if_id = await _load_pilot_maps(db)
    ac_by_if_id, ac_by_reg = await _load_aircraft_maps(db)

    alerts: list[GuardAlertOut] = []

    inc_res = await db.execute(select(StoppedFlightIncident))
    for inc in inc_res.scalars().all():
        if inc.lifecycle not in _ACTIVE_INCIDENT_LIFECYCLES:
            continue
        reg = (inc.registration or "").strip().upper()
        ac = ac_by_if_id.get(inc.aircraft_id) or ac_by_reg.get(reg)
        crew_ids = _parse_crew_ids(inc.original_crew_json)
        pilot = _resolve_pilot_for_crew(ac, crew_ids, pilots_by_id, pilots_by_if_id)

        escalates_at: datetime | None = None
        seconds_remaining = 0
        if inc.stopped_since is not None:
            stopped_since = _ensure_utc(inc.stopped_since)
            grace = STOPPED_ALERT_GRACE if inc.lifecycle == "TODHold" else ESCALATED_UNASSIGN_GRACE
            escalates_at = stopped_since + grace
            seconds_remaining = max(0, int((escalates_at - now).total_seconds()))

        last_reminded = (
            _ensure_utc(inc.eta_warning_last_attempt_at)
            if inc.eta_warning_last_attempt_at is not None
            else None
        )
        alerts.append(
            GuardAlertOut(
                alert_id=f"tod:{inc.schedule_id}",
                alert_type="stopped_at_tod",
                aircraft_id=inc.aircraft_id,
                registration=reg,
                pilot_id=pilot.id if pilot else None,
                pilot_callsign=pilot.callsign if pilot else None,
                status=inc.lifecycle,
                escalates_at=escalates_at,
                seconds_remaining=seconds_remaining,
                last_reminded_at=last_reminded,
            )
        )

    mon_res = await db.execute(select(GroundTakeoffMonitorState))
    for mon in mon_res.scalars().all():
        if mon.unassigned:
            continue
        reg = (mon.registration or "").strip().upper()
        ac = ac_by_if_id.get(mon.aircraft_id) or ac_by_reg.get(reg)
        crew_ids = _parse_crew_ids(mon.crew_json)
        pilot = _resolve_pilot_for_crew(ac, crew_ids, pilots_by_id, pilots_by_if_id)

        assigned_since = _ensure_utc(mon.assigned_since)
        escalates_at = assigned_since + timedelta(hours=int(mon.takeoff_limit_hours))
        seconds_remaining = max(0, int((escalates_at - now).total_seconds()))
        last_reminded = (
            _ensure_utc(mon.warning_sent_at)
            if mon.warning_sent_at is not None
            else None
        )

        alerts.append(
            GuardAlertOut(
                alert_id=f"takeoff:{mon.schedule_id}",
                alert_type="takeoff_deadline_expired",
                aircraft_id=mon.aircraft_id,
                registration=reg,
                pilot_id=pilot.id if pilot else None,
                pilot_callsign=pilot.callsign if pilot else None,
                status="TakeoffDeadline",
                escalates_at=escalates_at,
                seconds_remaining=seconds_remaining,
                last_reminded_at=last_reminded,
            )
        )

    return GuardAlertsResponse(count=len(alerts), alerts=alerts)


@router.post("/{alert_id}/remind", response_model=RemindResponse)
async def remind_guard_pilot(
    alert_id: str,
    _pilot: Pilot = Depends(get_current_pilot),
    db: AsyncSession = Depends(get_db),
) -> RemindResponse:
    """Send a Discord webhook reminder to the pilot with an atomic 10-minute cooldown."""
    now = datetime.now(timezone.utc)
    now_naive = _naive_utc(now)
    cutoff_naive = _naive_utc(now - REMINDER_COOLDOWN)
    kind, record = await _resolve_alert(db, alert_id)

    previous_reminded = (
        record.eta_warning_last_attempt_at
        if kind == "tod"
        else record.warning_sent_at
    )
    previous_sent = record.eta_warning_sent if kind == "tod" else record.warning_sent

    if kind == "tod":
        claim_stmt = (
            update(StoppedFlightIncident)
            .where(
                StoppedFlightIncident.schedule_id == record.schedule_id,
                or_(
                    StoppedFlightIncident.eta_warning_last_attempt_at.is_(None),
                    StoppedFlightIncident.eta_warning_last_attempt_at <= cutoff_naive,
                ),
            )
            .values(
                eta_warning_sent=True,
                eta_warning_last_attempt_at=now_naive,
                updated_at=now_naive,
            )
        )
    else:
        claim_stmt = (
            update(GroundTakeoffMonitorState)
            .where(
                GroundTakeoffMonitorState.schedule_id == record.schedule_id,
                or_(
                    GroundTakeoffMonitorState.warning_sent_at.is_(None),
                    GroundTakeoffMonitorState.warning_sent_at <= cutoff_naive,
                ),
            )
            .values(
                warning_sent=True,
                warning_sent_at=now_naive,
                updated_at=now_naive,
            )
        )

    claim_res = await db.execute(claim_stmt)
    if claim_res.rowcount == 0:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Reminder cooldown active (10 minutes between reminders)",
        )
    await db.commit()

    pilots_by_id, pilots_by_if_id = await _load_pilot_maps(db)
    ac_by_if_id, ac_by_reg = await _load_aircraft_maps(db)
    reg = (record.registration or "").strip().upper()
    ac = ac_by_if_id.get(record.aircraft_id) or ac_by_reg.get(reg)
    crew_raw = record.original_crew_json if kind == "tod" else record.crew_json
    target_pilot = _resolve_pilot_for_crew(
        ac, _parse_crew_ids(crew_raw), pilots_by_id, pilots_by_if_id
    )

    mention = format_pilot_mention(target_pilot)
    if kind == "tod":
        msg = (
            f"TOD Guard Reminder: {reg} ({record.callsign}) is paused at TOD "
            f"({record.origin_icao} -> {record.destination_icao}). {mention}"
        )
    else:
        msg = (
            f"Takeoff Deadline Reminder: {reg} ({record.callsign}) at {record.parked_icao} "
            f"has reached its takeoff limit. {mention}"
        )

    delivered = await send_fleet_log_webhook(db, msg)
    if not delivered:
        if kind == "tod":
            await db.execute(
                update(StoppedFlightIncident)
                .where(StoppedFlightIncident.schedule_id == record.schedule_id)
                .values(
                    eta_warning_sent=previous_sent,
                    eta_warning_last_attempt_at=previous_reminded,
                    updated_at=now_naive,
                )
            )
        else:
            await db.execute(
                update(GroundTakeoffMonitorState)
                .where(GroundTakeoffMonitorState.schedule_id == record.schedule_id)
                .values(
                    warning_sent=previous_sent,
                    warning_sent_at=previous_reminded,
                    updated_at=now_naive,
                )
            )
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Discord reminder delivery failed",
        )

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
    kind, record = await _resolve_alert(db, alert_id)

    ac_by_if_id, ac_by_reg = await _load_aircraft_maps(db)
    reg = (record.registration or "").strip().upper()
    ac = ac_by_if_id.get(record.aircraft_id) or ac_by_reg.get(reg)
    crew_raw = record.original_crew_json if kind == "tod" else record.crew_json
    crew_ids = _parse_crew_ids(crew_raw)

    is_owner = (
        (ac is not None and ac.current_pilot_id == pilot.id)
        or (bool(getattr(pilot, "ifuserid", None)) and pilot.ifuserid in crew_ids)
    )
    if not is_owner and not await _is_staff_or_admin(db, pilot):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only staff/admin or the assigned pilot can force-release this airframe",
        )

    gate_target = (ac.if_aircraft_id if ac and ac.if_aircraft_id else None) or record.aircraft_id or reg
    try:
        await oryxgate.release_aircraft(
            gate_target,
            pilot_if_user_id=crew_ids[0] if crew_ids else getattr(pilot, "ifuserid", None),
            schedule_id=record.schedule_id,
            reason="force_release",
        )
    except OryxGateNotFoundError:
        logger.info("Force-release target %s already absent upstream; clearing local lock", gate_target)
    except OryxGateTimeoutError as exc:
        raise HTTPException(
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
            detail=str(exc),
        ) from exc
    except OryxGateError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc

    if ac is not None:
        await _release_local_aircraft_and_bookings(db, ac, now)

    if kind == "tod":
        record.lifecycle = "completed"
        record.updated_at = _naive_utc(now)
    else:
        record.unassigned = True
        record.unassigned_at = _naive_utc(now)
        record.updated_at = _naive_utc(now)

    await db.commit()
    logger.info(
        "AUDIT guard_force_release alert_id=%s registration=%s released_by=%s",
        alert_id,
        reg,
        pilot.id,
    )

    return ForceReleaseResponse(
        alert_id=alert_id,
        aircraft_id=str(gate_target),
        registration=reg,
        status="AVAILABLE",
        released_at=now,
        released_by=pilot.id,
    )
