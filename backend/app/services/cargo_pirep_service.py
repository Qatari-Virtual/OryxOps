"""Cargo Web PIREP service — mirrors Oryxie's CrewCenter flow using OryxGate."""

from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.cargo_models import (
    CargoFleet,
    CargoManifest,
    CargoManifestItem,
    CargoPallet,
)
from app.services.cargo_dispatch_links import default_cargo_callsign
from app.services.oryxgate import OryxGateClient

logger = logging.getLogger("oryxops.cargo.pirep")

DEFAULT_MAX_LANDING_FPM = 500

_PIREP_STATUS_MAP: dict[int, str] = {
    0: "PENDING",
    1: "APPROVED",
    2: "REJECTED",
}


async def _apply_manifest_landing_checks(
    db: AsyncSession,
    manifest: CargoManifest,
) -> bool:
    """Stamp per-pallet CargoManifestItem.landing_check from manifest.landing_fpm.

    Each pallet is evaluated against its own product.max_landing_fpm, falling
    back to DEFAULT_MAX_LANDING_FPM (500 fpm) when not defined.
    """
    raw_fpm = getattr(manifest, "landing_fpm", None)
    if raw_fpm is None:
        return False
    abs_fpm = abs(int(raw_fpm))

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
    return changed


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

    async def _resolve_pirep_id(raw_id: Any, target_pilot_id: int) -> int | None:
        if raw_id is not None and not isinstance(raw_id, bool):
            try:
                return int(raw_id)
            except (TypeError, ValueError):
                pass
        if main_db is not None:
            row = (
                await main_db.execute(
                    text(
                        "SELECT id FROM pireps "
                        "WHERE pilotid = :pid AND departure = :dep AND arrival = :arr "
                        "ORDER BY id DESC LIMIT 1"
                    ),
                    {
                        "pid": target_pilot_id,
                        "dep": manifest.origin_icao.upper(),
                        "arr": manifest.destination_icao.upper(),
                    },
                )
            ).first()
            if row is not None:
                return int(row[0])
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
        manifest.landing_fpm = -abs(int(landing_fpm))
        await _apply_manifest_landing_checks(db, manifest)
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
    for m in manifests:
        if getattr(m, "status", None) != "AWAITING_PIREP":
            continue
        dep_orig = (getattr(m, "origin_icao", None) or "").upper()
        arr_dest = (getattr(m, "destination_icao", None) or "").upper()
        if not dep_orig or not arr_dest:
            continue
        departed_at = getattr(m, "departed_at", None)
        min_date = departed_at.date() if departed_at is not None else None

        async def _find_latest_pirep_id(target_pilot_id: int) -> int | None:
            if min_date is not None:
                row = (
                    await main_db.execute(
                        text(
                            "SELECT id FROM pireps "
                            "WHERE pilotid = :pid AND departure = :dep AND arrival = :arr "
                            "AND date >= :min_date "
                            "ORDER BY id DESC LIMIT 1"
                        ),
                        {"pid": target_pilot_id, "dep": dep_orig, "arr": arr_dest, "min_date": min_date},
                    )
                ).first()
            else:
                row = (
                    await main_db.execute(
                        text(
                            "SELECT id FROM pireps "
                            "WHERE pilotid = :pid AND departure = :dep AND arrival = :arr "
                            "ORDER BY id DESC LIMIT 1"
                        ),
                        {"pid": target_pilot_id, "dep": dep_orig, "arr": arr_dest},
                    )
                ).first()
            return int(row[0]) if row is not None else None

        if getattr(m, "departure_pirep_id", None) is None and getattr(m, "departure_pilot_id", None) is not None:
            found_dep = await _find_latest_pirep_id(int(m.departure_pilot_id))
            if found_dep is not None:
                m.departure_pirep_id = found_dep
                dirty = True

        dep_pid = getattr(m, "departure_pilot_id", None)
        arr_pid = getattr(m, "arrival_pilot_id", None)
        is_dual = arr_pid is not None and dep_pid is not None and int(arr_pid) != int(dep_pid)
        if is_dual and getattr(m, "arrival_pirep_id", None) is None:
            found_arr = await _find_latest_pirep_id(int(arr_pid))
            if found_arr is not None:
                m.arrival_pirep_id = found_arr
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
                await _apply_manifest_landing_checks(db, m)
                dirty = True

    if dirty:
        await db.commit()
        for m in manifests:
            try:
                await db.refresh(m)
            except Exception:
                pass

    return result_map
