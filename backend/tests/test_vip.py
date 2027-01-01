"""Smoke tests verifying VIP FastAPI routes mount cleanly on api_router (V1.6)."""

import unittest

from app.api.router import api_router


class TestVipRouterMounted(unittest.TestCase):
    def test_vip_pilot_and_admin_routes_exist(self):
        paths = {route.path for route in api_router.routes}
        expected = {
            "/vip/board",
            "/vip/contracts/{contract_id}/claim",
            "/vip/assignments/{assignment_id}",
            "/vip/assignments/{assignment_id}/fuel-stops",
            "/vip/assignments/{assignment_id}/fuel-stops/{leg_id}",
            "/vip/assignments/{assignment_id}/depart",
            "/vip/assignments/{assignment_id}/cancel",
            "/vip/assignments/{assignment_id}/pirep-suggestion",
            "/vip/assignments/{assignment_id}/pirep",
            "/vip/assignments/{assignment_id}/sync",
            "/vip/assignments/{assignment_id}/feedback",
            "/vip/admin/overview",
            "/vip/admin/generator/run",
            "/vip/admin/contracts",
            "/vip/admin/fleet",
            "/vip/admin/fleet/{fleet_id}",
            "/vip/admin/fleet/{fleet_id}/force-release",
            "/vip/admin/airports",
            "/vip/admin/airports/{icao}",
            "/vip/admin/settings",
            "/vip/admin/settings/{setting_key}",
            "/vip/admin/feedback",
        }
        missing = expected - paths
        self.assertEqual(missing, set(), f"Missing VIP routes: {sorted(missing)}")


if __name__ == "__main__":
    unittest.main()
