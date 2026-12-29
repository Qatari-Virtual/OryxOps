"""Core business logic for Cargo v2 (reservations, claims, loading, manifests, cleanup)."""

from __future__ import annotations

import json
import logging
import uuid
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy import and_, delete, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.schemas.cargo import CargoManifestOut
from app.services.cargo_dispatch_links import (
    build_cargo_briefing,
    build_flightaware_url,
    build_simbrief_url,
    normalize_cargo_callsign,
)
from app.services.if_live_client import (
    IFLiveAuthError,
    IFLiveError,
    IFScheduleRequest,
    IFTokenManager,
    PersistentFlightType,
)

logger = logging.getLogger("oryxops.cargo")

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
from app.services.cargo_generator import (
    ACTIVE_PALLET_STATUSES,
    haversine_nm,
    load_airport_coords,
    load_settings_map,
)
from app.services.cargo_packing import (
    PackingValidationError,
    build_occupied_slots,
    effective_deck_rule,
    generate_deck_slots,
    kg_to_lbs,
    pick_auto_pack_slot,
    validate_slot_placement,
)

CARGO_ASSETS_DIR = Path(__file__).resolve().parents[1] / "assets" / "cargo"
_ALLOWED_ASSET_EXTS = (".webp", ".png", ".jpg", ".jpeg")


def list_cargo_assets() -> list[dict[str, str]]:
    """List all image files directly in backend/app/assets/cargo/ (no JSON manifest needed)."""
    if not CARGO_ASSETS_DIR.exists():
        return []
    items: list[dict[str, str]] = []
    for path in sorted(CARGO_ASSETS_DIR.iterdir()):
        if not path.is_file() or path.suffix.lower() not in _ALLOWED_ASSET_EXTS:
            continue
        items.append({"filename": path.name, "image_id": path.stem})
    return items


def resolve_cargo_asset_path(image_id: str) -> Path | None:
    """Resolve an image_id (bare stem like 'qr_drive_01' OR filename like 'qr_drive_01.webp')."""
    if not image_id or "/" in image_id or "\\" in image_id or ".." in image_id:
        return None
    if not CARGO_ASSETS_DIR.exists():
        return None

    base_dir = CARGO_ASSETS_DIR.resolve()
    direct = (base_dir / image_id).resolve()
    if direct.parent == base_dir and direct.is_file() and direct.suffix.lower() in _ALLOWED_ASSET_EXTS:
        return direct

    for ext in _ALLOWED_ASSET_EXTS:
        candidate = (base_dir / f"{image_id}{ext}").resolve()
        if candidate.parent == base_dir and candidate.is_file():
            return candidate
    return None


def serialize_pallet(pallet: CargoPallet) -> dict[str, Any]:
    tier = pallet.product
    tpl = pallet.template
    eff_rule = effective_deck_rule(
        tier.deck_rule,
        tpl.deck_rule if tpl else None,
        pallet.is_dangerous_goods,
    )
    return {
        "pallet_id": pallet.pallet_id,
        "product_id": pallet.product_id,
        "tier_name": tier.name,
        "id_prefix": tier.id_prefix,
        "template_id": pallet.template_id,
        "display_name": tpl.display_name if tpl else tier.name,
        "image_id": pallet.image_id,
        "origin_icao": pallet.origin_icao,
        "current_icao": pallet.current_icao,
        "current_fleet_id": pallet.current_fleet_id,
        "current_slot_code": pallet.current_slot_code,
        "destination_icao": pallet.destination_icao,
        "weight_kg": pallet.weight_kg,
        "slots_required": pallet.slots_required,
        "effective_deck_rule": eff_rule,
        "notoc_code": tier.notoc_code or ("CAO" if pallet.is_dangerous_goods else None),
        "max_landing_fpm": tier.max_landing_fpm,
        "is_q_prime": pallet.is_q_prime,
        "is_dangerous_goods": pallet.is_dangerous_goods,
        "status": pallet.status,
        "reserved_by_pilot_id": pallet.reserved_by_pilot_id,
        "reserved_by_callsign": None,
        "reserved_by_avatar": None,
        "delivered_by_pilot_id": None,
        "delivered_by_callsign": None,
        "delivered_by_avatar": None,
        "reserved_expires_at": pallet.reserved_expires_at,
        "current_manifest_id": pallet.current_manifest_id,
        "expires_at": pallet.expires_at,
        "delivered_at": pallet.delivered_at,
        "created_at": pallet.created_at,
        "updated_at": pallet.updated_at,
    }


