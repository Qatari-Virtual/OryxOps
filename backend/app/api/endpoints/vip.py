"""Qatar Amiri Flight & Qatar Executive — VIP Operations REST API (`/api/vip/*`).

Reuses:
- `get_cargo_db` (isolated CA_DATABASE_URL ops DB)
- `get_db` (core pilots/ranks/pireps DB)
- `get_current_pilot` & `get_current_vip_admin` auth dependencies
- `get_oryxgate_client` for OryxGate PIREP submission & telemetry
"""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.fleet_ops import get_oryxgate_client
from app.core.cargo_database import get_cargo_db
from app.core.database import get_db
from app.core.dependencies import get_current_vip_admin
from app.models.vip_models import (
    VipAircraftProfile,
    VipAssignment,
    VipContract,
    VipFboAirport,
    VipFeedback,
    VipFleet,
    VipSetting,
)
from app.schemas.vip import (
    VipAdminOverviewOut,
    VipAircraftProfileOut,
    VipAssignmentOut,
    VipBoardOut,
    VipClaimRequest,
    VipContractCreate,
    VipContractOut,
    VipDivision,
    VipFboAirportCreate,
    VipFboAirportOut,
    VipFboAirportUpdate,
    VipFeedbackCreate,
    VipFeedbackOut,
    VipFeedbackSummaryOut,
    VipFleetCreate,
    VipFleetOut,
    VipFleetUpdate,
    VipFuelStopAddRequest,
    VipPirepSubmitRequest,
    VipSettingOut,
    VipSettingUpdate,
)
from app.services import vip_discord, vip_pdf_service, vip_pirep_service, vip_service
from app.services.oryxgate import OryxGateClient
from app.services.vip_contract_generator import (
    enrich_contract_brief_ai,
    generate_flight_number,
    load_vip_settings,
    resolve_pilot_rank,
    run_vip_generator,
    setting_bool,
)

router = APIRouter(prefix="/vip", tags=["vip"])


def _pilot_id(user: Any) -> int:
    if isinstance(user, dict):
        return int(user.get("id") or user.get("pilot_id") or 0)
    return int(getattr(user, "id", 0))


def _serialize_assignment(row: VipAssignment) -> VipAssignmentOut:
    out = VipAssignmentOut.model_validate(row)
    out.simbrief_url = vip_service.build_assignment_simbrief_url(row)
    return out


# =============================================================================
# Pilot VIP Endpoints
# =============================================================================
@router.get("/board", response_model=VipBoardOut)
async def get_vip_board(
    division: VipDivision | None = Query(default=None),
    user: Any = Depends(get_current_vip_admin),
    db: AsyncSession = Depends(get_cargo_db),
    core_db: AsyncSession = Depends(get_db),
):
    await vip_service.release_expired_claims(db)
    await db.commit()

    pid = _pilot_id(user)
    pilot_rank = await resolve_pilot_rank(core_db, pid)
    settings_map = await load_vip_settings(db)
    active = await vip_service.get_active_assignment(db, pid)

    c_q = select(VipContract).where(VipContract.status == "OPEN")
    f_q = select(VipFleet).where(VipFleet.mode != "RETIRED")
    p_q = select(VipAircraftProfile).where(VipAircraftProfile.is_active.is_(True))
    if division:
        c_q = c_q.where(VipContract.division == division)
        f_q = f_q.where(VipFleet.division == division)
        p_q = p_q.where(VipAircraftProfile.division == division)

    contracts = (await db.execute(c_q.order_by(VipContract.created_at.desc()))).scalars().all()
    fleet = (await db.execute(f_q.order_by(VipFleet.division, VipFleet.type_icao, VipFleet.registration))).scalars().all()
    profiles = (await db.execute(p_q.order_by(VipAircraftProfile.division, VipAircraftProfile.type_icao))).scalars().all()
    tech_stops = (
        await db.execute(
            select(VipFboAirport)
            .where(VipFboAirport.is_tech_stop.is_(True), VipFboAirport.is_active.is_(True))
            .order_by(VipFboAirport.icao)
        )
    ).scalars().all()

    return VipBoardOut(
        pilot_rank=pilot_rank,
        active_assignment=_serialize_assignment(active) if active else None,
        contracts=[VipContractOut.model_validate(c) for c in contracts],
        fleet=[VipFleetOut.model_validate(f) for f in fleet],
        profiles=[VipAircraftProfileOut.model_validate(p) for p in profiles],
        tech_stops=[VipFboAirportOut.model_validate(a) for a in tech_stops],
        free_mode_overflow_enabled=setting_bool(settings_map, "free_mode_overflow_enabled", True),
    )


