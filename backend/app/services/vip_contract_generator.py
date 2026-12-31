"""VIP Operations (Amiri & Executive) Contract Generator & Rank Guard.

Reuses `load_airport_coords` and `haversine_nm` from `app.services.cargo_generator`
so airport coordinates and great-circle math live in one place.

Deterministic spine always runs first:
- Valid airport pairs from `vip_fbo_airports`
- Great-circle distances & tech/fuel-stop suggestions (`fuel_stop_trigger_nm`)
- Unique flight numbers: `Q4xxxx` (AMIRI) and `QE4xxx` (EXECUTIVE)
- Deadlines (`5-8 days` Amiri, `5 days` Executive)
- Auto Empty-Leg repositioning contracts for Executive tails parked away from FBO hubs

Optional OpenRouter AI enrichment (`hybrid_ai_enabled = 1` + `OPENROUTER_API_KEY`):
- Strictly limited to `title`, `briefing_text`, and `vip_persona`
- Never alters ICAOs, aircraft profiles, flight numbers, or deadlines
- Short timeout with instant zero-fail fallback to deterministic templates
"""

from __future__ import annotations

import json
import logging
import os
import random
from datetime import datetime, timedelta
from typing import Any

import httpx
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.vip_models import (
    VipAircraftProfile,
    VipContract,
    VipFboAirport,
    VipFleet,
    VipSetting,
)
from app.services.cargo_generator import haversine_nm, load_airport_coords

logger = logging.getLogger(__name__)

# Ordered lowest -> highest; matches Qatar Airways Virtual ranks table names.
RANK_ORDER: list[str] = [
    "Bronze",
    "Silver",
    "Gold",
    "Platinum",
    "Ruby",
    "Sapphire",
    "Emerald",
    "OWD",
    "Oryx",
]
_RANK_INDEX: dict[str, int] = {name.lower(): idx for idx, name in enumerate(RANK_ORDER)}

DEFAULT_VIP_SETTINGS: dict[str, str] = {
    "vip_enabled": "1",
    "hybrid_ai_enabled": "1",
    "free_mode_overflow_enabled": "1",
    "auto_empty_leg_enabled": "1",
    "default_multiplier": "1.5",
    "amiri_deadline_days": "7",
    "executive_deadline_days": "5",
    "claim_timeout_hours": "12",
    "smoothness_target_fpm": "180",
    "max_allowed_fpm": "400",
    "open_contracts_per_division": "8",
    "retention_months": "3",
}

_AMIRI_PERSONAS = [
    "Office of the Amiri Diwan",
    "Ministry of Foreign Affairs Delegation",
    "State Summit Diplomatic Mission",
    "Royal Protocol Advance Team",
    "Economic Cooperation Envoy",
]

_EXEC_PERSONAS = [
    "Corporate Board Charter",
    "Private Family Office",
    "Formula 1 Paddock Charter",
    "Luxury Hospitality Executive Group",
    "Global Sovereign Fund Advisory",
]

_OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions"


# ---------------------------------------------------------------------------
# Settings Helpers
# ---------------------------------------------------------------------------
async def load_vip_settings(db: AsyncSession) -> dict[str, str]:
    merged = dict(DEFAULT_VIP_SETTINGS)
    res = await db.execute(select(VipSetting))
    for row in res.scalars().all():
        merged[row.setting_key] = row.setting_value
    return merged


def setting_bool(settings_map: dict[str, str], key: str, default: bool = False) -> bool:
    raw = settings_map.get(key)
    if raw is None:
        return default
    return str(raw).strip().lower() in ("1", "true", "yes", "on")


def setting_int(settings_map: dict[str, str], key: str, default: int = 0) -> int:
    try:
        return int(float(settings_map.get(key, str(default))))
    except (TypeError, ValueError):
        return default


def setting_float(settings_map: dict[str, str], key: str, default: float = 0.0) -> float:
    try:
        return float(settings_map.get(key, str(default)))
    except (TypeError, ValueError):
        return default


