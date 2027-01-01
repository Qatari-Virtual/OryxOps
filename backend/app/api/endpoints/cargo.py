from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import FileResponse
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.cargo_database import get_cargo_db
from app.core.database import get_db
from app.core.dependencies import (
    get_current_cargo_admin,
    get_current_pilot,
    get_current_staff,
)
from app.models.cargo_models import (
    CargoAirport,
    CargoFleet,
    CargoManifest,
    CargoManifestItem,
    CargoPallet,
    CargoPalletEvent,
    CargoPalletTemplate,
    CargoProductTier,
    CargoSetting,
)
from app.api.fleet_ops import get_oryxgate_client
from app.services.oryxgate import OryxGateClient
from app.services import cargo_pirep_service
from app.schemas.cargo import (
    CargoHandoffRequest,
    CargoOpenLegOut,
    CargoPirepSubmitOut,
    CargoPirepSubmitRequest,
    CargoPirepSuggestionOut,
    CargoPlanLegsRequest,
    CargoAdminOverviewOut,
    CargoAirportCreate,
    CargoAirportOut,
    CargoAirportUpdate,
    CargoClaimRequest,
    CargoCleanupRunOut,
    CargoCompleteRequest,
    CargoDeckOut,
    CargoDepartRequest,
    CargoFleetCreate,
    CargoFleetOut,
    CargoFleetUpdate,
    CargoGeneratorRunOut,
    CargoGeneratorRunRequest,
    CargoLandingCheckOut,
    CargoLoadRequest,
    CargoManifestDetailOut,
    CargoManifestOut,
    CargoManifestRouteOptionsOut,
    CargoMoveSlotRequest,
    CargoPalletAdminUpdate,
    CargoPalletEventOut,
    CargoPalletOut,
    CargoPalletTemplateCreate,
    CargoPalletTemplateOut,
    CargoPalletTemplateUpdate,
    CargoProductTierOut,
    CargoProductTierUpdate,
    CargoReputationOut,
    CargoSettingOut,
    CargoSettingUpdate,
    CargoUnloadToWarehouseRequest,
    CargoWarehouseResponse,
)
from app.services import cargo_service
from app.services.cargo_audit import log_cargo_admin_action
from app.services.cargo_generator import run_generator
from app.services.cargo_packing import kg_to_lbs

router = APIRouter(prefix="/cargo", tags=["cargo"])


# =============================================================================
# Public / Pilot Asset Serving
# =============================================================================
@router.get("/assets/{image_id}")
async def get_cargo_asset(image_id: str):
    path = cargo_service.resolve_cargo_asset_path(image_id)
    if path is None:
        raise HTTPException(status_code=404, detail="Cargo asset not found")
    ext = path.suffix.lower()
    if ext == ".webp":
        media_type = "image/webp"
    elif ext in (".jpg", ".jpeg"):
        media_type = "image/jpeg"
    else:
        media_type = "image/png"
    return FileResponse(path, media_type=media_type)


@router.get("/admin/assets")
async def admin_list_cargo_assets(
    staff=Depends(get_current_staff),
):
    return cargo_service.list_cargo_assets()


# =============================================================================
# Pilot Endpoints
# =============================================================================
_AIRPORT_FULL_META_CACHE: dict[str, dict] | None = None


def _load_full_airport_meta() -> dict[str, dict]:
    """Load lat, lon, city, and ISO country from backend/app/assets/airports.csv (cached)."""
    global _AIRPORT_FULL_META_CACHE
    if _AIRPORT_FULL_META_CACHE is not None:
        return _AIRPORT_FULL_META_CACHE
    import csv
    from pathlib import Path

    csv_path = Path(__file__).resolve().parents[2] / "assets" / "airports.csv"
    meta: dict[str, dict] = {}
    if csv_path.exists():
        with csv_path.open("r", encoding="utf-8") as f:
            for row in csv.DictReader(f):
                icao = (row.get("ident") or row.get("icao") or "").strip().upper()
                if not icao:
                    continue
                try:
                    lat = float(row.get("latitude_deg") or "")
                    lon = float(row.get("longitude_deg") or "")
                except ValueError:
                    continue
                city = (row.get("municipality") or row.get("name") or icao).strip()
                country = (row.get("iso_country") or "").strip().upper()
                meta[icao] = {"city": city, "country": country, "lat": lat, "lon": lon}
    _AIRPORT_FULL_META_CACHE = meta
    return meta


@router.get("/airports/meta")
async def get_cargo_airports_meta(
    db: AsyncSession = Depends(get_cargo_db),
):
    """Return active cargo airports enriched with live lat/lon/city/country from airports.csv."""
    rows = (
        await db.execute(select(CargoAirport).where(CargoAirport.is_active.is_(True)))
    ).scalars().all()
    csv_meta = _load_full_airport_meta()
    result = []
    for ap in rows:
        info = csv_meta.get(ap.icao.upper())
        if not info:
            continue
        result.append(
            {
                "icao": ap.icao.upper(),
                "tier": ap.tier,
                "city": info["city"],
                "country": info["country"],
                "lat": info["lat"],
                "lon": info["lon"],
            }
        )
    return result