@router.post("/contracts/{contract_id}/claim", response_model=VipAssignmentOut)
async def claim_contract(
    contract_id: int,
    payload: VipClaimRequest,
    user: Any = Depends(get_current_vip_admin),
    db: AsyncSession = Depends(get_cargo_db),
    core_db: AsyncSession = Depends(get_db),
):
    try:
        assignment = await vip_service.claim_vip_contract(
            db,
            core_db,
            pilot_id=_pilot_id(user),
            contract_id=contract_id,
            fleet_id=payload.fleet_id,
            type_icao=payload.type_icao,
            free_mode=payload.free_mode,
        )
        return _serialize_assignment(assignment)
    except vip_service.VipServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@router.get("/assignments/{assignment_id}", response_model=VipAssignmentOut)
async def get_assignment(
    assignment_id: int,
    user: Any = Depends(get_current_vip_admin),
    db: AsyncSession = Depends(get_cargo_db),
):
    row = await vip_service.get_assignment_by_id(db, assignment_id)
    if row is None:
        raise HTTPException(status_code=404, detail="VIP assignment not found.")
    return _serialize_assignment(row)


@router.post("/assignments/{assignment_id}/fuel-stops", response_model=VipAssignmentOut)
async def add_fuel_stop(
    assignment_id: int,
    payload: VipFuelStopAddRequest,
    user: Any = Depends(get_current_vip_admin),
    db: AsyncSession = Depends(get_cargo_db),
):
    try:
        row = await vip_service.add_fuel_stop(
            db,
            pilot_id=_pilot_id(user),
            assignment_id=assignment_id,
            after_leg_number=payload.after_leg_number,
            tech_stop_icao=payload.tech_stop_icao,
        )
        return _serialize_assignment(row)
    except vip_service.VipServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@router.delete("/assignments/{assignment_id}/fuel-stops/{leg_id}", response_model=VipAssignmentOut)
async def remove_fuel_stop(
    assignment_id: int,
    leg_id: int,
    user: Any = Depends(get_current_vip_admin),
    db: AsyncSession = Depends(get_cargo_db),
):
    try:
        row = await vip_service.remove_fuel_stop(
            db,
            pilot_id=_pilot_id(user),
            assignment_id=assignment_id,
            leg_id=leg_id,
        )
        return _serialize_assignment(row)
    except vip_service.VipServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@router.post("/assignments/{assignment_id}/depart", response_model=VipAssignmentOut)
async def depart_assignment(
    assignment_id: int,
    user: Any = Depends(get_current_vip_admin),
    db: AsyncSession = Depends(get_cargo_db),
    oryxgate: OryxGateClient | None = Depends(get_oryxgate_client),
):
    try:
        row = await vip_service.depart_vip_assignment(
            db,
            pilot_id=_pilot_id(user),
            assignment_id=assignment_id,
            oryxgate=oryxgate,
        )
        return _serialize_assignment(row)
    except vip_service.VipServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@router.get("/assignments/{assignment_id}/briefing.pdf")
async def download_briefing_pdf(
    assignment_id: int,
    user: Any = Depends(get_current_vip_admin),
    db: AsyncSession = Depends(get_cargo_db),
):
    row = await vip_service.get_assignment_by_id(db, assignment_id)
    if row is None:
        raise HTTPException(status_code=404, detail="VIP assignment not found.")
    pdf_bytes = vip_pdf_service.build_vip_briefing_pdf_bytes(row)
    filename = f"vip-briefing-{row.flight_number}.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/assignments/{assignment_id}/cancel", response_model=VipAssignmentOut)
async def cancel_assignment(
    assignment_id: int,
    user: Any = Depends(get_current_vip_admin),
    db: AsyncSession = Depends(get_cargo_db),
):
    try:
        row = await vip_service.cancel_vip_assignment(
            db,
            pilot_id=_pilot_id(user),
            assignment_id=assignment_id,
        )
        return _serialize_assignment(row)
    except vip_service.VipServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@router.get("/assignments/{assignment_id}/pirep-suggestion")
async def get_pirep_suggestion(
    assignment_id: int,
    leg_id: int = Query(...),
    user: Any = Depends(get_current_vip_admin),
    db: AsyncSession = Depends(get_cargo_db),
    oryxgate: OryxGateClient | None = Depends(get_oryxgate_client),
):
    try:
        return await vip_pirep_service.suggest_vip_pirep(
            db,
            pilot_id=_pilot_id(user),
            assignment_id=assignment_id,
            leg_id=leg_id,
            oryxgate=oryxgate,
        )
    except vip_service.VipServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@router.post("/assignments/{assignment_id}/pirep", response_model=VipAssignmentOut)
