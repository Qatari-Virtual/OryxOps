"""My Statistics (docs/my-statistics-spec.md), on the staff statistics fixtures."""

from __future__ import annotations

import unittest
from datetime import date
from unittest.mock import patch

from app.api.my_statistics import router
from app.core.dependencies import get_current_access
from tests import test_staff_stats_api as fixtures


class Access:
    def __init__(self, allowed: bool):
        self.has_pilot_access = allowed


class MyStatisticsTests(unittest.TestCase):
    # Borrow the fixtures without inheriting, which would run the staff tests again.
    setUp = fixtures.StaffStatsTestCase.setUp
    tearDown = fixtures.StaffStatsTestCase.tearDown
    _add_pireps = fixtures.StaffStatsTestCase._add_pireps
    _add_rows = fixtures.StaffStatsTestCase._add_rows
    make_client = fixtures.StaffStatsTestCase.make_client

    def get(self, pilot_id: int = 2, allowed: bool = True, **params):
        client = self.make_client(pilot_id=pilot_id)
        client.app.include_router(router, prefix="/api")
        client.app.dependency_overrides[get_current_access] = lambda: Access(allowed)
        with patch("app.api.my_statistics._utc_today", return_value=date(2026, 12, 30)):
            return client.get("/api/v1/me/statistics", params=params)

    def test_counts_only_the_pilots_own_accepted_flights(self):
        body = self.get().json()
        # Rows 2, 4 and 11; the pending and rejected ones are left out.
        self.assertEqual(body["flights"], 3)
        self.assertEqual(body["credited_hours"], 5.5)
        self.assertEqual(body["top_routes"][0], {"departure": "OTHH", "arrival": "EGLL", "flights": 3, "return_flights": 2})
        self.assertEqual((body["routes"], body["airports"]), (1, 2))
        self.assertEqual(body["top_aircraft"], [{"name": "Airbus A359", "flights": 3}])
        self.assertEqual(body["top_registrations"], [{"name": "A7-APA", "flights": 3}])
        self.assertEqual(body["longest"]["hours"], 2.0)
        self.assertEqual(body["shortest"]["hours"], 1.5)

    def test_period_and_months(self):
        body = self.get(period="last_30_days").json()
        self.assertEqual(body["flights"], 2)
        all_time = self.get().json()["months"]
        self.assertEqual([m["month"] for m in all_time], ["2026-11", "2026-12"])
        self.assertEqual([m["flights"] for m in all_time], [1, 2])

    def test_no_flights(self):
        body = self.get(pilot_id=5).json()
        self.assertEqual(body["flights"], 0)
        self.assertIsNone(body["longest"])
        self.assertEqual(body["months"], [])

    def test_refuses_unknown_period_and_no_access(self):
        self.assertEqual(self.get(period="forever").status_code, 400)
        self.assertEqual(self.get(allowed=False).status_code, 403)


if __name__ == "__main__":
    unittest.main()
