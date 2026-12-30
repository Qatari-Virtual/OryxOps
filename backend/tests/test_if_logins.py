"""OryxOps reads the shared Infinite Flight logins but only OryxGate renews them (TASK-7.18)."""

from __future__ import annotations

import unittest
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from fastapi import HTTPException

from app.api.endpoints import if_live
from app.services import if_live_client
from app.services.if_live_client import IFLiveAuthError, get_if_client
from app.services.oryxgate import OryxGateError

MODULE = "app.services.if_live_client"


def _login(pilot_id: int, minutes: int, **extra):
    expires = datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(minutes=minutes)
    row = {"pilot_id": pilot_id, "access_token": f"access-{pilot_id}", "is_valid": True, "expires_at": expires}
    return SimpleNamespace(**{**row, **extra})


class IfLoginTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.gate = SimpleNamespace(get_live_fleet=AsyncMock())
        gate_context = AsyncMock()
        gate_context.__aenter__.return_value = self.gate
        patcher = patch(f"{MODULE}.OryxGateClient", return_value=gate_context)
        patcher.start()
        self.addCleanup(patcher.stop)

    def logins(self, *reads):
        """What the login table holds on the first read, the second read and so on."""
        patcher = patch(f"{MODULE}._read_logins", AsyncMock(side_effect=[list(read) for read in reads]))
        patcher.start()
        self.addCleanup(patcher.stop)

    async def test_uses_the_login_that_lasts_longest(self):
        self.logins([_login(1, 5), _login(2, 25)])
        self.assertEqual((await get_if_client()).access_token, "access-2")
        self.gate.get_live_fleet.assert_not_awaited()

    async def test_prefers_the_pilots_own_login(self):
        self.logins([_login(1, 5), _login(2, 25)])
        self.assertEqual((await get_if_client(1)).access_token, "access-1")

    async def test_needs_the_pilots_own_login_when_asked_for_it(self):
        self.logins([_login(2, 25)])
        with self.assertRaises(IFLiveAuthError):
            await get_if_client(1)

    async def test_never_borrows_another_admins_login(self):
        self.logins([_login(1, -10), _login(2, 25)], [_login(1, -10), _login(2, 25)])
        with self.assertRaises(IFLiveAuthError) as caught:
            await get_if_client(1)
        self.assertIn("Try again shortly", caught.exception.detail)

    async def test_oryxgate_renews_the_pilots_own_login(self):
        self.logins([_login(1, -10), _login(2, 25)], [_login(1, 30, access_token="renewed"), _login(2, 25)])
        self.assertEqual((await get_if_client(1)).access_token, "renewed")
        self.gate.get_live_fleet.assert_awaited_once()

    async def test_staff_see_why_their_login_does_not_work(self):
        self.logins([_login(1, -10)], [_login(1, -10)])
        with self.assertRaises(HTTPException) as caught:
            await if_live._get_if_client(SimpleNamespace(id=1))
        self.assertEqual(caught.exception.status_code, 401)
        self.assertIn("Try again shortly", caught.exception.detail)

    async def test_skips_broken_and_unfinished_logins(self):
        self.logins([_login(1, 25, is_valid=False), _login(2, 25, access_token="pending:a:b"), _login(3, 5)])
        self.assertEqual((await get_if_client()).access_token, "access-3")

    async def test_oryxgate_renews_expired_logins(self):
        self.logins([_login(1, -10)], [_login(1, 30, access_token="renewed")])
        self.assertEqual((await get_if_client()).access_token, "renewed")
        self.gate.get_live_fleet.assert_awaited_once()

    async def test_says_so_when_nothing_could_be_renewed(self):
        self.gate.get_live_fleet.side_effect = OryxGateError("down")
        self.logins([_login(1, -10)], [_login(1, -10)])
        with self.assertRaises(IFLiveAuthError):
            await get_if_client()

    async def test_does_not_bother_oryxgate_when_nobody_is_signed_in(self):
        self.logins([])
        with self.assertRaises(IFLiveAuthError):
            await get_if_client()
        self.gate.get_live_fleet.assert_not_awaited()

    def test_nothing_here_can_exchange_or_refresh_a_token(self):
        for name in ("refresh_access_token", "exchange_authorization_code", "IFTokenManager"):
            self.assertFalse(hasattr(if_live_client, name), name)