@router.get("/warehouse", response_model=CargoWarehouseResponse)
async def list_warehouse_pallets(
    origin_icao: str | None = None,
    current_icao: str | None = None,
    destination_icao: str | None = None,
    product_id: int | None = None,
    deck_rule: str | None = None,
    is_q_prime: bool | None = None,
    is_dangerous_goods: bool | None = None,
    status: str | None = Query(None, description="OPEN, RESERVED, DELIVERED, or ALL_WAREHOUSE"),
    reserved_by_me: bool = False,
    search: str | None = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(30, ge=1, le=10000),
    pilot=Depends(get_current_pilot),
    db: AsyncSession = Depends(get_cargo_db),
    main_db: AsyncSession = Depends(get_db),
):
    query = select(CargoPallet)

    if status == "OPEN":
        query = query.where(CargoPallet.status == "OPEN")
    elif status == "RESERVED":
        query = query.where(CargoPallet.status == "RESERVED")
    elif status == "DELIVERED":
        query = query.where(CargoPallet.status == "DELIVERED")
    else:
        query = query.where(CargoPallet.status.in_(("OPEN", "RESERVED")))

    if origin_icao:
        query = query.where(CargoPallet.origin_icao == origin_icao.upper())
    if current_icao:
        query = query.where(CargoPallet.current_icao == current_icao.upper())
    if destination_icao:
        query = query.where(CargoPallet.destination_icao == destination_icao.upper())
    if product_id is not None:
        query = query.where(CargoPallet.product_id == product_id)
    if is_q_prime is not None:
        query = query.where(CargoPallet.is_q_prime.is_(is_q_prime))
    if is_dangerous_goods is not None:
        query = query.where(CargoPallet.is_dangerous_goods.is_(is_dangerous_goods))
    if reserved_by_me:
        query = query.where(CargoPallet.reserved_by_pilot_id == pilot.id)
    if search:
        term = f"%{search.strip()}%"
        query = query.where(
            or_(
                CargoPallet.pallet_id.ilike(term),
                CargoPallet.destination_icao.ilike(term),
                CargoPallet.current_icao.ilike(term),
            )
        )

    rows = list(
        (await db.execute(query.order_by(CargoPallet.created_at.desc())))
        .scalars()
        .all()
    )
    serialized = [cargo_service.serialize_pallet(p) for p in rows]
    if deck_rule:
        serialized = [p for p in serialized if p["effective_deck_rule"] == deck_rule]

    total = len(serialized)
    start = (page - 1) * page_size
    end = start + page_size
    page_items = await cargo_service.enrich_pallets_with_pilots(
        db, main_db, serialized[start:end]
    )
    return {
        "items": page_items,
        "total": total,
        "page": page,
        "page_size": page_size,
    }


@router.post("/pallets/{pallet_id}/reserve", response_model=CargoPalletOut)
async def reserve_pallet_endpoint(
    pallet_id: str,
    pilot=Depends(get_current_pilot),
    db: AsyncSession = Depends(get_cargo_db),
):
    pallet = await cargo_service.reserve_pallet(db, pallet_id, pilot.id)
    return cargo_service.serialize_pallet(pallet)


@router.post("/pallets/{pallet_id}/unreserve", response_model=CargoPalletOut)
async def unreserve_pallet_endpoint(
    pallet_id: str,
    pilot=Depends(get_current_pilot),
    db: AsyncSession = Depends(get_cargo_db),
):
    pallet = await cargo_service.unreserve_pallet(db, pallet_id, pilot.id)
    return cargo_service.serialize_pallet(pallet)


@router.get("/pallets/{pallet_id}/events", response_model=list[CargoPalletEventOut])
async def list_pallet_events(
    pallet_id: str,
    pilot=Depends(get_current_pilot),
    db: AsyncSession = Depends(get_cargo_db),
):
    res = await db.execute(
        select(CargoPalletEvent)
        .where(CargoPalletEvent.pallet_id == pallet_id)
        .order_by(CargoPalletEvent.created_at.asc(), CargoPalletEvent.id.asc())
    )
    return list(res.scalars().all())


@router.get("/fleet", response_model=list[CargoFleetOut])
async def list_cargo_fleet(
    mode: str | None = None,
    status: str | None = None,
    current_icao: str | None = None,
    pilot=Depends(get_current_pilot),
    db: AsyncSession = Depends(get_cargo_db),
):
    query = select(CargoFleet).where(CargoFleet.mode != "RETIRED")
    if mode:
        query = query.where(CargoFleet.mode == mode.upper())
    if status:
        query = query.where(CargoFleet.status == status.upper())
    if current_icao:
        query = query.where(CargoFleet.current_icao == current_icao.upper())
    res = await db.execute(query.order_by(CargoFleet.mode.asc(), CargoFleet.registration.asc()))
    return await cargo_service.enrich_fleet_with_oryxgate(list(res.scalars().all()))


@router.post("/fleet/{fleet_id}/claim", response_model=CargoFleetOut)
async def claim_cargo_fleet(
    fleet_id: int,
    body: CargoClaimRequest | None = None,
    pilot=Depends(get_current_pilot),
    db: AsyncSession = Depends(get_cargo_db),
    main_db: AsyncSession = Depends(get_db),
):
    copilot_id = body.copilot_pilot_id if body else None
    return await cargo_service.claim_fleet(
        db, fleet_id, pilot.id, copilot_id, main_db=main_db
    )


