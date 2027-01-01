"""VIP Operations PIREP, Royal Smoothness Score & Micro-Feedback Service (V1.5).

Reuses `format_hhmm` from `cargo_pirep_service` and `OryxGateClient` from `oryxgate`
so zero direct Infinite Flight API polling or duplicate formatting logic is added.
"""

from __future__ import annotations

import logging
from datetime import datetime
from typing import Any

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.vip_models import (
    VipAssignment,
    VipAssignmentLeg,
    VipFeedback,
)
from app.services.cargo_pirep_service import format_hhmm
from app.services.oryxgate import OryxGateClient
from app.services.vip_contract_generator import (
    load_vip_settings,
    setting_float,
    setting_int,
)
from app.services.vip_service import VipServiceError, get_assignment_by_id

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# Royal Smoothness Score (0.00 - 5.00)
# ---------------------------------------------------------------------------
def compute_royal_smoothness(
    *,
    landing_fpms: list[int],
    on_time: bool,
    all_legs_completed: bool,
    target_fpm: int = 180,
    max_allowed_fpm: int = 400,
) -> dict[str, Any]:
    """Compute the `0.00 - 5.00` Royal Smoothness Score.

    - Landing Smoothness (`0.00 - 2.50`):
        - `<= target_fpm` (default 180 fpm) -> `2.50` (Royal Smoothness Seal)
        - `target_fpm .. max_allowed_fpm` -> linear pro-rate down to `0.50`
        - `> max_allowed_fpm` (default 400 fpm) -> `0.00` (comfort violation)
        - No telemetry recorded -> neutral `2.00`
    - Operational Discipline (`0.00 - 2.50`):
        - `+1.25` for on-time completion (before `deadline_at`)
        - `+1.25` for completing all planned legs (incl. fuel stops)
    """
    if landing_fpms:
        avg_fpm = round(sum(abs(f) for f in landing_fpms) / len(landing_fpms))
        if avg_fpm <= target_fpm:
            landing_score = 2.50
        elif avg_fpm >= max_allowed_fpm:
            landing_score = 0.00
        else:
            span = max(1, max_allowed_fpm - target_fpm)
            ratio = (avg_fpm - target_fpm) / span
            landing_score = round(2.50 * (1.0 - ratio * 0.80), 2)
        royal_seal = avg_fpm <= target_fpm
    else:
        avg_fpm = None
        landing_score = 2.00
        royal_seal = False

    discipline_score = (1.25 if on_time else 0.25) + (1.25 if all_legs_completed else 0.50)
    total = round(min(5.00, max(0.00, landing_score + discipline_score)), 2)

    return {
        "smoothness_score": total,
        "landing_component": round(landing_score, 2),
        "discipline_component": round(discipline_score, 2),
        "avg_landing_fpm": avg_fpm,
        "target_fpm": target_fpm,
        "max_allowed_fpm": max_allowed_fpm,
        "royal_seal_awarded": royal_seal,
    }


# ---------------------------------------------------------------------------
# PIREP Suggestion via OryxGate
# ---------------------------------------------------------------------------
async def suggest_vip_pirep(
    db: AsyncSession,
    *,
    pilot_id: int,
    assignment_id: int,
    leg_id: int,
    oryxgate: OryxGateClient | None = None,
) -> dict[str, Any]:
    """Return pre-filled PIREP details for a VIP leg (reusing OryxGate)."""
    assignment = await get_assignment_by_id(db, assignment_id)
    if assignment is None or assignment.pilot_id != pilot_id:
        raise VipServiceError("Assignment not found.", 404)
    leg = next((l for l in assignment.legs if l.id == leg_id), None)
    if leg is None:
        raise VipServiceError("Leg not found.", 404)

    settings_map = await load_vip_settings(db)
    multiplier = setting_float(settings_map, "default_multiplier", 1.5)

    est_minutes = max(25, round((leg.distance_nm / 460.0) * 60)) if leg.distance_nm else 60
    detected_fpm = leg.landing_fpm
    detected_minutes = est_minutes
    detected_date = datetime.utcnow().strftime("%Y-%m-%d")

    # Best-effort LIVE telemetry lookup from OryxGate (`landingStats[]` & recent flights)
    if oryxgate is not None and assignment.mode == "LIVE" and assignment.fleet and assignment.fleet.live_aircraft_id:
        get_flights = getattr(oryxgate, "get_aircraft_flights", None)
        if callable(get_flights):
            try:
                flights = await get_flights(assignment.fleet.live_aircraft_id)
                for f in (flights if isinstance(flights, list) else []):
                    if not isinstance(f, dict):
                        continue
                    orig = str(f.get("originAirport") or f.get("origin") or "").upper()
                    dest = str(f.get("destinationAirport") or f.get("destination") or "").upper()
                    if orig == leg.origin_icao and dest == leg.destination_icao:
                        if f.get("totalTime"):
                            detected_minutes = max(1, round(float(f["totalTime"])))
                        lstats = f.get("landingStats") or []
                        if isinstance(lstats, list) and lstats:
                            max_vs = max(
                                abs(float(s.get("verticalSpeed") or 0.0))
                                for s in lstats
                                if isinstance(s, dict)
                            )
                            if max_vs > 0:
                                detected_fpm = round(max_vs * 196.850394)
                        if f.get("created"):
                            detected_date = str(f["created"])[:10]
                        break
            except Exception as exc:
                logger.warning("OryxGate VIP flight lookup failed: %s", exc)

    return {
        "assignment_id": assignment.id,
        "leg_id": leg.id,
        "flight_number": assignment.flight_number,
        "callsign_used": assignment.callsign_used,
        "origin_icao": leg.origin_icao,
        "destination_icao": leg.destination_icao,
        "type_icao": assignment.type_icao,
        "multiplier": multiplier,
        "suggested_duration_minutes": detected_minutes,
        "suggested_duration_hhmm": format_hhmm(detected_minutes),
        "suggested_landing_fpm": detected_fpm,
        "suggested_date": detected_date,
        "oryxgate_available": oryxgate is not None,
    }


