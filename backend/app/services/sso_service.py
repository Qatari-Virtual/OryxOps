"""OpenID Connect client for Sign In With Qatari Virtual. See docs/sso-spec.md."""

import base64
import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode

import httpx
import jwt as pyjwt

from app.core.config import settings

FLOW_TTL_SECONDS = 600
_FLOW_PURPOSE = "sso_flow"


def is_enabled() -> bool:
    return all(
        (
            settings.sso_client_id,
            settings.sso_client_secret,
            settings.sso_redirect_uri,
            settings.sso_frontend_url,
        )
    )


def issuer() -> str:
    return settings.sso_issuer.rstrip("/")


def frontend_url() -> str:
    return settings.sso_frontend_url.rstrip("/")


def start_login() -> tuple[str, str]:
    """Return the authorize URL and the signed value to keep until the callback."""
    state = secrets.token_urlsafe(24)
    nonce = secrets.token_urlsafe(24)
    verifier = secrets.token_urlsafe(64)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest())
    query = urlencode(
        {
            "response_type": "code",
            "client_id": settings.sso_client_id,
            "redirect_uri": settings.sso_redirect_uri,
            "scope": "openid profile email",
            "state": state,
            "nonce": nonce,
            "code_challenge": challenge.rstrip(b"=").decode(),
            "code_challenge_method": "S256",
        }
    )
    flow = pyjwt.encode(
        {
            "purpose": _FLOW_PURPOSE,
            "state": state,
            "nonce": nonce,
            "verifier": verifier,
            "exp": datetime.now(timezone.utc) + timedelta(seconds=FLOW_TTL_SECONDS),
        },
        settings.secret_key,
        algorithm="HS256",
    )
    return f"{issuer()}/oauth/authorize?{query}", flow


def read_flow(value: str | None, state: str | None) -> dict | None:
    """Return the stored flow values if the cookie is valid and matches `state`."""
    if not value or not state:
        return None
    try:
        flow = pyjwt.decode(value, settings.secret_key, algorithms=["HS256"])
    except pyjwt.PyJWTError:
        return None
    if flow.get("purpose") != _FLOW_PURPOSE:
        return None
    if not secrets.compare_digest(state.encode(), flow["state"].encode()):
        return None
    return flow


async def finish_login(http: httpx.AsyncClient, code: str, flow: dict) -> tuple[dict, str]:
    """Exchange the code and return the verified claims and the raw ID token.

    Raises httpx.HTTPError, pyjwt.PyJWTError or ValueError on any failure.
    """
    response = await http.post(
        f"{issuer()}/oauth/token",
        data={
            "grant_type": "authorization_code",
            "code": code,
            "redirect_uri": settings.sso_redirect_uri,
            "code_verifier": flow["verifier"],
            "client_id": settings.sso_client_id,
            "client_secret": settings.sso_client_secret,
        },
    )
    response.raise_for_status()
    id_token = response.json().get("id_token")
    if not id_token:
        raise ValueError("no id_token in token response")

    jwks = (await http.get(f"{issuer()}/oauth/jwks")).raise_for_status().json()
    kid = pyjwt.get_unverified_header(id_token).get("kid")
    jwk = next((k for k in jwks.get("keys", []) if k.get("kid") == kid), None)
    if jwk is None:
        raise ValueError("unknown signing key")

    claims = pyjwt.decode(
        id_token,
        pyjwt.PyJWK(jwk, algorithm="RS256").key,
        algorithms=["RS256"],
        audience=settings.sso_client_id,
        issuer=issuer(),
        leeway=60,
        options={"require": ["exp", "iss", "aud", "sub"]},
    )
    if claims.get("nonce") != flow["nonce"]:
        raise ValueError("nonce mismatch")
    return claims, id_token