@router.post("/fleet/{fleet_id}/release", response_model=CargoFleetOut)
async def release_cargo_fleet(
    fleet_id: int,
    pilot=Depends(get_current_pilot),
    db: AsyncSession = Depends(get_cargo_db),
    main_db: AsyncSession = Depends(get_db),
):
    return await cargo_service.release_fleet(db, fleet_id, pilot.id, main_db=main_db)


@router.get("/fleet/{fleet_id}/deck", response_model=CargoDeckOut)
async def get_cargo_deck(
    fleet_id: int,
    pilot=Depends(get_current_pilot),
    db: AsyncSession = Depends(get_cargo_db),
    main_db: AsyncSession = Depends(get_db),
):
    deck = await cargo_service.get_fleet_deck(db, fleet_id)
    if deck.get("loaded_pallets"):
        deck["loaded_pallets"] = await cargo_service.enrich_pallets_with_pilots(
            db, main_db, deck["loaded_pallets"]
        )
    return deck


@router.post("/fleet/{fleet_id}/load", response_model=CargoDeckOut)
async def load_cargo_onto_deck(
    fleet_id: int,
    body: CargoLoadRequest,
    pilot=Depends(get_current_pilot),
    db: AsyncSession = Depends(get_cargo_db),
):
    pairs = [(i.pallet_id, i.slot_code) for i in body.items]
    return await cargo_service.load_pallets(
        db, fleet_id, pilot.id, pairs, auto_pack=body.auto_pack
    )


@router.post("/fleet/{fleet_id}/move-slot", response_model=CargoDeckOut)
async def move_cargo_slot(
    fleet_id: int,
    body: CargoMoveSlotRequest,
    pilot=Depends(get_current_pilot),
    db: AsyncSession = Depends(get_cargo_db),
):
    return await cargo_service.move_pallet_slot(
        db, fleet_id, pilot.id, body.pallet_id, body.to_slot_code
    )


@router.post("/fleet/{fleet_id}/open-manifest", response_model=CargoManifestOut)
async def open_cargo_manifest(
    fleet_id: int,
    pilot=Depends(get_current_pilot),
    db: AsyncSession = Depends(get_cargo_db),
):
    """Return active manifest for fleet or create a new LOADING manifest (supports ferry/empty & carry-over)."""
    return await cargo_service.open_manifest_for_fleet(db, fleet_id, pilot.id)


@router.post("/fleet/{fleet_id}/unload-to-warehouse", response_model=CargoDeckOut)
async def unload_cargo_to_warehouse(
    fleet_id: int,
    body: CargoUnloadToWarehouseRequest,
    pilot=Depends(get_current_pilot),
    db: AsyncSession = Depends(get_cargo_db),
):
    return await cargo_service.unload_to_warehouse(
        db, fleet_id, pilot.id, body.pallet_ids, scope=body.scope
    )


@router.get("/manifests/{manifest_id}/route-options", response_model=CargoManifestRouteOptionsOut)
async def get_cargo_manifest_route_options(
    manifest_id: int,
    pilot=Depends(get_current_pilot),
    db: AsyncSession = Depends(get_cargo_db),
):
    return await cargo_service.get_manifest_route_options(db, manifest_id)


@router.post("/manifests/{manifest_id}/depart", response_model=CargoManifestOut)
async def depart_cargo_manifest(
    manifest_id: int,
    body: CargoDepartRequest,
    pilot=Depends(get_current_pilot),
    db: AsyncSession = Depends(get_cargo_db),
    main_db: AsyncSession = Depends(get_db),
):
    return await cargo_service.depart_manifest(
        db,
        manifest_id,
        pilot.id,
        body.destination_icao,
        callsign=body.callsign,
        schedule_id=body.schedule_id,
        arrival_pilot_id=body.arrival_pilot_id,
        main_db=main_db,
    )


@router.post("/manifests/{manifest_id}/complete", response_model=CargoManifestOut)
async def complete_cargo_manifest(
    manifest_id: int,
    body: CargoCompleteRequest,
    pilot=Depends(get_current_pilot),
    db: AsyncSession = Depends(get_cargo_db),
):
    return await cargo_service.complete_manifest(
        db,
        manifest_id,
        pilot.id,
        body.arrival_icao,
        landing_fpm=body.landing_fpm,
        departure_pirep_id=body.departure_pirep_id,
        arrival_pirep_id=body.arrival_pirep_id,
        carry_over_pallet_ids=body.carry_over_pallet_ids,
    )


@router.get("/open-legs", response_model=list[CargoOpenLegOut])
async def list_open_cargo_legs(
    pilot=Depends(get_current_pilot),
    db: AsyncSession = Depends(get_cargo_db),
):
    return await cargo_service.list_open_legs(db)


@router.get("/manifests/{manifest_id}/chain", response_model=list[CargoManifestOut])
async def get_cargo_manifest_chain(
    manifest_id: int,
    pilot=Depends(get_current_pilot),
    db: AsyncSession = Depends(get_cargo_db),
    main_db: AsyncSession = Depends(get_db),
):
    return await cargo_service.get_manifest_chain(db, manifest_id, main_db=main_db)


