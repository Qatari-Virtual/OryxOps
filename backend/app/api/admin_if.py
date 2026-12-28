"""Admin page for the Infinite Flight logins OryxGate reads with (TASK-7.18).

Everything goes through OryxGate; no token ever reaches OryxOps' responses.
"""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.fleet_ops import get_oryxgate_client
from app.core.config import settings
from app.core.database import get_db
from app.core.dependencies import get_current_admin
from app.models.live_models import Pilot
from app.services.oryxgate import (
    OryxGateClient,
    OryxGateError,
    OryxGatePermissionError,
    OryxGateTimeoutError,
)

router = APIRouter(prefix="/v1/admin/infinite-flight", tags=["admin-infinite-flight"])


class AdminLogin(BaseModel):
    pilot_id: int
    callsign: str | None = None
    name: str | None = None
    is_valid: bool
    is_pending: bool = False
    invalid_reason: str | None = None
    expires_at: datetime | None = None
    updated_at: datetime | None = None
    cooldown_until: datetime | None = None
    requests_last_minute: int = 0


class LoginStatus(BaseModel):
    you: int
    valid_admins: int
    effective_rpm_limit: int
    requests_last_minute: int = 0
    admins: list[AdminLogin]


class LoginStart(BaseModel):
    authorization_url: str


class LoginCode(BaseModel):
    code: str
    state: str


def _gateway_error(exc: OryxGateError) -> HTTPException:
    if isinstance(exc, OryxGatePermissionError):
        detail = "OryxGate does not let OryxOps handle logins yet. Add its token to IF_LOGIN_API_TOKENS."
        return HTTPException(status.HTTP_502_BAD_GATEWAY, detail)
    code = status.HTTP_504_GATEWAY_TIMEOUT if isinstance(exc, OryxGateTimeoutError) else status.HTTP_502_BAD_GATEWAY
    return HTTPException(code, str(exc))


def _redirect_uri() -> str:
    if not settings.if_redirect_uri:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "IF_REDIRECT_URI is not set.")
    return settings.if_redirect_uri


@router.get("/status", response_model=LoginStatus)
async def login_status(
    admin: Pilot = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
    oryxgate: OryxGateClient = Depends(get_oryxgate_client),
) -> LoginStatus:
    """Who is signed in to Infinite Flight, and how much of the rate limit is in use."""
    try:
        data = await oryxgate.get_if_login_status()
    except OryxGateError as exc:
        raise _gateway_error(exc) from exc

    ids = [entry["pilot_id"] for entry in data["admins"]]
    rows = (await db.execute(select(Pilot).where(Pilot.id.in_(ids)))).scalars().all()
    pilots = {row.id: row for row in rows}
    admins = []
    for entry in data["admins"]:
        pilot = pilots.get(entry["pilot_id"])
        admins.append(
            AdminLogin.model_validate(
                {**entry, "callsign": pilot.callsign if pilot else None, "name": pilot.name if pilot else None}
            )
        )
    return LoginStatus.model_validate({**data, "you": admin.id, "admins": admins})


class RequestPoint(BaseModel):
    start: datetime
    requests: int
    peak: int


class RequestHistory(BaseModel):
    range: str
    bucket_seconds: int
    recorded_since: datetime | None = None
    points: list[RequestPoint]


@router.get("/history", response_model=RequestHistory)
async def request_history(
    range_name: Literal["30m", "1h", "12h", "24h", "7d", "30d", "365d"] = Query("30m", alias="range"),
    _admin: Pilot = Depends(get_current_admin),
    oryxgate: OryxGateClient = Depends(get_oryxgate_client),
) -> RequestHistory:
    """Requests to Infinite Flight over time, for the chart."""
    try:
        return RequestHistory.model_validate(await oryxgate.get_if_request_history(range_name))
    except OryxGateError as exc:
        raise _gateway_error(exc) from exc


@router.post("/login", response_model=LoginStart)
async def start_login(
    admin: Pilot = Depends(get_current_admin),
    oryxgate: OryxGateClient = Depends(get_oryxgate_client),
) -> LoginStart:
    """Start an Infinite Flight login for the signed-in admin, and nobody else."""
    try:
        return LoginStart.model_validate(await oryxgate.start_if_login(admin.id, _redirect_uri()))
    except OryxGateError as exc:
        raise _gateway_error(exc) from exc


@router.post("/callback")
async def complete_login(
    body: LoginCode,
    _admin: Pilot = Depends(get_current_admin),
    oryxgate: OryxGateClient = Depends(get_oryxgate_client),
) -> dict[str, bool]:
    """Finish the login Infinite Flight redirected back from."""
    try:
        await oryxgate.complete_if_login(body.code, body.state, _redirect_uri())
    except OryxGateError as exc:
        raise _gateway_error(exc) from exc
    return {"connected": True}
