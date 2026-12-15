"""SSO sign-in tests. Run from the repository root: python -m pytest tests/backend"""

import base64
import hashlib
import json
import sys
import time
from pathlib import Path
from types import SimpleNamespace
from urllib.parse import parse_qs, urlsplit

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi import FastAPI
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend"))

from app.api.endpoints import auth, sso  # noqa: E402
from app.core.config import settings  # noqa: E402
from app.core.database import get_db  # noqa: E402
from app.core.security import decode_access_token  # noqa: E402

ISSUER = "https://auth.example.test"
FRONTEND = "https://ops.example.test"
REDIRECT = "https://api.example.test/api/auth/sso/callback"
KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)


class FakeDb:
    def __init__(self, pilot):
        self.pilot = pilot

    async def execute(self, _query):
        return SimpleNamespace(scalar_one_or_none=lambda: self.pilot)


class Issuer:
    """Stands in for the identity service."""

    def __init__(self):
        self.claims: dict = {}
        self.token_status = 200
        self.token_form: dict = {}

    def __call__(self, request: httpx.Request) -> httpx.Response:
        if request.url.path == "/oauth/jwks":
            jwk = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(KEY.public_key()))
            return httpx.Response(200, json={"keys": [{**jwk, "kid": "k1"}]})
        self.token_form = {k: v[0] for k, v in parse_qs(request.content.decode()).items()}
        now = int(time.time())
        claims = {"iss": ISSUER, "aud": "oryxops", "sub": "7", "iat": now, "exp": now + 900}
        id_token = jwt.encode({**claims, **self.claims}, KEY, algorithm="RS256", headers={"kid": "k1"})
        return httpx.Response(self.token_status, json={"id_token": id_token})


@pytest.fixture
def env(monkeypatch):
    for name, value in {
        "sso_issuer": ISSUER,
        "sso_client_id": "oryxops",
        "sso_client_secret": "test-secret",
        "sso_redirect_uri": REDIRECT,
        "sso_frontend_url": FRONTEND,
        "sso_session_minutes": 480,
    }.items():
        monkeypatch.setattr(settings, name, value)

    issuer = Issuer()
    state = SimpleNamespace(issuer=issuer, pilot=SimpleNamespace(id=7, status=1))
    app = FastAPI()
    app.include_router(sso.router, prefix="/api")

    async def fake_http():
        async with httpx.AsyncClient(transport=httpx.MockTransport(issuer)) as client:
            yield client

    app.dependency_overrides[sso.get_http_client] = fake_http
    app.dependency_overrides[get_db] = lambda: FakeDb(state.pilot)
    state.client = TestClient(app, base_url="https://api.example.test", follow_redirects=False)
    return state


def start(env):
    response = env.client.get("/api/auth/sso/login")
    query = {k: v[0] for k, v in parse_qs(urlsplit(response.headers["location"]).query).items()}
    return response, query


def finish(env, query, **claims):
    env.issuer.claims = {"nonce": query["nonce"], **claims}
    return env.client.get("/api/auth/sso/callback", params={"code": "abc", "state": query["state"]})


def error_of(response):
    location = response.headers["location"]
    assert location.startswith(f"{FRONTEND}/login?")
    return parse_qs(urlsplit(location).query)["sso_error"][0]


def test_config_reports_enabled_and_logout_target(env):
    assert env.client.get("/api/auth/sso/config").json() == {
        "enabled": True,
        "logout_url": f"{ISSUER}/logout",
        "post_logout_redirect_uri": f"{FRONTEND}/",
    }


def test_disabled_without_secret(env, monkeypatch):
    monkeypatch.setattr(settings, "sso_client_secret", "")
    assert env.client.get("/api/auth/sso/config").json()["enabled"] is False
    assert env.client.get("/api/auth/sso/login").status_code == 404
    assert env.client.get("/api/auth/sso/callback").status_code == 404


def test_login_redirects_with_pkce_and_protected_cookie(env):
    response, query = start(env)
    assert response.status_code == 302
    assert response.headers["location"].startswith(f"{ISSUER}/oauth/authorize?")
    assert query["client_id"] == "oryxops"
    assert query["redirect_uri"] == REDIRECT
    assert query["scope"] == "openid profile email"
    assert query["code_challenge_method"] == "S256"
    assert query["state"] and query["nonce"] and query["code_challenge"]
    cookie = response.headers["set-cookie"].lower()
    assert "httponly" in cookie and "secure" in cookie and "samesite=lax" in cookie


def test_callback_issues_session_in_fragment(env):
    _, query = start(env)
    response = finish(env, query)
    location = urlsplit(response.headers["location"])
    assert f"{location.scheme}://{location.netloc}{location.path}" == f"{FRONTEND}/auth/sso"
    assert location.query == ""
    fragment = parse_qs(location.fragment)
    payload = decode_access_token(fragment["token"][0])
    assert payload["sub"] == "7"
    assert 0 < payload["exp"] - time.time() <= 480 * 60
    assert fragment["id_token"][0]

    verifier = env.issuer.token_form["code_verifier"]
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=")
    assert challenge.decode() == query["code_challenge"]
    assert env.issuer.token_form["client_secret"] == "test-secret"


def test_state_mismatch_is_rejected(env):
    start(env)
    response = env.client.get("/api/auth/sso/callback", params={"code": "abc", "state": "wrong"})
    assert error_of(response) == "expired"


def test_missing_cookie_is_rejected(env):
    response = env.client.get("/api/auth/sso/callback", params={"code": "abc", "state": "x"})
    assert error_of(response) == "expired"


def test_provider_error_is_reported(env):
    start(env)
    response = env.client.get("/api/auth/sso/callback", params={"error": "access_denied"})
    assert error_of(response) == "denied"


@pytest.mark.parametrize(
    "claims",
    [
        {"nonce": "other"},
        {"aud": "another-app"},
        {"iss": "https://evil.example.test"},
        {"exp": 1},
        {"sub": "not-a-number"},
    ],
)
def test_bad_id_token_is_rejected(env, claims):
    _, query = start(env)
    assert error_of(finish(env, query, **claims)) == "failed"


def test_failed_exchange_is_rejected(env):
    _, query = start(env)
    env.issuer.token_status = 400
    assert error_of(finish(env, query)) == "failed"


@pytest.mark.parametrize("pilot", [None, SimpleNamespace(id=7, status=0)])
def test_inactive_or_unknown_pilot_is_rejected(env, pilot):
    env.pilot = pilot
    _, query = start(env)
    assert error_of(finish(env, query)) == "inactive"


def test_access_log_redacts_code_and_state():
    record = SimpleNamespace(args=("1.2.3.4", "GET", "/api/auth/sso/callback?code=abc&state=xyz", "1.1", 302))
    assert sso.RedactSsoQuery().filter(record) is True
    assert record.args[2] == "/api/auth/sso/callback?[redacted]"


def test_password_login_is_gone():
    app = FastAPI()
    app.include_router(auth.router, prefix="/api")
    body = {"email": "pilot@example.test", "password": "x"}
    assert TestClient(app).post("/api/auth/login", json=body).status_code == 404