@router.post("/manifests/{manifest_id}/plan-legs", response_model=list[CargoManifestOut])
async def plan_cargo_future_legs(
    manifest_id: int,
    body: CargoPlanLegsRequest,
    pilot=Depends(get_current_pilot),
    db: AsyncSession = Depends(get_cargo_db),
    main_db: AsyncSession = Depends(get_db),
):
    return await cargo_service.plan_future_legs(
        db,
        manifest_id,
        pilot.id,
        [leg.model_dump() for leg in body.legs],
        main_db=main_db,
    )


@router.post("/manifests/{manifest_id}/handoff", response_model=CargoManifestOut)
async def toggle_cargo_leg_handoff(
    manifest_id: int,
    body: CargoHandoffRequest,
    pilot=Depends(get_current_pilot),
    db: AsyncSession = Depends(get_cargo_db),
    main_db: AsyncSession = Depends(get_db),
):
    return await cargo_service.set_leg_handoff(
        db, manifest_id, pilot.id, body.open_for_handoff, main_db=main_db
    )


@router.post("/manifests/{manifest_id}/claim-leg", response_model=CargoManifestOut)
async def claim_open_cargo_leg(
    manifest_id: int,
    pilot=Depends(get_current_pilot),
    db: AsyncSession = Depends(get_cargo_db),
    main_db: AsyncSession = Depends(get_db),
):
    return await cargo_service.claim_open_leg(
        db, manifest_id, pilot.id, main_db=main_db
    )


@router.delete("/manifests/{manifest_id}/leg", response_model=CargoManifestOut)
async def cancel_planned_cargo_leg(
    manifest_id: int,
    pilot=Depends(get_current_pilot),
    db: AsyncSession = Depends(get_cargo_db),
    main_db: AsyncSession = Depends(get_db),
):
    return await cargo_service.cancel_planned_leg(
        db, manifest_id, pilot.id, main_db=main_db
    )


@router.get("/manifests/{manifest_id}/pirep-suggestion", response_model=CargoPirepSuggestionOut)
async def get_cargo_pirep_suggestion(
    manifest_id: int,
    pilot=Depends(get_current_pilot),
    db: AsyncSession = Depends(get_cargo_db),
    main_db: AsyncSession = Depends(get_db),
    oryxgate: OryxGateClient = Depends(get_oryxgate_client),
):
    return await cargo_pirep_service.suggest_pirep_details(
        db, main_db, oryxgate, manifest_id, pilot.id
    )


@router.post("/manifests/{manifest_id}/pirep", response_model=CargoPirepSubmitOut)
async def submit_cargo_manifest_pirep(
    manifest_id: int,
    body: CargoPirepSubmitRequest,
    pilot=Depends(get_current_pilot),
    db: AsyncSession = Depends(get_cargo_db),
    main_db: AsyncSession = Depends(get_db),
    oryxgate: OryxGateClient = Depends(get_oryxgate_client),
):
    return await cargo_pirep_service.submit_cargo_pirep(
        db,
        oryxgate,
        manifest_id=manifest_id,
        caller_pilot_id=pilot.id,
        total_minutes=body.total_minutes,
        flight_date=body.flight_date,
        fuel_used=body.fuel_used,
        flight_num=body.flight_num,
        multiplier=body.multiplier,
        landing_fpm=body.landing_fpm,
        main_db=main_db,
    )


@router.get("/manifests/{manifest_id}", response_model=CargoManifestDetailOut)
async def get_cargo_manifest_detail(
    manifest_id: int,
    pilot=Depends(get_current_pilot),
    db: AsyncSession = Depends(get_cargo_db),
    main_db: AsyncSession = Depends(get_db),
):
    manifest = (
        await db.execute(select(CargoManifest).where(CargoManifest.id == manifest_id))
    ).scalar_one_or_none()
    if manifest is None:
        raise HTTPException(status_code=404, detail="Manifest not found")

    pirep_statuses = await cargo_pirep_service.sync_manifest_pirep_statuses(
        db, main_db, [manifest]
    )
    status_info = pirep_statuses.get(manifest.id, {})

    items = list(
        (
            await db.execute(
                select(CargoManifestItem)
                .where(CargoManifestItem.manifest_id == manifest.id)
                .order_by(CargoManifestItem.slot_code.asc())
            )
        )
        .scalars()
        .all()
    )
    notoc_items: list[CargoManifestItem] = []
    if items:
        pids = [i.pallet_id for i in items]
        p_rows = list(
            (await db.execute(select(CargoPallet).where(CargoPallet.pallet_id.in_(pids))))
            .scalars()
            .all()
        )
        notoc_pids = {
            p.pallet_id for p in p_rows if p.is_dangerous_goods or bool(p.product.notoc_code)
        }
        notoc_items = [i for i in items if i.pallet_id in notoc_pids]

    base = CargoManifestOut.model_validate(manifest).model_dump()
    base["departure_pirep_status"] = status_info.get("departure_pirep_status")
    base["arrival_pirep_status"] = status_info.get("arrival_pirep_status")
    base["items"] = items
    base["notoc_items"] = notoc_items
    base["total_weight_lbs"] = kg_to_lbs(manifest.total_weight_kg)

    if manifest.origin_icao != manifest.destination_icao:
        from app.services.cargo_dispatch_links import (
            build_cargo_briefing,
            build_flightaware_url,
            build_simbrief_url,
            default_cargo_callsign,
        )

        fleet_row = (
            await db.execute(select(CargoFleet).where(CargoFleet.id == manifest.fleet_id))
        ).scalar_one_or_none()
        reg = fleet_row.registration if fleet_row else f"Fleet #{manifest.fleet_id}"
        ac_icao = fleet_row.profile.type_icao if (fleet_row and fleet_row.profile) else "B77F"
        callsign = default_cargo_callsign(manifest.id)
        base["simbrief_url"] = build_simbrief_url(
            manifest.origin_icao,
            manifest.destination_icao,
            ac_icao,
            callsign,
            manifest.total_weight_kg,
        )
        base["flightaware_url"] = build_flightaware_url(
            manifest.origin_icao,
            manifest.destination_icao,
        )
        base["briefing"] = build_cargo_briefing(
            manifest_id=manifest.id,
            callsign=callsign,
            registration=reg,
            origin_icao=manifest.origin_icao,
            destination_icao=manifest.destination_icao,
            mode=manifest.mode,
            pilot_name=f"Pilot #{manifest.departure_pilot_id}",
            copilot_name=(
                f"Pilot #{manifest.arrival_pilot_id}"
                if manifest.arrival_pilot_id != manifest.departure_pilot_id
                else None
            ),
            pallet_count=manifest.total_pallets,
            total_weight_kg=manifest.total_weight_kg,
            has_notoc=manifest.has_notoc,
            deliver_count=manifest.total_pallets,
            carry_over_count=0,
        )
    return base


