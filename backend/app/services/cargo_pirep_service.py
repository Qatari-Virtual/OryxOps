"""Cargo Web PIREP service — mirrors Oryxie's CrewCenter flow using OryxGate."""

from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.cargo_models import (
    CargoFleet,
    CargoManifest,
    CargoManifestItem,
    CargoPallet,
    CargoSetting,
)
from app.services.cargo_dispatch_links import default_cargo_callsign
from app.services.oryxgate import OryxGateClient

logger = logging.getLogger("oryxops.cargo.pirep")

DEFAULT_MAX_LANDING_FPM = 500
DEFAULT_QPRIME_SLA_DAYS = 3
DEFAULT_STANDARD_SLA_DAYS = 7

_PIREP_STATUS_MAP: dict[int, str] = {
    0: "PENDING",
    1: "APPROVED",
    2: "REJECTED",
}


async def _get_claimed_pirep_ids(
    db: AsyncSession,
    *,
    exclude_manifest_id: int | None = None,
) -> set[int]:
    """Return CrewCenter PIREP IDs already linked to other cargo manifests."""
    query = select(CargoManifest.departure_pirep_id, CargoManifest.arrival_pirep_id)
    if exclude_manifest_id is not None:
        query = query.where(CargoManifest.id != exclude_manifest_id)
    rows = (await db.execute(query)).all()
    claimed: set[int] = set()
    for dep_id, arr_id in rows:
        if dep_id is not None:
            claimed.add(int(dep_id))
        if arr_id is not None:
            claimed.add(int(arr_id))
    return claimed


async def _load_reputation_sla_days(db: AsyncSession) -> tuple[int, int]:
    rows = (
        await db.execute(
            select(CargoSetting.setting_key, CargoSetting.setting_value).where(
                CargoSetting.setting_key.in_(
                    ("reputation_qprime_days", "reputation_standard_days")
                )
            )
        )
    ).all()
    cfg = {k: v for k, v in rows}
    try:
        qprime_days = max(1, int(cfg.get("reputation_qprime_days", DEFAULT_QPRIME_SLA_DAYS)))
    except (TypeError, ValueError):
        qprime_days = DEFAULT_QPRIME_SLA_DAYS
    try:
        standard_days = max(1, int(cfg.get("reputation_standard_days", DEFAULT_STANDARD_SLA_DAYS)))
    except (TypeError, ValueError):
        standard_days = DEFAULT_STANDARD_SLA_DAYS
    return qprime_days, standard_days