async def submit_pirep(
    assignment_id: int,
    payload: VipPirepSubmitRequest,
    user: Any = Depends(get_current_vip_admin),
    db: AsyncSession = Depends(get_cargo_db),
    core_db: AsyncSession = Depends(get_db),
    oryxgate: OryxGateClient | None = Depends(get_oryxgate_client),
):
    try:
        row = await vip_pirep_service.submit_vip_pirep(
            db,
            core_db,
            pilot_id=_pilot_id(user),
            assignment_id=assignment_id,
            leg_id=payload.leg_id,
            duration_minutes=payload.duration_minutes,
            landing_fpm=payload.landing_fpm,
            flight_date=payload.flight_date,
            comments=payload.comments,
            oryxgate=oryxgate,
        )
        return _serialize_assignment(row)
    except vip_service.VipServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@router.post("/assignments/{assignment_id}/sync", response_model=VipAssignmentOut)
async def sync_pirep(
    assignment_id: int,
    user: Any = Depends(get_current_vip_admin),
    db: AsyncSession = Depends(get_cargo_db),
    core_db: AsyncSession = Depends(get_db),
):
    try:
        row = await vip_pirep_service.sync_vip_pirep_statuses(
            db, core_db, assignment_id=assignment_id
        )
        return _serialize_assignment(row)
    except vip_service.VipServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@router.post("/assignments/{assignment_id}/feedback", response_model=VipFeedbackOut)
async def submit_feedback(
    assignment_id: int,
    payload: VipFeedbackCreate,
    user: Any = Depends(get_current_vip_admin),
    db: AsyncSession = Depends(get_cargo_db),
):
    try:
        row = await vip_pirep_service.submit_vip_feedback(
            db,
            pilot_id=_pilot_id(user),
            assignment_id=assignment_id,
            route_realism=payload.route_realism,
            briefing_accuracy=payload.briefing_accuracy,
            fuel_stop_suitability=payload.fuel_stop_suitability,
            comment=payload.comment,
        )
        return VipFeedbackOut.model_validate(row)
    except vip_service.VipServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


# =============================================================================
# Staff Admin Endpoints (`/api/vip/admin/*`)
# =============================================================================
@router.get("/admin/overview", response_model=VipAdminOverviewOut)
async def admin_overview(
    staff: Any = Depends(get_current_vip_admin),
    db: AsyncSession = Depends(get_cargo_db),
):
    open_amiri = (
        await db.execute(
            select(func.count(VipContract.id)).where(
                VipContract.division == "AMIRI", VipContract.status == "OPEN"
            )
        )
    ).scalar() or 0
    open_exec = (
        await db.execute(
            select(func.count(VipContract.id)).where(
                VipContract.division == "EXECUTIVE", VipContract.status == "OPEN"
            )
        )
    ).scalar() or 0
    active_rows = (
        await db.execute(
            select(VipAssignment)
            .where(VipAssignment.status.in_(vip_service.ACTIVE_ASSIGNMENT_STATUSES))
            .order_by(VipAssignment.claimed_at.desc())
        )
    ).scalars().all()

    fleet_rows = (await db.execute(select(VipFleet))).scalars().all()
    avg_smooth = (
        await db.execute(
            select(func.avg(VipAssignment.smoothness_score)).where(
                VipAssignment.smoothness_score.is_not(None)
            )
        )
    ).scalar()
    avg_fb = (
        await db.execute(
            select(
                func.avg(
                    (VipFeedback.route_realism + VipFeedback.briefing_accuracy) / 2.0
                )
            )
        )
    ).scalar()

    return VipAdminOverviewOut(
        open_amiri_contracts=int(open_amiri),
        open_executive_contracts=int(open_exec),
        active_assignments=len(active_rows),
        fleet_total=len(fleet_rows),
        fleet_ready=sum(1 for f in fleet_rows if f.status == "READY" and f.mode != "RETIRED"),
        fleet_claimed=sum(1 for f in fleet_rows if f.status == "CLAIMED"),
        fleet_in_flight=sum(1 for f in fleet_rows if f.status == "IN_FLIGHT"),
        avg_smoothness_score=round(float(avg_smooth), 2) if avg_smooth is not None else None,
        avg_feedback_rating=round(float(avg_fb), 2) if avg_fb is not None else None,
        active_rows=[_serialize_assignment(a) for a in active_rows],
    )


