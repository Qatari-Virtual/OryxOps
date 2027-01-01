"""Unit tests for VIP Contract Generator (V1.3)."""

import random
import unittest
from types import SimpleNamespace

from app.services.vip_contract_generator import (
    build_amiri_route,
    build_deterministic_brief,
    build_executive_charter_route,
    compute_distance_nm,
    rank_meets_minimum,
    suggest_tech_stops_for_route,
)


class TestVipRankGuard(unittest.TestCase):
    def test_rank_hierarchy(self):
        self.assertTrue(rank_meets_minimum("Ruby", "Ruby"))
        self.assertTrue(rank_meets_minimum("Sapphire", "Ruby"))
        self.assertTrue(rank_meets_minimum("Oryx", "Sapphire"))
        self.assertFalse(rank_meets_minimum("Gold", "Ruby"))
        self.assertFalse(rank_meets_minimum("Ruby", "Sapphire"))
        self.assertFalse(rank_meets_minimum("Emerald", "Oryx"))
        self.assertTrue(rank_meets_minimum("Oryx Ambassador", "Oryx"))


class TestVipRouteAndTechStops(unittest.TestCase):
    def setUp(self):
        self.coords = {
            "OTHH": (25.2731, 51.6081),
            "LSGG": (46.2381, 6.1089),
            "EGLL": (51.4700, -0.4543),
            "KJFK": (40.6413, -73.7781),
            "EINN": (52.7020, -8.9248),
            "CYQX": (48.9369, -54.5681),
            "LPLA": (38.7618, -27.0908),
            "LFPB": (48.9694, 2.4414),
        }
        self.dests = [
            SimpleNamespace(icao="LSGG"),
            SimpleNamespace(icao="EGLL"),
            SimpleNamespace(icao="KJFK"),
        ]
        self.tech_stops = [
            SimpleNamespace(icao="EINN"),
            SimpleNamespace(icao="CYQX"),
            SimpleNamespace(icao="LPLA"),
        ]

    def test_amiri_round_trip_starts_and_ends_at_othh(self):
        legs = build_amiri_route(
            self.dests, self.coords, multi_stop=False, rng=random.Random(42)
        )
        self.assertEqual(len(legs), 2)
        self.assertEqual(legs[0]["origin"], "OTHH")
        self.assertEqual(legs[-1]["dest"], "OTHH")
        self.assertGreater(legs[0]["nm"], 1000)

    def test_amiri_state_tour_has_three_legs(self):
        legs = build_amiri_route(
            self.dests, self.coords, multi_stop=True, rng=random.Random(7)
        )
        self.assertEqual(len(legs), 3)
        self.assertEqual(legs[0]["origin"], "OTHH")
        self.assertEqual(legs[-1]["dest"], "OTHH")

    def test_executive_charter_single_leg_from_tail_fbo(self):
        legs = build_executive_charter_route(
            "LFPB", self.dests, self.coords, max_range_nm=3200, rng=random.Random(1)
        )
        self.assertEqual(len(legs), 1)
        self.assertEqual(legs[0]["origin"], "LFPB")
        self.assertNotEqual(legs[0]["dest"], "LFPB")

    def test_tech_stop_suggested_for_long_leg(self):
        dist = compute_distance_nm("OTHH", "KJFK", self.coords)
        legs = [{"leg": 1, "origin": "OTHH", "dest": "KJFK", "nm": dist}]
        stops = suggest_tech_stops_for_route(
            legs, self.tech_stops, fuel_stop_trigger_nm=3200, coords=self.coords
        )
        self.assertTrue(len(stops) >= 1)
        self.assertIn(stops[0], {"EINN", "CYQX", "LPLA"})

    def test_no_tech_stop_when_within_range(self):
        dist = compute_distance_nm("OTHH", "LSGG", self.coords)
        legs = [{"leg": 1, "origin": "OTHH", "dest": "LSGG", "nm": dist}]
        stops = suggest_tech_stops_for_route(
            legs, self.tech_stops, fuel_stop_trigger_nm=6200, coords=self.coords
        )
        self.assertEqual(stops, [])

    def test_deterministic_brief_contains_callsign_rule(self):
        legs = [{"leg": 1, "origin": "OTHH", "dest": "LSGG", "nm": 2590}]
        title, brief = build_deterministic_brief(
            "AMIRI", "ROUND_TRIP", "OTHH", "OTHH", legs, "Office of the Amiri Diwan"
        )
        self.assertIn("Amiri", title + brief)
        self.assertIn("OTHH", brief)


if __name__ == "__main__":
    unittest.main()