async def evaluate_manifest_reputation(
    db: AsyncSession,
    manifest: CargoManifest,
    *,
    evaluate_time: bool = True,
) -> bool:
    """Stamp per-pallet landing_check & time_check and manifest reputation scores (0.00-5.00).

    - Landing check: evaluates EVERY pallet on the manifest against its own
      product.max_landing_fpm (fallback: 500 fpm). Score = (pass / total) * 2.5.
    - Time check: evaluates ONLY pallets whose destination_icao equals
      manifest.destination_icao, comparing (arrived_at - pallet.created_at)
      against Q-Prime SLA (default 3 days) or Standard SLA (default 7 days).
      Score = (pass / dest_total) * 2.5 (NULL if 0 pallets reached destination).
    - reputation_score = round(time_score + landing_score, 2) when both exist,
      else NULL.
    """
    items = list(
        (
            await db.execute(
                select(CargoManifestItem).where(CargoManifestItem.manifest_id == manifest.id)
            )
        )
        .scalars()
        .all()
    )
    if not items:
        return False

    pallet_ids = [item.pallet_id for item in items]
    pallets = list(
        (
            await db.execute(
                select(CargoPallet)
                .options(selectinload(CargoPallet.product))
                .where(CargoPallet.pallet_id.in_(pallet_ids))
            )
        )
        .scalars()
        .all()
    )
    pallet_by_id = {p.pallet_id: p for p in pallets}

    changed = False
    raw_fpm = getattr(manifest, "landing_fpm", None)
    abs_fpm = abs(int(raw_fpm)) if raw_fpm is not None else None

    # 1. Landing check — EVERY pallet on the manifest
    landing_pass = 0
    landing_total = 0
    if abs_fpm is not None:
        for item in items:
            pallet = pallet_by_id.get(item.pallet_id)
            max_fpm = (
                pallet.product.max_landing_fpm
                if (pallet is not None and pallet.product is not None and pallet.product.max_landing_fpm)
                else DEFAULT_MAX_LANDING_FPM
            )
            new_status = "PASS" if abs_fpm <= int(max_fpm) else "FAIL"
            if item.landing_check != new_status:
                item.landing_check = new_status
                changed = True
            landing_total += 1
            if new_status == "PASS":
                landing_pass += 1

        new_landing_score = (
            Decimal(str(round((landing_pass / landing_total) * 2.5, 2)))
            if landing_total > 0
            else None
        )
        if manifest.landing_score != new_landing_score:
            manifest.landing_score = new_landing_score
            changed = True

    # 2. Time check — ONLY pallets reaching their destination on this leg
    if evaluate_time:
        qprime_days, standard_days = await _load_reputation_sla_days(db)
        dest_icao = (manifest.destination_icao or "").upper()
        ref_time = getattr(manifest, "arrived_at", None) or datetime.now(timezone.utc).replace(
            tzinfo=None
        )

        time_pass = 0
        time_total = 0
        for item in items:
            pallet = pallet_by_id.get(item.pallet_id)
            if pallet is None or (pallet.destination_icao or "").upper() != dest_icao:
                if item.time_check != "NOT_SET":
                    item.time_check = "NOT_SET"
                    changed = True
                continue

            sla_days = qprime_days if pallet.is_q_prime else standard_days
            elapsed = ref_time - pallet.created_at
            new_time_status = "PASS" if elapsed <= timedelta(days=sla_days) else "FAIL"
            if item.time_check != new_time_status:
                item.time_check = new_time_status
                changed = True
            time_total += 1
            if new_time_status == "PASS":
                time_pass += 1

        new_time_score = (
            Decimal(str(round((time_pass / time_total) * 2.5, 2)))
            if time_total > 0
            else None
        )
        if manifest.time_score != new_time_score:
            manifest.time_score = new_time_score
            changed = True

    # 3. Combined manifest reputation score (0.00-5.00)
    if manifest.time_score is not None and manifest.landing_score is not None:
        combined = Decimal(
            str(round(float(manifest.time_score) + float(manifest.landing_score), 2))
        )
    else:
        combined = None
    if manifest.reputation_score != combined:
        manifest.reputation_score = combined
        changed = True

    return changed


