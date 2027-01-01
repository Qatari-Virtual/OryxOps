"""Unit tests for VIP Briefing PDF generation & new routes."""

import unittest
from datetime import datetime
from types import SimpleNamespace

from app.api.router import api_router
from app.services.vip_pdf_service import build_vip_briefing_pdf_bytes


class TestVipPdfAndNewRoutes(unittest.TestCase):
    def test_briefing_pdf_returns_valid_pdf_bytes(self):
        assignment = SimpleNamespace(
            id=42,
            flight_number="Q45632",
            callsign_used="Amiri 45632 VA Heavy",
            type_icao="B748",
            mode="VIRTUAL",
            status="PLANNED",
            total_nm=5180,
            total_legs=2,
            deadline_at=datetime(2027, 1, 8, 12, 0),
            contract=SimpleNamespace(
                division="AMIRI",
                title="Geneva Summit Delegation",
                briefing_text="Official state flight to Geneva.",
                multiplier=1.5,
            ),
            fleet=SimpleNamespace(registration="A7-HBJ"),
            profile=SimpleNamespace(if_livery_hint="Amiri Flight BBJ"),
            legs=[
                SimpleNamespace(
                    leg_number=1,
                    origin_icao="OTHH",
                    destination_icao="LSGG",
                    distance_nm=2590,
                    is_fuel_stop=False,
                    fbo_stand_note="Executive remote apron.",
                ),
                SimpleNamespace(
                    leg_number=2,
                    origin_icao="LSGG",
                    destination_icao="OTHH",
                    distance_nm=2590,
                    is_fuel_stop=False,
                    fbo_stand_note="Amiri Royal Apron.",
                ),
            ],
        )
        pdf = build_vip_briefing_pdf_bytes(assignment)
        self.assertTrue(pdf.startswith(b"%PDF"))
        self.assertGreater(len(pdf), 800)

    def test_pdf_and_cleanup_routes_mounted(self):
        paths = {route.path for route in api_router.routes}
        self.assertIn("/vip/assignments/{assignment_id}/briefing.pdf", paths)
        self.assertIn("/vip/admin/cleanup/run", paths)


if __name__ == "__main__":
    unittest.main()