@router.post("/admin/generator/run")
async def admin_run_generator(
    use_ai: bool | None = Query(default=None),
    staff: Any = Depends(get_current_vip_admin),
    db: AsyncSession = Depends(get_cargo_db),
):
    return await run_vip_generator(db, use_ai=use_ai)


@router.post("/admin/cleanup/run")
async def admin_run_cleanup(
    staff: Any = Depends(get_current_vip_admin),
    db: AsyncSession = Depends(get_cargo_db),
):
    return await vip_service.run_vip_cleanup(db)


@router.post("/admin/contracts", response_model=list[VipContractOut])
async def admin_create_contract(
    payload: VipContractCreate,
    use_ai: bool = Query(default=False),
    staff: Any = Depends(get_current_vip_admin),
    db: AsyncSession = Depends(get_cargo_db),
):
    route_dicts = [leg.model_dump() for leg in payload.route_json]
    origin = route_dicts[0]["origin"]
    dest = route_dicts[-1]["dest"]
    expires_at = (
        datetime.utcnow() + timedelta(hours=payload.expires_in_hours)
        if payload.expires_in_hours
        else None
    )

    title = payload.title.strip()
    brief = payload.briefing_text.strip()
    persona = payload.vip_persona
    ai_flag = False
    if use_ai:
        title, brief, persona, ai_flag = await enrich_contract_brief_ai(
            division=payload.division,
            mission_type=payload.mission_type,
            route_legs=route_dicts,
            fallback_title=title,
            fallback_brief=brief,
            fallback_persona=persona or "State Delegation",
        )

    convoy_gid = str(uuid.uuid4()) if payload.convoy_enabled else None
    created: list[VipContract] = []

    lead_flt = await generate_flight_number(db, payload.division)
    lead = VipContract(
        flight_number=lead_flt,
        division=payload.division,
        mission_type="CONVOY" if payload.convoy_enabled else payload.mission_type,
        title=f"{title} (Lead)" if payload.convoy_enabled else title,
        briefing_text=brief,
        ai_enriched=ai_flag,
        required_type_icao=payload.required_type_icao,
        min_rank_name=payload.min_rank_name,
        preferred_fleet_id=payload.preferred_fleet_id,
        origin_icao=origin,
        destination_icao=dest,
        route_json=route_dicts,
        suggested_tech_stops=payload.suggested_tech_stops,
        convoy_group_id=convoy_gid,
        convoy_role="LEAD" if payload.convoy_enabled else "NONE",
        vip_persona=persona,
        deadline_days=payload.deadline_days,
        multiplier=payload.multiplier,
        source="STAFF_EVENT",
        status="OPEN",
        created_by_pilot_id=_pilot_id(staff),
        expires_at=expires_at,
    )
    db.add(lead)
    created.append(lead)

    if payload.convoy_enabled:
        escort_flt = await generate_flight_number(db, payload.division)
        escort = VipContract(
            flight_number=escort_flt,
            division=payload.division,
            mission_type="CONVOY",
            title=f"{title} (Escort)",
            briefing_text=brief,
            ai_enriched=ai_flag,
            required_type_icao=payload.escort_type_icao or "A319",
            min_rank_name="Ruby",
            preferred_fleet_id=None,
            origin_icao=origin,
            destination_icao=dest,
            route_json=route_dicts,
            suggested_tech_stops=payload.suggested_tech_stops,
            convoy_group_id=convoy_gid,
            convoy_role="ESCORT",
            vip_persona=persona,
            deadline_days=payload.deadline_days,
            multiplier=payload.multiplier,
            source="STAFF_EVENT",
            status="OPEN",
            created_by_pilot_id=_pilot_id(staff),
            expires_at=expires_at,
        )
        db.add(escort)
        created.append(escort)

    await db.commit()
    for row in created:
        await db.refresh(row)
    await vip_discord.notify_vip_event_created(created)
    return [VipContractOut.model_validate(r) for r in created]


@router.get("/admin/fleet", response_model=list[VipFleetOut])
async def admin_list_fleet(
    staff: Any = Depends(get_current_vip_admin),
    db: AsyncSession = Depends(get_cargo_db),
):
    rows = (
        await db.execute(
            select(VipFleet).order_by(VipFleet.division, VipFleet.type_icao, VipFleet.registration)
        )
    ).scalars().all()
    return [VipFleetOut.model_validate(r) for r in rows]


@router.post("/admin/fleet", response_model=VipFleetOut)
async def admin_create_fleet(
    payload: VipFleetCreate,
    staff: Any = Depends(get_current_vip_admin),
    db: AsyncSession = Depends(get_cargo_db),
):
    row = VipFleet(**payload.model_dump())
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return VipFleetOut.model_validate(row)