# ---------------------------------------------------------------------------
# Rank Guard
# ---------------------------------------------------------------------------
def rank_meets_minimum(pilot_rank: str | None, min_rank: str | None) -> bool:
    """Return True if pilot_rank meets or exceeds min_rank in Qatar Virtual hierarchy."""
    if not min_rank:
        return True
    if not pilot_rank:
        return False
    p_key = pilot_rank.strip().lower()
    m_key = min_rank.strip().lower()
    if m_key not in _RANK_INDEX:
        return True
    if p_key not in _RANK_INDEX:
        # Handle slight label variations (e.g. "Oryx Ambassador" or "Ruby Captain")
        for known, idx in _RANK_INDEX.items():
            if known in p_key:
                return idx >= _RANK_INDEX[m_key]
        return False
    return _RANK_INDEX[p_key] >= _RANK_INDEX[m_key]


async def resolve_pilot_rank(core_db: AsyncSession, pilot_id: int) -> str:
    """Resolve a pilot's current rank name from core `pilots` + `ranks` + `pireps` tables.

    Falls back to `'Ruby'` if rank lookup fails (safe operational default only when
    core schema differs in unit test environments).
    """
    try:
        row = (
            await core_db.execute(
                text(
                    """
                    SELECT r.name
                    FROM pilots p
                    LEFT JOIN ranks r ON r.id = p.rankid
                    WHERE p.id = :pilot_id
                    LIMIT 1
                    """
                ),
                {"pilot_id": pilot_id},
            )
        ).first()
        if row and row[0]:
            return str(row[0]).strip()

        # Fallback: derive from total approved flight hours if rankid is absent
        hrs_row = (
            await core_db.execute(
                text(
                    """
                    SELECT COALESCE(SUM(flighttime), 0)
                    FROM pireps
                    WHERE pilotid = :pilot_id AND status = 1
                    """
                ),
                {"pilot_id": pilot_id},
            )
        ).first()
        hours = float(hrs_row[0] or 0) if hrs_row else 0.0
        best = (
            await core_db.execute(
                text(
                    """
                    SELECT name
                    FROM ranks
                    WHERE minhours <= :hours
                    ORDER BY minhours DESC
                    LIMIT 1
                    """
                ),
                {"hours": hours},
            )
        ).first()
        if best and best[0]:
            return str(best[0]).strip()
    except Exception as exc:
        logger.warning("resolve_pilot_rank fallback for pilot %s: %s", pilot_id, exc)
    return "Ruby"


# ---------------------------------------------------------------------------
# Distance & Tech/Fuel-Stop Helpers
# ---------------------------------------------------------------------------
def compute_distance_nm(
    origin_icao: str,
    dest_icao: str,
    coords: dict[str, tuple[float, float]] | None = None,
) -> int:
    c = coords if coords is not None else load_airport_coords()
    o = origin_icao.upper()
    d = dest_icao.upper()
    if o not in c or d not in c:
        return 0
    return round(haversine_nm(c[o][0], c[o][1], c[d][0], c[d][1]))


def suggest_tech_stops_for_route(
    route_legs: list[dict[str, Any]],
    tech_stops: list[VipFboAirport],
    fuel_stop_trigger_nm: int,
    coords: dict[str, tuple[float, float]] | None = None,
    max_suggestions: int = 2,
) -> list[str]:
    """Suggest approved refueling tech-stop ICAOs minimizing detour distance."""
    if not tech_stops:
        return []
    c = coords if coords is not None else load_airport_coords()
    long_legs = [leg for leg in route_legs if int(leg.get("nm", 0)) > fuel_stop_trigger_nm]
    if not long_legs:
        return []

    scored: list[tuple[int, str]] = []
    seen: set[str] = set()
    for leg in long_legs:
        orig = str(leg["origin"]).upper()
        dest = str(leg["dest"]).upper()
        direct_nm = int(leg.get("nm", 0))
        for stop in tech_stops:
            if stop.icao in (orig, dest) or stop.icao in seen:
                continue
            d1 = compute_distance_nm(orig, stop.icao, c)
            d2 = compute_distance_nm(stop.icao, dest, c)
            if d1 <= 0 or d2 <= 0:
                continue
            detour = (d1 + d2) - direct_nm
            if detour < 1800:
                scored.append((detour, stop.icao))
                seen.add(stop.icao)

    scored.sort(key=lambda item: item[0])
    return [icao for _, icao in scored[:max_suggestions]]


