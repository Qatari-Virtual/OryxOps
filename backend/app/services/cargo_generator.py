"""Cargo v2 pallet batch generator.

Reuses backend/app/assets/airports.csv for coordinates and enforces:
- Distance guardrails (min_route_distance_nm .. max_route_distance_nm)
- Tier gravity (SPOKE <-> SPOKE blocked)
- OTHH hub destination weighting (hub_destination_weight)
- Template overrides (template column if set, else product tier default)
- Per-airport pallet_capacity & global_active_pallet_cap
- Atomic next_seq increment (SELECT ... FOR UPDATE)
"""

from __future__ import annotations

import csv
import math
import random
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.cargo_models import (
    CargoAirport,
    CargoPallet,
    CargoPalletEvent,
    CargoPalletTemplate,
    CargoProductTier,
    CargoSetting,
)

_AIRPORTS_CSV = Path(__file__).resolve().parents[1] / "assets" / "airports.csv"
_AIRPORT_COORDS_CACHE: dict[str, tuple[float, float]] | None = None

ACTIVE_PALLET_STATUSES = ("OPEN", "RESERVED", "IN_PLANE")
WAREHOUSE_PALLET_STATUSES = ("OPEN", "RESERVED")


def load_airport_coords() -> dict[str, tuple[float, float]]:
    """Load airport lat/lon from the existing airports.csv asset (cached in memory)."""
    global _AIRPORT_COORDS_CACHE
    if _AIRPORT_COORDS_CACHE is not None:
        return _AIRPORT_COORDS_CACHE

    coords: dict[str, tuple[float, float]] = {}
    if _AIRPORTS_CSV.exists():
        with _AIRPORTS_CSV.open("r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            for row in reader:
                icao = (row.get("ident") or row.get("icao") or "").strip().upper()
                if not icao:
                    continue
                try:
                    lat = float(row.get("latitude_deg") or row.get("latitude") or "")
                    lon = float(row.get("longitude_deg") or row.get("longitude") or "")
                except ValueError:
                    continue
                coords[icao] = (lat, lon)
    _AIRPORT_COORDS_CACHE = coords
    return coords


def haversine_nm(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Great-circle distance between two lat/lon points in nautical miles."""
    r_nm = 3440.065
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r_nm * math.asin(min(1.0, math.sqrt(a)))


def is_tier_pair_allowed(origin_tier: str, dest_tier: str) -> bool:
    """Tier gravity rule: SPOKE <-> SPOKE is blocked; everything else is allowed."""
    return not (origin_tier == "SPOKE" and dest_tier == "SPOKE")


def choose_destination(
    origin: CargoAirport,
    candidates: list[CargoAirport],
    coords: dict[str, tuple[float, float]],
    *,
    min_nm: float,
    max_nm: float,
    hub_weight: float,
    hub_icao: str = "OTHH",
    rng: random.Random | None = None,
) -> CargoAirport | None:
    """Filter valid destinations by distance & tier gravity, then apply OTHH hub bias."""
    r = rng or random.Random()
    if origin.icao not in coords:
        return None
    olat, olon = coords[origin.icao]

    valid: list[CargoAirport] = []
    hub_candidate: CargoAirport | None = None
    for ap in candidates:
        if ap.icao == origin.icao or ap.icao not in coords:
            continue
        if not is_tier_pair_allowed(origin.tier, ap.tier):
            continue
        dlat, dlon = coords[ap.icao]
        dist = haversine_nm(olat, olon, dlat, dlon)
        if min_nm <= dist <= max_nm:
            valid.append(ap)
            if ap.icao == hub_icao:
                hub_candidate = ap

    if not valid:
        return None

    if hub_candidate is not None and len(valid) > 1 and r.random() < hub_weight:
        return hub_candidate
    return r.choice(valid)


def resolve_template_values(
    tier: CargoProductTier, template: CargoPalletTemplate | None
) -> dict[str, Any]:
    """Return effective weight/slots/export/image settings (template overrides tier)."""
    min_w = template.min_weight_kg if (template and template.min_weight_kg is not None) else tier.min_weight_kg
    max_w = template.max_weight_kg if (template and template.max_weight_kg is not None) else tier.max_weight_kg
    if max_w < min_w:
        max_w = min_w
    slots = template.slots_required if (template and template.slots_required is not None) else tier.slots_required
    export_icaos = (
        template.export_icaos if (template and template.export_icaos is not None) else tier.export_icaos
    )
    image_id = template.image_id if template else tier.asset_key
    return {
        "min_weight_kg": min_w,
        "max_weight_kg": max_w,
        "slots_required": slots,
        "export_icaos": [c.upper() for c in export_icaos] if export_icaos else None,
        "image_id": image_id,
    }


async def load_settings_map(db: AsyncSession) -> dict[str, str]:
    res = await db.execute(select(CargoSetting))
    return {row.setting_key: row.setting_value for row in res.scalars().all()}


def _get_int(settings_map: dict[str, str], key: str, default: int) -> int:
    try:
        return int(settings_map.get(key, default))
    except (TypeError, ValueError):
        return default


def _get_float(settings_map: dict[str, str], key: str, default: float) -> float:
    try:
        return float(settings_map.get(key, default))
    except (TypeError, ValueError):
        return default


async def run_generator(
    db: AsyncSession,
    *,
    origin_icao: str | None = None,
    batches_override: int | None = None,
    ignore_paused: bool = False,
) -> dict[str, Any]:
    """Generate 1..N batches of individual cargo pallets honoring all guardrails."""
    settings_map = await load_settings_map(db)

    enabled = settings_map.get("generation_enabled", "1") == "1"
    if not enabled and not ignore_paused:
        return {
            "batches_created": 0,
            "pallets_created": 0,
            "skipped_reason": "generation_enabled is paused (0)",
            "pallet_ids": [],
        }

    global_cap = _get_int(settings_map, "global_active_pallet_cap", 1000)
    batch_min = _get_int(settings_map, "batch_size_min", 5)
    batch_max = max(batch_min, _get_int(settings_map, "batch_size_max", 10))
    max_batches = batches_override or _get_int(settings_map, "max_batches_per_run", 3)
    min_nm = _get_float(settings_map, "min_route_distance_nm", 500.0)
    max_nm = _get_float(settings_map, "max_route_distance_nm", 4800.0)
    hub_weight = _get_float(settings_map, "hub_destination_weight", 0.45)
    q_prime_chance = _get_float(settings_map, "q_prime_spawn_chance", 0.10)
    dg_chance = _get_float(settings_map, "dg_spawn_chance", 0.05)

    active_count = (
        await db.execute(
            select(func.count(CargoPallet.pallet_id)).where(
                CargoPallet.status.in_(ACTIVE_PALLET_STATUSES)
            )
        )
    ).scalar_one()
    if active_count >= global_cap:
        return {
            "batches_created": 0,
            "pallets_created": 0,
            "skipped_reason": f"global_active_pallet_cap reached ({active_count}/{global_cap})",
            "pallet_ids": [],
        }

    airports = list(
        (await db.execute(select(CargoAirport).where(CargoAirport.is_active.is_(True))))
        .scalars()
        .all()
    )
    if len(airports) < 2:
        return {
            "batches_created": 0,
            "pallets_created": 0,
            "skipped_reason": "fewer than 2 active airports configured",
            "pallet_ids": [],
        }
    airport_by_icao = {a.icao: a for a in airports}

    # Count current warehouse pallets per airport
    wh_rows = await db.execute(
        select(CargoPallet.current_icao, func.count(CargoPallet.pallet_id))
        .where(
            CargoPallet.status.in_(WAREHOUSE_PALLET_STATUSES),
            CargoPallet.current_icao.is_not(None),
        )
        .group_by(CargoPallet.current_icao)
    )
    wh_counts: dict[str, int] = {icao: cnt for icao, cnt in wh_rows.all() if icao}

    tiers = list(
        (
            await db.execute(
                select(CargoProductTier).where(
                    CargoProductTier.is_active.is_(True), CargoProductTier.spawn_weight > 0
                )
            )
        )
        .scalars()
        .all()
    )
    if not tiers:
        return {
            "batches_created": 0,
            "pallets_created": 0,
            "skipped_reason": "no active product tiers with spawn_weight > 0",
            "pallet_ids": [],
        }

    templates_all = list(
        (
            await db.execute(
                select(CargoPalletTemplate).where(CargoPalletTemplate.is_active.is_(True))
            )
        )
        .scalars()
        .all()
    )
    templates_by_tier: dict[int, list[CargoPalletTemplate]] = {}
    for tpl in templates_all:
        templates_by_tier.setdefault(tpl.product_id, []).append(tpl)

    coords = load_airport_coords()
    rng = random.Random()
    tier_weights = [t.spawn_weight for t in tiers]

    created_ids: list[str] = []
    batches_created = 0
    now = datetime.utcnow()

    for _ in range(max_batches):
        if active_count >= global_cap:
            break

        # Pick tier & optional template
        tier = rng.choices(tiers, weights=tier_weights, k=1)[0]
        tier_templates = templates_by_tier.get(tier.id, [])
        template = rng.choice(tier_templates) if tier_templates else None
        resolved = resolve_template_values(tier, template)

        # Pick origin airport
        if origin_icao:
            origin = airport_by_icao.get(origin_icao.upper())
            if origin is None:
                return {
                    "batches_created": batches_created,
                    "pallets_created": len(created_ids),
                    "skipped_reason": f"origin airport {origin_icao.upper()} is not active",
                    "pallet_ids": created_ids,
                }
        else:
            eligible_origins = [
                a for a in airports if wh_counts.get(a.icao, 0) < a.pallet_capacity
            ]
            if resolved["export_icaos"]:
                preferred = [a for a in eligible_origins if a.icao in resolved["export_icaos"]]
                if preferred:
                    eligible_origins = preferred
            if not eligible_origins:
                break
            origin = rng.choice(eligible_origins)

        room_at_origin = origin.pallet_capacity - wh_counts.get(origin.icao, 0)
        room_global = global_cap - active_count
        max_for_batch = min(batch_max, room_at_origin, room_global)
        if max_for_batch <= 0:
            if origin_icao:
                break
            continue

        dest = choose_destination(
            origin,
            airports,
            coords,
            min_nm=min_nm,
            max_nm=max_nm,
            hub_weight=hub_weight,
            rng=rng,
        )
        if dest is None:
            continue

        batch_size = rng.randint(min(batch_min, max_for_batch), max_for_batch)

        # Lock tier row for atomic next_seq allocation
        locked_tier = (
            await db.execute(
                select(CargoProductTier)
                .where(CargoProductTier.id == tier.id)
                .with_for_update()
            )
        ).scalar_one()
        start_seq = locked_tier.next_seq
        locked_tier.next_seq = start_seq + batch_size

        expires_at = (
            now + timedelta(days=tier.expiry_days) if tier.expiry_days is not None else None
        )

        new_events: list[CargoPalletEvent] = []
        for offset in range(batch_size):
            pallet_id = f"{tier.id_prefix}{start_seq + offset}"
            weight_kg = rng.randint(resolved["min_weight_kg"], resolved["max_weight_kg"])
            is_q_prime = rng.random() < q_prime_chance
            is_dg = rng.random() < dg_chance

            db.add(
                CargoPallet(
                    pallet_id=pallet_id,
                    product_id=tier.id,
                    template_id=template.id if template else None,
                    image_id=resolved["image_id"],
                    origin_icao=origin.icao,
                    current_icao=origin.icao,
                    current_fleet_id=None,
                    current_slot_code=None,
                    destination_icao=dest.icao,
                    weight_kg=weight_kg,
                    slots_required=resolved["slots_required"],
                    is_q_prime=is_q_prime,
                    is_dangerous_goods=is_dg,
                    status="OPEN",
                    expires_at=expires_at,
                )
            )
            new_events.append(
                CargoPalletEvent(
                    pallet_id=pallet_id,
                    event_type="GENERATED",
                    actor_pilot_id=None,
                    from_location=None,
                    to_location=origin.icao,
                    note=f"Batch spawn {origin.icao} -> {dest.icao}",
                )
            )
            created_ids.append(pallet_id)

        # Flush parent pallets before inserting child event rows (FK constraint order)
        await db.flush()
        db.add_all(new_events)
        await db.flush()

        batches_created += 1
        active_count += batch_size
        wh_counts[origin.icao] = wh_counts.get(origin.icao, 0) + batch_size

    await db.commit()
    return {
        "batches_created": batches_created,
        "pallets_created": len(created_ids),
        "skipped_reason": None,
        "pallet_ids": created_ids,
    }
