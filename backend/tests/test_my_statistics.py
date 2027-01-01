"""My Statistics (docs/my-statistics-spec.md), on the flight-log fixtures."""

from __future__ import annotations

import unittest
from types import SimpleNamespace
from unittest.mock import patch

from app.api.my_statistics import router
from app.core.dependencies import get_current_access, get_current_pilot
from tests import test_flight_log_stats as fixtures

TODAY = fixtures.NOW.date()


class MyStatisticsTests(unittest.TestCase):
    # Borrow the fixtures without inheriting, which would run the staff tests again.
    setUp = fixtures.FlightLogBase.setUp
    tearDown = fixtures.FlightLogBase.tearDown
    gateway_client = fixtures.FlightLogBase.gateway_client

    def get(self, if_user_id=fixtures.CAPTAIN.upper(), allowed=True, **params):
        app = self.client.app
        app.include_router(router, prefix="/api")
        app.dependency_overrides[get_current_pilot] = lambda: SimpleNamespace(id=2, ifuserid=if_user_id)
        app.dependency_overrides[get_current_access] = lambda: SimpleNamespace(has_pilot_access=allowed)
        with patch("app.api.my_statistics._utc_today", return_value=TODAY):
            return self.client.get("/api/v1/me/statistics", params=params)

    def test_counts_only_the_pilots_own_fleet_flights(self):
        response = self.get()
        self.assertEqual(response.headers["cache-control"], "no-store")
        body = response.json()
        # f1, f2, f4 and f5; f3 was cancelled, the others have no captain.
        self.assertEqual((body["flights"], body["hours"]), (4, 15.0))
        self.assertEqual(
            body["top_routes"], [{"departure": "OTHH", "arrival": "EGLL", "flights": 4, "return_flights": 1}]
        )
        self.assertEqual(body["top_registrations"], [{"name": "A7-APA", "flights": 4}])
        self.assertEqual(body["top_aircraft"], [{"name": "Airbus A359", "flights": 4}])
        self.assertEqual((body["longest"]["hours"], body["shortest"]["hours"]), (5.0, 2.0))
        self.assertEqual([m["month"] for m in body["months"]], ["2026-11", "2026-12"])
        self.assertTrue(body["complete"])
        # Every day of the period, quiet ones included.
        self.assertEqual(len(body["days"]), 180)
        self.assertEqual(sum(day["flights"] for day in body["days"]), 4)
        self.assertEqual((body["departure_hours"][8], body["departure_hours"][23]), (3, 1))
        self.assertEqual(self.requests[0].url.path, "/api/v1/fleet/flights")

    def test_pilot_with_no_flights(self):
        body = self.get(if_user_id="someone-else").json()
        self.assertEqual((body["flights"], body["longest"], body["months"]), (0, None, []))

    def test_missing_aircraft_marks_the_figures_incomplete(self):
        self.sweep["complete"] = False
        self.sweep["missing_aircraft"] = [
            {"aircraft_id": "if-A7-APC", "registration": "A7-APC", "reason": "rate_limited"}
        ]
        self.assertFalse(self.get().json()["complete"])

    def test_unlinked_account_reads_no_flight_log(self):
        self.assertEqual(self.get(if_user_id=None).json(), {"linked": False})
        self.assertEqual(self.requests, [])

    def test_refusals(self):
        self.assertEqual(self.get(period="all").status_code, 400)
        self.assertEqual(self.get(allowed=False).status_code, 403)
        self.gateway_status = 500
        self.assertEqual(self.get().status_code, 503)


if __name__ == "__main__":
    unittest.main()
