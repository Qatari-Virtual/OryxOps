"""Sign In With Qatari Virtual routes. See docs/sso-spec.md."""

import logging
from datetime import timedelta
from urllib.parse import urlencode

import httpx
import jwt as pyjwt
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import RedirectResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.core.security import create_access_token
from app.models.live_models import Pilot
from app.services import sso_service

router = APIRouter(prefix="/auth/sso", tags=["auth"])
logger = logging.getLogger("uvicorn")

FLOW_COOKIE = "oryx_sso_flow"
_SENSITIVE_PATH = "/auth/sso/callback?"


class RedactSsoQuery(logging.Filter):
    """Keep authorization codes and states out of the uvicorn access log."""

    def filter(self, record: logging.LogRecord) -> bool:
        args = record.args
        if isinstance(args, tuple) and len(args) > 2 and _SENSITIVE_PATH in str(args[2]):
            path = str(args[2]).split("?", 1)[0]
            record.args = (*args[:2], f"{path}?[redacted]", *args[3:])
        return True


logging.getLogger("uvicorn.access").addFilter(RedactSsoQuery())


async def get_http_client():
    # Cloudflare rejects some default library User-Agents.
    async with httpx.AsyncClient(timeout=15, headers={"User-Agent": "OryxOps/1.0"}) as client:
        yield client


def require_enabled() -> None:
    if not sso_service.is_enabled():
        raise HTTPException(status_code=404, detail="SSO is not configured")


def _redirect(url: str) -> RedirectResponse:
    response = RedirectResponse(url, status_code=302)
    response.headers["Cache-Control"] = "no-store"
    response.headers["Referrer-Policy"] = "no-referrer"
    return response


def _finish(url: str) -> RedirectResponse:
    response = _redirect(url)
    response.delete_cookie(FLOW_COOKIE, path="/")
    return response


def _fail(code: str) -> RedirectResponse:
    query = urlencode({"sso_error": code})
    return _finish(f"{sso_service.frontend_url()}/login?{query}")


@router.get("/config")
async def sso_config():
    if not sso_service.is_enabled():
        return {"enabled": False, "logout_url": None, "post_logout_redirect_uri": None}
    return {
        "enabled": True,
        "logout_url": f"{sso_service.issuer()}/logout",
        "post_logout_redirect_uri": f"{sso_service.frontend_url()}/",
    }


@router.get("/login", dependencies=[Depends(require_enabled)])
async def sso_login():
    url, flow = sso_service.start_login()
    response = _redirect(url)
    response.set_cookie(
        FLOW_COOKIE,
        flow,
        max_age=sso_service.FLOW_TTL_SECONDS,
        path="/",
        httponly=True,
        secure=settings.sso_redirect_uri.startswith("https://"),
        samesite="lax",
    )
    return response


@router.get("/callback", dependencies=[Depends(require_enabled)])
async def sso_callback(
    request: Request,
    code: str | None = None,
    state: str | None = None,
    error: str | None = None,
    db: AsyncSession = Depends(get_db),
    http: httpx.AsyncClient = Depends(get_http_client),
):
    if error:
        return _fail("denied")

    flow = sso_service.read_flow(request.cookies.get(FLOW_COOKIE), state)
    if flow is None or not code:
        return _fail("expired")

    try:
        claims, id_token = await sso_service.finish_login(http, code, flow)
        pilot_id = int(claims["sub"])
    except (httpx.HTTPError, pyjwt.PyJWTError, ValueError) as exc:
        # The exception type only: messages can carry request details.
        logger.warning(f"SSO sign-in failed: {type(exc).__name__}")
        return _fail("failed")

    result = await db.execute(select(Pilot).where(Pilot.id == pilot_id))
    pilot = result.scalar_one_or_none()
    if pilot is None or pilot.status != 1:
        return _fail("inactive")

    token = create_access_token(
        data={"sub": str(pilot.id)},
        expires_delta=timedelta(minutes=settings.sso_session_minutes),
    )
    fragment = urlencode({"token": token, "id_token": id_token})
    return _finish(f"{sso_service.frontend_url()}/auth/sso#{fragment}")