async def enrich_pallets_with_pilots(
    cargo_db: AsyncSession,
    main_db: AsyncSession | None,
    serialized: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Batch-attach callsign & avatar (reusing `get_pilot_avatar`) for held/delivered pallets."""
    if not serialized:
        return serialized

    delivered_ids = [
        p["pallet_id"] for p in serialized if p.get("status") == "DELIVERED"
    ]
    delivered_actor_by_pallet: dict[str, int] = {}
    if delivered_ids:
        ev_res = await cargo_db.execute(
            select(CargoPalletEvent.pallet_id, CargoPalletEvent.actor_pilot_id)
            .where(
                CargoPalletEvent.pallet_id.in_(delivered_ids),
                CargoPalletEvent.event_type == "DELIVERED",
                CargoPalletEvent.actor_pilot_id.isnot(None),
            )
            .order_by(CargoPalletEvent.id.desc())
        )
        for pid, actor_id in ev_res.all():
            if pid not in delivered_actor_by_pallet and actor_id is not None:
                delivered_actor_by_pallet[pid] = int(actor_id)

    pilot_ids: set[int] = set()
    for p in serialized:
        if p.get("reserved_by_pilot_id") is not None:
            pilot_ids.add(int(p["reserved_by_pilot_id"]))
        actor_id = delivered_actor_by_pallet.get(p["pallet_id"])
        if actor_id is not None:
            p["delivered_by_pilot_id"] = actor_id
            pilot_ids.add(actor_id)

    pilot_meta: dict[int, tuple[str | None, str | None]] = {}
    if main_db is not None and pilot_ids:
        from app.models.live_models import Pilot
        from app.services.pilot_utils import get_pilot_avatar

        p_res = await main_db.execute(
            select(Pilot).where(Pilot.id.in_(list(pilot_ids)))
        )
        for row in p_res.scalars().all():
            pilot_meta[int(row.id)] = (row.callsign, get_pilot_avatar(row))

    for p in serialized:
        rid = p.get("reserved_by_pilot_id")
        if rid is not None and int(rid) in pilot_meta:
            callsign, avatar = pilot_meta[int(rid)]
            p["reserved_by_callsign"] = callsign
            p["reserved_by_avatar"] = avatar
        did = p.get("delivered_by_pilot_id")
        if did is not None and int(did) in pilot_meta:
            callsign, avatar = pilot_meta[int(did)]
            p["delivered_by_callsign"] = callsign
            p["delivered_by_avatar"] = avatar

    return serialized


async def _get_active_manifest_for_fleet(
    db: AsyncSession, fleet_id: int
) -> CargoManifest | None:
    res = await db.execute(
        select(CargoManifest)
        .where(
            CargoManifest.fleet_id == fleet_id,
            CargoManifest.status.in_(("LOADING", "IN_FLIGHT", "AWAITING_PIREP")),
        )
        .order_by(CargoManifest.id.desc())
        .limit(1)
    )
    return res.scalar_one_or_none()


def _validate_route_selection(
    *,
    origin_icao: str,
    destination_icao: str,
    max_range_nm: int,
    active_airports: dict[str, CargoAirport],
    coords: dict[str, tuple[float, float]],
) -> int | None:
    """Validate destination differs from origin, is active, and is within range."""
    origin = origin_icao.strip().upper()
    dest = destination_icao.strip().upper()
    if dest == origin:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Destination must differ from origin ({origin})",
        )
    if dest not in active_airports:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Destination airport '{dest}' is not active in cargo_v2_airports",
        )
    distance_nm: int | None = None
    if origin in coords and dest in coords:
        olat, olon = coords[origin]
        dlat, dlon = coords[dest]
        distance_nm = round(haversine_nm(olat, olon, dlat, dlon))
        if max_range_nm > 0 and distance_nm > max_range_nm:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    f"Route {origin} -> {dest} is {distance_nm:,} nm, "
                    f"exceeding max range {max_range_nm:,} nm"
                ),
            )
    return distance_nm


async def _require_loading_state(db: AsyncSession, fleet: CargoFleet) -> CargoManifest | None:
    """Ensure fleet is CLAIMED (not RETIRED/MAINTENANCE/IN_FLIGHT) and manifest is LOADING."""
    if fleet.mode == "RETIRED":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Aircraft is retired")
    if fleet.status != "CLAIMED":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot modify cargo while aircraft status is '{fleet.status}'",
        )
    manifest = await _get_active_manifest_for_fleet(db, fleet.id)
    if manifest is not None and manifest.status != "LOADING":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot modify cargo while manifest status is '{manifest.status}'",
        )
    return manifest


async def open_manifest_for_fleet(
    db: AsyncSession,
    fleet_id: int,
    pilot_id: int,
) -> CargoManifest:
    """Return the active manifest for a claimed fleet, or open a new LOADING one
    (attaching any carried-over onboard pallets, or allowing an empty ferry flight)."""
    fleet = (
        await db.execute(
            select(CargoFleet).where(CargoFleet.id == fleet_id).with_for_update()
        )
    ).scalar_one_or_none()
    if fleet is None:
        raise HTTPException(status_code=404, detail="Aircraft not found")
    if fleet.status == "IN_FLIGHT":
        existing = await _get_active_manifest_for_fleet(db, fleet.id)
        if existing is not None:
            return existing
    if fleet.mode == "RETIRED":
        raise HTTPException(status_code=409, detail="Aircraft is RETIRED")
    if fleet.status != "CLAIMED":
        raise HTTPException(
            status_code=409,
            detail=f"Aircraft must be CLAIMED to open dispatch (current status: {fleet.status})",
        )
    if pilot_id not in (fleet.claimed_by_pilot_id, fleet.claimed_by_copilot_id):
        raise HTTPException(status_code=403, detail="Only the assigned crew can dispatch this aircraft")
    manifest = await _get_or_create_loading_manifest(db, fleet, pilot_id)
    await db.commit()
    await db.refresh(manifest)
    return manifest


async def _get_or_create_loading_manifest(
    db: AsyncSession, fleet: CargoFleet, pilot_id: int
) -> CargoManifest:
    manifest = await _get_active_manifest_for_fleet(db, fleet.id)
    if manifest is not None:
        if manifest.status != "LOADING":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Aircraft has an active manifest in status '{manifest.status}'",
            )
        return manifest

    arrival_pilot_id = (
        fleet.claimed_by_copilot_id
        if (fleet.mode == "LIVE" and fleet.claimed_by_copilot_id)
        else pilot_id
    )
    manifest = CargoManifest(
        schedule_id=f"v-sch-{uuid.uuid4().hex[:12]}",
        fleet_id=fleet.id,
        mode="LIVE" if fleet.mode == "LIVE" else "VIRTUAL",
        departure_pilot_id=pilot_id,
        arrival_pilot_id=arrival_pilot_id,
        origin_icao=fleet.current_icao,
        destination_icao=fleet.current_icao,
        status="LOADING",
    )
    db.add(manifest)
    await db.flush()

    # Re-attach any CARRIED_OVER pallets already sitting IN_PLANE on this aircraft
    existing_onboard = list(
        (
            await db.execute(
                select(CargoPallet)
                .options(selectinload(CargoPallet.product))
                .where(
                    CargoPallet.current_fleet_id == fleet.id,
                    CargoPallet.status == "IN_PLANE",
                )
            )
        )
        .scalars()
        .all()
    )
    for p in existing_onboard:
        p.current_manifest_id = manifest.id
        if p.current_slot_code:
            db.add(
                CargoManifestItem(
                    manifest_id=manifest.id,
                    pallet_id=p.pallet_id,
                    slot_code=p.current_slot_code,
                    slots_required=p.slots_required,
                    unloaded_action="ONBOARD",
                    landing_check="PENDING" if p.product.max_landing_fpm else "NOT_SET",
                )
            )
    if existing_onboard:
        manifest.total_pallets = len(existing_onboard)
        manifest.total_weight_kg = sum(p.weight_kg for p in existing_onboard)
        await db.flush()
    return manifest


def _event_slot_loc(registration: str, slot_code: str) -> str:
    return f"{registration}_{slot_code}"


async def reserve_pallet(
    db: AsyncSession, pallet_id: str, pilot_id: int
) -> CargoPallet:
    settings_map = await load_settings_map(db)
    max_reserved = int(settings_map.get("max_reserved_pallets_per_pilot", 60))
    ttl_days = int(settings_map.get("reservation_ttl_days", 7))

    pallet = (
        await db.execute(
            select(CargoPallet).where(CargoPallet.pallet_id == pallet_id).with_for_update()
        )
    ).scalar_one_or_none()
    if pallet is None:
        raise HTTPException(status_code=404, detail="Pallet not found")
    if pallet.status != "OPEN":
        raise HTTPException(
            status_code=409,
            detail=f"Pallet cannot be reserved (current status: {pallet.status})",
        )

    current_count = (
        await db.execute(
            select(func.count(CargoPallet.pallet_id)).where(
                CargoPallet.status == "RESERVED",
                CargoPallet.reserved_by_pilot_id == pilot_id,
            )
        )
    ).scalar_one()
    if current_count >= max_reserved:
        raise HTTPException(
            status_code=409,
            detail=f"Reservation limit reached ({current_count}/{max_reserved})",
        )

    now = datetime.utcnow()
    pallet.status = "RESERVED"
    pallet.reserved_by_pilot_id = pilot_id
    pallet.reserved_expires_at = now + timedelta(days=ttl_days)

    db.add(
        CargoPalletEvent(
            pallet_id=pallet.pallet_id,
            event_type="RESERVED",
            actor_pilot_id=pilot_id,
            from_location=pallet.current_icao,
            to_location=pallet.current_icao,
            note=f"Reserved for {ttl_days} days",
        )
    )
    await db.commit()
    await db.refresh(pallet)
    return pallet


async def unreserve_pallet(
    db: AsyncSession, pallet_id: str, pilot_id: int, *, is_staff: bool = False
) -> CargoPallet:
    pallet = (
        await db.execute(
            select(CargoPallet).where(CargoPallet.pallet_id == pallet_id).with_for_update()
        )
    ).scalar_one_or_none()
    if pallet is None:
        raise HTTPException(status_code=404, detail="Pallet not found")
    if pallet.status != "RESERVED":
        raise HTTPException(status_code=409, detail="Pallet is not reserved")
    if pallet.reserved_by_pilot_id != pilot_id and not is_staff:
        raise HTTPException(status_code=403, detail="You do not hold this reservation")

    pallet.status = "OPEN"
    pallet.reserved_by_pilot_id = None
    pallet.reserved_expires_at = None

    db.add(
        CargoPalletEvent(
            pallet_id=pallet.pallet_id,
            event_type="RESERVATION_RELEASED",
            actor_pilot_id=pilot_id,
            from_location=pallet.current_icao,
            to_location=pallet.current_icao,
            note="Manual release",
        )
    )
    await db.commit()
    await db.refresh(pallet)
    return pallet


async def claim_fleet(
    db: AsyncSession, fleet_id: int, pilot_id: int, copilot_pilot_id: int | None = None
) -> CargoFleet:
    settings_map = await load_settings_map(db)
    othh_hours = int(settings_map.get("claim_timeout_othh_hours", 6))
    outstation_hours = int(settings_map.get("claim_timeout_outstation_hours", 12))

    fleet = (
        await db.execute(
            select(CargoFleet).where(CargoFleet.id == fleet_id).with_for_update()
        )
    ).scalar_one_or_none()
    if fleet is None:
        raise HTTPException(status_code=404, detail="Aircraft not found")
    if fleet.mode == "RETIRED":
        raise HTTPException(status_code=409, detail="Aircraft is retired")
    if fleet.status != "READY":
        raise HTTPException(
            status_code=409, detail=f"Aircraft is not READY (status: {fleet.status})"
        )
    if copilot_pilot_id is not None and fleet.mode != "LIVE":
        raise HTTPException(
            status_code=400,
            detail="Co-pilot assignment on a single leg is only allowed in LIVE mode",
        )

    now = datetime.utcnow()
    timeout_hours = othh_hours if fleet.current_icao == "OTHH" else outstation_hours
    fleet.status = "CLAIMED"
    fleet.claimed_by_pilot_id = pilot_id
    fleet.claimed_by_copilot_id = copilot_pilot_id if fleet.mode == "LIVE" else None
    fleet.claimed_at = now
    fleet.claim_expires_at = now + timedelta(hours=timeout_hours)

    await db.commit()
    await db.refresh(fleet)
    return fleet


async def _release_loading_manifest_safely(
    db: AsyncSession,
    fleet: CargoFleet,
    actor_pilot_id: int | None,
    reason: str,
    *,
    include_in_flight: bool = False,
) -> None:
    """Release an active manifest while preserving CARRIED_OVER cargo from the latest completed leg."""
    manifest = await _get_active_manifest_for_fleet(db, fleet.id)
    if manifest is None:
        return
    if manifest.status != "LOADING" and not include_in_flight:
        return

    # Only protect pallets marked CARRIED_OVER on the MOST RECENT completed manifest for this fleet
    last_completed_id = (
        await db.execute(
            select(CargoManifest.id)
            .where(
                CargoManifest.fleet_id == fleet.id,
                CargoManifest.status == "COMPLETED",
            )
            .order_by(CargoManifest.id.desc())
            .limit(1)
        )
    ).scalar_one_or_none()

    carried_over_ids: set[str] = set()
    if last_completed_id is not None:
        carried_res = await db.execute(
            select(CargoManifestItem.pallet_id).where(
                CargoManifestItem.manifest_id == last_completed_id,
                CargoManifestItem.unloaded_action == "CARRIED_OVER",
            )
        )
        carried_over_ids = {row[0] for row in carried_res.all()}

    items_res = await db.execute(
        select(CargoManifestItem).where(CargoManifestItem.manifest_id == manifest.id)
    )
    for item in items_res.scalars().all():
        pallet = (
            await db.execute(
                select(CargoPallet)
                .where(CargoPallet.pallet_id == item.pallet_id)
                .with_for_update()
            )
        ).scalar_one_or_none()

        if item.pallet_id in carried_over_ids and pallet is not None and pallet.status == "IN_PLANE":
            # Keep through-cargo safely aboard the aircraft and detach from the cancelled manifest
            pallet.current_manifest_id = None
            await db.delete(item)
            continue

        if pallet is None or pallet.status != "IN_PLANE":
            await db.delete(item)
            continue

        old_loc = (
            _event_slot_loc(fleet.registration, pallet.current_slot_code)
            if pallet.current_slot_code
            else fleet.current_icao
        )
        still_reserved = (
            pallet.reserved_by_pilot_id is not None
            and (pallet.reserved_expires_at is None or pallet.reserved_expires_at > datetime.utcnow())
        )
        pallet.status = "RESERVED" if still_reserved else "OPEN"
        pallet.current_icao = fleet.current_icao
        pallet.current_fleet_id = None
        pallet.current_slot_code = None
        pallet.current_manifest_id = None

        db.add(
            CargoPalletEvent(
                pallet_id=pallet.pallet_id,
                event_type="UNLOADED_OPEN",
                actor_pilot_id=actor_pilot_id,
                manifest_id=manifest.id,
                from_location=old_loc,
                to_location=fleet.current_icao,
                note=reason,
            )
        )
        await db.delete(item)

    manifest.status = "CANCELLED"
    manifest.total_pallets = 0
    manifest.total_weight_kg = 0
    manifest.has_notoc = False


async def release_fleet(
    db: AsyncSession,
    fleet_id: int,
    actor_pilot_id: int,
    *,
    force: bool = False,
    reason: str = "Claim released",
    main_db: AsyncSession | None = None,
) -> CargoFleet:
    fleet = (
        await db.execute(
            select(CargoFleet).where(CargoFleet.id == fleet_id).with_for_update()
        )
    ).scalar_one_or_none()
    if fleet is None:
        raise HTTPException(status_code=404, detail="Aircraft not found")
    if not force and fleet.claimed_by_pilot_id != actor_pilot_id:
        raise HTTPException(status_code=403, detail="You do not hold this aircraft claim")
    if fleet.status == "IN_FLIGHT" and not force:
        raise HTTPException(status_code=409, detail="Cannot release an aircraft while IN_FLIGHT")

    active_manifest = await _get_active_manifest_for_fleet(db, fleet.id)
    schedule_to_cleanup = (
        active_manifest.schedule_id
        if active_manifest
        and active_manifest.mode == "LIVE"
        and active_manifest.status == "LOADING"
        and active_manifest.schedule_id
        and not active_manifest.schedule_id.startswith("v-sch-")
        else None
    )

    await _release_loading_manifest_safely(
        db, fleet, actor_pilot_id, reason, include_in_flight=force
    )
    fleet.status = "READY"
    fleet.claimed_by_pilot_id = None
    fleet.claimed_by_copilot_id = None
    fleet.claimed_at = None
    fleet.claim_expires_at = None

    await db.commit()
    await db.refresh(fleet)

    if schedule_to_cleanup and main_db is not None:
        await _cleanup_live_if_schedule(main_db, schedule_to_cleanup)
    return fleet


async def get_fleet_deck(db: AsyncSession, fleet_id: int) -> dict[str, Any]:
    fleet = (
        await db.execute(select(CargoFleet).where(CargoFleet.id == fleet_id))
    ).scalar_one_or_none()
    if fleet is None:
        raise HTTPException(status_code=404, detail="Aircraft not found")

    main_slots, lower_slots = generate_deck_slots(
        fleet.profile.main_deck_slots, fleet.profile.lower_deck_slots
    )
    manifest = await _get_active_manifest_for_fleet(db, fleet.id)
    pallets = list(
        (
            await db.execute(
                select(CargoPallet).where(
                    CargoPallet.current_fleet_id == fleet.id,
                    CargoPallet.status == "IN_PLANE",
                )
            )
        )
        .scalars()
        .all()
    )
    total_weight = sum(p.weight_kg for p in pallets)
    has_notoc = any(
        p.is_dangerous_goods or bool(p.product.notoc_code) for p in pallets
    )
    return {
        "fleet": fleet,
        "manifest": manifest,
        "main_deck_slots": main_slots,
        "lower_deck_slots": lower_slots,
        "loaded_pallets": [serialize_pallet(p) for p in pallets],
        "total_weight_kg": total_weight,
        "total_weight_lbs": kg_to_lbs(total_weight),
        "max_payload_kg": fleet.profile.max_payload_kg,
        "has_notoc": has_notoc,
    }


async def load_pallets(
    db: AsyncSession,
    fleet_id: int,
    pilot_id: int,
    items: list[tuple[str, str | None]],
    *,
    auto_pack: bool = False,
) -> dict[str, Any]:
    fleet = (
        await db.execute(
            select(CargoFleet).where(CargoFleet.id == fleet_id).with_for_update()
        )
    ).scalar_one_or_none()
    if fleet is None:
        raise HTTPException(status_code=404, detail="Aircraft not found")
    if pilot_id not in (fleet.claimed_by_pilot_id, fleet.claimed_by_copilot_id):
        raise HTTPException(status_code=403, detail="Claim this aircraft before loading cargo")

    await _require_loading_state(db, fleet)
    manifest = await _get_or_create_loading_manifest(db, fleet, pilot_id)
    main_slots, lower_slots = generate_deck_slots(
        fleet.profile.main_deck_slots, fleet.profile.lower_deck_slots
    )

    onboard = list(
        (
            await db.execute(
                select(CargoPallet).where(
                    CargoPallet.current_fleet_id == fleet.id,
                    CargoPallet.status == "IN_PLANE",
                )
            )
        )
        .scalars()
        .all()
    )
    occupied = build_occupied_slots(onboard, main_slots, lower_slots)
    current_weight = sum(p.weight_kg for p in onboard)

    for pallet_id, requested_slot in items:
        pallet = (
            await db.execute(
                select(CargoPallet)
                .where(CargoPallet.pallet_id == pallet_id)
                .with_for_update()
            )
        ).scalar_one_or_none()
        if pallet is None:
            raise HTTPException(status_code=404, detail=f"Pallet {pallet_id} not found")
        if pallet.status == "RESERVED" and pallet.reserved_by_pilot_id != pilot_id:
            raise HTTPException(status_code=403, detail=f"Pallet {pallet_id} is reserved by another pilot")
        if pallet.status not in ("OPEN", "RESERVED"):
            raise HTTPException(
                status_code=409,
                detail=f"Pallet {pallet_id} is not available for loading (status: {pallet.status})",
            )
        if pallet.current_icao != fleet.current_icao:
            raise HTTPException(
                status_code=409,
                detail=f"Pallet {pallet_id} is at {pallet.current_icao}, not {fleet.current_icao}",
            )

        eff_rule = effective_deck_rule(
            pallet.product.deck_rule,
            pallet.template.deck_rule if pallet.template else None,
            pallet.is_dangerous_goods,
        )

        slot_code = requested_slot
        if auto_pack or not slot_code:
            slot_code = pick_auto_pack_slot(
                deck_rule=eff_rule,
                slots_required=pallet.slots_required,
                main_deck_slots=main_slots,
                lower_deck_slots=lower_slots,
                occupied_slots=occupied,
            )
            if slot_code is None:
                raise HTTPException(
                    status_code=409, detail=f"No valid deck slot left for {pallet_id}"
                )

        try:
            footprint = validate_slot_placement(
                slot_code=slot_code,
                deck_rule=eff_rule,
                slots_required=pallet.slots_required,
                pallet_weight_kg=pallet.weight_kg,
                current_weight_kg=current_weight,
                max_payload_kg=fleet.profile.max_payload_kg,
                main_deck_slots=main_slots,
                lower_deck_slots=lower_slots,
                occupied_slots=occupied,
            )
        except PackingValidationError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        from_loc = pallet.current_icao
        pallet.status = "IN_PLANE"
        pallet.current_icao = None
        pallet.current_fleet_id = fleet.id
        pallet.current_slot_code = slot_code
        pallet.current_manifest_id = manifest.id

        db.add(
            CargoManifestItem(
                manifest_id=manifest.id,
                pallet_id=pallet.pallet_id,
                slot_code=slot_code,
                slots_required=pallet.slots_required,
                unloaded_action="ONBOARD",
                landing_check="PENDING" if pallet.product.max_landing_fpm else "NOT_SET",
            )
        )
        db.add(
            CargoPalletEvent(
                pallet_id=pallet.pallet_id,
                event_type="LOADED",
                actor_pilot_id=pilot_id,
                manifest_id=manifest.id,
                from_location=from_loc,
                to_location=_event_slot_loc(fleet.registration, slot_code),
            )
        )

        occupied.update(footprint)
        current_weight += pallet.weight_kg

    await db.commit()
    return await get_fleet_deck(db, fleet.id)


async def move_pallet_slot(
    db: AsyncSession, fleet_id: int, pilot_id: int, pallet_id: str, to_slot_code: str
) -> dict[str, Any]:
    fleet = (
        await db.execute(
            select(CargoFleet).where(CargoFleet.id == fleet_id).with_for_update()
        )
    ).scalar_one_or_none()
    if fleet is None:
        raise HTTPException(status_code=404, detail="Aircraft not found")
    if pilot_id not in (fleet.claimed_by_pilot_id, fleet.claimed_by_copilot_id):
        raise HTTPException(status_code=403, detail="You do not hold this aircraft claim")

    await _require_loading_state(db, fleet)

    pallet = (
        await db.execute(
            select(CargoPallet).where(CargoPallet.pallet_id == pallet_id).with_for_update()
        )
    ).scalar_one_or_none()
    if pallet is None or pallet.current_fleet_id != fleet.id or pallet.status != "IN_PLANE":
        raise HTTPException(status_code=404, detail="Pallet is not loaded on this aircraft")

    main_slots, lower_slots = generate_deck_slots(
        fleet.profile.main_deck_slots, fleet.profile.lower_deck_slots
    )
    others = list(
        (
            await db.execute(
                select(CargoPallet).where(
                    CargoPallet.current_fleet_id == fleet.id,
                    CargoPallet.status == "IN_PLANE",
                    CargoPallet.pallet_id != pallet.pallet_id,
                )
            )
        )
        .scalars()
        .all()
    )
    occupied = build_occupied_slots(others, main_slots, lower_slots)
    eff_rule = effective_deck_rule(
        pallet.product.deck_rule,
        pallet.template.deck_rule if pallet.template else None,
        pallet.is_dangerous_goods,
    )

    try:
        validate_slot_placement(
            slot_code=to_slot_code,
            deck_rule=eff_rule,
            slots_required=pallet.slots_required,
            pallet_weight_kg=0,
            current_weight_kg=0,
            max_payload_kg=fleet.profile.max_payload_kg,
            main_deck_slots=main_slots,
            lower_deck_slots=lower_slots,
            occupied_slots=occupied,
        )
    except PackingValidationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    old_slot = pallet.current_slot_code or ""
    pallet.current_slot_code = to_slot_code

    if pallet.current_manifest_id:
        mi = (
            await db.execute(
                select(CargoManifestItem).where(
                    CargoManifestItem.manifest_id == pallet.current_manifest_id,
                    CargoManifestItem.pallet_id == pallet.pallet_id,
                )
            )
        ).scalar_one_or_none()
        if mi:
            mi.slot_code = to_slot_code

    db.add(
        CargoPalletEvent(
            pallet_id=pallet.pallet_id,
            event_type="MOVED_SLOT",
            actor_pilot_id=pilot_id,
            manifest_id=pallet.current_manifest_id,
            from_location=_event_slot_loc(fleet.registration, old_slot),
            to_location=_event_slot_loc(fleet.registration, to_slot_code),
        )
    )
    await db.commit()
    return await get_fleet_deck(db, fleet.id)


async def unload_to_warehouse(
    db: AsyncSession,
    fleet_id: int,
    pilot_id: int,
    pallet_ids: list[str],
    scope: str = "selected",
) -> dict[str, Any]:
    fleet = (
        await db.execute(
            select(CargoFleet).where(CargoFleet.id == fleet_id).with_for_update()
        )
    ).scalar_one_or_none()
    if fleet is None:
        raise HTTPException(status_code=404, detail="Aircraft not found")
    if pilot_id not in (fleet.claimed_by_pilot_id, fleet.claimed_by_copilot_id):
        raise HTTPException(status_code=403, detail="You do not hold this aircraft claim")

    await _require_loading_state(db, fleet)
    current_icao = (fleet.current_icao or "").upper()
    norm_scope = (scope or "selected").lower()
    touched_manifest_ids: set[int] = set()

    if norm_scope == "due":
        pallets_to_unload = list(
            (
                await db.execute(
                    select(CargoPallet)
                    .where(
                        CargoPallet.current_fleet_id == fleet.id,
                        CargoPallet.destination_icao == current_icao,
                    )
                    .with_for_update()
                )
            )
            .scalars()
            .all()
        )
    elif norm_scope == "all":
        pallets_to_unload = list(
            (
                await db.execute(
                    select(CargoPallet)
                    .where(CargoPallet.current_fleet_id == fleet.id)
                    .with_for_update()
                )
            )
            .scalars()
            .all()
        )
    elif norm_scope == "selected":
        if not pallet_ids:
            raise HTTPException(
                status_code=400, detail="Select at least one pallet to unload"
            )
        pallets_to_unload = []
        for pid in pallet_ids:
            pallet = (
                await db.execute(
                    select(CargoPallet)
                    .where(CargoPallet.pallet_id == pid)
                    .with_for_update()
                )
            ).scalar_one_or_none()
            if pallet is None or pallet.current_fleet_id != fleet.id:
                continue
            pallets_to_unload.append(pallet)
    else:
        raise HTTPException(
            status_code=400, detail="Invalid unload scope; expected selected, due, or all"
        )

    now = datetime.utcnow()
    for pallet in pallets_to_unload:
        old_loc = _event_slot_loc(fleet.registration, pallet.current_slot_code or "")
        old_manifest_id = pallet.current_manifest_id
        is_delivered = (pallet.destination_icao or "").upper() == current_icao

        old_manifest = None
        if old_manifest_id:
            old_manifest = (
                await db.execute(
                    select(CargoManifest).where(CargoManifest.id == old_manifest_id)
                )
            ).scalar_one_or_none()
        is_loading_manifest = bool(old_manifest is None or old_manifest.status == "LOADING")

        if is_delivered:
            pallet.status = "DELIVERED"
            pallet.delivered_at = now
            pallet.reserved_by_pilot_id = None
            pallet.reserved_expires_at = None
            event_type = "DELIVERED"
            event_note = "Delivered at destination"
            manifest_action = "DELIVERED"
        else:
            still_reserved = (
                is_loading_manifest
                and pallet.reserved_by_pilot_id is not None
                and (pallet.reserved_expires_at is None or pallet.reserved_expires_at > now)
            )
            pallet.status = "RESERVED" if still_reserved else "OPEN"
            if not still_reserved:
                pallet.reserved_by_pilot_id = None
                pallet.reserved_expires_at = None
            event_type = "UNLOADED_OPEN"
            event_note = (
                "Removed during loading"
                if is_loading_manifest
                else "Offloaded before final destination"
            )
            manifest_action = "DROPPED_OPEN"

        pallet.current_icao = fleet.current_icao
        pallet.current_fleet_id = None
        pallet.current_slot_code = None
        pallet.current_manifest_id = None

        if old_manifest_id:
            if is_loading_manifest:
                touched_manifest_ids.add(old_manifest_id)
                await db.execute(
                    delete(CargoManifestItem).where(
                        CargoManifestItem.manifest_id == old_manifest_id,
                        CargoManifestItem.pallet_id == pallet.pallet_id,
                    )
                )
            else:
                item = (
                    await db.execute(
                        select(CargoManifestItem).where(
                            CargoManifestItem.manifest_id == old_manifest_id,
                            CargoManifestItem.pallet_id == pallet.pallet_id,
                        )
                    )
                ).scalar_one_or_none()
                if item is not None:
                    item.unloaded_action = manifest_action

        db.add(
            CargoPalletEvent(
                pallet_id=pallet.pallet_id,
                event_type=event_type,
                actor_pilot_id=pilot_id,
                manifest_id=old_manifest_id,
                from_location=old_loc,
                to_location=fleet.current_icao,
                note=event_note,
            )
        )

    # Cancel any LOADING manifest that is now completely empty
    for mid in touched_manifest_ids:
        remaining = (
            await db.execute(
                select(func.count(CargoManifestItem.id)).where(
                    CargoManifestItem.manifest_id == mid
                )
            )
        ).scalar_one()
        if remaining == 0:
            empty_m = (
                await db.execute(
                    select(CargoManifest).where(
                        CargoManifest.id == mid,
                        CargoManifest.status == "LOADING",
                    )
                )
            ).scalar_one_or_none()
            if empty_m is not None:
                empty_m.status = "CANCELLED"
                empty_m.total_pallets = 0
                empty_m.total_weight_kg = 0
                empty_m.has_notoc = False

    await db.commit()
    return await get_fleet_deck(db, fleet.id)


async def _get_live_if_client(main_db: AsyncSession):
    """Temporary Option B adapter — replace with OryxGate once Qatari-Virtual/OryxGate#102 ships."""
    manager = IFTokenManager()
    return await manager.get_any_admin_client(main_db)


def _find_after_id_below_assigned_block(
    schedules: list[dict[str, Any]], exclude_schedule_id: str
) -> str | None:
    """Return the last already-crewed schedule ID so new schedules sit directly beneath them (OryxGate GATE-8 rule)."""
    ordered = sorted(
        (
            s
            for s in schedules
            if str(s.get("id") or s.get("scheduleId") or "") not in ("", exclude_schedule_id)
        ),
        key=lambda r: r["sequence"] if isinstance(r.get("sequence"), int) else float("inf"),
    )
    last_crewed: str | None = None
    for sched in ordered:
        raw_crew = sched.get("crew")
        has_crew = isinstance(raw_crew, list) and len(raw_crew) > 0
        if not has_crew:
            break
        last_crewed = str(sched.get("id") or sched.get("scheduleId") or "")
    return last_crewed


async def _dispatch_live_if_schedule(
    main_db: AsyncSession,
    *,
    live_aircraft_id: str,
    callsign: str,
    origin_icao: str,
    destination_icao: str,
    briefing: str,
    captain_if_user_id: str,
    fo_if_user_id: str | None,
) -> str:
    """Create, reorder below assigned block, and assign crew on IF v3. Rolls back on failure."""
    created_id: str | None = None
    try:
        async with await _get_live_if_client(main_db) as client:
            created = await client.create_schedule(
                live_aircraft_id,
                IFScheduleRequest(
                    callsign=callsign,
                    flight_type=PersistentFlightType.CARGO,
                    origin_icao=origin_icao,
                    destination_icao=destination_icao,
                    is_timeless=True,
                    briefing=briefing,
                ),
            )
            created_id = str(created.id)
            if not created_id:
                raise HTTPException(
                    status_code=502,
                    detail="Infinite Flight returned an empty schedule ID",
                )

            try:
                existing = await client.list_aircraft_schedules(live_aircraft_id)
                after_id = _find_after_id_below_assigned_block(existing, created_id)
                await client.reorder_schedules(live_aircraft_id, created_id, after_id=after_id)
            except Exception as exc:
                logger.warning(
                    "Cargo reorder skipped/failed for schedule %s on %s: %s",
                    created_id,
                    live_aircraft_id,
                    exc,
                )

            await client.assign_crew(created_id, captain_if_user_id, role=0)
            if fo_if_user_id and fo_if_user_id != captain_if_user_id:
                await client.assign_crew(created_id, fo_if_user_id, role=1)
            return created_id
    except HTTPException:
        if created_id:
            await _cleanup_live_if_schedule(main_db, created_id)
        raise
    except (IFLiveAuthError, IFLiveError) as exc:
        if created_id:
            await _cleanup_live_if_schedule(main_db, created_id)
        raise HTTPException(
            status_code=502,
            detail=f"Infinite Flight dispatch failed: {exc}",
        ) from exc
    except Exception as exc:
        if created_id:
            await _cleanup_live_if_schedule(main_db, created_id)
        raise HTTPException(
            status_code=502,
            detail=f"Could not create IF v3 Cargo schedule: {exc}",
        ) from exc


async def _update_live_if_schedule(
    main_db: AsyncSession,
    *,
    schedule_id: str,
    callsign: str,
    origin_icao: str,
    destination_icao: str,
    briefing: str,
) -> None:
    """Update an existing eager-created IF v3 PLANNED schedule briefing/route on depart."""
    try:
        async with await _get_live_if_client(main_db) as client:
            await client.update_schedule(
                schedule_id,
                IFScheduleRequest(
                    callsign=callsign,
                    flight_type=PersistentFlightType.CARGO,
                    origin_icao=origin_icao,
                    destination_icao=destination_icao,
                    is_timeless=True,
                    briefing=briefing,
                ),
            )
    except Exception as exc:
        logger.warning("Could not update IF v3 schedule %s briefing: %s", schedule_id, exc)


async def _cleanup_live_if_schedule(main_db: AsyncSession, schedule_id: str) -> None:
    """Best-effort rollback delete of an orphan IF v3 schedule."""
    try:
        async with await _get_live_if_client(main_db) as client:
            await client.delete_schedule(schedule_id)
    except Exception as exc:
        logger.warning("Cleanup delete_schedule failed for %s: %s", schedule_id, exc)


def _serialize_manifest_out(
    manifest: CargoManifest,
    *,
    briefing: str | None = None,
    simbrief_url: str | None = None,
    flightaware_url: str | None = None,
) -> dict[str, Any]:
    out = CargoManifestOut.model_validate(manifest).model_dump()
    out["briefing"] = briefing
    out["simbrief_url"] = simbrief_url
    out["flightaware_url"] = flightaware_url
    return out


async def depart_manifest(
    db: AsyncSession,
    manifest_id: int,
    pilot_id: int,
    destination_icao: str,
    *,
    callsign: str | None = None,
    schedule_id: str | None = None,
    arrival_pilot_id: int | None = None,
    main_db: AsyncSession | None = None,
) -> dict[str, Any]:
    manifest = (
        await db.execute(
            select(CargoManifest).where(CargoManifest.id == manifest_id).with_for_update()
        )
    ).scalar_one_or_none()
    if manifest is None:
        raise HTTPException(status_code=404, detail="Manifest not found")
    if manifest.status != "LOADING":
        raise HTTPException(status_code=409, detail=f"Manifest is not LOADING (status: {manifest.status})")
    if manifest.departure_pilot_id != pilot_id:
        raise HTTPException(status_code=403, detail="Only the departure pilot can confirm depart")

    fleet = (
        await db.execute(
            select(CargoFleet).where(CargoFleet.id == manifest.fleet_id).with_for_update()
        )
    ).scalar_one()

    effective_arrival_pilot_id = (
        arrival_pilot_id or fleet.claimed_by_copilot_id or pilot_id
        if manifest.mode == "LIVE"
        else pilot_id
    )
    if arrival_pilot_id and arrival_pilot_id != pilot_id and manifest.mode != "LIVE":
        raise HTTPException(
            status_code=400, detail="2 pilots on a single leg is only allowed in LIVE mode"
        )

    pallets = list(
        (
            await db.execute(
                select(CargoPallet).where(
                    CargoPallet.current_fleet_id == fleet.id,
                    CargoPallet.status == "IN_PLANE",
                )
            )
        )
        .scalars()
        .all()
    )
    # Empty (0-pallet) ferry / repositioning flights are allowed.

    active_airports = {
        ap.icao: ap
        for ap in (
            await db.execute(select(CargoAirport).where(CargoAirport.is_active.is_(True)))
        )
        .scalars()
        .all()
    }
    coords = load_airport_coords()
    dest = destination_icao.strip().upper()
    _validate_route_selection(
        origin_icao=manifest.origin_icao,
        destination_icao=dest,
        max_range_nm=fleet.profile.max_range_nm if fleet.profile else 0,
        active_airports=active_airports,
        coords=coords,
    )

    # Ensure every IN_PLANE pallet on this aircraft has a manifest item row on this leg
    existing_item_ids = {
        row[0]
        for row in (
            await db.execute(
                select(CargoManifestItem.pallet_id).where(
                    CargoManifestItem.manifest_id == manifest.id
                )
            )
        ).all()
    }
    for p in pallets:
        if p.pallet_id not in existing_item_ids and p.current_slot_code:
            db.add(
                CargoManifestItem(
                    manifest_id=manifest.id,
                    pallet_id=p.pallet_id,
                    slot_code=p.current_slot_code,
                    slots_required=p.slots_required,
                    unloaded_action="ONBOARD",
                    landing_check="PENDING" if p.product.max_landing_fpm else "NOT_SET",
                )
            )
        p.current_manifest_id = manifest.id

    total_weight_kg = sum(p.weight_kg for p in pallets)
    has_notoc = any(p.is_dangerous_goods or bool(p.product.notoc_code) for p in pallets)
    deliver_count = sum(1 for p in pallets if p.destination_icao.upper() == dest)
    carry_over_count = len(pallets) - deliver_count
    effective_callsign = normalize_cargo_callsign(callsign, manifest.id)
    aircraft_icao = fleet.profile.type_icao if fleet.profile else "B77F"

    # Lookup pilot names & IF user UUIDs (needed for LIVE schedule creation and briefing)
    pilot_name = f"Pilot #{pilot_id}"
    copilot_name: str | None = None
    captain_if_uid: str | None = None
    fo_if_uid: str | None = None
    if main_db is not None:
        from app.models.live_models import Pilot

        need_ids = {pilot_id}
        if effective_arrival_pilot_id != pilot_id:
            need_ids.add(effective_arrival_pilot_id)
        p_rows = (
            await main_db.execute(select(Pilot).where(Pilot.id.in_(need_ids)))
        ).scalars().all()
        by_id = {int(r.id): r for r in p_rows}
        cap = by_id.get(pilot_id)
        if cap:
            pilot_name = str(cap.name or cap.callsign or pilot_name).strip()
            captain_if_uid = str(cap.ifuserid).strip() if cap.ifuserid else None
        if effective_arrival_pilot_id != pilot_id:
            fo = by_id.get(effective_arrival_pilot_id)
            if fo:
                copilot_name = str(fo.name or fo.callsign or f"Pilot #{effective_arrival_pilot_id}").strip()
                fo_if_uid = str(fo.ifuserid).strip() if fo.ifuserid else None

    briefing = build_cargo_briefing(
        manifest_id=manifest.id,
        callsign=effective_callsign,
        registration=fleet.registration,
        origin_icao=manifest.origin_icao,
        destination_icao=dest,
        mode=manifest.mode,
        pilot_name=pilot_name,
        copilot_name=copilot_name,
        pallet_count=len(pallets),
        total_weight_kg=total_weight_kg,
        has_notoc=has_notoc,
        deliver_count=deliver_count,
        carry_over_count=carry_over_count,
    )
    simbrief_url = build_simbrief_url(
        manifest.origin_icao, dest, aircraft_icao, effective_callsign, total_weight_kg
    )
    flightaware_url = build_flightaware_url(manifest.origin_icao, dest)

    created_if_schedule_id: str | None = None
    has_existing_if_schedule = bool(
        manifest.schedule_id and not manifest.schedule_id.startswith("v-sch-")
    )
    if (
        manifest.mode == "LIVE"
        and fleet.live_aircraft_id
        and main_db is not None
        and not schedule_id
    ):
        if has_existing_if_schedule:
            # Eager-created PLANNED leg already has a real IF v3 schedule -> update briefing in place!
            await _update_live_if_schedule(
                main_db,
                schedule_id=manifest.schedule_id,
                callsign=effective_callsign,
                origin_icao=manifest.origin_icao,
                destination_icao=dest,
                briefing=briefing,
            )
        else:
            if not captain_if_uid:
                raise HTTPException(
                    status_code=400,
                    detail="Captain account is missing an Infinite Flight User ID (ifuserid)",
                )
            if effective_arrival_pilot_id != pilot_id and not fo_if_uid:
                raise HTTPException(
                    status_code=400,
                    detail="Co-pilot account is missing an Infinite Flight User ID (ifuserid)",
                )
            created_if_schedule_id = await _dispatch_live_if_schedule(
                main_db,
                live_aircraft_id=fleet.live_aircraft_id,
                callsign=effective_callsign,
                origin_icao=manifest.origin_icao,
                destination_icao=dest,
                briefing=briefing,
                captain_if_user_id=captain_if_uid,
                fo_if_user_id=fo_if_uid,
            )

    # Freeze snapshots so historical stats survive 3-month pallet cleanup
    now = datetime.utcnow()
    manifest.destination_icao = dest
    if created_if_schedule_id:
        manifest.schedule_id = created_if_schedule_id
    elif schedule_id:
        manifest.schedule_id = schedule_id
    manifest.arrival_pilot_id = effective_arrival_pilot_id
    manifest.total_pallets = len(pallets)
    manifest.total_weight_kg = total_weight_kg
    manifest.has_notoc = has_notoc
    manifest.status = "IN_FLIGHT"
    manifest.departed_at = now
    fleet.status = "IN_FLIGHT"

    for p in pallets:
        loc = _event_slot_loc(fleet.registration, p.current_slot_code or "")
        db.add(
            CargoPalletEvent(
                pallet_id=p.pallet_id,
                event_type="DEPARTED",
                actor_pilot_id=pilot_id,
                manifest_id=manifest.id,
                from_location=loc,
                to_location=loc,
                note=f"{manifest.origin_icao} -> {manifest.destination_icao}",
            )
        )

    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        if created_if_schedule_id and main_db is not None:
            await _cleanup_live_if_schedule(main_db, created_if_schedule_id)
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"schedule_id '{created_if_schedule_id or schedule_id or manifest.schedule_id}' is already in use",
        ) from exc
    except Exception:
        await db.rollback()
        if created_if_schedule_id and main_db is not None:
            await _cleanup_live_if_schedule(main_db, created_if_schedule_id)
        raise

    await db.refresh(manifest)
    return _serialize_manifest_out(
        manifest,
        briefing=briefing,
        simbrief_url=simbrief_url,
        flightaware_url=flightaware_url,
    )