# ---------------------------------------------------------------------------
# Flight Number Generator (Q4xxxx / QE4xxx)
# ---------------------------------------------------------------------------
async def generate_flight_number(
    db: AsyncSession,
    division: str,
    rng: random.Random | None = None,
) -> str:
    """Generate a unique official VIP flight number (`Q4xxxx` Amiri, `QE4xxx` Executive)."""
    r = rng or random.Random()
    for _ in range(50):
        if division == "AMIRI":
            candidate = f"Q4{r.randint(1000, 9999)}"
        else:
            candidate = f"QE4{r.randint(100, 999)}"
        exists = (
            await db.execute(
                select(VipContract.id).where(VipContract.flight_number == candidate).limit(1)
            )
        ).scalar_one_or_none()
        if exists is None:
            return candidate
    raise RuntimeError(f"Could not allocate unique VIP flight number for {division}")


# ---------------------------------------------------------------------------
# Deterministic Templates
# ---------------------------------------------------------------------------
def build_deterministic_brief(
    division: str,
    mission_type: str,
    origin_icao: str,
    destination_icao: str,
    route_legs: list[dict[str, Any]],
    persona: str,
    parking_notes: str | None = None,
) -> tuple[str, str]:
    """Return `(title, briefing_text)` deterministically with zero external calls."""
    stops = [str(leg["dest"]) for leg in route_legs[:-1]]
    route_str = " -> ".join([origin_icao, *stops, destination_icao])
    total_nm = sum(int(leg.get("nm", 0)) for leg in route_legs)
    stand_hint = parking_notes or (
        "Use the VIP / diplomatic apron — never main passenger terminal gates."
        if division == "AMIRI"
        else "Use the designated FBO / private aviation apron — never main terminal gates."
    )

    if division == "AMIRI":
        if mission_type == "STATE_TOUR":
            title = f"{persona}: {stops[0] if stops else destination_icao} Multi-Stop Tour"
        elif mission_type == "CONVOY":
            title = f"Twin-Ship State Convoy to {destination_icao}"
        else:
            title = f"{persona} — {stops[0] if stops else destination_icao} Round Trip"
        briefing = (
            f"Official Qatar Amiri Flight assignment operating {route_str} "
            f"({total_nm:,} NM across {len(route_legs)} leg(s)) on behalf of {persona}. "
            f"Use callsign format 'Amiri <num> VA' (append 'Heavy' for A332/B748). "
            f"Arrival note: {stand_hint}"
        )
    else:
        if mission_type == "EMPTY_LEG":
            title = f"Empty-Leg Reposition: {origin_icao} to {destination_icao}"
            briefing = (
                f"Repositioning ferry for Qatar Executive from {origin_icao} to FBO hub "
                f"{destination_icao} ({total_nm:,} NM). No passengers aboard. "
                f"Use callsign format 'NetJets <num> QR'. Arrival note: {stand_hint}"
            )
        else:
            title = f"{persona}: {origin_icao} to {destination_icao}"
            briefing = (
                f"Point-to-point Qatar Executive charter operating {route_str} "
                f"({total_nm:,} NM) for {persona}. "
                f"Use callsign format 'NetJets <num> QR'. Arrival note: {stand_hint}"
            )
    return title[:120], briefing