async def get_airline_reputation(db: AsyncSession) -> dict[str, Any]:
    """Aggregate airline-wide Cargo Reputation across all COMPLETED manifests."""
    qprime_days, standard_days = await _load_reputation_sla_days(db)

    summary = (
        await db.execute(
            select(
                func.count(CargoManifest.id),
                func.count(CargoManifest.reputation_score),
                func.count(CargoManifest.time_score),
                func.count(CargoManifest.landing_score),
                func.avg(CargoManifest.time_score),
                func.avg(CargoManifest.landing_score),
            ).where(CargoManifest.status == "COMPLETED")
        )
    ).one()

    completed_cnt = int(summary[0] or 0)
    scored_cnt = int(summary[1] or 0)
    time_eval_cnt = int(summary[2] or 0)
    landing_eval_cnt = int(summary[3] or 0)
    avg_time = round(float(summary[4]), 2) if summary[4] is not None else None
    avg_landing = round(float(summary[5]), 2) if summary[5] is not None else None
    airline_rep = (
        round(avg_time + avg_landing, 2)
        if (avg_time is not None and avg_landing is not None)
        else None
    )

    completed_ids_subq = select(CargoManifest.id).where(CargoManifest.status == "COMPLETED")
    item_stats = (
        await db.execute(
            select(
                func.sum(func.if_(CargoManifestItem.time_check == "PASS", 1, 0)),
                func.sum(func.if_(CargoManifestItem.time_check.in_(("PASS", "FAIL")), 1, 0)),
                func.sum(func.if_(CargoManifestItem.landing_check == "PASS", 1, 0)),
                func.sum(func.if_(CargoManifestItem.landing_check.in_(("PASS", "FAIL")), 1, 0)),
            ).where(CargoManifestItem.manifest_id.in_(completed_ids_subq))
        )
    ).one()

    t_pass = int(item_stats[0] or 0)
    t_total = int(item_stats[1] or 0)
    l_pass = int(item_stats[2] or 0)
    l_total = int(item_stats[3] or 0)

    recent_rows = list(
        (
            await db.execute(
                select(CargoManifest)
                .where(CargoManifest.status == "COMPLETED")
                .order_by(CargoManifest.arrived_at.desc(), CargoManifest.id.desc())
                .limit(10)
            )
        )
        .scalars()
        .all()
    )

    return {
        "airline_reputation": airline_rep,
        "avg_time_score": avg_time,
        "avg_landing_score": avg_landing,
        "max_score": 5.0,
        "completed_manifests": completed_cnt,
        "scored_manifests": scored_cnt,
        "time_evaluated_manifests": time_eval_cnt,
        "landing_evaluated_manifests": landing_eval_cnt,
        "qprime_sla_days": qprime_days,
        "standard_sla_days": standard_days,
        "time_pass_count": t_pass,
        "time_total_count": t_total,
        "time_pass_rate": round((t_pass / t_total) * 100.0, 1) if t_total > 0 else None,
        "landing_pass_count": l_pass,
        "landing_total_count": l_total,
        "landing_pass_rate": round((l_pass / l_total) * 100.0, 1) if l_total > 0 else None,
        "recent_manifests": [
            {
                "manifest_id": m.id,
                "fleet_id": m.fleet_id,
                "origin_icao": m.origin_icao,
                "destination_icao": m.destination_icao,
                "landing_fpm": m.landing_fpm,
                "time_score": float(m.time_score) if m.time_score is not None else None,
                "landing_score": float(m.landing_score) if m.landing_score is not None else None,
                "reputation_score": float(m.reputation_score) if m.reputation_score is not None else None,
                "total_pallets": m.total_pallets,
                "arrived_at": m.arrived_at,
            }
            for m in recent_rows
        ],
    }


def format_hhmm(total_minutes: int) -> str:
    mins = max(0, int(total_minutes))
    h, m = divmod(mins, 60)
    return f"{h:02d}:{m:02d}"


def split_duration_minutes(total_minutes: int, *, dual_pilot: bool) -> tuple[int, int]:
    """Match Oryxie's dual-pilot split (Pilot 1 takes the extra minute on odd totals)."""
    total = max(0, int(total_minutes))
    if not dual_pilot:
        return total, 0
    p1 = (total + 1) // 2
    p2 = total - p1
    return p1, p2