async def get_manifest_route_options(
    db: AsyncSession, manifest_id: int
) -> dict[str, Any]:
    """Return smart destination recommendations, hub stops, and out-of-range markers."""
    manifest = (
        await db.execute(select(CargoManifest).where(CargoManifest.id == manifest_id))
    ).scalar_one_or_none()
    if manifest is None:
        raise HTTPException(status_code=404, detail="Manifest not found")

    fleet = (
        await db.execute(select(CargoFleet).where(CargoFleet.id == manifest.fleet_id))
    ).scalar_one()
    max_range_nm = fleet.profile.max_range_nm if fleet.profile else 4970
    origin = manifest.origin_icao.upper()

    airports = {
        ap.icao.upper(): ap
        for ap in (
            await db.execute(select(CargoAirport).where(CargoAirport.is_active.is_(True)))
        )
        .scalars()
        .all()
    }
    coords = load_airport_coords()

    pallets = list(
        (
            await db.execute(
                select(CargoPallet).where(
                    CargoPallet.current_fleet_id == fleet.id,
                    CargoPallet.status == "IN_PLANE",
                )
            )
        )
        .scalars()
        .all()
    )

    def _dist(dest_icao: str) -> int | None:
        if origin in coords and dest_icao in coords:
            olat, olon = coords[origin]
            dlat, dlon = coords[dest_icao]
            return round(haversine_nm(olat, olon, dlat, dlon))
        return None

    grouped: dict[str, dict[str, Any]] = {}
    for p in pallets:
        dest = p.destination_icao.upper()
        if dest == origin:
            continue
        entry = grouped.setdefault(
            dest,
            {
                "pallet_count": 0,
                "total_weight_kg": 0,
                "has_q_prime": False,
                "earliest_expiry": None,
            },
        )
        entry["pallet_count"] += 1
        entry["total_weight_kg"] += p.weight_kg
        if p.is_q_prime:
            entry["has_q_prime"] = True
        if p.expires_at and (
            entry["earliest_expiry"] is None or p.expires_at < entry["earliest_expiry"]
        ):
            entry["earliest_expiry"] = p.expires_at

    recommended: list[dict[str, Any]] = []
    out_of_range: list[dict[str, Any]] = []
    for dest, stats in grouped.items():
        ap = airports.get(dest)
        dist = _dist(dest)
        in_range = ap is not None and (dist is None or dist <= max_range_nm)
        reason: str | None = None
        if ap is None:
            reason = f"Airport {dest} is not active in cargo_v2_airports"
        elif dist is not None and dist > max_range_nm:
            reason = f"Out of range ({dist:,} nm > {max_range_nm:,} nm max)"

        item = {
            "icao": dest,
            "tier": ap.tier if ap else "SPOKE",
            "pallet_count": stats["pallet_count"],
            "total_weight_kg": stats["total_weight_kg"],
            "distance_nm": dist,
            "max_range_nm": max_range_nm,
            "in_range": in_range,
            "has_q_prime": stats["has_q_prime"],
            "earliest_expiry": stats["earliest_expiry"],
            "reason": reason,
        }
        if in_range:
            recommended.append(item)
        else:
            out_of_range.append(item)

    recommended.sort(
        key=lambda x: (
            -int(x["has_q_prime"]),
            -x["pallet_count"],
            -x["total_weight_kg"],
            x["distance_nm"] or 0,
        )
    )
    out_of_range.sort(key=lambda x: (-(x["pallet_count"]), x["distance_nm"] or 0))

    recommended_icaos = {r["icao"] for r in recommended}
    hub_stops: list[dict[str, Any]] = []
    for icao, ap in airports.items():
        if icao == origin or icao in recommended_icaos:
            continue
        if ap.tier not in ("HUB", "MAJOR"):
            continue
        dist = _dist(icao)
        if dist is not None and dist > max_range_nm:
            continue
        hub_stops.append(
            {
                "icao": icao,
                "tier": ap.tier,
                "pallet_count": 0,
                "total_weight_kg": 0,
                "distance_nm": dist,
                "max_range_nm": max_range_nm,
                "in_range": True,
                "has_q_prime": False,
                "earliest_expiry": None,
                "reason": None,
            }
        )
    hub_stops.sort(key=lambda x: (0 if x["tier"] == "HUB" else 1, x["distance_nm"] or 99999))

    return {
        "manifest_id": manifest.id,
        "origin_icao": origin,
        "max_range_nm": max_range_nm,
        "recommended": recommended,
        "hub_stops": hub_stops,
        "out_of_range": out_of_range,
    }