@router.get("/manifests/{manifest_id}/landing-check", response_model=CargoLandingCheckOut)
async def get_manifest_landing_check(
    manifest_id: int,
    pilot=Depends(get_current_pilot),
    db: AsyncSession = Depends(get_cargo_db),
    main_db: AsyncSession = Depends(get_db),
):
    """Read-only live landing check from IF PublicApi v3 (5-min TTL cache, not persisted)."""
    from sqlalchemy.orm import selectinload

    from app.models.live_models import Pilot as MainPilot
    from app.services.if_live_client import (
        IFLiveError,
        extract_hardest_landing,
        get_if_client,
    )

    manifest = (
        await db.execute(select(CargoManifest).where(CargoManifest.id == manifest_id))
    ).scalar_one_or_none()
    if manifest is None:
        raise HTTPException(status_code=404, detail="Manifest not found")

    # Determine strictest max_landing_fpm across onboard/manifest pallets (from our own DB)
    pal_res = await db.execute(
        select(CargoPallet)
        .options(selectinload(CargoPallet.product))
        .where(CargoPallet.current_manifest_id == manifest.id)
    )
    # Universal law: max landing rate is 500 fpm; stricter cargo limits override lower.
    DEFAULT_MAX_LANDING_FPM = 500
    governing_max_fpm: int = DEFAULT_MAX_LANDING_FPM
    for p in pal_res.scalars().all():
        limit = p.product.max_landing_fpm if p.product else None
        if isinstance(limit, int) and limit > 0 and limit < governing_max_fpm:
            governing_max_fpm = limit

    target_pilot_id = manifest.arrival_pilot_id or manifest.departure_pilot_id
    pilot_row = (
        await main_db.execute(select(MainPilot).where(MainPilot.id == target_pilot_id))
    ).scalar_one_or_none()
    if_user_id = getattr(pilot_row, "ifuserid", None) if pilot_row else None
    if not if_user_id:
        return CargoLandingCheckOut(
            manifest_id=manifest.id,
            available=False,
            governing_max_fpm=governing_max_fpm,
            status="UNAVAILABLE",
        )

    try:
        client = await get_if_client()
    except Exception:
        client = None
    if client is None:
        return CargoLandingCheckOut(
            manifest_id=manifest.id,
            available=False,
            governing_max_fpm=governing_max_fpm,
            status="UNAVAILABLE",
        )

    try:
        async with client:
            flights = await client.get_user_flights(str(if_user_id), page=1)
    except Exception:
        return CargoLandingCheckOut(
            manifest_id=manifest.id,
            available=False,
            governing_max_fpm=governing_max_fpm,
            status="UNAVAILABLE",
        )

    orig = (manifest.origin_icao or "").upper()
    dest = (manifest.destination_icao or "").upper()
    matched_flight: dict | None = None
    for f in flights:
        fo = str(f.get("originAirport") or "").upper()
        fd = str(f.get("destinationAirport") or "").upper()
        if orig and dest and fo == orig and fd == dest:
            matched_flight = f
            break

    # Never fall back to an unrelated route's landingStats — return UNAVAILABLE instead.
    if matched_flight is None:
        return CargoLandingCheckOut(
            manifest_id=manifest.id,
            available=False,
            governing_max_fpm=governing_max_fpm,
            status="UNAVAILABLE",
        )

    hardest = extract_hardest_landing(matched_flight)
    if hardest is None:
        return CargoLandingCheckOut(
            manifest_id=manifest.id,
            available=False,
            governing_max_fpm=governing_max_fpm,
            flight_id=str(matched_flight.get("id") or "") or None,
            origin_icao=matched_flight.get("originAirport"),
            destination_icao=matched_flight.get("destinationAirport"),
            status="UNAVAILABLE",
        )

    fpm = int(hardest["landing_fpm"])
    if governing_max_fpm is None:
        check_status = "OK"
    elif abs(fpm) <= governing_max_fpm:
        check_status = "PASS"
    else:
        check_status = "FAIL"

    return CargoLandingCheckOut(
        manifest_id=manifest.id,
        available=True,
        landing_fpm=fpm,
        landing_count=int(hardest["landing_count"]),
        max_g_force=hardest.get("max_g_force"),
        governing_max_fpm=governing_max_fpm,
        status=check_status,
        flight_id=str(matched_flight.get("id") or "") or None,
        origin_icao=matched_flight.get("originAirport"),
        destination_icao=matched_flight.get("destinationAirport"),
        timestamp=str(hardest.get("timestamp") or "") or None,
        selection_rule="HARDEST",
    )


