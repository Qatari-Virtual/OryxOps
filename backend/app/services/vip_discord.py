"""Selective Discord webhook alerts for VIP Operations (`V5`).

Posts clean embeds to `#amiri` / `#executive` ONLY for:
- Staff-created `STAFF_EVENT` State Visits / Charters
- `CONVOY` Twin-Ship openings

Never spams regular daily self-dispatch claims.
"""

from __future__ import annotations

import logging
import os
from typing import Any

import httpx

from app.models.vip_models import VipContract

logger = logging.getLogger(__name__)

_AMIRI_COLOR = 0x6A0C2C  # Al-Annabi burgundy
_EXEC_COLOR = 0xC5A059   # Champagne gold


def _resolve_webhook_url(division: str) -> str:
    if division == "AMIRI":
        return os.getenv("DISCORD_VIP_AMIRI_WEBHOOK_URL", "").strip() or os.getenv(
            "DISCORD_VIP_WEBHOOK_URL", ""
        ).strip()
    return os.getenv("DISCORD_VIP_EXECUTIVE_WEBHOOK_URL", "").strip() or os.getenv(
        "DISCORD_VIP_WEBHOOK_URL", ""
    ).strip()


def build_vip_event_embed(
    contracts: list[VipContract],
    portal_base_url: str | None = None,
) -> dict[str, Any]:
    """Build a concise Discord embed payload for a newly published VIP event/convoy."""
    lead = contracts[0]
    base_url = (portal_base_url or os.getenv("ORYXOPS_PUBLIC_URL", "https://live-dev.qatarivirtual.com")).rstrip("/")
    claim_url = f"{base_url}/vip"
    route_str = " -> ".join(
        [lead.origin_icao, *[str(leg.get("dest", "")) for leg in (lead.route_json or [])]]
    )
    total_nm = sum(int(leg.get("nm", 0)) for leg in (lead.route_json or []))
    is_convoy = len(contracts) > 1 or lead.convoy_role != "NONE"

    fields: list[dict[str, Any]] = [
        {"name": "Route", "value": f"`{route_str}` ({total_nm:,} NM)", "inline": False},
        {
            "name": "Flight #",
            "value": " / ".join(c.flight_number for c in contracts),
            "inline": True,
        },
        {
            "name": "Min Rank",
            "value": f"{lead.min_rank_name}+",
            "inline": True,
        },
        {
            "name": "Window / Mult",
            "value": f"{lead.deadline_days} days · {float(lead.multiplier):.1f}x",
            "inline": True,
        },
    ]
    if is_convoy:
        fields.append(
            {
                "name": "Formation",
                "value": "Twin-Ship Convoy (Lead + Escort)",
                "inline": False,
            }
        )

    division_label = "Qatar Amiri Flight" if lead.division == "AMIRI" else "Qatar Executive"
    return {
        "username": "OryxOps VIP Dispatch",
        "embeds": [
            {
                "title": f"{division_label} — {lead.title}",
                "description": f"{lead.briefing_text}\n\n[Claim on OryxOps VIP]({claim_url})",
                "color": _AMIRI_COLOR if lead.division == "AMIRI" else _EXEC_COLOR,
                "fields": fields,
            }
        ],
    }


async def notify_vip_event_created(contracts: list[VipContract]) -> bool:
    """Send a selective webhook notification for Staff Events & Convoys.

    Returns True if delivered, False if skipped (no webhook configured) or failed.
    Never raises so contract creation stays atomic.
    """
    if not contracts:
        return False
    lead = contracts[0]
    webhook_url = _resolve_webhook_url(lead.division)
    if not webhook_url:
        return False

    payload = build_vip_event_embed(contracts)
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.post(webhook_url, json=payload)
            resp.raise_for_status()
        return True
    except Exception as exc:
        logger.warning("VIP Discord webhook failed for %s: %s", lead.flight_number, exc)
        return False