# ---------------------------------------------------------------------------
# Optional OpenRouter AI Enrichment (Strict Guardrail + Zero-Fail Fallback)
# ---------------------------------------------------------------------------
async def enrich_contract_brief_ai(
    *,
    division: str,
    mission_type: str,
    route_legs: list[dict[str, Any]],
    fallback_title: str,
    fallback_brief: str,
    fallback_persona: str,
    timeout_seconds: float = 8.0,
) -> tuple[str, str, str, bool]:
    """Optionally enrich `(title, briefing_text, vip_persona)` via OpenRouter.

    Returns `(title, briefing_text, vip_persona, ai_enriched)`.
    Never modifies ICAOs, aircraft, flight numbers, or deadlines.
    """
    api_key = os.getenv("OPENROUTER_API_KEY", "").strip()
    if not api_key:
        return fallback_title, fallback_brief, fallback_persona, False

    model = os.getenv("OPENROUTER_MODEL", "openai/gpt-4o-mini").strip()
    route_text = " -> ".join(
        [str(route_legs[0]["origin"]), *[str(l["dest"]) for l in route_legs]]
    )
    prompt = (
        f"Write a concise, realistic aviation dispatch briefing for Qatar Virtual "
        f"{division} ({mission_type}) flying {route_text}. "
        f"Respond ONLY with valid JSON containing keys: title (<=100 chars), "
        f"briefing_text (2-3 crisp sentences, no emojis, mention VIP/FBO parking), "
        f"vip_persona (<=50 chars)."
    )

    try:
        async with httpx.AsyncClient(timeout=timeout_seconds) as client:
            resp = await client.post(
                _OPENROUTER_URL,
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json",
                },
                json={
                    "model": model,
                    "messages": [
                        {
                            "role": "system",
                            "content": "You are a luxury airline VIP flight dispatcher. Return JSON only.",
                        },
                        {"role": "user", "content": prompt},
                    ],
                    "response_format": {"type": "json_object"},
                    "temperature": 0.6,
                    "max_tokens": 260,
                },
            )
            resp.raise_for_status()
            data = resp.json()
            content = data["choices"][0]["message"]["content"]
            parsed = json.loads(content)
            title = str(parsed.get("title") or fallback_title).strip()[:120]
            brief = str(parsed.get("briefing_text") or fallback_brief).strip()
            persona = str(parsed.get("vip_persona") or fallback_persona).strip()[:64]
            if not title or not brief:
                return fallback_title, fallback_brief, fallback_persona, False
            return title, brief, persona, True
    except Exception as exc:
        logger.warning("OpenRouter VIP brief enrichment failed; using template: %s", exc)
        return fallback_title, fallback_brief, fallback_persona, False


# ---------------------------------------------------------------------------
# Deterministic Route Builders & Board Refill
# ---------------------------------------------------------------------------
def build_amiri_route(
    destinations: list[VipFboAirport],
    coords: dict[str, tuple[float, float]],
    *,
    hub_icao: str = "OTHH",
    multi_stop: bool = False,
    rng: random.Random | None = None,
) -> list[dict[str, Any]]:
    r = rng or random.Random()
    pool = [ap for ap in destinations if ap.icao != hub_icao and ap.icao in coords]
    if not pool:
        return []
    if multi_stop and len(pool) >= 2:
        chosen = r.sample(pool, 2)
        stops = [hub_icao, chosen[0].icao, chosen[1].icao, hub_icao]
    else:
        chosen = r.choice(pool)
        stops = [hub_icao, chosen.icao, hub_icao]

    legs: list[dict[str, Any]] = []
    for idx in range(len(stops) - 1):
        legs.append(
            {
                "leg": idx + 1,
                "origin": stops[idx],
                "dest": stops[idx + 1],
                "nm": compute_distance_nm(stops[idx], stops[idx + 1], coords),
            }
        )
    return legs


def build_executive_charter_route(
    origin_icao: str,
    destinations: list[VipFboAirport],
    coords: dict[str, tuple[float, float]],
    *,
    max_range_nm: int = 3200,
    rng: random.Random | None = None,
) -> list[dict[str, Any]]:
    r = rng or random.Random()
    orig = origin_icao.upper()
    in_range: list[tuple[VipFboAirport, int]] = []
    any_valid: list[tuple[VipFboAirport, int]] = []
    for ap in destinations:
        if ap.icao == orig or ap.icao not in coords:
            continue
        dist = compute_distance_nm(orig, ap.icao, coords)
        if dist < 120:
            continue
        any_valid.append((ap, dist))
        if dist <= max_range_nm:
            in_range.append((ap, dist))
    pool = in_range or any_valid
    if not pool:
        return []
    dest, dist = r.choice(pool)
    return [{"leg": 1, "origin": orig, "dest": dest.icao, "nm": dist}]


