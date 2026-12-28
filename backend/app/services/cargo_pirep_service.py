"""Cargo Web PIREP service — mirrors Oryxie's CrewCenter flow using OryxGate."""

from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.cargo_models import CargoFleet, CargoManifest
from app.services.cargo_dispatch_links import default_cargo_callsign
from app.services.oryxgate import OryxGateClient

logger = logging.getLogger("oryxops.cargo.pirep")

_PIREP_STATUS_MAP: dict[int, str] = {
    0: "PENDING",
    1: "APPROVED",
    2: "REJECTED",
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

    aircraft_icao = fleet.profile.type_icao if fleet.profile else "B77F"
    flight_num = default_cargo_callsign(manifest.id)
    today_utc = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    dual_pilot = (
        manifest.mode == "LIVE"
        and manifest.arrival_pilot_id != manifest.departure_pilot_id
    )

    suggested_minutes: int | None = None
    suggested_date = today_utc
    source = "MANUAL"

    if oryxgate is not None:
        try:
            from app.models.live_models import Pilot

            pilot_row = (
                await main_db.execute(select(Pilot).where(Pilot.id == caller_pilot_id))
            ).scalar_one_or_none()
            if_uid = str(pilot_row.ifuserid).strip() if (pilot_row and pilot_row.ifuserid) else ""
            if if_uid:
                flights_data = await oryxgate.get_pilot_flights(if_uid, limit=15)
                flights = getattr(flights_data, "flights", None) or []
                for fl in flights:
                    orig = str(getattr(fl, "origin_airport", "") or getattr(fl, "origin", "") or "").upper()
                    dest = str(getattr(fl, "destination_airport", "") or getattr(fl, "destination", "") or "").upper()
                    if orig == manifest.origin_icao.upper() and dest == manifest.destination_icao.upper():
                        dur = getattr(fl, "total_time", None) or getattr(fl, "duration_minutes", None)
                        if isinstance(dur, (int, float)) and dur > 0:
                            suggested_minutes = int(round(dur))
                            source = "ORYXGATE"
                            break
        except Exception as exc:
            logger.debug("OryxGate flight suggestion unavailable for manifest %s: %s", manifest_id, exc)

    return {
        "manifest_id": manifest.id,
        "flight_num": flight_num,
        "departure": manifest.origin_icao,
        "arrival": manifest.destination_icao,
        "aircraft_icao": aircraft_icao,
        "flight_date": suggested_date,
        "suggested_minutes": suggested_minutes,
        "dual_pilot": dual_pilot,
        "departure_pilot_id": manifest.departure_pilot_id,
        "arrival_pilot_id": manifest.arrival_pilot_id,
        "source": source,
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

    fleet = (
        await db.execute(select(CargoFleet).where(CargoFleet.id == manifest.fleet_id))
    ).scalar_one()
    ac_icao = (fleet.profile.type_icao if fleet.profile else "B77F").upper()

    try:
        catalog = await oryxgate.get_aircraft_catalog()
    except Exception as exc:
        raise HTTPException(
            status_code=502, detail=f"Could not fetch aircraft catalog from OryxGate: {exc}"
        ) from exc

    aircraft_id = catalog.get(ac_icao) or catalog.get("B77L") or catalog.get("B77F")
    if not aircraft_id:
        raise HTTPException(
            status_code=400,
            detail=f"Aircraft type '{ac_icao}' is not mapped in OryxGate aircraft catalog",
        )

    clean_flt = (flight_num or default_cargo_callsign(manifest.id)).strip().upper()
    p1_mins, p2_mins = split_duration_minutes(total_minutes, dual_pilot=dual_pilot)

    submitted_dep_id = manifest.departure_pirep_id
    submitted_arr_id = manifest.arrival_pirep_id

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
            submitted_dep_id = int(p1_res.pirep_id)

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
            submitted_arr_id = int(p2_res.pirep_id)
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
    pirep_ids: set[int] = set()
    for m in manifests:
        if getattr(m, "departure_pirep_id", None) is not None:
            pirep_ids.add(int(m.departure_pirep_id))
        if getattr(m, "arrival_pirep_id", None) is not None:
            pirep_ids.add(int(m.arrival_pirep_id))

    result_map: dict[int, dict[str, str | None]] = {
        int(m.id): {
            "departure_pirep_status": None,
            "arrival_pirep_status": None,
        }
        for m in manifests
    }
    if not pirep_ids:
        return result_map

    placeholders = ", ".join(str(pid) for pid in sorted(pirep_ids))
    rows = (
        await main_db.execute(
            text(f"SELECT id, status FROM pireps WHERE id IN ({placeholders})")
        )
    ).all()
    status_by_id = {int(r[0]): int(r[1]) if r[1] is not None else 0 for r in rows}

    dirty = False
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

    if dirty:
        await db.commit()

    return result_map
