"""Core VIP Operations Service (Amiri Flight & Qatar Executive).

Handles:
- Callsign formatting (`Amiri <num> VA [Heavy]` / `NetJets <num> QR`)
- SimBrief pre-filled URL builder (reusing helpers from `cargo_dispatch_links`)
- Claim expiry auto-release (`claim_timeout_hours`, matching Cargo v2)
- 1 active VIP assignment per pilot concurrency lock
- Claim / Release in Hybrid (`LIVE` / `VIRTUAL`) + Free Mode overflow
- Twin-Ship Convoy partner linking (`convoy_group_id`)
- Dynamic Fuel-Stop leg insertion, removal & clean re-numbering
- Assignment depart & cancel lifecycle
"""

from __future__ import annotations

import re
from datetime import datetime, timedelta
from typing import Any
from urllib.parse import urlencode

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.vip_models import (
    VipAircraftProfile,
    VipAssignment,
    VipAssignmentLeg,
    VipContract,
    VipFboAirport,
    VipFleet,
)
from app.services.cargo_dispatch_links import _extract_flight_number, build_flightaware_url
from app.services.cargo_generator import load_airport_coords
from app.services.vip_contract_generator import (
    compute_distance_nm,
    load_vip_settings,
    rank_meets_minimum,
    resolve_pilot_rank,
    setting_bool,
    setting_int,
)

ACTIVE_ASSIGNMENT_STATUSES = ("PLANNED", "IN_FLIGHT", "AWAITING_PIREP")

_VIP_SIMBRIEF_TYPE_MAP: dict[str, str] = {
    "B737": "B737",
    "CL35": "CL35",
    "A318": "A318",
    "A319": "A319",
    "A332": "A332",
    "B748": "B748",
}


class VipServiceError(ValueError):
    """Domain error with an HTTP status hint for API endpoints."""

    def __init__(self, message: str, status_code: int = 400) -> None:
        super().__init__(message)
        self.status_code = status_code


# ---------------------------------------------------------------------------
# Pure Helpers (Callsign & Dispatch URLs)
# ---------------------------------------------------------------------------
def format_vip_callsign(
    division: str,
    flight_number: str,
    is_heavy: bool = False,
    callsign_suffix: str | None = None,
) -> str:
    """Build official Amiri / Executive radio callsign string.

    - AMIRI: `Amiri <number> VA` (append `Heavy` for A332/B748)
    - EXECUTIVE: `NetJets <number> QR`
    """
    digits = re.sub(r"\D", "", callsign_suffix or "") or _extract_flight_number(flight_number)
    if not digits:
        digits = "001"
    if division == "AMIRI":
        base = f"Amiri {digits} VA"
        return f"{base} Heavy" if is_heavy else base
    return f"NetJets {digits} QR"


def build_vip_simbrief_url(
    *,
    division: str,
    flight_number: str,
    origin_icao: str,
    destination_icao: str,
    type_icao: str,
    registration: str | None = None,
) -> str:
    """Return a pre-filled SimBrief dispatch URL for the active VIP leg."""
    airline = "QAF" if division == "AMIRI" else "QQE"
    sb_type = _VIP_SIMBRIEF_TYPE_MAP.get(type_icao.upper(), type_icao.upper())
    params: dict[str, str] = {
        "airline": airline,
        "fltnum": _extract_flight_number(flight_number),
        "orig": origin_icao.upper(),
        "dest": destination_icao.upper(),
        "type": sb_type,
        "units": "KGS",
    }
    if registration:
        params["reg"] = registration.upper()
    return f"https://dispatch.simbrief.com/options/custom?{urlencode(params)}"


def build_assignment_simbrief_url(assignment: VipAssignment) -> str | None:
    """Build SimBrief link for the next active/pending leg of an assignment."""
    if not assignment.legs:
        return None
    target = next(
        (l for l in assignment.legs if l.status in ("IN_FLIGHT", "PENDING")),
        assignment.legs[-1],
    )
    division = assignment.contract.division if assignment.contract else "AMIRI"
    reg = assignment.fleet.registration if assignment.fleet else None
    return build_vip_simbrief_url(
        division=division,
        flight_number=assignment.flight_number,
        origin_icao=target.origin_icao,
        destination_icao=target.destination_icao,
        type_icao=assignment.type_icao,
        registration=reg,
    )