@router.get("/reputation", response_model=CargoReputationOut)
async def get_cargo_reputation(
    pilot=Depends(get_current_pilot),
    db: AsyncSession = Depends(get_cargo_db),
):
    """Return airline-wide Cargo Reputation aggregated from COMPLETED manifests (0.00-5.00)."""
    return await cargo_pirep_service.get_airline_reputation(db)


# =============================================================================
# Admin Endpoints (Replaces phpMyAdmin — Staff Only)
# =============================================================================
@router.get("/admin/overview", response_model=CargoAdminOverviewOut)
async def admin_overview(
    staff=Depends(get_current_cargo_admin),
    db: AsyncSession = Depends(get_cargo_db),
):
    return await cargo_service.get_admin_overview(db)


@router.post("/admin/generator/run", response_model=CargoGeneratorRunOut)
async def admin_run_generator(
    body: CargoGeneratorRunRequest | None = None,
    staff=Depends(get_current_cargo_admin),
    db: AsyncSession = Depends(get_cargo_db),
):
    req = body or CargoGeneratorRunRequest()
    result = await run_generator(
        db,
        origin_icao=req.origin_icao,
        batches_override=req.batches,
        ignore_paused=req.ignore_paused,
    )
    log_cargo_admin_action(
        staff,
        "Run Generator",
        req.origin_icao or "ALL",
        {
            "batches": req.batches,
            "spawned_pallets": result.get("spawned_pallets") if isinstance(result, dict) else None,
        },
    )
    return result


@router.post("/admin/cleanup/run", response_model=CargoCleanupRunOut)
async def admin_run_cleanup(
    staff=Depends(get_current_cargo_admin),
    db: AsyncSession = Depends(get_cargo_db),
):
    result = await cargo_service.run_cleanup(db)
    log_cargo_admin_action(
        staff,
        "Run Cleanup",
        "cargo_v2_pallets",
        result if isinstance(result, dict) else None,
    )
    return result


# Settings CRUD
@router.get("/admin/settings", response_model=list[CargoSettingOut])
async def admin_list_settings(
    staff=Depends(get_current_cargo_admin),
    db: AsyncSession = Depends(get_cargo_db),
):
    res = await db.execute(select(CargoSetting).order_by(CargoSetting.setting_key.asc()))
    return list(res.scalars().all())


@router.patch("/admin/settings/{setting_key}", response_model=CargoSettingOut)
async def admin_update_setting(
    setting_key: str,
    body: CargoSettingUpdate,
    staff=Depends(get_current_cargo_admin),
    db: AsyncSession = Depends(get_cargo_db),
):
    row = (
        await db.execute(select(CargoSetting).where(CargoSetting.setting_key == setting_key))
    ).scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="Setting not found")
    old_val = row.setting_value
    row.setting_value = body.setting_value
    row.updated_by_pilot_id = staff.id
    await db.commit()
    await db.refresh(row)
    log_cargo_admin_action(
        staff,
        "Update Setting",
        setting_key,
        {"old": old_val, "new": body.setting_value},
    )
    return row


# Airports CRUD
@router.get("/admin/airports", response_model=list[CargoAirportOut])
async def admin_list_airports(
    staff=Depends(get_current_staff),
    db: AsyncSession = Depends(get_cargo_db),
):
    res = await db.execute(select(CargoAirport).order_by(CargoAirport.tier.asc(), CargoAirport.icao.asc()))
    return list(res.scalars().all())


@router.post("/admin/airports", response_model=CargoAirportOut, status_code=201)
async def admin_create_airport(
    body: CargoAirportCreate,
    staff=Depends(get_current_staff),
    db: AsyncSession = Depends(get_cargo_db),
):
    icao = body.icao.upper()
    existing = (
        await db.execute(select(CargoAirport).where(CargoAirport.icao == icao))
    ).scalar_one_or_none()
    if existing:
        raise HTTPException(status_code=409, detail=f"Airport {icao} already exists")
    ap = CargoAirport(
        icao=icao,
        tier=body.tier,
        pallet_capacity=body.pallet_capacity,
        is_active=body.is_active,
    )
    db.add(ap)
    await db.commit()
    await db.refresh(ap)
    log_cargo_admin_action(
        staff,
        "Create Airport",
        ap.icao,
        {"tier": ap.tier, "capacity": ap.pallet_capacity, "active": ap.is_active},
    )
    return ap