async def suggest_pirep_details(
    db: AsyncSession,
    main_db: AsyncSession,
    oryxgate: OryxGateClient | None,
    manifest_id: int,
    caller_pilot_id: int,
) -> dict[str, Any]:
    """Pre-fill Cargo PIREP form from the manifest and optional OryxGate recent flights."""
    manifest = (
        await db.execute(select(CargoManifest).where(CargoManifest.id == manifest_id))
    ).scalar_one_or_none()
    if manifest is None:
        raise HTTPException(status_code=404, detail="Manifest not found")

    fleet = (
        await db.execute(select(CargoFleet).where(CargoFleet.id == manifest.fleet_id))
    ).scalar_one()

    import re

    aircraft_icao = fleet.profile.type_icao if fleet.profile else "B77F"
    flight_num = default_cargo_callsign(manifest.id)
    try:
        from app.models.live_models import Pilot

        caller_row = (
            await main_db.execute(select(Pilot).where(Pilot.id == caller_pilot_id))
        ).scalar_one_or_none()
        raw_cs = str(getattr(caller_row, "callsign", "") or "").strip().upper()
        digits = re.sub(r"\D+", "", raw_cs)
        if digits and getattr(fleet, "registration", None):
            flight_num = f"QC{digits} {fleet.registration.upper()}"
    except Exception:
        pass
    today_utc = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    dual_pilot = (
        manifest.mode == "LIVE"
        and manifest.arrival_pilot_id != manifest.departure_pilot_id
    )

    suggested_minutes: int | None = None
    suggested_fuel_kg: float | None = None
    suggested_date = today_utc
    source = "MANUAL"
    recent_flights: list[dict[str, Any]] = []

    try:
        from app.models.live_models import Pilot
        from app.services.if_live_client import IFTokenManager

        pilot_row = (
            await main_db.execute(select(Pilot).where(Pilot.id == caller_pilot_id))
        ).scalar_one_or_none()
        if_uid = str(pilot_row.ifuserid).strip() if (pilot_row and pilot_row.ifuserid) else ""

        target_orig = manifest.origin_icao.upper()
        target_dest = manifest.destination_icao.upper()
        parsed_options: list[dict[str, Any]] = []

        # 1. LIVE mode: match Oryxie (`fleet_pirep_cog.py`) via org aircraft flight log
        live_ac_id = str(getattr(fleet, "live_aircraft_id", "") or "").strip()
        if manifest.mode == "LIVE" and live_ac_id:
            if_client = await IFTokenManager().get_any_admin_client(main_db)
            async with if_client:
                ac_flights = await if_client.list_aircraft_flights(live_ac_id, page=1, page_size=10)

            for fl in ac_flights:
                if not isinstance(fl, dict):
                    continue
                # status: 0=Active, 1=Completed, 2=Cancelled
                if fl.get("status") not in (1, "1", "Completed", None):
                    continue
                fo = str(fl.get("originIcao") or "").upper() or None
                fd = str(fl.get("destinationIcao") or "").upper() or None
                raw_time = fl.get("flightTimeMinutes")
                dur_mins = (
                    int(round(float(raw_time)))
                    if isinstance(raw_time, (int, float)) and float(raw_time) > 0
                    else None
                )
                raw_ts = str(fl.get("actualDepartureUtc") or fl.get("actualArrivalUtc") or "")
                fdate = raw_ts[:10] if len(raw_ts) >= 10 else today_utc
                matches = bool(fo and fd and fo == target_orig and fd == target_dest)

                parsed_options.append(
                    {
                        "flight_id": str(fl.get("id") or ""),
                        "callsign": str(fl.get("callsign") or "") or None,
                        "origin_icao": fo,
                        "destination_icao": fd,
                        "flight_date": fdate,
                        "duration_minutes": dur_mins,
                        "fuel_used_kg": None,
                        "matches_route": matches,
                    }
                )

        # 2. VIRTUAL mode (or fallback when no live_aircraft_id): user flight logbook
        elif if_uid:
            if_client = await IFTokenManager().get_any_admin_client(main_db)
            async with if_client:
                raw_flights = await if_client.get_user_flights(if_uid, page=1)

            for fl in raw_flights[:10]:
                if not isinstance(fl, dict):
                    continue
                fo = str(fl.get("originAirport") or "").upper() or None
                fd = str(fl.get("destinationAirport") or "").upper() or None
                raw_time = fl.get("totalTime")
                dur_mins = (
                    int(round(float(raw_time)))
                    if isinstance(raw_time, (int, float)) and float(raw_time) > 0
                    else None
                )
                raw_fuel = fl.get("fuelUsedKg")
                fuel_kg = (
                    round(float(raw_fuel), 1)
                    if isinstance(raw_fuel, (int, float)) and float(raw_fuel) >= 0
                    else None
                )
                raw_created = str(fl.get("created") or "")
                fdate = raw_created[:10] if len(raw_created) >= 10 else today_utc
                matches = bool(fo and fd and fo == target_orig and fd == target_dest)

                parsed_options.append(
                    {
                        "flight_id": str(fl.get("id") or ""),
                        "callsign": str(fl.get("callsign") or "") or None,
                        "origin_icao": fo,
                        "destination_icao": fd,
                        "flight_date": fdate,
                        "duration_minutes": dur_mins,
                        "fuel_used_kg": fuel_kg,
                        "matches_route": matches,
                    }
                )

        if parsed_options:
            # Sort exact route matches first, then preserve newest-first order
            parsed_options.sort(key=lambda item: (0 if item["matches_route"] else 1))
            recent_flights = parsed_options[:5]

            exact = next(
                (item for item in recent_flights if item["matches_route"] and item["duration_minutes"]),
                None,
            )
            if exact is not None:
                suggested_minutes = exact["duration_minutes"]
                suggested_fuel_kg = exact["fuel_used_kg"]
                suggested_date = exact["flight_date"] or today_utc
                source = "IF_V3"
    except Exception as exc:
        logger.debug("IF v3 flight suggestion unavailable for manifest %s: %s", manifest_id, exc)

    return {
        "manifest_id": manifest.id,
        "flight_num": flight_num,
        "departure": manifest.origin_icao,
        "arrival": manifest.destination_icao,
        "aircraft_icao": aircraft_icao,
        "flight_date": suggested_date,
        "suggested_minutes": suggested_minutes,
        "suggested_fuel_kg": suggested_fuel_kg,
        "dual_pilot": dual_pilot,
        "departure_pilot_id": manifest.departure_pilot_id,
        "arrival_pilot_id": manifest.arrival_pilot_id,
        "source": source,
        "recent_flights": recent_flights,
    }