async def complete_manifest(
    db: AsyncSession,
    manifest_id: int,
    pilot_id: int,
    arrival_icao: str,
    *,
    landing_fpm: int | None = None,
    departure_pirep_id: int | None = None,
    arrival_pirep_id: int | None = None,
    carry_over_pallet_ids: list[str] | None = None,
) -> CargoManifest:
    manifest = (
        await db.execute(
            select(CargoManifest).where(CargoManifest.id == manifest_id).with_for_update()
        )
    ).scalar_one_or_none()
    if manifest is None:
        raise HTTPException(status_code=404, detail="Manifest not found")
    if manifest.status not in ("IN_FLIGHT", "AWAITING_PIREP"):
        raise HTTPException(
            status_code=409,
            detail=f"Manifest cannot be completed from status '{manifest.status}'",
        )
    if pilot_id not in (manifest.departure_pilot_id, manifest.arrival_pilot_id):
        raise HTTPException(status_code=403, detail="Not assigned to this manifest")

    fleet = (
        await db.execute(
            select(CargoFleet).where(CargoFleet.id == manifest.fleet_id).with_for_update()
        )
    ).scalar_one()

    arr_icao = arrival_icao.upper()
    abs_fpm = abs(landing_fpm) if landing_fpm is not None else None
    carry_set = set(carry_over_pallet_ids or [])
    now = datetime.utcnow()

    items = list(
        (
            await db.execute(
                select(CargoManifestItem).where(CargoManifestItem.manifest_id == manifest.id)
            )
        )
        .scalars()
        .all()
    )

    for item in items:
        pallet = (
            await db.execute(
                select(CargoPallet)
                .where(CargoPallet.pallet_id == item.pallet_id)
                .with_for_update()
            )
        ).scalar_one_or_none()
        if pallet is None:
            continue

        # Per-pallet landing check (only affects pallets with a configured limit)
        max_fpm = pallet.product.max_landing_fpm
        if max_fpm is not None and abs_fpm is not None:
            item.landing_check = "PASS" if abs_fpm <= max_fpm else "FAIL"
        elif max_fpm is None:
            item.landing_check = "NOT_SET"

        from_loc = _event_slot_loc(fleet.registration, pallet.current_slot_code or item.slot_code)

        if pallet.destination_icao == arr_icao:
            item.unloaded_action = "DELIVERED"
            pallet.status = "DELIVERED"
            pallet.current_icao = arr_icao
            pallet.current_fleet_id = None
            pallet.current_slot_code = None
            pallet.current_manifest_id = None
            pallet.delivered_at = now
            db.add(
                CargoPalletEvent(
                    pallet_id=pallet.pallet_id,
                    event_type="DELIVERED",
                    actor_pilot_id=pilot_id,
                    manifest_id=manifest.id,
                    from_location=from_loc,
                    to_location=arr_icao,
                )
            )
        elif pallet.pallet_id in carry_set:
            item.unloaded_action = "CARRIED_OVER"
            pallet.current_manifest_id = None
        else:
            item.unloaded_action = "DROPPED_OPEN"
            pallet.status = "OPEN"
            pallet.current_icao = arr_icao
            pallet.current_fleet_id = None
            pallet.current_slot_code = None
            pallet.current_manifest_id = None
            pallet.reserved_by_pilot_id = None
            pallet.reserved_expires_at = None
            db.add(
                CargoPalletEvent(
                    pallet_id=pallet.pallet_id,
                    event_type="UNLOADED_OPEN",
                    actor_pilot_id=pilot_id,
                    manifest_id=manifest.id,
                    from_location=from_loc,
                    to_location=arr_icao,
                    note="Dropped off short of destination",
                )
            )

    manifest.destination_icao = arr_icao
    manifest.landing_fpm = abs_fpm
    if departure_pirep_id is not None:
        manifest.departure_pirep_id = departure_pirep_id
    if arrival_pirep_id is not None and manifest.mode == "LIVE":
        manifest.arrival_pirep_id = arrival_pirep_id
    manifest.status = "COMPLETED"
    manifest.arrived_at = now
    manifest.open_for_handoff = False

    fleet.current_icao = arr_icao

    # Check for a queued PLANNED Leg N+1 in the same chain
    next_leg: CargoManifest | None = None
    if manifest.chain_id:
        next_leg = (
            await db.execute(
                select(CargoManifest)
                .where(
                    CargoManifest.chain_id == manifest.chain_id,
                    CargoManifest.leg_number == manifest.leg_number + 1,
                    CargoManifest.status == "PLANNED",
                )
                .with_for_update()
            )
        ).scalar_one_or_none()

    if next_leg is not None:
        next_leg.origin_icao = arr_icao
        next_leg.status = "LOADING"
        # Re-attach any CARRIED_OVER pallets sitting IN_PLANE on this aircraft
        carried_pallets = list(
            (
                await db.execute(
                    select(CargoPallet).where(
                        CargoPallet.current_fleet_id == fleet.id,
                        CargoPallet.status == "IN_PLANE",
                    )
                )
            )
            .scalars()
            .all()
        )
        for cp in carried_pallets:
            cp.current_manifest_id = next_leg.id
            if cp.current_slot_code:
                db.add(
                    CargoManifestItem(
                        manifest_id=next_leg.id,
                        pallet_id=cp.pallet_id,
                        slot_code=cp.current_slot_code,
                        slots_required=cp.slots_required,
                        unloaded_action="ONBOARD",
                        landing_check="PENDING" if cp.product.max_landing_fpm else "NOT_SET",
                    )
                )
        next_leg.total_pallets = len(carried_pallets)
        next_leg.total_weight_kg = sum(cp.weight_kg for cp in carried_pallets)
        next_leg.has_notoc = any(
            cp.is_dangerous_goods or bool(cp.product.notoc_code) for cp in carried_pallets
        )

        if next_leg.open_for_handoff:
            fleet.status = "READY"
            fleet.claimed_by_pilot_id = None
            fleet.claimed_by_copilot_id = None
            fleet.claimed_at = None
            fleet.claim_expires_at = None
        else:
            settings_map = await load_settings_map(db)
            othh_hours = int(settings_map.get("claim_timeout_othh_hours", 6))
            outstation_hours = int(settings_map.get("claim_timeout_outstation_hours", 12))
            timeout_hours = othh_hours if arr_icao == "OTHH" else outstation_hours
            fleet.status = "CLAIMED"
            fleet.claimed_by_pilot_id = next_leg.departure_pilot_id
            fleet.claimed_by_copilot_id = (
                next_leg.arrival_pilot_id
                if (next_leg.mode == "LIVE" and next_leg.arrival_pilot_id != next_leg.departure_pilot_id)
                else None
            )
            fleet.claimed_at = now
            fleet.claim_expires_at = now + timedelta(hours=timeout_hours)
    else:
        fleet.status = "READY"
        fleet.claimed_by_pilot_id = None
        fleet.claimed_by_copilot_id = None
        fleet.claimed_at = None
        fleet.claim_expires_at = None

    await db.commit()
    await db.refresh(manifest)
    return manifest