# ---------------------------------------------------------------------------
# Submit PIREP & Finalize Assignment
# ---------------------------------------------------------------------------
async def submit_vip_pirep(
    db: AsyncSession,
    core_db: AsyncSession,
    *,
    pilot_id: int,
    assignment_id: int,
    leg_id: int,
    duration_minutes: int,
    landing_fpm: int | None = None,
    flight_date: str | None = None,
    comments: str | None = None,
    oryxgate: OryxGateClient | None = None,
) -> VipAssignment:
    assignment = await get_assignment_by_id(db, assignment_id)
    if assignment is None or assignment.pilot_id != pilot_id:
        raise VipServiceError("Assignment not found.", 404)
    leg = next((l for l in assignment.legs if l.id == leg_id), None)
    if leg is None:
        raise VipServiceError("Leg not found.", 404)
    if leg.status == "COMPLETED":
        raise VipServiceError("This leg is already completed.", 409)

    settings_map = await load_vip_settings(db)
    multiplier = setting_float(settings_map, "default_multiplier", 1.5)
    target_fpm = setting_int(settings_map, "smoothness_target_fpm", 180)
    max_fpm = setting_int(settings_map, "max_allowed_fpm", 400)

    pirep_id: int | None = None
    if oryxgate is not None:
        try:
            date_str = flight_date or datetime.utcnow().strftime("%Y-%m-%d")
            note = (
                f"VIP {assignment.contract.division if assignment.contract else 'VIP'} | "
                f"{assignment.callsign_used} | {multiplier}x"
            )
            if comments:
                note = f"{note} | {comments.strip()}"
            res = await oryxgate.submit_pirep(
                pilot_id=pilot_id,
                flight_num=assignment.flight_number,
                departure=leg.origin_icao,
                arrival=leg.destination_icao,
                flight_time=format_hhmm(duration_minutes),
                flight_date=date_str,
                comment=note,
            )
            if isinstance(res, dict) and res.get("pirep_id"):
                pirep_id = int(res["pirep_id"])
        except Exception as exc:
            raise VipServiceError(
                f"CrewCenter PIREP submission failed via OryxGate: {exc}", 502
            ) from exc

    leg.landing_fpm = abs(landing_fpm) if landing_fpm is not None else leg.landing_fpm
    leg.pirep_id = pirep_id
    leg.pirep_status = 0  # PENDING review
    leg.status = "AWAITING_PIREP"

    # Update assignment status
    if all(l.status in ("AWAITING_PIREP", "COMPLETED") for l in assignment.legs):
        assignment.status = "AWAITING_PIREP"

    # If no OryxGate wired yet in local dev, keep explicit awaiting status;
    # otherwise `sync_vip_pirep_statuses` promotes APPROVED legs & finalizes.
    await db.commit()
    return await get_assignment_by_id(db, assignment.id)  # type: ignore[return-value]


