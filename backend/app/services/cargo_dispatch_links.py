"""Pure helper builders for Cargo dispatch callsigns, briefings, and external flight links."""

from __future__ import annotations

import re
from urllib.parse import urlencode

from app.services.cargo_packing import kg_to_lbs

# SimBrief has a dedicated B77F freighter profile (do not rewrite to B77L passenger LR)
_SIMBRIEF_AIRCRAFT_MAP: dict[str, str] = {
    "B787": "B788",
}


def default_cargo_callsign(manifest_id: int) -> str:
    """Return a clean default QR Cargo callsign like QTR8012."""
    return f"QTR8{manifest_id:03d}"


def normalize_cargo_callsign(callsign: str | None, manifest_id: int) -> str:
    raw = (callsign or "").strip().upper()
    if not raw:
        return default_cargo_callsign(manifest_id)
    cleaned = re.sub(r"[^A-Z0-9]", "", raw)
    return cleaned[:16] if cleaned else default_cargo_callsign(manifest_id)


def _extract_flight_number(callsign: str) -> str:
    match = re.search(r"(\d+)$", callsign)
    return match.group(1) if match else callsign


def build_cargo_briefing(
    *,
    manifest_id: int,
    callsign: str,
    registration: str,
    origin_icao: str,
    destination_icao: str,
    mode: str,
    pilot_name: str,
    copilot_name: str | None = None,
    pallet_count: int,
    total_weight_kg: int,
    has_notoc: bool,
    deliver_count: int,
    carry_over_count: int,
) -> str:
    """Format a concise operational Cargo briefing shared by LIVE IF v3 and VIRTUAL manifests."""
    total_lbs = kg_to_lbs(total_weight_kg)
    lines = [
        f"QRV CARGO DISPATCH ({mode.upper()})",
        f"MANIFEST #{manifest_id} | {callsign} | {registration}",
        f"ROUTE: {origin_icao.upper()} -> {destination_icao.upper()}",
        f"CAPTAIN: {pilot_name}",
    ]
    if copilot_name:
        lines.append(f"FIRST OFFICER: {copilot_name}")
    lines.extend(
        [
            f"PAYLOAD: {pallet_count} {'pallet' if pallet_count == 1 else 'pallets'} | {total_weight_kg:,} kg ({total_lbs:,} lbs)",
            f"STOP PLAN: {deliver_count} deliver / {carry_over_count} carry over or drop open",
            f"NOTOC: {'YES (SPECIAL / DG ONBOARD)' if has_notoc else 'NO'}",
        ]
    )
    return "\n".join(lines)


def build_simbrief_url(
    origin_icao: str,
    destination_icao: str,
    aircraft_icao: str,
    callsign: str,
    total_weight_kg: int,
) -> str:
    """Return a pre-filled SimBrief dispatch URL for the cargo sector."""
    sb_type = _SIMBRIEF_AIRCRAFT_MAP.get(aircraft_icao.upper(), aircraft_icao.upper())
    params = {
        "airline": "QTR",
        "fltnum": _extract_flight_number(callsign),
        "orig": origin_icao.upper(),
        "dest": destination_icao.upper(),
        "type": sb_type,
        "cargo": f"{max(0, total_weight_kg) / 1000:.1f}",
        "units": "KGS",
    }
    return f"https://dispatch.simbrief.com/options/custom?{urlencode(params)}"


def build_flightaware_url(origin_icao: str, destination_icao: str) -> str:
    """Return a FlightAware live route lookup link."""
    params = {
        "origin": origin_icao.upper(),
        "destination": destination_icao.upper(),
    }
    return f"https://www.flightaware.com/live/findflight?{urlencode(params)}"