@router.patch("/admin/airports/{icao}", response_model=CargoAirportOut)
async def admin_update_airport(
    icao: str,
    body: CargoAirportUpdate,
    staff=Depends(get_current_staff),
    db: AsyncSession = Depends(get_cargo_db),
):
    ap = (
        await db.execute(select(CargoAirport).where(CargoAirport.icao == icao.upper()))
    ).scalar_one_or_none()
    if ap is None:
        raise HTTPException(status_code=404, detail="Airport not found")
    changes = body.model_dump(exclude_unset=True)
    for k, v in changes.items():
        setattr(ap, k, v)
    await db.commit()
    await db.refresh(ap)
    log_cargo_admin_action(staff, "Update Airport", ap.icao, changes)
    return ap


# Product Tiers CRUD
@router.get("/admin/product-tiers", response_model=list[CargoProductTierOut])
async def admin_list_product_tiers(
    staff=Depends(get_current_staff),
    db: AsyncSession = Depends(get_cargo_db),
):
    res = await db.execute(select(CargoProductTier).order_by(CargoProductTier.id.asc()))
    return list(res.scalars().all())


@router.patch("/admin/product-tiers/{tier_id}", response_model=CargoProductTierOut)
async def admin_update_product_tier(
    tier_id: int,
    body: CargoProductTierUpdate,
    staff=Depends(get_current_staff),
    db: AsyncSession = Depends(get_cargo_db),
):
    tier = (
        await db.execute(select(CargoProductTier).where(CargoProductTier.id == tier_id))
    ).scalar_one_or_none()
    if tier is None:
        raise HTTPException(status_code=404, detail="Product tier not found")
    changes = body.model_dump(exclude_unset=True)
    for k, v in changes.items():
        setattr(tier, k, v)
    await db.commit()
    await db.refresh(tier)
    log_cargo_admin_action(staff, "Update Product Tier", tier.name, changes)
    return tier


# Pallet Templates CRUD
@router.get("/admin/templates", response_model=list[CargoPalletTemplateOut])
async def admin_list_templates(
    product_id: int | None = None,
    staff=Depends(get_current_staff),
    db: AsyncSession = Depends(get_cargo_db),
):
    query = select(CargoPalletTemplate)
    if product_id is not None:
        query = query.where(CargoPalletTemplate.product_id == product_id)
    res = await db.execute(query.order_by(CargoPalletTemplate.product_id.asc(), CargoPalletTemplate.id.asc()))
    return list(res.scalars().all())


@router.post("/admin/templates", response_model=CargoPalletTemplateOut, status_code=201)
async def admin_create_template(
    body: CargoPalletTemplateCreate,
    staff=Depends(get_current_staff),
    db: AsyncSession = Depends(get_cargo_db),
):
    tpl = CargoPalletTemplate(**body.model_dump())
    db.add(tpl)
    await db.commit()
    await db.refresh(tpl)
    log_cargo_admin_action(
        staff,
        "Create Template",
        tpl.display_name,
        {"product_id": tpl.product_id, "image_id": tpl.image_id},
    )
    return tpl


@router.patch("/admin/templates/{template_id}", response_model=CargoPalletTemplateOut)
async def admin_update_template(
    template_id: int,
    body: CargoPalletTemplateUpdate,
    staff=Depends(get_current_staff),
    db: AsyncSession = Depends(get_cargo_db),
):
    tpl = (
        await db.execute(
            select(CargoPalletTemplate).where(CargoPalletTemplate.id == template_id)
        )
    ).scalar_one_or_none()
    if tpl is None:
        raise HTTPException(status_code=404, detail="Template not found")
    changes = body.model_dump(exclude_unset=True)
    for k, v in changes.items():
        setattr(tpl, k, v)
    await db.commit()
    await db.refresh(tpl)
    log_cargo_admin_action(staff, "Update Template", tpl.display_name, changes)
    return tpl


@router.delete("/admin/templates/{template_id}", status_code=204)
async def admin_delete_template(
    template_id: int,
    staff=Depends(get_current_staff),
    db: AsyncSession = Depends(get_cargo_db),
):
    tpl = (
        await db.execute(
            select(CargoPalletTemplate).where(CargoPalletTemplate.id == template_id)
        )
    ).scalar_one_or_none()
    if tpl is None:
        raise HTTPException(status_code=404, detail="Template not found")
    name = tpl.display_name
    await db.delete(tpl)
    await db.commit()
    log_cargo_admin_action(staff, "Delete Template", name)


# Fleet CRUD
@router.get("/admin/fleet", response_model=list[CargoFleetOut])
async def admin_list_fleet(
    staff=Depends(get_current_cargo_admin),
    db: AsyncSession = Depends(get_cargo_db),
):
    res = await db.execute(select(CargoFleet).order_by(CargoFleet.mode.asc(), CargoFleet.registration.asc()))
    return await cargo_service.enrich_fleet_with_oryxgate(list(res.scalars().all()))


@router.post("/admin/fleet", response_model=CargoFleetOut, status_code=201)
async def admin_create_fleet(
    body: CargoFleetCreate,
    staff=Depends(get_current_cargo_admin),
    db: AsyncSession = Depends(get_cargo_db),
):
    reg = body.registration.upper()
    existing = (
        await db.execute(select(CargoFleet).where(CargoFleet.registration == reg))
    ).scalar_one_or_none()
    if existing:
        raise HTTPException(status_code=409, detail=f"Aircraft {reg} already exists")
    fl = CargoFleet(
        registration=reg,
        type_icao=body.type_icao.upper(),
        mode=body.mode,
        live_aircraft_id=body.live_aircraft_id,
        current_icao=body.current_icao.upper(),
        status=body.status,
    )
    db.add(fl)
    await db.commit()
    await db.refresh(fl)
    log_cargo_admin_action(
        staff,
        "Create Fleet Aircraft",
        fl.registration,
        {"type": fl.type_icao, "mode": fl.mode, "location": fl.current_icao},
    )
    return fl


