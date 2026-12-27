import asyncio
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock

from fastapi import HTTPException

from app.core.access import (
    ADMIN_CALLSIGNS,
    CARGO_FULL_ADMIN_CALLSIGNS,
    resolve_access,
)
from app.core.dependencies import (
    get_current_admin,
    get_current_cargo_admin,
    get_current_staff,
    is_cargo_full_admin,
    is_staff,
)


class _FakeResult:
    def __init__(self, rows):
        self._rows = rows

    def scalars(self):
        return self

    def all(self):
        return list(self._rows)

    def scalar_one_or_none(self):
        return self._rows[0] if self._rows else None


def _make_db(*, staff_rows=(), permission_rows=(), has_award_9=False):
    """Return a mock AsyncSession serving staff_roles, permissions, and awards_granted."""
    db = AsyncMock()
    responses = [
        _FakeResult(staff_rows),
        _FakeResult(permission_rows),
        _FakeResult([1] if has_award_9 else []),
    ]
    db.execute = AsyncMock(side_effect=responses)
    return db


class TestResolveAccess(unittest.TestCase):
    def test_constants_match_policy(self):
        self.assertEqual(ADMIN_CALLSIGNS, frozenset({"QRV001", "QRV002", "QRV003", "QRV004"}))
        self.assertEqual(
            CARGO_FULL_ADMIN_CALLSIGNS,
            frozenset({"QRV001", "QRV002", "QRV003", "QRV004", "QRV005"}),
        )

    def test_four_global_admins_have_full_access(self):
        for cs in ("QRV001", "QRV002", "QRV003", "QRV004", " qrv002 "):
            pilot = SimpleNamespace(id=1, callsign=cs)
            db = _make_db()
            access = asyncio.run(resolve_access(db, pilot))
            self.assertTrue(access.is_admin)
            self.assertTrue(access.is_executive)
            self.assertTrue(access.is_staff)
            self.assertTrue(access.can_manage_rates)
            self.assertTrue(access.can_manage_cargo_admin)
            self.assertTrue(access.has_pilot_access)
            self.assertTrue(access.has_award_9)

    def test_qrv005_is_cargo_full_admin_and_staff_but_not_global_admin(self):
        pilot = SimpleNamespace(id=5, callsign="QRV005")
        db = _make_db()
        access = asyncio.run(resolve_access(db, pilot))
        self.assertFalse(access.is_admin)
        self.assertFalse(access.is_executive)
        self.assertFalse(access.can_manage_rates)
        self.assertTrue(access.can_manage_cargo_admin)
        self.assertTrue(access.is_staff)
        self.assertTrue(access.has_pilot_access)

    def test_staff_from_staff_roles_gets_pilot_access_without_award_9(self):
        # Covers staff like QRV018 / QRV131 who have staff_roles rows but no Award 9
        pilot = SimpleNamespace(id=18, callsign="QRV018")
        staff_rows = [SimpleNamespace(level="Staff", role_name="Route Coordinator ")]
        db = _make_db(staff_rows=staff_rows, has_award_9=False)
        access = asyncio.run(resolve_access(db, pilot))
        self.assertTrue(access.is_staff)
        self.assertTrue(access.has_pilot_access)
        self.assertFalse(access.has_award_9)
        self.assertFalse(access.is_admin)
        self.assertFalse(access.is_executive)
        self.assertFalse(access.can_manage_cargo_admin)
        self.assertEqual(access.staff_level, "Staff")
        self.assertEqual(len(access.staff_roles), 1)
        self.assertEqual(access.staff_roles[0].role_name, "Route Coordinator")

    def test_multiple_staff_roles_picks_highest_level_and_keeps_all(self):
        # Mirrors user_id=1249 having two staff_roles rows
        pilot = SimpleNamespace(id=1249, callsign="QRV131")
        staff_rows = [
            SimpleNamespace(level="Staff", role_name="Social Media Coordinator"),
            SimpleNamespace(level="Manager", role_name="Marketing Manager"),
        ]
        db = _make_db(staff_rows=staff_rows, has_award_9=False)
        access = asyncio.run(resolve_access(db, pilot))
        self.assertTrue(access.is_staff)
        self.assertTrue(access.has_pilot_access)
        self.assertTrue(access.can_manage_cargo_admin)
        self.assertEqual(access.staff_level, "Manager")
        self.assertEqual(
            [r.role_name for r in access.staff_roles],
            ["Social Media Coordinator", "Marketing Manager"],
        )

    def test_db_executive_role_is_staff_not_global_admin(self):
        pilot = SimpleNamespace(id=735, callsign="QRV735")
        staff_rows = [SimpleNamespace(level="Executive", role_name="Chief Human Resources Officer")]
        db = _make_db(staff_rows=staff_rows, has_award_9=False)
        access = asyncio.run(resolve_access(db, pilot))
        self.assertTrue(access.is_staff)
        self.assertTrue(access.has_pilot_access)
        self.assertEqual(access.staff_level, "Executive")
        self.assertFalse(access.is_admin)
        self.assertFalse(access.is_executive)
        self.assertFalse(access.can_manage_rates)
        self.assertTrue(access.can_manage_cargo_admin)

    def test_permissions_table_does_not_grant_global_admin(self):
        pilot = SimpleNamespace(id=200, callsign="QRV200")
        db = _make_db(permission_rows=["admin", "OpsManage"], has_award_9=False)
        access = asyncio.run(resolve_access(db, pilot))
        self.assertFalse(access.is_admin)
        self.assertFalse(access.is_staff)
        self.assertFalse(access.has_pilot_access)
        self.assertEqual(sorted(access.permissions), ["admin", "opsmanage"])

    def test_regular_pilot_with_award_9(self):
        pilot = SimpleNamespace(id=500, callsign="QRV500")
        db = _make_db(has_award_9=True)
        access = asyncio.run(resolve_access(db, pilot))
        self.assertFalse(access.is_admin)
        self.assertFalse(access.is_staff)
        self.assertTrue(access.has_award_9)
        self.assertTrue(access.has_pilot_access)
        self.assertIsNone(access.staff_level)

    def test_regular_pilot_without_award_9_denied(self):
        pilot = SimpleNamespace(id=501, callsign="QRV501")
        db = _make_db(has_award_9=False)
        access = asyncio.run(resolve_access(db, pilot))
        self.assertFalse(access.has_pilot_access)
        self.assertFalse(access.is_staff)
        self.assertFalse(access.is_admin)


