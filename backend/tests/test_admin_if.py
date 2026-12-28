"""Admin page for Infinite Flight logins, proxied to OryxGate (TASK-7.18)."""

from __future__ import annotations

import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.admin_if import router
from app.api.fleet_ops import get_oryxgate_client
from app.core.database import get_db
from app.core.dependencies import get_current_pilot
from app.services.oryxgate import OryxGatePermissionError

ADMIN = SimpleNamespace(id=1, callsign="QRV001", name="Admin One")
PILOT = SimpleNamespace(id=50, callsign="QRV500", name="Pilot")
URI = "https://ops.example/oauth/if-callback"
BASE = "/v1/admin/infinite-flight"


def _entry(pilot_id: int, **extra):
    return {"pilot_id": pilot_id, "is_valid": True, "is_pending": False, "expires_at": "2026-12-28T12:00:00Z", **extra}


class AdminInfiniteFlightTests(unittest.TestCase):
    def setUp(self):
        self.gate = SimpleNamespace(
            get_if_login_status=AsyncMock(
                return_value={
                    "valid_admins": 1,
                    "total_admins": 2,
                    "effective_rpm_limit": 20,
                    "requests_last_minute": 7,
                    "admins": [_entry(1), _entry(2, is_valid=False, invalid_reason="invalid_grant")],
                }
            ),
            start_if_login=AsyncMock(return_value={"authorization_url": "https://if.example/authorize"}),
            complete_if_login=AsyncMock(return_value={"pilot_id": 1}),
            get_if_request_history=AsyncMock(
                return_value={"range": "24h", "bucket_seconds": 1800, "recorded_since": None, "points": []}
            ),
        )
        patcher = patch("app.api.admin_if.settings.if_redirect_uri", URI)
        patcher.start()
        self.addCleanup(patcher.stop)

    def client(self, pilot=ADMIN):
        rows = [ADMIN, SimpleNamespace(id=2, callsign="QRV002", name="Admin Two")]
        db = SimpleNamespace(
            execute=AsyncMock(return_value=SimpleNamespace(scalars=lambda: SimpleNamespace(all=lambda: rows)))
        )
        app = FastAPI()
        app.include_router(router)
        app.dependency_overrides[get_current_pilot] = lambda: pilot
        app.dependency_overrides[get_oryxgate_client] = lambda: self.gate
        app.dependency_overrides[get_db] = lambda: db
        return TestClient(app)

    def test_only_admins_get_in(self):
        api = self.client(PILOT)
        self.assertEqual(api.get(f"{BASE}/status").status_code, 403)
        self.assertEqual(api.post(f"{BASE}/login").status_code, 403)
        self.assertEqual(api.post(f"{BASE}/callback", json={"code": "c", "state": "s"}).status_code, 403)

    def test_status_names_the_admins(self):
        body = self.client().get(f"{BASE}/status").json()
        self.assertEqual(body["you"], 1)
        self.assertEqual(body["requests_last_minute"], 7)
        self.assertEqual([a["callsign"] for a in body["admins"]], ["QRV001", "QRV002"])
        self.assertEqual(body["admins"][1]["invalid_reason"], "invalid_grant")

    def test_login_is_for_the_signed_in_admin(self):
        res = self.client().post(f"{BASE}/login", json={"pilot_id": 99})
        self.assertEqual(res.json(), {"authorization_url": "https://if.example/authorize"})
        self.gate.start_if_login.assert_awaited_once_with(1, URI)

    def test_callback_completes_the_login(self):
        res = self.client().post(f"{BASE}/callback", json={"code": "c", "state": "s"})
        self.assertEqual(res.status_code, 200, res.text)
        self.gate.complete_if_login.assert_awaited_once_with("c", "s", URI)

    def test_history_passes_the_range_on(self):
        res = self.client().get(f"{BASE}/history?range=24h")
        self.assertEqual(res.json()["bucket_seconds"], 1800)
        self.gate.get_if_request_history.assert_awaited_once_with("24h")

    def test_history_is_admin_only_and_knows_its_ranges(self):
        self.assertEqual(self.client(PILOT).get(f"{BASE}/history").status_code, 403)
        self.assertEqual(self.client().get(f"{BASE}/history?range=2y").status_code, 422)

    def test_missing_gateway_permission_is_explained(self):
        self.gate.get_if_login_status.side_effect = OryxGatePermissionError("nope", status_code=403)
        res = self.client().get(f"{BASE}/status")
        self.assertEqual(res.status_code, 502)
        self.assertIn("IF_LOGIN_API_TOKENS", res.json()["detail"])


if __name__ == "__main__":
    unittest.main()
