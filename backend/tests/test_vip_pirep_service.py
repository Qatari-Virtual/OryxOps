"""Unit tests for VIP Royal Smoothness scoring (V1.5)."""

import unittest

from app.services.vip_pirep_service import compute_royal_smoothness


class TestRoyalSmoothness(unittest.TestCase):
    def test_perfect_royal_smoothness_seal(self):
        res = compute_royal_smoothness(
            landing_fpms=[120, 150],
            on_time=True,
            all_legs_completed=True,
            target_fpm=180,
            max_allowed_fpm=400,
        )
        self.assertEqual(res["smoothness_score"], 5.00)
        self.assertEqual(res["landing_component"], 2.50)
        self.assertEqual(res["discipline_component"], 2.50)
        self.assertTrue(res["royal_seal_awarded"])

    def test_pro_rated_landing_between_target_and_max(self):
        res = compute_royal_smoothness(
            landing_fpms=[290],
            on_time=True,
            all_legs_completed=True,
            target_fpm=180,
            max_allowed_fpm=400,
        )
        self.assertFalse(res["royal_seal_awarded"])
        self.assertGreater(res["landing_component"], 0.50)
        self.assertLess(res["landing_component"], 2.50)
        self.assertEqual(res["avg_landing_fpm"], 290)

    def test_hard_landing_comfort_penalty(self):
        res = compute_royal_smoothness(
            landing_fpms=[460],
            on_time=True,
            all_legs_completed=True,
            target_fpm=180,
            max_allowed_fpm=400,
        )
        self.assertEqual(res["landing_component"], 0.00)
        self.assertEqual(res["smoothness_score"], 2.50)
        self.assertFalse(res["royal_seal_awarded"])

    def test_missing_telemetry_gives_neutral_score(self):
        res = compute_royal_smoothness(
            landing_fpms=[],
            on_time=True,
            all_legs_completed=True,
        )
        self.assertIsNone(res["avg_landing_fpm"])
        self.assertEqual(res["landing_component"], 2.00)
        self.assertEqual(res["smoothness_score"], 4.50)


if __name__ == "__main__":
    unittest.main()