def build_leg_flightaware_url(origin_icao: str, destination_icao: str) -> str:
    return build_flightaware_url(origin_icao, destination_icao)


# ---------------------------------------------------------------------------
# Auto-Release & Active Assignment Lookup
# ---------------------------------------------------------------------------
async def release_expired_claims(db: AsyncSession) -> int:
    """Auto-release CLAIMED VIP tails past `claim_expires_at` back to READY."""
    now = datetime.utcnow()
    expired = (
        await db.execute(
            select(VipFleet).where(
                VipFleet.status == "CLAIMED",
                VipFleet.claim_expires_at.is_not(None),
                VipFleet.claim_expires_at < now,
            )
        )
    ).scalars().all()
    count = 0
    for tail in expired:
        tail.status = "READY"
        tail.claimed_by_pilot_id = None
        tail.claimed_at = None
        tail.claim_expires_at = None
        count += 1
    if count:
        await db.flush()
    return count


async def get_active_assignment(
    db: AsyncSession, pilot_id: int
) -> VipAssignment | None:
    return (
        await db.execute(
            select(VipAssignment)
            .where(
                VipAssignment.pilot_id == pilot_id,
                VipAssignment.status.in_(ACTIVE_ASSIGNMENT_STATUSES),
            )
            .order_by(VipAssignment.claimed_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()


async def get_assignment_by_id(
    db: AsyncSession, assignment_id: int
) -> VipAssignment | None:
    return (
        await db.execute(select(VipAssignment).where(VipAssignment.id == assignment_id))
    ).scalar_one_or_none()


# ---------------------------------------------------------------------------
# Claim Contract (Hybrid LIVE / VIRTUAL + Free Mode Overflow)
# ---------------------------------------------------------------------------
async def claim_vip_contract(
    db: AsyncSession,
    core_db: AsyncSession,
    *,
    pilot_id: int,
    contract_id: int,
    fleet_id: int | None = None,
    type_icao: str | None = None,
    free_mode: bool = False,
) -> VipAssignment:
    await release_expired_claims(db)
    settings_map = await load_vip_settings(db)
    if not setting_bool(settings_map, "vip_enabled", True):
        raise VipServiceError("VIP Operations are currently in maintenance mode.", 503)

    # 1. Concurrency lock: max 1 active VIP assignment per pilot
    existing = await get_active_assignment(db, pilot_id)
    if existing is not None:
        raise VipServiceError(
            f"You already have an active VIP assignment ({existing.flight_number}). Complete or cancel it first.",
            409,
        )

    # 2. Load contract
    contract = (
        await db.execute(select(VipContract).where(VipContract.id == contract_id))
    ).scalar_one_or_none()
    if contract is None or contract.status != "OPEN":
        raise VipServiceError("Contract not found or no longer open.", 404)

    # 3. Rank eligibility
    pilot_rank = await resolve_pilot_rank(core_db, pilot_id)
    if not rank_meets_minimum(pilot_rank, contract.min_rank_name):
        raise VipServiceError(
            f"Rank {contract.min_rank_name}+ required for this mission (current: {pilot_rank}).",
            403,
        )

    # 4. Resolve fleet tail vs Free Mode overflow
    now = datetime.utcnow()
    claim_timeout_hours = setting_int(settings_map, "claim_timeout_hours", 12)
    free_overflow_enabled = setting_bool(settings_map, "free_mode_overflow_enabled", True)

    selected_tail: VipFleet | None = None
    selected_profile: VipAircraftProfile | None = None
    mode = "VIRTUAL"

    if fleet_id is not None and not free_mode:
        selected_tail = (
            await db.execute(select(VipFleet).where(VipFleet.id == fleet_id))
        ).scalar_one_or_none()
        if selected_tail is None or selected_tail.division != contract.division:
            raise VipServiceError("Selected VIP aircraft not found for this division.", 404)
        if selected_tail.mode == "RETIRED" or selected_tail.status != "READY":
            raise VipServiceError(
                f"Aircraft {selected_tail.registration} is not currently READY.", 409
            )
        selected_profile = selected_tail.profile
        mode = "LIVE" if selected_tail.mode == "LIVE" else "VIRTUAL"
    elif not free_mode:
        # Auto-pick preferred or any eligible READY tail (prefer LIVE, then VIRTUAL)
        target_type = (type_icao or contract.required_type_icao or "").upper() or None
        q = select(VipFleet).where(
            VipFleet.division == contract.division,
            VipFleet.mode != "RETIRED",
            VipFleet.status == "READY",
        )
        if target_type:
            q = q.where(VipFleet.type_icao == target_type)
        candidates = (await db.execute(q)).scalars().all()
        # Prefer preferred_fleet_id -> LIVE -> matching origin_icao -> first
        candidates.sort(
            key=lambda t: (
                0 if contract.preferred_fleet_id == t.id else 1,
                0 if t.mode == "LIVE" else 1,
                0 if t.current_icao == contract.origin_icao else 1,
                t.id,
            )
        )
        if candidates:
            selected_tail = candidates[0]
            selected_profile = selected_tail.profile
            mode = "LIVE" if selected_tail.mode == "LIVE" else "VIRTUAL"
        elif not free_overflow_enabled:
            raise VipServiceError(
                "No READY aircraft available for this contract and Free Mode overflow is disabled.",
                409,
            )
        else:
            free_mode = True

    if free_mode:
        if not free_overflow_enabled:
            raise VipServiceError("Free Mode overflow is currently disabled by staff.", 403)
        chosen_type = (type_icao or contract.required_type_icao or "").upper()
        if not chosen_type:
            chosen_type = "A319" if contract.division == "AMIRI" else "CL35"
        selected_profile = (
            await db.execute(
                select(VipAircraftProfile).where(
                    VipAircraftProfile.type_icao == chosen_type,
                    VipAircraftProfile.division == contract.division,
                )
            )
        ).scalar_one_or_none()
        if selected_profile is None:
            raise VipServiceError(f"Unknown aircraft type {chosen_type} for {contract.division}.", 400)
        if not rank_meets_minimum(pilot_rank, selected_profile.min_rank_name):
            raise VipServiceError(
                f"Rank {selected_profile.min_rank_name}+ required for {chosen_type}.", 403
            )
        mode = "VIRTUAL"

    if selected_profile is None:
        raise VipServiceError("Could not resolve aircraft profile for assignment.", 400)
    if not rank_meets_minimum(pilot_rank, selected_profile.min_rank_name):
        raise VipServiceError(
            f"Rank {selected_profile.min_rank_name}+ required for {selected_profile.type_icao}.",
            403,
        )

    callsign = format_vip_callsign(
        contract.division,
        contract.flight_number,
        is_heavy=bool(selected_profile.is_heavy),
        callsign_suffix=selected_tail.callsign_suffix if selected_tail else None,
    )

    route_legs: list[dict[str, Any]] = list(contract.route_json or [])
    total_nm = sum(int(leg.get("nm", 0)) for leg in route_legs)
    deadline_at = now + timedelta(days=int(contract.deadline_days or 7))

    # 5. Lock physical/virtual tail & mark contract claimed
    if selected_tail is not None:
        selected_tail.status = "CLAIMED"
        selected_tail.claimed_by_pilot_id = pilot_id
        selected_tail.claimed_at = now
        selected_tail.claim_expires_at = now + timedelta(hours=claim_timeout_hours)
    contract.status = "CLAIMED"

    # 6. Link Twin-Ship Convoy partner if already claimed
    partner_id: int | None = None
    if contract.convoy_group_id:
        partner_contract = (
            await db.execute(
                select(VipContract.id).where(
                    VipContract.convoy_group_id == contract.convoy_group_id,
                    VipContract.id != contract.id,
                )
            )
        ).scalar_one_or_none()
        if partner_contract is not None:
            partner_assign = (
                await db.execute(
                    select(VipAssignment).where(
                        VipAssignment.contract_id == partner_contract,
                        VipAssignment.status.in_(ACTIVE_ASSIGNMENT_STATUSES),
                    )
                )
            ).scalar_one_or_none()
            if partner_assign is not None:
                partner_id = partner_assign.id

    assignment = VipAssignment(
        contract_id=contract.id,
        pilot_id=pilot_id,
        fleet_id=selected_tail.id if selected_tail else None,
        type_icao=selected_profile.type_icao,
        mode=mode,
        flight_number=contract.flight_number,
        callsign_used=callsign,
        convoy_partner_assignment_id=partner_id,
        status="PLANNED",
        total_legs=len(route_legs),
        completed_legs=0,
        total_nm=total_nm,
        deadline_at=deadline_at,
        claimed_at=now,
    )
    db.add(assignment)
    await db.flush()

    if partner_id is not None:
        partner_row = await get_assignment_by_id(db, partner_id)
        if partner_row is not None:
            partner_row.convoy_partner_assignment_id = assignment.id

    # 7. Create leg rows with FBO stand notes
    dest_icaos = {str(l["dest"]).upper() for l in route_legs}
    stand_notes: dict[str, str | None] = {}
    if dest_icaos:
        ap_rows = (
            await db.execute(select(VipFboAirport).where(VipFboAirport.icao.in_(dest_icaos)))
        ).scalars().all()
        stand_notes = {a.icao: a.parking_notes for a in ap_rows}

    for idx, leg in enumerate(route_legs, start=1):
        dest = str(leg["dest"]).upper()
        orig = str(leg["origin"]).upper()
        sched_id = f"v-vip-{assignment.id}-{idx}" if mode == "VIRTUAL" else None
        db.add(
            VipAssignmentLeg(
                assignment_id=assignment.id,
                leg_number=idx,
                origin_icao=orig,
                destination_icao=dest,
                distance_nm=int(leg.get("nm", 0)),
                is_fuel_stop=False,
                schedule_id=sched_id,
                status="PENDING",
                fbo_stand_note=(stand_notes.get(dest) or "")[:160] or None,
            )
        )

    await db.commit()
    return await get_assignment_by_id(db, assignment.id)  # type: ignore[return-value]


# ---------------------------------------------------------------------------
# Fuel-Stop Planner (Insert / Remove + Clean Re-numbering)
# ---------------------------------------------------------------------------
def _renumber_legs(legs: list[VipAssignmentLeg], mode: str, assignment_id: int) -> int:
    """Re-number legs sequentially `1..N`, update virtual `schedule_id`s, return total NM."""
    total_nm = 0
    for idx, leg in enumerate(legs, start=1):
        leg.leg_number = idx
        if mode == "VIRTUAL" and (not leg.schedule_id or leg.schedule_id.startswith("v-vip-")):
            leg.schedule_id = f"v-vip-{assignment_id}-{idx}"
        total_nm += int(leg.distance_nm or 0)
    return total_nm


async def add_fuel_stop(
    db: AsyncSession,
    *,
    pilot_id: int,
    assignment_id: int,
    after_leg_number: int,
    tech_stop_icao: str,
) -> VipAssignment:
    assignment = await get_assignment_by_id(db, assignment_id)
    if assignment is None or assignment.pilot_id != pilot_id:
        raise VipServiceError("Assignment not found.", 404)
    if assignment.status in ("COMPLETED", "CANCELLED", "EXPIRED"):
        raise VipServiceError("Cannot modify fuel stops on a closed assignment.", 409)

    stop_icao = tech_stop_icao.strip().upper()
    stop_ap = (
        await db.execute(
            select(VipFboAirport).where(
                VipFboAirport.icao == stop_icao,
                VipFboAirport.is_tech_stop.is_(True),
                VipFboAirport.is_active.is_(True),
            )
        )
    ).scalar_one_or_none()
    if stop_ap is None:
        raise VipServiceError(f"{stop_icao} is not an approved tech/fuel-stop airport.", 400)

    legs = sorted(assignment.legs, key=lambda l: l.leg_number)
    target_idx = next((i for i, l in enumerate(legs) if l.leg_number == after_leg_number), None)
    if target_idx is None:
        raise VipServiceError(f"Leg #{after_leg_number} not found.", 404)
    target = legs[target_idx]
    if target.status != "PENDING":
        raise VipServiceError("Fuel stops can only be inserted into PENDING legs.", 409)
    if stop_icao in (target.origin_icao, target.destination_icao):
        raise VipServiceError("Tech stop must differ from the leg's origin and destination.", 400)

    coords = load_airport_coords()
    leg1_nm = compute_distance_nm(target.origin_icao, stop_icao, coords)
    leg2_nm = compute_distance_nm(stop_icao, target.destination_icao, coords)

    final_dest = target.destination_icao
    final_stand_note = target.fbo_stand_note

    # Temporarily assign unique high leg_number values before flush to respect UNIQUE constraint
    for i, l in enumerate(legs):
        l.leg_number = 100 + i

    target.destination_icao = stop_icao
    target.distance_nm = leg1_nm
    target.is_fuel_stop = True
    target.fbo_stand_note = (stop_ap.parking_notes or "")[:160] or None

    continuation = VipAssignmentLeg(
        assignment_id=assignment.id,
        leg_number=200,
        origin_icao=stop_icao,
        destination_icao=final_dest,
        distance_nm=leg2_nm,
        is_fuel_stop=False,
        schedule_id=None,
        status="PENDING",
        fbo_stand_note=final_stand_note,
    )
    db.add(continuation)
    await db.flush()

    legs.insert(target_idx + 1, continuation)
    total_nm = _renumber_legs(legs, assignment.mode, assignment.id)
    assignment.total_legs = len(legs)
    assignment.total_nm = total_nm
    await db.commit()
    return await get_assignment_by_id(db, assignment.id)  # type: ignore[return-value]


async def remove_fuel_stop(
    db: AsyncSession,
    *,
    pilot_id: int,
    assignment_id: int,
    leg_id: int,
) -> VipAssignment:
    assignment = await get_assignment_by_id(db, assignment_id)
    if assignment is None or assignment.pilot_id != pilot_id:
        raise VipServiceError("Assignment not found.", 404)

    legs = sorted(assignment.legs, key=lambda l: l.leg_number)
    idx = next((i for i, l in enumerate(legs) if l.id == leg_id), None)
    if idx is None:
        raise VipServiceError("Fuel-stop leg not found.", 404)
    stop_leg = legs[idx]
    if not stop_leg.is_fuel_stop:
        raise VipServiceError("Only pilot-inserted fuel-stop legs can be removed.", 400)
    if stop_leg.status != "PENDING" or idx + 1 >= len(legs) or legs[idx + 1].status != "PENDING":
        raise VipServiceError("Both the fuel-stop leg and continuation leg must be PENDING.", 409)

    next_leg = legs[idx + 1]
    coords = load_airport_coords()
    stop_leg.destination_icao = next_leg.destination_icao
    stop_leg.distance_nm = compute_distance_nm(stop_leg.origin_icao, next_leg.destination_icao, coords)
    stop_leg.is_fuel_stop = False
    stop_leg.fbo_stand_note = next_leg.fbo_stand_note

    legs.pop(idx + 1)
    for i, l in enumerate(legs):
        l.leg_number = 100 + i
    await db.delete(next_leg)
    await db.flush()

    total_nm = _renumber_legs(legs, assignment.mode, assignment.id)
    assignment.total_legs = len(legs)
    assignment.total_nm = total_nm
    await db.commit()
    return await get_assignment_by_id(db, assignment.id)  # type: ignore[return-value]


# ---------------------------------------------------------------------------
# Depart & Cancel Lifecycle
# ---------------------------------------------------------------------------
async def run_vip_cleanup(db: AsyncSession) -> dict[str, int]:
    """Purge expired unassigned contracts older than `retention_months` (default 3)."""
    settings_map = await load_vip_settings(db)
    months = max(1, setting_int(settings_map, "retention_months", 3))
    cutoff = datetime.utcnow() - timedelta(days=months * 30)

    stale = (
        await db.execute(
            select(VipContract).where(
                VipContract.status.in_(("EXPIRED", "ARCHIVED")),
                VipContract.updated_at < cutoff,
            )
        )
    ).scalars().all()

    deleted = 0
    for c in stale:
        linked = (
            await db.execute(
                select(VipAssignment.id).where(VipAssignment.contract_id == c.id).limit(1)
            )
        ).scalar_one_or_none()
        if linked is None:
            await db.delete(c)
            deleted += 1

    await db.commit()
    return {"deleted_contracts": deleted, "retention_months": months}


async def depart_vip_assignment(
    db: AsyncSession,
    *,
    pilot_id: int,
    assignment_id: int,
    oryxgate: Any | None = None,
) -> VipAssignment:
    assignment = await get_assignment_by_id(db, assignment_id)
    if assignment is None or assignment.pilot_id != pilot_id:
        raise VipServiceError("Assignment not found.", 404)
    if assignment.status in ("COMPLETED", "CANCELLED", "EXPIRED"):
        raise VipServiceError("Cannot depart a closed assignment.", 409)

    next_leg = next((l for l in sorted(assignment.legs, key=lambda x: x.leg_number) if l.status == "PENDING"), None)
    if next_leg is None:
        raise VipServiceError("No PENDING leg remaining to depart.", 409)

    now = datetime.utcnow()
    next_leg.status = "IN_FLIGHT"
    next_leg.departed_at = now
    if assignment.mode == "VIRTUAL" and not next_leg.schedule_id:
        next_leg.schedule_id = f"v-vip-{assignment.id}-{next_leg.leg_number}"
    elif assignment.mode == "LIVE" and not next_leg.schedule_id and oryxgate is not None:
        live_ac_id = assignment.fleet.live_aircraft_id if assignment.fleet else None
        create_fn = getattr(oryxgate, "create_timeless_schedule", None)
        if live_ac_id and callable(create_fn):
            try:
                res = await create_fn(
                    aircraft_id=live_ac_id,
                    origin=next_leg.origin_icao,
                    destination=next_leg.destination_icao,
                    callsign=assignment.callsign_used,
                    flight_number=assignment.flight_number,
                )
                if isinstance(res, dict) and res.get("id"):
                    next_leg.schedule_id = str(res["id"])
            except Exception:
                # Non-fatal so dispatch never blocks on transient OryxGate issues
                pass

    assignment.status = "IN_FLIGHT"
    if assignment.fleet is not None:
        assignment.fleet.status = "IN_FLIGHT"
        assignment.fleet.claim_expires_at = None

    await db.commit()
    return await get_assignment_by_id(db, assignment.id)  # type: ignore[return-value]


async def cancel_vip_assignment(
    db: AsyncSession,
    *,
    pilot_id: int,
    assignment_id: int,
    force_staff: bool = False,
) -> VipAssignment:
    assignment = await get_assignment_by_id(db, assignment_id)
    if assignment is None or (not force_staff and assignment.pilot_id != pilot_id):
        raise VipServiceError("Assignment not found.", 404)
    if assignment.status in ("COMPLETED", "CANCELLED", "EXPIRED"):
        raise VipServiceError("Assignment is already closed.", 409)

    assignment.status = "CANCELLED"
    for leg in assignment.legs:
        if leg.status in ("PENDING", "IN_FLIGHT", "AWAITING_PIREP"):
            leg.status = "CANCELLED"

    if assignment.fleet is not None and assignment.fleet.claimed_by_pilot_id == assignment.pilot_id:
        assignment.fleet.status = "READY"
        assignment.fleet.claimed_by_pilot_id = None
        assignment.fleet.claimed_at = None
        assignment.fleet.claim_expires_at = None

    if assignment.contract is not None and assignment.contract.source != "FREE_MODE":
        assignment.contract.status = "OPEN"

    await db.commit()
    return await get_assignment_by_id(db, assignment.id)  # type: ignore[return-value]
