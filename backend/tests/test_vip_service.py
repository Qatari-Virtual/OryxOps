"""Unit tests for VIP core service pure helpers (V1.4)."""

import unittest
from types import SimpleNamespace

from app.services.vip_service import (
    _renumber_legs,
    build_vip_simbrief_url,
    format_vip_callsign,
)


class TestVipServiceHelpers(unittest.TestCase):
    def test_amiri_callsign_heavy_and_standard(self):
        self.assertEqual(
            format_vip_callsign("AMIRI", "Q45632", is_heavy=True),
            "Amiri 45632 VA Heavy",
        )
        self.assertEqual(
            format_vip_callsign("AMIRI", "Q45632", is_heavy=False),
            "Amiri 45632 VA",
        )
        self.assertEqual(
            format_vip_callsign("AMIRI", "Q45632", is_heavy=True, callsign_suffix="AMIRI 8"),
            "Amiri 8 VA Heavy",
        )

    def test_executive_callsign(self):
        self.assertEqual(
            format_vip_callsign("EXECUTIVE", "QE4321", is_heavy=False),
            "NetJets 4321 QR",
        )
        self.assertEqual(
            format_vip_callsign("EXECUTIVE", "QE4321", is_heavy=False, callsign_suffix="QREX 2"),
            "NetJets 2 QR",
        )

    def test_vip_simbrief_url_uses_qaf_and_qqe(self):
        amiri_url = build_vip_simbrief_url(
            division="AMIRI",
            flight_number="Q45632",
            origin_icao="OTHH",
            destination_icao="LSGG",
            type_icao="B748",
            registration="A7-HBJ",
        )
        self.assertIn("airline=QAF", amiri_url)
        self.assertIn("fltnum=45632", amiri_url)
        self.assertIn("type=B748", amiri_url)
        self.assertIn("reg=A7-HBJ", amiri_url)

        exec_url = build_vip_simbrief_url(
            division="EXECUTIVE",
            flight_number="QE4321",
            origin_icao="LFPB",
            destination_icao="LIEO",
            type_icao="CL35",
        )
        self.assertIn("airline=QQE", exec_url)
        self.assertIn("type=CL35", exec_url)

    def test_renumber_legs_updates_virtual_schedule_ids(self):
        legs = [
            SimpleNamespace(leg_number=100, distance_nm=1800, schedule_id="v-vip-9-1"),
            SimpleNamespace(leg_number=200, distance_nm=1400, schedule_id=None),
            SimpleNamespace(leg_number=101, distance_nm=2590, schedule_id="v-vip-9-2"),
        ]
        total_nm = _renumber_legs(legs, mode="VIRTUAL", assignment_id=9)
        self.assertEqual(total_nm, 5790)
        self.assertEqual([l.leg_number for l in legs], [1, 2, 3])
        self.assertEqual(
            [l.schedule_id for l in legs],
            ["v-vip-9-1", "v-vip-9-2", "v-vip-9-3"],
        )


if __name__ == "__main__":
    unittest.main()