class TestDependencies(unittest.TestCase):
    def test_is_staff_helper_uses_staff_roles(self):
        pilot = SimpleNamespace(id=18, callsign="QRV018")
        db = _make_db(staff_rows=[SimpleNamespace(level="Staff", role_name="Recruiter")])
        self.assertTrue(asyncio.run(is_staff(db, pilot)))

    def test_get_current_admin_allows_only_four(self):
        for cs in ("QRV001", "QRV002", "QRV003", "QRV004"):
            p = SimpleNamespace(id=1, callsign=cs)
            self.assertIs(asyncio.run(get_current_admin(pilot=p)), p)
        for cs in ("QRV005", "QRV008", "QRV018", "QRV131"):
            p = SimpleNamespace(id=9, callsign=cs)
            with self.assertRaises(HTTPException) as ctx:
                asyncio.run(get_current_admin(pilot=p))
            self.assertEqual(ctx.exception.status_code, 403)

    def test_get_current_staff_denies_non_staff(self):
        pilot = SimpleNamespace(id=501, callsign="QRV501")
        db = _make_db()
        with self.assertRaises(HTTPException) as ctx:
            asyncio.run(get_current_staff(pilot=pilot, db=db))
        self.assertEqual(ctx.exception.status_code, 403)

    def test_cargo_full_admin_helper(self):
        self.assertTrue(is_cargo_full_admin(SimpleNamespace(callsign="QRV005")))
        self.assertFalse(is_cargo_full_admin(SimpleNamespace(callsign="QRV008")))
        pilot = SimpleNamespace(id=5, callsign="QRV005")
        self.assertIs(asyncio.run(get_current_cargo_admin(pilot=pilot, db=_make_db())), pilot)

        # Manager and Executive in staff_roles pass get_current_cargo_admin
        mgr = SimpleNamespace(id=29, callsign="QRV029")
        mgr_db = AsyncMock()
        mgr_db.execute = AsyncMock(return_value=_FakeResult([29]))
        self.assertIs(asyncio.run(get_current_cargo_admin(pilot=mgr, db=mgr_db)), mgr)

        # Staff level only is denied full cargo admin
        staff = SimpleNamespace(id=18, callsign="QRV018")
        staff_db = AsyncMock()
        staff_db.execute = AsyncMock(return_value=_FakeResult([]))
        with self.assertRaises(HTTPException) as ctx:
            asyncio.run(get_current_cargo_admin(pilot=staff, db=staff_db))
        self.assertEqual(ctx.exception.status_code, 403)


if __name__ == "__main__":
    unittest.main()