# ---------------------------------------------------------------------------
# Multi-Leg Roaming Chains (Max 3 legs, NO OTHH return required)
# ---------------------------------------------------------------------------
MAX_CHAIN_LEGS = 3


async def get_manifest_chain(
    db: AsyncSession,
    manifest_id: int,
    *,
    main_db: AsyncSession | None = None,
) -> list[dict[str, Any]]:
    manifest = (
        await db.execute(select(CargoManifest).where(CargoManifest.id == manifest_id))
    ).scalar_one_or_none()
    if manifest is None:
        raise HTTPException(status_code=404, detail="Manifest not found")

    if manifest.chain_id:
        legs = list(
            (
                await db.execute(
                    select(CargoManifest)
                    .where(
                        CargoManifest.chain_id == manifest.chain_id,
                        CargoManifest.status != "CANCELLED",
                    )
                    .order_by(CargoManifest.leg_number.asc(), CargoManifest.id.asc())
                )
            )
            .scalars()
            .all()
        )
    else:
        legs = [manifest]

    pirep_statuses: dict[int, dict[str, str | None]] = {}
    if main_db is not None and legs:
        from app.services.cargo_pirep_service import sync_manifest_pirep_statuses

        pirep_statuses = await sync_manifest_pirep_statuses(db, main_db, legs)

    out: list[dict[str, Any]] = []
    for leg in legs:
        row = CargoManifestOut.model_validate(leg).model_dump()
        st = pirep_statuses.get(int(leg.id), {})
        row["departure_pirep_status"] = st.get("departure_pirep_status")
        row["arrival_pirep_status"] = st.get("arrival_pirep_status")
        out.append(row)
    return out