@router.patch("/admin/fleet/{fleet_id}", response_model=VipFleetOut)
async def admin_update_fleet(
    fleet_id: int,
    payload: VipFleetUpdate,
    staff: Any = Depends(get_current_vip_admin),
    db: AsyncSession = Depends(get_cargo_db),
):
    row = (await db.execute(select(VipFleet).where(VipFleet.id == fleet_id))).scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="VIP aircraft not found.")
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(row, k, v)
    await db.commit()
    await db.refresh(row)
    return VipFleetOut.model_validate(row)


@router.post("/admin/fleet/{fleet_id}/force-release", response_model=VipFleetOut)
async def admin_force_release_fleet(
    fleet_id: int,
    staff: Any = Depends(get_current_vip_admin),
    db: AsyncSession = Depends(get_cargo_db),
):
    row = (await db.execute(select(VipFleet).where(VipFleet.id == fleet_id))).scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="VIP aircraft not found.")
    row.status = "READY"
    row.claimed_by_pilot_id = None
    row.claimed_at = None
    row.claim_expires_at = None
    await db.commit()
    await db.refresh(row)
    return VipFleetOut.model_validate(row)


@router.get("/admin/airports", response_model=list[VipFboAirportOut])
async def admin_list_airports(
    staff: Any = Depends(get_current_vip_admin),
    db: AsyncSession = Depends(get_cargo_db),
):
    rows = (await db.execute(select(VipFboAirport).order_by(VipFboAirport.icao))).scalars().all()
    return [VipFboAirportOut.model_validate(r) for r in rows]


@router.post("/admin/airports", response_model=VipFboAirportOut)
async def admin_create_airport(
    payload: VipFboAirportCreate,
    staff: Any = Depends(get_current_vip_admin),
    db: AsyncSession = Depends(get_cargo_db),
):
    row = VipFboAirport(**payload.model_dump())
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return VipFboAirportOut.model_validate(row)


@router.patch("/admin/airports/{icao}", response_model=VipFboAirportOut)
async def admin_update_airport(
    icao: str,
    payload: VipFboAirportUpdate,
    staff: Any = Depends(get_current_vip_admin),
    db: AsyncSession = Depends(get_cargo_db),
):
    row = (
        await db.execute(select(VipFboAirport).where(VipFboAirport.icao == icao.upper()))
    ).scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="VIP airport not found.")
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(row, k, v)
    await db.commit()
    await db.refresh(row)
    return VipFboAirportOut.model_validate(row)


@router.get("/admin/settings", response_model=list[VipSettingOut])
async def admin_list_settings(
    staff: Any = Depends(get_current_vip_admin),
    db: AsyncSession = Depends(get_cargo_db),
):
    rows = (await db.execute(select(VipSetting).order_by(VipSetting.setting_key))).scalars().all()
    return [VipSettingOut.model_validate(r) for r in rows]


@router.patch("/admin/settings/{setting_key}", response_model=VipSettingOut)
async def admin_update_setting(
    setting_key: str,
    payload: VipSettingUpdate,
    staff: Any = Depends(get_current_vip_admin),
    db: AsyncSession = Depends(get_cargo_db),
):
    row = (
        await db.execute(select(VipSetting).where(VipSetting.setting_key == setting_key))
    ).scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="VIP setting not found.")
    row.setting_value = payload.setting_value
    row.updated_by_pilot_id = _pilot_id(staff)
    await db.commit()
    await db.refresh(row)
    return VipSettingOut.model_validate(row)


@router.get("/admin/feedback", response_model=VipFeedbackSummaryOut)
async def admin_feedback_summary(
    division: VipDivision | None = Query(default=None),
    staff: Any = Depends(get_current_vip_admin),
    db: AsyncSession = Depends(get_cargo_db),
):
    q = select(VipFeedback).order_by(VipFeedback.created_at.desc())
    if division:
        q = q.where(VipFeedback.division == division)
    items = (await db.execute(q.limit(200))).scalars().all()
    if not items:
        return VipFeedbackSummaryOut(total_count=0, items=[])

    fuel_vals = [i.fuel_stop_suitability for i in items if i.fuel_stop_suitability is not None]
    return VipFeedbackSummaryOut(
        total_count=len(items),
        avg_route_realism=round(sum(i.route_realism for i in items) / len(items), 2),
        avg_briefing_accuracy=round(sum(i.briefing_accuracy for i in items) / len(items), 2),
        avg_fuel_stop_suitability=round(sum(fuel_vals) / len(fuel_vals), 2) if fuel_vals else None,
        items=[VipFeedbackOut.model_validate(i) for i in items],
    )
