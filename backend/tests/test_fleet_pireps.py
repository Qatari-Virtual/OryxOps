from __future__ import annotations

import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.fleet_ops import get_oryxgate_client, router
from app.core.dependencies import get_current_pilot
from app.schemas.fleet_pirep import FleetPirepFileData, FleetPirepFlightsData
from app.services.oryxgate import OryxGatePermissionError, OryxGateServerError

ME = "if-user-me"

FLIGHT = {
    "aircraft_id": "ac-1",
    "flight_id": "flt-1",
    "registration": "A7-BAA",
    "departure": "OTHH",
    "arrival": "EGLL",
    "date": "2026-12-30",
    "total_time": "05:09",
    "pilots": [
        {"if_user_id": ME.upper(), "callsign": "QRV001", "flight_time": "02:35", "multiplier": "200000", "status": "ready"},
        {"if_user_id": "other", "callsign": "QRV002", "flight_time": "02:34", "multiplier": "150000", "status": "filed"},
    ],
}


class FleetPirepTests(unittest.TestCase):
    def setUp(self):
        self.gateway = AsyncMock()
        self.gateway.get_fleet_pirep_flights.return_value = FleetPirepFlightsData.model_validate(
            {"flights": [FLIGHT]}
        )
        self.gateway.file_fleet_pirep.return_value = FleetPirepFileData(results=[])

    def client(self, ifuserid=ME):
        app = FastAPI()
        app.include_router(router, prefix="/api")
        app.dependency_overrides[get_current_pilot] = lambda: SimpleNamespace(id=1, ifuserid=ifuserid)
        app.dependency_overrides[get_oryxgate_client] = lambda: self.gateway
        return TestClient(app)

    def test_lists_the_pilots_own_flights(self):
        body = self.client().get("/api/v1/fleet/pireps").json()
        self.gateway.get_fleet_pirep_flights.assert_awaited_once_with(ME)
        [flight] = body["flights"]
        self.assertEqual([p["is_you"] for p in flight["pilots"]], [True, False])
        self.assertEqual((flight["departure_country"], flight["arrival_city"]), ("QA", "London"))
        self.assertNotIn("if_user_id", flight["pilots"][0])

    def test_unlinked_pilot_gets_nothing_and_cannot_file(self):
        client = self.client(ifuserid=None)
        self.assertEqual(client.get("/api/v1/fleet/pireps").json()["linked"], False)
        response = client.post("/api/v1/fleet/pireps", json={"aircraft_id": "ac-1", "flight_id": "flt-1"})
        self.assertEqual(response.status_code, 409)
        self.gateway.file_fleet_pirep.assert_not_awaited()

    def test_files_as_the_signed_in_pilot(self):
        response = self.client().post(
            "/api/v1/fleet/pireps",
            json={"aircraft_id": "ac-1", "flight_id": "flt-1", "if_user_id": "someone-else"},
        )
        self.assertEqual(response.status_code, 200)
        self.gateway.file_fleet_pirep.assert_awaited_once_with(
            if_user_id=ME, aircraft_id="ac-1", flight_id="flt-1"
        )

    def test_refusals_keep_their_status_and_failures_are_502(self):
        for error, expected in (
            (OryxGatePermissionError("Only a pilot of the flight can file it.", status_code=403), 403),
            (OryxGateServerError("boom", status_code=500), 502),
        ):
            self.gateway.file_fleet_pirep.side_effect = error
            response = self.client().post(
                "/api/v1/fleet/pireps", json={"aircraft_id": "ac-1", "flight_id": "flt-1"}
            )
            self.assertEqual(response.status_code, expected)