async def plan_future_legs(
    db: AsyncSession,
    manifest_id: int,
    pilot_id: int,
    legs_input: list[dict[str, Any]],
    *,
    main_db: AsyncSession | None = None,
) -> list[dict[str, Any]]:
    """Queue up to 2 future PLANNED legs ahead (max 3 legs total per chain, global roaming)."""
    if not legs_input:
        raise HTTPException(status_code=400, detail="Provide at least 1 leg to plan")

    anchor = (
        await db.execute(
            select(CargoManifest).where(CargoManifest.id == manifest_id).with_for_update()
        )
    ).scalar_one_or_none()
    if anchor is None:
        raise HTTPException(status_code=404, detail="Manifest not found")
    if anchor.status not in ("LOADING", "IN_FLIGHT", "AWAITING_PIREP"):
        raise HTTPException(
            status_code=409,
            detail=f"Cannot plan legs from manifest status '{anchor.status}'",
        )
    if anchor.departure_pilot_id != pilot_id:
        raise HTTPException(status_code=403, detail="Only the captain can plan future legs")
    if anchor.origin_icao == anchor.destination_icao:
        raise HTTPException(
            status_code=400,
            detail="Select a destination for the current leg before planning future legs",
        )

    fleet = (
        await db.execute(select(CargoFleet).where(CargoFleet.id == anchor.fleet_id))
    ).scalar_one()
    max_range_nm = fleet.profile.max_range_nm if fleet.profile else 4970

    if anchor.leg_number + len(legs_input) > MAX_CHAIN_LEGS:
        raise HTTPException(
            status_code=400,
            detail=f"Maximum {MAX_CHAIN_LEGS} legs allowed per chain",
        )

    active_airports = {
        ap.icao.upper(): ap
        for ap in (
            await db.execute(select(CargoAirport).where(CargoAirport.is_active.is_(True)))
        )
        .scalars()
        .all()
    }
    coords = load_airport_coords()

    # Validate consecutive hops
    prev_dest = anchor.destination_icao.upper()
    validated_hops: list[tuple[str, str, str | None, bool]] = []
    for spec in legs_input:
        dest = str(spec.get("destination_icao") or "").strip().upper()
        _validate_route_selection(
            origin_icao=prev_dest,
            destination_icao=dest,
            max_range_nm=max_range_nm,
            active_airports=active_airports,
            coords=coords,
        )
        validated_hops.append(
            (
                prev_dest,
                dest,
                spec.get("callsign"),
                bool(spec.get("open_for_handoff", False)),
            )
        )
        prev_dest = dest

    if not anchor.chain_id:
        anchor.chain_id = str(uuid.uuid4())
        anchor.leg_number = anchor.leg_number or 1

    # Lookup captain IF UUID if LIVE eager schedule creation is needed
    captain_if_uid: str | None = None
    captain_name = f"Pilot #{pilot_id}"
    if anchor.mode == "LIVE" and fleet.live_aircraft_id and main_db is not None:
        from app.models.live_models import Pilot

        cap = (
            await main_db.execute(select(Pilot).where(Pilot.id == pilot_id))
        ).scalar_one_or_none()
        if cap:
            captain_name = str(cap.name or cap.callsign or captain_name).strip()
            captain_if_uid = str(cap.ifuserid).strip() if cap.ifuserid else None

    created_if_ids: list[str] = []
    created_manifests: list[CargoManifest] = []
    next_leg_num = anchor.leg_number + 1

    try:
        prev_schedule_id: str | None = (
            anchor.schedule_id
            if anchor.schedule_id and not anchor.schedule_id.startswith("v-sch-")
            else None
        )
        for orig, dest, custom_callsign, open_handoff in validated_hops:
            sched_id = f"v-sch-{uuid.uuid4().hex[:12]}"
            cs = normalize_cargo_callsign(custom_callsign, anchor.id * 10 + next_leg_num)
            if (
                anchor.mode == "LIVE"
                and fleet.live_aircraft_id
                and main_db is not None
                and captain_if_uid
            ):
                briefing = (
                    f"QRV CARGO DISPATCH (PLANNED LEG {next_leg_num})\n"
                    f"ROUTE: {orig} -> {dest} | {cs} | {fleet.registration}\n"
                    f"CARGO: TBD (LOAD ON ARRIVAL AT {orig})\n"
                    f"CREW: {'OPEN FOR HANDOFF' if open_handoff else captain_name}"
                )
                async with await _get_live_if_client(main_db) as client:
                    created = await client.create_schedule(
                        fleet.live_aircraft_id,
                        IFScheduleRequest(
                            callsign=cs,
                            flight_type=PersistentFlightType.CARGO,
                            origin_icao=orig,
                            destination_icao=dest,
                            is_timeless=True,
                            briefing=briefing,
                        ),
                    )
                    if created.id:
                        sched_id = str(created.id)
                        created_if_ids.append(sched_id)
                        try:
                            if prev_schedule_id:
                                await client.reorder_schedules(
                                    fleet.live_aircraft_id,
                                    sched_id,
                                    after_id=prev_schedule_id,
                                )
                            else:
                                existing = await client.list_aircraft_schedules(fleet.live_aircraft_id)
                                after_id = _find_after_id_below_assigned_block(existing, sched_id)
                                await client.reorder_schedules(
                                    fleet.live_aircraft_id, sched_id, after_id=after_id
                                )
                        except Exception as exc:
                            logger.warning("Planned leg reorder skipped for %s: %s", sched_id, exc)
                        if not open_handoff:
                            await client.assign_crew(sched_id, captain_if_uid, role=0)
                        prev_schedule_id = sched_id

            planned = CargoManifest(
                chain_id=anchor.chain_id,
                leg_number=next_leg_num,
                schedule_id=sched_id,
                fleet_id=fleet.id,
                mode=anchor.mode,
                departure_pilot_id=pilot_id,
                arrival_pilot_id=pilot_id,
                origin_icao=orig,
                destination_icao=dest,
                status="PLANNED",
                open_for_handoff=open_handoff,
            )
            db.add(planned)
            created_manifests.append(planned)
            next_leg_num += 1

        await db.commit()
    except Exception:
        await db.rollback()
        if main_db is not None:
            for sid in reversed(created_if_ids):
                await _cleanup_live_if_schedule(main_db, sid)
        raise

    return await get_manifest_chain(db, anchor.id, main_db=main_db)