async def _finalize_assignment_if_complete(
    db: AsyncSession,
    assignment: VipAssignment,
    settings_map: dict[str, str],
) -> None:
    completed_count = sum(1 for l in assignment.legs if l.status == "COMPLETED")
    assignment.completed_legs = completed_count
    if completed_count < len(assignment.legs):
        return

    now = datetime.utcnow()
    target_fpm = setting_int(settings_map, "smoothness_target_fpm", 180)
    max_fpm = setting_int(settings_map, "max_allowed_fpm", 400)
    fpms = [int(l.landing_fpm) for l in assignment.legs if l.landing_fpm is not None]
    on_time = now <= assignment.deadline_at

    summary = compute_royal_smoothness(
        landing_fpms=fpms,
        on_time=on_time,
        all_legs_completed=True,
        target_fpm=target_fpm,
        max_allowed_fpm=max_fpm,
    )
    assignment.smoothness_score = summary["smoothness_score"]
    assignment.avg_landing_fpm = summary["avg_landing_fpm"]
    assignment.status = "COMPLETED"
    assignment.completed_at = now

    # Persistent fleet positioning: update current_icao to final leg destination
    final_leg = max(assignment.legs, key=lambda l: l.leg_number)
    if assignment.fleet is not None:
        assignment.fleet.current_icao = final_leg.destination_icao
        assignment.fleet.status = "READY"
        assignment.fleet.claimed_by_pilot_id = None
        assignment.fleet.claimed_at = None
        assignment.fleet.claim_expires_at = None


async def sync_vip_pirep_statuses(
    db: AsyncSession,
    core_db: AsyncSession,
    *,
    assignment_id: int,
) -> VipAssignment:
    """Sync CrewCenter `pireps.status` (0=Pending, 1=Approved, 2=Rejected)."""
    assignment = await get_assignment_by_id(db, assignment_id)
    if assignment is None:
        raise VipServiceError("Assignment not found.", 404)

    linked_legs = [l for l in assignment.legs if l.pirep_id is not None]
    if linked_legs:
        ids = [int(l.pirep_id) for l in linked_legs if l.pirep_id is not None]
        placeholders = ", ".join(str(i) for i in ids)
        try:
            rows = (
                await core_db.execute(
                    text(f"SELECT id, status FROM pireps WHERE id IN ({placeholders})")
                )
            ).all()
            status_map = {int(r[0]): int(r[1]) for r in rows}
        except Exception as exc:
            logger.warning("sync_vip_pirep_statuses failed reading pireps: %s", exc)
            status_map = {}

        now = datetime.utcnow()
        for leg in linked_legs:
            st = status_map.get(int(leg.pirep_id))  # type: ignore[arg-type]
            if st is None:
                continue
            leg.pirep_status = st
            if st == 1:
                leg.status = "COMPLETED"
                leg.completed_at = leg.completed_at or now
            elif st == 2:
                # Auto-unlock rejected leg for clean re-file (matches Cargo v2)
                leg.pirep_id = None
                leg.status = "PENDING"

    settings_map = await load_vip_settings(db)
    await _finalize_assignment_if_complete(db, assignment, settings_map)
    await db.commit()
    return await get_assignment_by_id(db, assignment.id)  # type: ignore[return-value]


# ---------------------------------------------------------------------------
# In-App Micro-Feedback (Replaces 20-day Google Form)
# ---------------------------------------------------------------------------
async def submit_vip_feedback(
    db: AsyncSession,
    *,
    pilot_id: int,
    assignment_id: int,
    route_realism: int,
    briefing_accuracy: int,
    fuel_stop_suitability: int | None = None,
    comment: str | None = None,
) -> VipFeedback:
    assignment = await get_assignment_by_id(db, assignment_id)
    if assignment is None or assignment.pilot_id != pilot_id:
        raise VipServiceError("Assignment not found.", 404)
    if assignment.status != "COMPLETED":
        raise VipServiceError("Feedback can only be submitted after completing the mission.", 409)

    existing = (
        await db.execute(
            select(VipFeedback).where(VipFeedback.assignment_id == assignment_id)
        )
    ).scalar_one_or_none()
    if existing is not None:
        raise VipServiceError("Feedback already submitted for this mission.", 409)

    division = assignment.contract.division if assignment.contract else "AMIRI"
    row = VipFeedback(
        assignment_id=assignment_id,
        pilot_id=pilot_id,
        division=division,
        route_realism=route_realism,
        briefing_accuracy=briefing_accuracy,
        fuel_stop_suitability=fuel_stop_suitability,
        comment=(comment or "").strip()[:500] or None,
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return row
