"""Analytics figures (docs/staff-operations-spec.md section 6), on the statistics fixtures."""

from __future__ import annotations

import unittest
from datetime import datetime, timezone
from unittest.mock import AsyncMock

from app.api.staff_analytics import router as analytics_router
from app.api.staff_ops import get_oryxgate_client
from app.schemas.flight_log import AircraftFlightLogData, FlightLogFlight, FlightLogPilotTime
from app.services.oryxgate import OryxGateError
from tests.test_staff_stats_api import StaffStatsTestCase


class AnalyticsTests(StaffStatsTestCase):
    def make_client(self, pilot_id: int = 1, callsign: str = "QRV900"):
        client = super().make_client(pilot_id, callsign)
        client.app.include_router(analytics_router, prefix="/api")
        self.gateway = AsyncMock()
        client.app.dependency_overrides[get_oryxgate_client] = lambda: self.gateway
        return client

    def test_staff_only(self):
        response = self.stats("/routes/airport-weekday", pilot_id=5)
        self.assertEqual(response.status_code, 403)

    def test_airport_by_weekday_counts_a_shared_flight_once(self):
        items = self.stats("/routes/airport-weekday").json()["items"]
        othh = next(item for item in items if item["airport"] == "OTHH")
        # 10, 15, 18, 23 and 25 December.
        self.assertEqual(sum(othh["weekdays"]), 5)

    def test_type_filter_offers_filed_types_and_applies(self):
        names = [t["id"] for t in self.stats("/aircraft-types").json()["items"]]
        self.assertEqual(sorted(names), [10, 11])
        items = self.stats("/routes/airport-weekday", aircraft_type_id=11).json()["items"]
        self.assertEqual(sum(sum(i["weekdays"]) for i in items), 3)

    def test_route_map_places_routes(self):
        body = self.stats("/routes/map").json()
        route = next(i for i in body["items"] if (i["departure"], i["arrival"]) == ("OTHH", "EGLL"))
        # Two flights out and one back, on one line.
        self.assertEqual((route["flights"], route["return_flights"]), (3, 1))
        self.assertNotIn(("EGLL", "OTHH"), [(i["departure"], i["arrival"]) for i in body["items"]])
        self.assertGreater(route["from"][0], 50)  # longitude first
        self.assertEqual(self.stats("/routes/map", hour_from=6, hour_to=9).status_code, 400)

    def test_route_detail(self):
        body = self.stats("/routes/detail", departure="othh", arrival="egll").json()
        # Both directions of the route.
        self.assertEqual(sum(day["flights"] for day in body["history"]), 3)
        self.assertEqual({p["callsign"]: p["flights"] for p in body["pilots"]}, {"QRV902": 2, "QRV903": 2})

    def test_pilot_detail_exposes_callsign_and_name_only(self):
        body = self.stats("/pilots/2/detail").json()
        self.assertEqual((body["callsign"], body["name"]), ("QRV902", "Pilot Two"))
        self.assertEqual(sum(day["flights"] for day in body["days"]), 2)
        self.assertNotIn("email", body)
        self.assertEqual(self.stats("/pilots/999/detail").status_code, 404)

    def test_inactive_pilots_flew_only_in_the_previous_period(self):
        self.assertEqual(self.stats("/pilots/inactive").json()["items"], [])
        items = self.stats("/pilots/inactive", airport="EGLL", **{"from": "2026-12-26"}).json()["items"]
        self.assertEqual([item["callsign"] for item in items], ["QRV903"])

    def test_aircraft_days_include_idle_aircraft(self):
        items = self.stats("/aircraft/pirep-days").json()["items"]
        flown = {item["registration"]: sum(d["flights"] for d in item["days"]) for item in items}
        self.assertEqual(flown["A7-APB"], 0)
        self.assertEqual(flown["A7-BFA"], 1)

    def test_aircraft_flights_name_pilots_by_callsign_and_are_not_cached(self):
        client = self.make_client()
        self.gateway.get_aircraft_flight_log.return_value = AircraftFlightLogData(
            aircraft_id="x", registration="A7-APA", page=1, page_size=25, total_count=1, total_pages=1,
            fetched_at=datetime(2026, 12, 30, tzinfo=timezone.utc),
            flights=[
                FlightLogFlight(
                    origin_icao="OTHH", destination_icao="EGLL", status="Completed", flight_time_minutes=90,
                    actual_departure_utc=datetime(2026, 12, 29, tzinfo=timezone.utc),
                    pilot_flight_times=[FlightLogPilotTime(user_id="nobody", flight_time_seconds=3600)],
                )
            ],
        )
        response = client.get("/api/v1/staff/stats/aircraft/A7-APA/flights")
        self.assertEqual(response.headers["cache-control"], "no-store")
        self.assertEqual(response.json()["flights"][0]["pilots"][0]["callsign"], "Unknown pilot")
        self.gateway.get_aircraft_flight_log.side_effect = OryxGateError("secret flight data")
        failed = client.get("/api/v1/staff/stats/aircraft/A7-APA/flights")
        self.assertEqual(failed.status_code, 503)
        self.assertNotIn("secret", failed.text)


# Only this module's tests run here, not the inherited statistics suite.
for _name in [n for n in dir(StaffStatsTestCase) if n.startswith("test_") and n not in AnalyticsTests.__dict__]:
    setattr(AnalyticsTests, _name, None)
del StaffStatsTestCase

if __name__ == "__main__":
    unittest.main()