async def set_leg_handoff(
    db: AsyncSession,
    manifest_id: int,
    pilot_id: int,
    open_for_handoff: bool,
    *,
    main_db: AsyncSession | None = None,
) -> CargoManifest:
    leg = (
        await db.execute(
            select(CargoManifest).where(CargoManifest.id == manifest_id).with_for_update()
        )
    ).scalar_one_or_none()
    if leg is None:
        raise HTTPException(status_code=404, detail="Manifest not found")
    if leg.status not in ("PLANNED", "LOADING"):
        raise HTTPException(
            status_code=409,
            detail=f"Cannot change handoff state from status '{leg.status}'",
        )
    if leg.departure_pilot_id != pilot_id:
        raise HTTPException(status_code=403, detail="Only the assigned pilot can toggle handoff")

    leg.open_for_handoff = bool(open_for_handoff)
    if leg.status == "LOADING" and open_for_handoff:
        fleet = (
            await db.execute(select(CargoFleet).where(CargoFleet.id == leg.fleet_id).with_for_update())
        ).scalar_one()
        fleet.status = "READY"
        fleet.claimed_by_pilot_id = None
        fleet.claimed_by_copilot_id = None
        fleet.claimed_at = None
        fleet.claim_expires_at = None

    if (
        leg.mode == "LIVE"
        and open_for_handoff
        and leg.schedule_id
        and not leg.schedule_id.startswith("v-sch-")
        and main_db is not None
    ):
        from app.models.live_models import Pilot

        cap = (await main_db.execute(select(Pilot).where(Pilot.id == pilot_id))).scalar_one_or_none()
        if cap and cap.ifuserid:
            try:
                async with await _get_live_if_client(main_db) as client:
                    await client.remove_crew(leg.schedule_id, str(cap.ifuserid))
            except Exception as exc:
                logger.warning("remove_crew failed during handoff for %s: %s", leg.schedule_id, exc)

    await db.commit()
    await db.refresh(leg)
    return leg


async def claim_open_leg(
    db: AsyncSession,
    manifest_id: int,
    pilot_id: int,
    *,
    main_db: AsyncSession | None = None,
) -> CargoManifest:
    leg = (
        await db.execute(
            select(CargoManifest).where(CargoManifest.id == manifest_id).with_for_update()
        )
    ).scalar_one_or_none()
    if leg is None:
        raise HTTPException(status_code=404, detail="Manifest not found")
    if not leg.open_for_handoff or leg.status not in ("PLANNED", "LOADING"):
        raise HTTPException(status_code=409, detail="This leg is not open for handoff claim")

    if (
        leg.mode == "LIVE"
        and leg.schedule_id
        and not leg.schedule_id.startswith("v-sch-")
        and main_db is not None
    ):
        from app.models.live_models import Pilot

        cap = (await main_db.execute(select(Pilot).where(Pilot.id == pilot_id))).scalar_one_or_none()
        if not cap or not cap.ifuserid:
            raise HTTPException(status_code=400, detail="Missing Infinite Flight User ID (ifuserid)")
        async with await _get_live_if_client(main_db) as client:
            await client.assign_crew(leg.schedule_id, str(cap.ifuserid), role=0)

    leg.departure_pilot_id = pilot_id
    leg.arrival_pilot_id = pilot_id
    leg.open_for_handoff = False

    if leg.status == "LOADING":
        fleet = (
            await db.execute(select(CargoFleet).where(CargoFleet.id == leg.fleet_id).with_for_update())
        ).scalar_one()
        settings_map = await load_settings_map(db)
        timeout_hours = (
            int(settings_map.get("claim_timeout_othh_hours", 6))
            if fleet.current_icao == "OTHH"
            else int(settings_map.get("claim_timeout_outstation_hours", 12))
        )
        now = datetime.utcnow()
        fleet.status = "CLAIMED"
        fleet.claimed_by_pilot_id = pilot_id
        fleet.claimed_by_copilot_id = None
        fleet.claimed_at = now
        fleet.claim_expires_at = now + timedelta(hours=timeout_hours)

    await db.commit()
    await db.refresh(leg)
    return leg