async def submit_cargo_pirep(
    db: AsyncSession,
    oryxgate: OryxGateClient,
    *,
    manifest_id: int,
    caller_pilot_id: int,
    total_minutes: int,
    flight_date: str,
    fuel_used: float = 0.0,
    flight_num: str | None = None,
    multiplier: str | None = None,
    landing_fpm: int | None = None,
    main_db: AsyncSession | None = None,
) -> dict[str, Any]:
    """Submit CrewCenter PIREP(s) via OryxGate and link IDs onto the Cargo manifest."""
    if total_minutes <= 0:
        raise HTTPException(status_code=400, detail="Flight duration must be greater than 0 minutes")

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
            detail=f"Cannot file PIREP for manifest in status '{manifest.status}'",
        )
    if caller_pilot_id not in (manifest.departure_pilot_id, manifest.arrival_pilot_id):
        raise HTTPException(status_code=403, detail="You are not assigned to this Cargo leg")

    dual_pilot = (
        manifest.mode == "LIVE"
        and manifest.arrival_pilot_id != manifest.departure_pilot_id
    )
    if manifest.departure_pirep_id is not None and (
        not dual_pilot or manifest.arrival_pirep_id is not None
    ):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"PIREP #{manifest.departure_pirep_id} is already linked to this leg",
        )

    # Cargo PIREPs always submit under CrewCenter's "ROTW (or Events)" aircraft (id=11)
    aircraft_id = 11

    clean_flt = (flight_num or default_cargo_callsign(manifest.id)).strip().upper()
    p1_mins, p2_mins = split_duration_minutes(total_minutes, dual_pilot=dual_pilot)

    submitted_dep_id = manifest.departure_pirep_id
    submitted_arr_id = manifest.arrival_pirep_id

    logger.info(
        "Submitting Cargo PIREP via OryxGate: manifest=%s pilot=%s flight_num=%r %s->%s time=%s date=%s aircraft_id=%s fuel=%s",
        manifest.id,
        manifest.departure_pilot_id,
        clean_flt,
        manifest.origin_icao.upper(),
        manifest.destination_icao.upper(),
        format_hhmm(p1_mins),
        flight_date,
        aircraft_id,
        fuel_used,
    )

    claimed_ids = await _get_claimed_pirep_ids(db, exclude_manifest_id=manifest.id)

    async def _resolve_pirep_id(raw_id: Any, target_pilot_id: int) -> int | None:
        if raw_id is not None and not isinstance(raw_id, bool):
            try:
                parsed = int(raw_id)
                if parsed not in claimed_ids:
                    return parsed
            except (TypeError, ValueError):
                pass
        if main_db is not None:
            dep = manifest.origin_icao.upper()
            arr = manifest.destination_icao.upper()
            min_date = (
                manifest.departed_at.date()
                if getattr(manifest, "departed_at", None) is not None
                else flight_date
            )
            # Only match unclaimed PIREPs with exact flightnum + aircraftid=11 + date >= min_date.
            # Never fall back to grabbing an already-claimed or different-aircraft PIREP.
            rows = (
                await main_db.execute(
                    text(
                        "SELECT id FROM pireps "
                        "WHERE pilotid = :pid AND departure = :dep AND arrival = :arr "
                        "AND aircraftid = 11 AND date >= :min_date "
                        "AND UPPER(TRIM(flightnum)) = :flt "
                        "ORDER BY id DESC LIMIT 10"
                    ),
                    {
                        "pid": target_pilot_id,
                        "dep": dep,
                        "arr": arr,
                        "min_date": min_date,
                        "flt": clean_flt,
                    },
                )
            ).all()
            for r in rows:
                cand_id = int(r[0])
                if cand_id not in claimed_ids:
                    return cand_id
        return None

    try:
        if submitted_dep_id is None:
            p1_res = await oryxgate.submit_pirep(
                pilot_id=manifest.departure_pilot_id,
                flight_num=clean_flt,
                departure=manifest.origin_icao.upper(),
                arrival=manifest.destination_icao.upper(),
                flight_time=format_hhmm(p1_mins),
                date=flight_date,
                aircraft_id=aircraft_id,
                fuel_used=max(0.0, float(fuel_used)),
                multiplier=multiplier,
            )
            submitted_dep_id = await _resolve_pirep_id(
                getattr(p1_res, "pirep_id", None),
                manifest.departure_pilot_id,
            )
            if submitted_dep_id is not None:
                claimed_ids.add(submitted_dep_id)

        if dual_pilot and submitted_arr_id is None and p2_mins > 0:
            p2_res = await oryxgate.submit_pirep(
                pilot_id=manifest.arrival_pilot_id,
                flight_num=clean_flt,
                departure=manifest.origin_icao.upper(),
                arrival=manifest.destination_icao.upper(),
                flight_time=format_hhmm(p2_mins),
                date=flight_date,
                aircraft_id=aircraft_id,
                fuel_used=max(0.0, float(fuel_used)),
                multiplier=multiplier,
            )
            submitted_arr_id = await _resolve_pirep_id(
                getattr(p2_res, "pirep_id", None),
                manifest.arrival_pilot_id,
            )
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail=f"CrewCenter PIREP submission failed via OryxGate: {exc}",
        ) from exc

    manifest.departure_pirep_id = submitted_dep_id
    if dual_pilot:
        manifest.arrival_pirep_id = submitted_arr_id
    if landing_fpm is not None:
        manifest.landing_fpm = abs(int(landing_fpm))
        await evaluate_manifest_reputation(db, manifest, evaluate_time=False)
    manifest.status = "AWAITING_PIREP"

    await db.commit()
    await db.refresh(manifest)

    return {
        "manifest_id": manifest.id,
        "status": manifest.status,
        "departure_pirep_id": submitted_dep_id,
        "arrival_pirep_id": submitted_arr_id,
        "p1_flight_time": format_hhmm(p1_mins),
        "p2_flight_time": format_hhmm(p2_mins) if dual_pilot else None,
        "dual_pilot": dual_pilot,
    }


