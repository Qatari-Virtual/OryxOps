import asyncio
import logging
from datetime import datetime, timezone
from typing import Any

import httpx

logger = logging.getLogger(__name__)

# Hardcoded Cargo Admin audit webhook (requested by Cargo Ops lead)
CARGO_ADMIN_AUDIT_WEBHOOK_URL = (
    "https://discord.com/api/webhooks/"
    "1586430515031052378/"
    "FYd0780wxdqWzL-w1x4KaZQCNURr7o8JMj4vXSL_y9TSYqiCksXwWVvs1AOFBF152mTq"
)

_BURGUNDY_COLOR = 0x6A0C2C


def _format_changes(details: dict[str, Any] | None) -> str:
    if not details:
        return ""
    lines = []
    for k, v in details.items():
        if v is None or v == "":
            continue
        lines.append(f"• **{k}:** `{v}`")
    return "\n".join(lines)[:1000]


async def _post_webhook(payload: dict[str, Any]) -> None:
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.post(CARGO_ADMIN_AUDIT_WEBHOOK_URL, json=payload)
            if resp.status_code >= 400:
                logger.warning(
                    "Cargo audit webhook returned HTTP %s: %s",
                    resp.status_code,
                    resp.text[:200],
                )
    except Exception as exc:
        logger.warning("Failed to send cargo audit webhook: %s", exc)


def log_cargo_admin_action(
    pilot: Any,
    action: str,
    target: str,
    details: dict[str, Any] | None = None,
) -> None:
    """Fire-and-forget Discord audit log for any Cargo Admin mutation."""
    callsign = (getattr(pilot, "callsign", None) or f"PILOT-{getattr(pilot, 'id', '?')}").strip().upper()
    name = (getattr(pilot, "name", None) or "").strip()
    actor = f"{callsign} ({name})" if name else callsign

    desc_parts = [f"**{actor}** performed **{action}** on `{target}`."]
    formatted = _format_changes(details)
    if formatted:
        desc_parts.append(formatted)

    payload = {
        "username": "OryxOps Cargo Audit",
        "embeds": [
            {
                "title": f"Cargo Admin • {action}",
                "description": "\n".join(desc_parts),
                "color": _BURGUNDY_COLOR,
                "timestamp": datetime.now(timezone.utc).isoformat(),
            }
        ],
    }

    try:
        loop = asyncio.get_running_loop()
        loop.create_task(_post_webhook(payload))
    except RuntimeError:
        # No active event loop (e.g., synchronous unit tests)
        pass