async def cancel_planned_leg(
    db: AsyncSession,
    manifest_id: int,
    pilot_id: int,
    *,
    main_db: AsyncSession | None = None,
) -> CargoManifest:
    leg = (
        await db.execute(
            select(CargoManifest).where(CargoManifest.id == manifest_id).with_for_update()
        )
    ).scalar_one_or_none()
    if leg is None:
        raise HTTPException(status_code=404, detail="Manifest not found")
    if leg.status != "PLANNED":
        raise HTTPException(status_code=409, detail="Only PLANNED future legs can be cancelled here")
    if leg.departure_pilot_id != pilot_id:
        raise HTTPException(status_code=403, detail="Only the assigned pilot can cancel this leg")

    sched_to_delete = (
        leg.schedule_id
        if leg.mode == "LIVE" and leg.schedule_id and not leg.schedule_id.startswith("v-sch-")
        else None
    )
    leg.status = "CANCELLED"
    leg.open_for_handoff = False
    await db.commit()
    await db.refresh(leg)

    if sched_to_delete and main_db is not None:
        await _cleanup_live_if_schedule(main_db, sched_to_delete)
    return leg


async def list_open_legs(db: AsyncSession) -> list[dict[str, Any]]:
    rows = (
        await db.execute(
            select(CargoManifest, CargoFleet)
            .join(CargoFleet, CargoFleet.id == CargoManifest.fleet_id)
            .where(
                CargoManifest.open_for_handoff.is_(True),
                CargoManifest.status.in_(("PLANNED", "LOADING")),
            )
            .order_by(CargoManifest.leg_number.asc(), CargoManifest.id.asc())
        )
    ).all()
    return [
        {
            "manifest_id": m.id,
            "chain_id": m.chain_id,
            "leg_number": m.leg_number,
            "fleet_id": f.id,
            "registration": f.registration,
            "type_icao": f.profile.type_icao if f.profile else "B77F",
            "mode": m.mode,
            "origin_icao": m.origin_icao,
            "destination_icao": m.destination_icao,
            "status": m.status,
            "schedule_id": m.schedule_id,
        }
        for m, f in rows
    ]


async def run_cleanup(db: AsyncSession) -> dict[str, int]:
    """Expire overdue reservations, pallets, claims, and purge old finished pallets."""
    settings_map = await load_settings_map(db)
    retention_months = int(settings_map.get("retention_months", 3))
    now = datetime.utcnow()

    # 1. Release expired reservations
    res_pallets = list(
        (
            await db.execute(
                select(CargoPallet).where(
                    CargoPallet.status == "RESERVED",
                    CargoPallet.reserved_expires_at.is_not(None),
                    CargoPallet.reserved_expires_at < now,
                )
            )
        )
        .scalars()
        .all()
    )
    for p in res_pallets:
        p.status = "OPEN"
        p.reserved_by_pilot_id = None
        p.reserved_expires_at = None
        db.add(
            CargoPalletEvent(
                pallet_id=p.pallet_id,
                event_type="RESERVATION_RELEASED",
                from_location=p.current_icao,
                to_location=p.current_icao,
                note="Reservation TTL expired",
            )
        )

    # 2. Mark expired warehouse pallets
    exp_pallets = list(
        (
            await db.execute(
                select(CargoPallet).where(
                    CargoPallet.status.in_(("OPEN", "RESERVED")),
                    CargoPallet.expires_at.is_not(None),
                    CargoPallet.expires_at < now,
                )
            )
        )
        .scalars()
        .all()
    )
    for p in exp_pallets:
        p.status = "EXPIRED"
        p.reserved_by_pilot_id = None
        p.reserved_expires_at = None
        db.add(
            CargoPalletEvent(
                pallet_id=p.pallet_id,
                event_type="EXPIRED",
                from_location=p.current_icao,
                to_location=p.current_icao,
                note="Tier expiry reached",
            )
        )

    # 3. Auto-release expired aircraft claims (preserving CARRIED_OVER through-cargo)
    exp_fleet = list(
        (
            await db.execute(
                select(CargoFleet).where(
                    CargoFleet.status == "CLAIMED",
                    CargoFleet.claim_expires_at.is_not(None),
                    CargoFleet.claim_expires_at < now,
                )
            )
        )
        .scalars()
        .all()
    )
    for fl in exp_fleet:
        await _release_loading_manifest_safely(db, fl, None, "Claim timer expired")
        fl.status = "READY"
        fl.claimed_by_pilot_id = None
        fl.claimed_by_copilot_id = None
        fl.claimed_at = None
        fl.claim_expires_at = None

    # 4. Delete DELIVERED / EXPIRED pallets older than retention_months from COALESCE(delivered_at, updated_at)
    cutoff = now - timedelta(days=retention_months * 30)
    del_res = await db.execute(
        delete(CargoPallet).where(
            CargoPallet.status.in_(("DELIVERED", "EXPIRED")),
            func.coalesce(CargoPallet.delivered_at, CargoPallet.updated_at) < cutoff,
        )
    )

    await db.commit()
    return {
        "reservations_released": len(res_pallets),
        "pallets_expired": len(exp_pallets),
        "claims_auto_released": len(exp_fleet),
        "old_pallets_deleted": del_res.rowcount or 0,
    }


async def get_admin_overview(db: AsyncSession) -> dict[str, Any]:
    settings_map = await load_settings_map(db)
    status_counts = dict(
        (
            await db.execute(
                select(CargoPallet.status, func.count(CargoPallet.pallet_id)).group_by(
                    CargoPallet.status
                )
            )
        ).all()
    )
    fleet_counts = dict(
        (
            await db.execute(
                select(CargoFleet.status, func.count(CargoFleet.id)).group_by(CargoFleet.status)
            )
        ).all()
    )
    active_airports = (
        await db.execute(
            select(func.count(CargoAirport.icao)).where(CargoAirport.is_active.is_(True))
        )
    ).scalar_one()
    active_tiers = (
        await db.execute(
            select(func.count(CargoProductTier.id)).where(CargoProductTier.is_active.is_(True))
        )
    ).scalar_one()
    active_templates = (
        await db.execute(
            select(func.count(CargoPalletTemplate.id)).where(
                CargoPalletTemplate.is_active.is_(True)
            )
        )
    ).scalar_one()

    open_c = status_counts.get("OPEN", 0)
    res_c = status_counts.get("RESERVED", 0)
    inp_c = status_counts.get("IN_PLANE", 0)

    return {
        "generation_enabled": settings_map.get("generation_enabled", "1") == "1",
        "active_pallets": open_c + res_c + inp_c,
        "global_active_pallet_cap": int(settings_map.get("global_active_pallet_cap", 1000)),
        "open_pallets": open_c,
        "reserved_pallets": res_c,
        "in_plane_pallets": inp_c,
        "delivered_pallets": status_counts.get("DELIVERED", 0),
        "expired_pallets": status_counts.get("EXPIRED", 0),
        "ready_fleet": fleet_counts.get("READY", 0),
        "claimed_fleet": fleet_counts.get("CLAIMED", 0),
        "in_flight_fleet": fleet_counts.get("IN_FLIGHT", 0),
        "active_airports": active_airports,
        "active_tiers": active_tiers,
        "active_templates": active_templates,
    }


def _norm_reg(value: str | None) -> str:
    return (value or "").replace("-", "").strip().upper()


async def enrich_fleet_with_oryxgate(fleet_rows: list[CargoFleet]) -> list[dict[str, Any]]:
    """Attach live OryxGate status to LIVE cargo frames (graceful no-op if unavailable)."""
    from app.core.config import settings
    from app.schemas.cargo import CargoFleetOut
    from app.services.oryxgate import OryxGateClient

    has_live = any(fl.mode == "LIVE" for fl in fleet_rows)
    live_by_id: dict[str, Any] = {}
    live_by_reg: dict[str, Any] = {}

    if has_live and settings.oryxgate_api_token:
        try:
            async with OryxGateClient() as client:
                snapshot = await client.get_live_fleet()
            for ac in snapshot.aircraft:
                if ac.aircraft_id:
                    live_by_id[ac.aircraft_id.lower()] = ac
                norm = _norm_reg(ac.registration)
                if norm:
                    live_by_reg[norm] = ac
        except Exception:
            # Never break the Cargo Fleet board if OryxGate is temporarily unreachable
            pass

    output: list[dict[str, Any]] = []
    for fl in fleet_rows:
        payload = CargoFleetOut.model_validate(fl).model_dump()
        if fl.mode == "LIVE":
            match = None
            if fl.live_aircraft_id:
                match = live_by_id.get(fl.live_aircraft_id.lower())
            if match is None:
                match = live_by_reg.get(_norm_reg(fl.registration))
            if match is not None:
                is_flying = bool(match.is_actively_flying or match.state == "IN_FLIGHT")
                payload["live_status"] = {
                    "state": match.state,
                    "is_on_ground": match.is_on_ground,
                    "is_stopped": match.is_stopped,
                    "is_actively_flying": match.is_actively_flying,
                    "pilot_username": match.pilot.username if match.pilot else None,
                    "callsign": match.multiplayer.callsign if match.multiplayer else None,
                    "session_name": match.multiplayer.session_name if match.multiplayer else None,
                    "schedule_id": match.active_schedule.id if match.active_schedule else None,
                    "schedule_origin": match.active_schedule.origin_icao if match.active_schedule else None,
                    "schedule_destination": (
                        match.active_schedule.destination_icao if match.active_schedule else None
                    ),
                }
                if is_flying:
                    payload["status"] = "IN_FLIGHT"
                if match.active_schedule and match.active_schedule.origin_icao and is_flying:
                    payload["current_icao"] = match.active_schedule.origin_icao.upper()
        output.append(payload)
    return output