async def sync_manifest_pirep_statuses(
    db: AsyncSession,
    main_db: AsyncSession,
    manifests: list[Any],
) -> dict[int, dict[str, str | None]]:
    """Sync CrewCenter `pireps.status` (0=Pending, 1=Approved, 2=Rejected).

    Automatically clears rejected (`status == 2`) links on the manifest so the
    pilot can fix details and re-file immediately (mirrors Oryxie).
    """
    result_map: dict[int, dict[str, str | None]] = {
        int(m.id): {
            "departure_pirep_status": None,
            "arrival_pirep_status": None,
        }
        for m in manifests
    }

    dirty = False

    # Self-heal AWAITING_PIREP manifests whose departure_pirep_id/arrival_pirep_id
    # ended up NULL (e.g. OryxGate returned pirep_id=None before CrewCenter commit).
    needs_heal = [
        m
        for m in manifests
        if getattr(m, "status", None) == "AWAITING_PIREP"
        and (
            getattr(m, "departure_pirep_id", None) is None
            or (
                getattr(m, "arrival_pilot_id", None) is not None
                and getattr(m, "departure_pilot_id", None) is not None
                and int(m.arrival_pilot_id) != int(m.departure_pilot_id)
                and getattr(m, "arrival_pirep_id", None) is None
            )
        )
    ]
    claimed_ids: set[int] = set()
    reg_by_fleet_id: dict[int, str] = {}
    if needs_heal:
        claimed_ids = await _get_claimed_pirep_ids(db)
        fleet_ids = {int(m.fleet_id) for m in needs_heal if getattr(m, "fleet_id", None) is not None}
        if fleet_ids:
            fleet_rows = (
                await db.execute(
                    select(CargoFleet.id, CargoFleet.registration).where(CargoFleet.id.in_(fleet_ids))
                )
            ).all()
            reg_by_fleet_id = {
                int(fid): str(reg).strip().upper()
                for fid, reg in fleet_rows
                if reg
            }

    for m in needs_heal:
        dep_orig = (getattr(m, "origin_icao", None) or "").upper()
        arr_dest = (getattr(m, "destination_icao", None) or "").upper()
        if not dep_orig or not arr_dest:
            continue
        departed_at = getattr(m, "departed_at", None)
        min_date = departed_at.date() if departed_at is not None else None
        fleet_reg = reg_by_fleet_id.get(int(getattr(m, "fleet_id", 0) or 0), "")

        async def _find_latest_pirep_id(target_pilot_id: int) -> int | None:
            if min_date is None:
                return None
            rows = (
                await main_db.execute(
                    text(
                        "SELECT id, flightnum, status FROM pireps "
                        "WHERE pilotid = :pid AND departure = :dep AND arrival = :arr "
                        "AND aircraftid = 11 AND date >= :min_date "
                        "ORDER BY id DESC LIMIT 20"
                    ),
                    {"pid": target_pilot_id, "dep": dep_orig, "arr": arr_dest, "min_date": min_date},
                )
            ).all()
            candidates: list[tuple[int, str, int]] = []
            for r in rows:
                cand_id = int(r[0])
                if cand_id in claimed_ids:
                    continue
                flt = str(r[1] or "").strip().upper()
                st = int(r[2]) if r[2] is not None else 0
                if fleet_reg and fleet_reg in flt:
                    candidates.append((cand_id, flt, st))
            if not candidates and not fleet_reg:
                for r in rows:
                    cand_id = int(r[0])
                    if cand_id not in claimed_ids:
                        candidates.append((cand_id, str(r[1] or "").strip().upper(), int(r[2]) if r[2] is not None else 0))
            if not candidates:
                return None
            # Prefer PENDING (status == 0) over already-decided rows, newest first
            pending = [c for c in candidates if c[2] == 0]
            chosen = pending[0] if pending else candidates[0]
            return chosen[0]

        if getattr(m, "departure_pirep_id", None) is None and getattr(m, "departure_pilot_id", None) is not None:
            found_dep = await _find_latest_pirep_id(int(m.departure_pilot_id))
            if found_dep is not None:
                m.departure_pirep_id = found_dep
                claimed_ids.add(found_dep)
                dirty = True

        dep_pid = getattr(m, "departure_pilot_id", None)
        arr_pid = getattr(m, "arrival_pilot_id", None)
        is_dual = arr_pid is not None and dep_pid is not None and int(arr_pid) != int(dep_pid)
        if is_dual and getattr(m, "arrival_pirep_id", None) is None:
            found_arr = await _find_latest_pirep_id(int(arr_pid))
            if found_arr is not None:
                m.arrival_pirep_id = found_arr
                claimed_ids.add(found_arr)
                dirty = True

    pirep_ids: set[int] = set()
    for m in manifests:
        if getattr(m, "departure_pirep_id", None) is not None:
            pirep_ids.add(int(m.departure_pirep_id))
        if getattr(m, "arrival_pirep_id", None) is not None:
            pirep_ids.add(int(m.arrival_pirep_id))

    if not pirep_ids:
        if dirty:
            await db.commit()
        return result_map

    placeholders = ", ".join(str(pid) for pid in sorted(pirep_ids))
    rows = (
        await main_db.execute(
            text(f"SELECT id, status FROM pireps WHERE id IN ({placeholders})")
        )
    ).all()
    status_by_id = {int(r[0]): int(r[1]) if r[1] is not None else 0 for r in rows}
    for m in manifests:
        entry = result_map[int(m.id)]
        dep_id = getattr(m, "departure_pirep_id", None)
        arr_id = getattr(m, "arrival_pirep_id", None)

        if dep_id is not None and int(dep_id) in status_by_id:
            code = status_by_id[int(dep_id)]
            entry["departure_pirep_status"] = _PIREP_STATUS_MAP.get(code, "PENDING")
            if code == 2:
                m.departure_pirep_id = None
                dirty = True

        if arr_id is not None and int(arr_id) in status_by_id:
            code = status_by_id[int(arr_id)]
            entry["arrival_pirep_status"] = _PIREP_STATUS_MAP.get(code, "PENDING")
            if code == 2:
                m.arrival_pirep_id = None
                dirty = True

        # When staff approves the PIREP on an AWAITING_PIREP manifest, move the
        # aircraft to the arrival airport and unlock the Load/Unload Bay while
        # keeping all cargo onboard for visual unloading & next-leg loading.
        if getattr(m, "status", None) == "AWAITING_PIREP":
            dep_approved = entry["departure_pirep_status"] == "APPROVED"
            arr_needed = arr_id is not None and int(arr_id) != int(dep_id or -1)
            arr_approved = (not arr_needed) or entry["arrival_pirep_status"] == "APPROVED"
            if dep_approved and arr_approved:
                fleet = (
                    await db.execute(select(CargoFleet).where(CargoFleet.id == m.fleet_id))
                ).scalar_one_or_none()
                if fleet is not None:
                    fleet.current_icao = (m.destination_icao or fleet.current_icao).upper()
                    fleet.status = "CLAIMED"
                m.status = "COMPLETED"
                if getattr(m, "arrived_at", None) is None:
                    m.arrived_at = datetime.now(timezone.utc).replace(tzinfo=None)
                await evaluate_manifest_reputation(db, m, evaluate_time=True)
                dirty = True

    if dirty:
        await db.commit()
        for m in manifests:
            try:
                await db.refresh(m)
            except Exception:
                pass

    return result_map