@router.patch("/admin/fleet/{fleet_id}", response_model=CargoFleetOut)
async def admin_update_fleet(
    fleet_id: int,
    body: CargoFleetUpdate,
    staff=Depends(get_current_cargo_admin),
    db: AsyncSession = Depends(get_cargo_db),
):
    fl = (
        await db.execute(select(CargoFleet).where(CargoFleet.id == fleet_id))
    ).scalar_one_or_none()
    if fl is None:
        raise HTTPException(status_code=404, detail="Aircraft not found")
    changes = body.model_dump(exclude_unset=True)
    for k, v in changes.items():
        if k == "current_icao" and v is not None:
            v = v.upper()
        setattr(fl, k, v)
    await db.commit()
    await db.refresh(fl)
    log_cargo_admin_action(staff, "Update Fleet Aircraft", fl.registration, changes)
    return fl


@router.post("/admin/fleet/{fleet_id}/force-release", response_model=CargoFleetOut)
async def admin_force_release_fleet(
    fleet_id: int,
    staff=Depends(get_current_cargo_admin),
    db: AsyncSession = Depends(get_cargo_db),
):
    result = await cargo_service.release_fleet(
        db, fleet_id, staff.id, force=True, reason="Force-released by staff"
    )
    reg = result.get("registration", f"#{fleet_id}") if isinstance(result, dict) else getattr(result, "registration", f"#{fleet_id}")
    log_cargo_admin_action(staff, "Force-Release Aircraft", str(reg))
    return result


# Pallets CRUD
@router.get("/admin/pallets", response_model=CargoWarehouseResponse)
async def admin_list_pallets(
    status: str | None = None,
    current_icao: str | None = None,
    search: str | None = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    staff=Depends(get_current_cargo_admin),
    db: AsyncSession = Depends(get_cargo_db),
):
    query = select(CargoPallet)
    if status:
        query = query.where(CargoPallet.status == status.upper())
    if current_icao:
        query = query.where(CargoPallet.current_icao == current_icao.upper())
    if search:
        term = f"%{search.strip()}%"
        query = query.where(
            or_(
                CargoPallet.pallet_id.ilike(term),
                CargoPallet.origin_icao.ilike(term),
                CargoPallet.destination_icao.ilike(term),
            )
        )

    total = (
        await db.execute(select(func.count()).select_from(query.subquery()))
    ).scalar_one()
    rows = list(
        (
            await db.execute(
                query.order_by(CargoPallet.created_at.desc())
                .offset((page - 1) * page_size)
                .limit(page_size)
            )
        )
        .scalars()
        .all()
    )
    return {
        "items": [cargo_service.serialize_pallet(p) for p in rows],
        "total": total,
        "page": page,
        "page_size": page_size,
    }


@router.patch("/admin/pallets/{pallet_id}", response_model=CargoPalletOut)
async def admin_update_pallet(
    pallet_id: str,
    body: CargoPalletAdminUpdate,
    staff=Depends(get_current_cargo_admin),
    db: AsyncSession = Depends(get_cargo_db),
):
    p = (
        await db.execute(select(CargoPallet).where(CargoPallet.pallet_id == pallet_id))
    ).scalar_one_or_none()
    if p is None:
        raise HTTPException(status_code=404, detail="Pallet not found")
    changes = body.model_dump(exclude_unset=True)
    for k, v in changes.items():
        if k == "current_icao" and v is not None:
            v = v.upper()
        setattr(p, k, v)
    await db.commit()
    await db.refresh(p)
    log_cargo_admin_action(staff, "Update Pallet", pallet_id, changes)
    return cargo_service.serialize_pallet(p)


@router.delete("/admin/pallets/{pallet_id}", status_code=204)
async def admin_delete_pallet(
    pallet_id: str,
    staff=Depends(get_current_cargo_admin),
    db: AsyncSession = Depends(get_cargo_db),
):
    p = (
        await db.execute(select(CargoPallet).where(CargoPallet.pallet_id == pallet_id))
    ).scalar_one_or_none()
    if p is None:
        raise HTTPException(status_code=404, detail="Pallet not found")
    await db.delete(p)
    await db.commit()
    log_cargo_admin_action(staff, "Delete Pallet", pallet_id)


# Manifests Viewer
@router.get("/admin/manifests", response_model=list[CargoManifestOut])
async def admin_list_manifests(
    status: str | None = None,
    fleet_id: int | None = None,
    limit: int = Query(50, ge=1, le=200),
    staff=Depends(get_current_cargo_admin),
    db: AsyncSession = Depends(get_cargo_db),
):
    query = select(CargoManifest)
    if status:
        query = query.where(CargoManifest.status == status.upper())
    if fleet_id is not None:
        query = query.where(CargoManifest.fleet_id == fleet_id)
    res = await db.execute(query.order_by(CargoManifest.id.desc()).limit(limit))
    return list(res.scalars().all())