async def run_vip_generator(
    db: AsyncSession,
    *,
    target_per_division: int | None = None,
    use_ai: bool | None = None,
    rng: random.Random | None = None,
) -> dict[str, int]:
    """Ensure both AMIRI and EXECUTIVE boards stay populated + auto EMPTY_LEG repos."""
    r = rng or random.Random()
    settings_map = await load_vip_settings(db)
    target = target_per_division or setting_int(settings_map, "open_contracts_per_division", 8)
    ai_enabled = (
        use_ai if use_ai is not None else setting_bool(settings_map, "hybrid_ai_enabled", True)
    )
    auto_empty = setting_bool(settings_map, "auto_empty_leg_enabled", True)
    multiplier = setting_float(settings_map, "default_multiplier", 1.5)
    amiri_days = setting_int(settings_map, "amiri_deadline_days", 7)
    exec_days = setting_int(settings_map, "executive_deadline_days", 5)

    coords = load_airport_coords()
    now = datetime.utcnow()

    airports = (
        await db.execute(select(VipFboAirport).where(VipFboAirport.is_active.is_(True)))
    ).scalars().all()
    amiri_dests = [a for a in airports if a.supports_amiri and not a.is_tech_stop]
    exec_dests = [a for a in airports if a.supports_executive and not a.is_tech_stop]
    exec_hubs = [a for a in airports if a.category in ("FBO_HUB", "AMIRI_HUB") and a.supports_executive]
    tech_stops = [a for a in airports if a.is_tech_stop]
    airport_by_icao = {a.icao: a for a in airports}

    profiles = (
        await db.execute(select(VipAircraftProfile).where(VipAircraftProfile.is_active.is_(True)))
    ).scalars().all()
    amiri_profiles = [p for p in profiles if p.division == "AMIRI"]
    exec_profiles = [p for p in profiles if p.division == "EXECUTIVE"]

    created = {"amiri": 0, "executive": 0, "empty_legs": 0}

    # 1. Auto EMPTY_LEG repositioning for idle Executive tails parked off-hub
    if auto_empty and exec_hubs:
        hub_icaos = {h.icao for h in exec_hubs}
        idle_exec_tails = (
            await db.execute(
                select(VipFleet).where(
                    VipFleet.division == "EXECUTIVE",
                    VipFleet.mode != "RETIRED",
                    VipFleet.status == "READY",
                )
            )
        ).scalars().all()
        for tail in idle_exec_tails:
            if tail.current_icao in hub_icaos:
                continue
            existing = (
                await db.execute(
                    select(VipContract.id).where(
                        VipContract.division == "EXECUTIVE",
                        VipContract.mission_type == "EMPTY_LEG",
                        VipContract.preferred_fleet_id == tail.id,
                        VipContract.status == "OPEN",
                    ).limit(1)
                )
            ).scalar_one_or_none()
            if existing is not None:
                continue
            # Pick nearest FBO hub
            nearest = min(
                exec_hubs,
                key=lambda h: compute_distance_nm(tail.current_icao, h.icao, coords) or 99999,
            )
            dist = compute_distance_nm(tail.current_icao, nearest.icao, coords)
            route = [{"leg": 1, "origin": tail.current_icao, "dest": nearest.icao, "nm": dist}]
            flt_num = await generate_flight_number(db, "EXECUTIVE", r)
            title, brief = build_deterministic_brief(
                "EXECUTIVE",
                "EMPTY_LEG",
                tail.current_icao,
                nearest.icao,
                route,
                "Qatar Executive Operations",
                nearest.parking_notes,
            )
            db.add(
                VipContract(
                    flight_number=flt_num,
                    division="EXECUTIVE",
                    mission_type="EMPTY_LEG",
                    title=title,
                    briefing_text=brief,
                    ai_enriched=False,
                    required_type_icao=tail.type_icao,
                    min_rank_name="Oryx",
                    preferred_fleet_id=tail.id,
                    origin_icao=tail.current_icao,
                    destination_icao=nearest.icao,
                    route_json=route,
                    suggested_tech_stops=None,
                    convoy_role="NONE",
                    vip_persona="Qatar Executive Operations",
                    deadline_days=exec_days,
                    multiplier=multiplier,
                    source="EMPTY_LEG_AUTO",
                    status="OPEN",
                    expires_at=now + timedelta(days=7),
                )
            )
            created["empty_legs"] += 1

    # 2. Top up AMIRI open contracts
    open_amiri = (
        await db.execute(
            select(func.count(VipContract.id)).where(
                VipContract.division == "AMIRI", VipContract.status == "OPEN"
            )
        )
    ).scalar() or 0
    for _ in range(max(0, target - int(open_amiri))):
        if not amiri_profiles or not amiri_dests:
            break
        profile = r.choice(amiri_profiles)
        is_tour = r.random() < 0.35
        mission_type = "STATE_TOUR" if is_tour else "ROUND_TRIP"
        route = build_amiri_route(amiri_dests, coords, multi_stop=is_tour, rng=r)
        if not route:
            continue
        suggested = suggest_tech_stops_for_route(
            route, tech_stops, profile.fuel_stop_trigger_nm, coords
        )
        flt_num = await generate_flight_number(db, "AMIRI", r)
        persona = r.choice(_AMIRI_PERSONAS)
        primary_dest = airport_by_icao.get(route[0]["dest"])
        title, brief = build_deterministic_brief(
            "AMIRI",
            mission_type,
            route[0]["origin"],
            route[-1]["dest"],
            route,
            persona,
            primary_dest.parking_notes if primary_dest else None,
        )
        ai_flag = False
        if ai_enabled:
            title, brief, persona, ai_flag = await enrich_contract_brief_ai(
                division="AMIRI",
                mission_type=mission_type,
                route_legs=route,
                fallback_title=title,
                fallback_brief=brief,
                fallback_persona=persona,
            )
        db.add(
            VipContract(
                flight_number=flt_num,
                division="AMIRI",
                mission_type=mission_type,
                title=title,
                briefing_text=brief,
                ai_enriched=ai_flag,
                required_type_icao=profile.type_icao,
                min_rank_name=profile.min_rank_name,
                preferred_fleet_id=None,
                origin_icao=route[0]["origin"],
                destination_icao=route[-1]["dest"],
                route_json=route,
                suggested_tech_stops=suggested or None,
                convoy_role="NONE",
                vip_persona=persona,
                deadline_days=min(8, max(5, amiri_days + (1 if is_tour else 0))),
                multiplier=multiplier,
                source="GENERATOR",
                status="OPEN",
                expires_at=now + timedelta(days=7),
            )
        )
        created["amiri"] += 1

    # 3. Top up EXECUTIVE open contracts
    open_exec = (
        await db.execute(
            select(func.count(VipContract.id)).where(
                VipContract.division == "EXECUTIVE", VipContract.status == "OPEN"
            )
        )
    ).scalar() or 0
    exec_fleet = (
        await db.execute(
            select(VipFleet).where(
                VipFleet.division == "EXECUTIVE",
                VipFleet.mode != "RETIRED",
                VipFleet.status == "READY",
            )
        )
    ).scalars().all()
    for _ in range(max(0, target - int(open_exec))):
        if not exec_profiles or not exec_dests:
            break
        tail = r.choice(exec_fleet) if exec_fleet else None
        profile = next(
            (p for p in exec_profiles if tail and p.type_icao == tail.type_icao),
            r.choice(exec_profiles),
        )
        origin = tail.current_icao if tail else (r.choice(exec_hubs).icao if exec_hubs else "OTHH")
        route = build_executive_charter_route(
            origin, exec_dests, coords, max_range_nm=profile.max_range_nm, rng=r
        )
        if not route:
            continue
        suggested = suggest_tech_stops_for_route(
            route, tech_stops, profile.fuel_stop_trigger_nm, coords
        )
        flt_num = await generate_flight_number(db, "EXECUTIVE", r)
        persona = r.choice(_EXEC_PERSONAS)
        dest_ap = airport_by_icao.get(route[-1]["dest"])
        title, brief = build_deterministic_brief(
            "EXECUTIVE",
            "CHARTER",
            origin,
            route[-1]["dest"],
            route,
            persona,
            dest_ap.parking_notes if dest_ap else None,
        )
        ai_flag = False
        if ai_enabled:
            title, brief, persona, ai_flag = await enrich_contract_brief_ai(
                division="EXECUTIVE",
                mission_type="CHARTER",
                route_legs=route,
                fallback_title=title,
                fallback_brief=brief,
                fallback_persona=persona,
            )
        db.add(
            VipContract(
                flight_number=flt_num,
                division="EXECUTIVE",
                mission_type="CHARTER",
                title=title,
                briefing_text=brief,
                ai_enriched=ai_flag,
                required_type_icao=profile.type_icao,
                min_rank_name=profile.min_rank_name,
                preferred_fleet_id=tail.id if tail else None,
                origin_icao=origin,
                destination_icao=route[-1]["dest"],
                route_json=route,
                suggested_tech_stops=suggested or None,
                convoy_role="NONE",
                vip_persona=persona,
                deadline_days=exec_days,
                multiplier=multiplier,
                source="GENERATOR",
                status="OPEN",
                expires_at=now + timedelta(days=5),
            )
        )
        created["executive"] += 1

    await db.commit()
    return created
