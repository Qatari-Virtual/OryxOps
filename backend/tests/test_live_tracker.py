from __future__ import annotations

import unittest
from types import SimpleNamespace
from unittest.mock import patch

from fastapi import HTTPException

from app.api.endpoints import if_live as tracker
from app.services.oryxgate import OryxGateConnectionError


class FakeResult:
    def __init__(self, value):
        self.value = value

    def scalar_one_or_none(self):
        return self.value


class FakeDatabase:
    def __init__(self, booking):
        self.booking = booking

    async def execute(self, statement):
        return FakeResult(self.booking)


class FakeGate:
    def __init__(self, pilot, flight_plan=None, route=None, history=None):
        self.pilot = pilot
        self.flight_plan = flight_plan or SimpleNamespace(
            waypoints=[], items=[]
        )
        self.route = route or SimpleNamespace(points=[])
        self.history = history or SimpleNamespace(flights=[])
        self.route_requested = False

    async def __aenter__(self):
        return self

    async def __aexit__(self, exc_type, exc, tb):
        return None

    async def get_pilot(self, identifier):
        return self.pilot

    async def get_pilot_flights(self, identifier, limit=20):
        return self.history

    async def get_flight_plan(self, flight_id, session_id=None):
        return self.flight_plan

    async def get_flight_route(self, flight_id, session_id=None):
        self.route_requested = True
        return self.route


class LiveTrackerTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        tracker._telemetry_cache.clear()

        aircraft_type = SimpleNamespace(name="A320")
        aircraft = SimpleNamespace(
            registration="A7-ABC",
            aircraft_type=aircraft_type,
        )
        schedule = SimpleNamespace(
            departure="DOH",
            arrival="LHR",
            flight_number="QRV-123",
            aircraft=aircraft,
        )
        pilot = SimpleNamespace(
            ifuserid="if-user-123",
            ifc="PilotCallsign",
        )
        self.booking = SimpleNamespace(
            schedule=schedule,
            departure_pilot=pilot,
        )
        self.db = FakeDatabase(self.booking)
        self.airports = {
            "DOH": {"lat": 25.273, "lon": 51.564},
            "LHR": {"lat": 51.470, "lon": -0.454},
        }

    async def call_endpoint(self, gate):
        with (
            patch.object(tracker, "OryxGateClient", return_value=gate),
            patch(
                "app.services.if_live_v2_client.IFLiveV2Client",
                return_value=SimpleNamespace(is_mock=False),
            ),
            patch.object(
                tracker, "get_airports_db", return_value=self.airports
            ),
        ):
            return await tracker.if_track_booking(123, self.db)

    def make_active_pilot(self, callsign="QRV123", telemetry=None):
        current_flight = SimpleNamespace(
            flight_id="flight-123",
            registration="A7-ABC",
            callsign=callsign,
            telemetry=telemetry,
        )
        return SimpleNamespace(
            name="Test Pilot",
            callsign="PILOT",
            current_flight=current_flight,
        )

    def make_history(self):
        return SimpleNamespace(
            flights=[
                SimpleNamespace(
                    flight_id="flight-123",
                    session_id="session-456",
                )
            ]
        )

    async def test_no_active_flight_returns_inactive(self):
        pilot = SimpleNamespace(
            name="Test Pilot",
            callsign="PILOT",
            current_flight=None,
        )
        gate = FakeGate(pilot)

        result = await self.call_endpoint(gate)

        self.assertFalse(result["active"])
        self.assertFalse(result["mock"])
        self.assertIn("No matching active flight", result["message"])
        self.assertNotIn(123, tracker._telemetry_cache)

    async def test_unmatched_flight_returns_inactive(self):
        pilot = self.make_active_pilot(callsign="UNRELATED")
        plan = SimpleNamespace(waypoints=["DOH", "DXB"], items=[])
        gate = FakeGate(
            pilot,
            flight_plan=plan,
            history=self.make_history(),
        )

        result = await self.call_endpoint(gate)

        self.assertFalse(result["active"])
        self.assertFalse(gate.route_requested)
        self.assertNotIn(123, tracker._telemetry_cache)

    async def test_successful_tracking_preserves_zero_track(self):
        telemetry = SimpleNamespace(
            latitude=40.0,
            longitude=-20.0,
            altitude=35000,
            ground_speed=450,
            vertical_speed=0,
            heading=270,
        )
        pilot = self.make_active_pilot(telemetry=telemetry)

        point = SimpleNamespace(
            latitude=40.0,
            longitude=-20.0,
            altitude=35000,
            track=0.0,
            ground_speed=450,
            date="2026-12-15T12:00:00Z",
        )
        route = SimpleNamespace(points=[point])
        plan = SimpleNamespace(waypoints=["DOH", "LHR"], items=[])

        gate = FakeGate(
            pilot,
            flight_plan=plan,
            route=route,
            history=self.make_history(),
        )

        result = await self.call_endpoint(gate)

        self.assertTrue(result["active"])
        self.assertFalse(result["mock"])
        self.assertEqual(result["flightId"], "flight-123")
        self.assertEqual(result["sessionId"], "session-456")
        self.assertEqual(result["username"], "Test Pilot")
        self.assertEqual(result["latitude"], 40.0)
        self.assertEqual(result["altitude"], 35000)
        self.assertEqual(result["track"], 0.0)
        self.assertEqual(result["origin"], "DOH")
        self.assertEqual(result["destination"], "LHR")
        self.assertEqual(result["aircraft_reg"], "A7-ABC")
        self.assertEqual(len(result["flownRoute"]), 1)
        self.assertTrue(gate.route_requested)
        self.assertIn(123, tracker._telemetry_cache)

    async def test_missing_telemetry_and_empty_route_are_safe(self):
        pilot = self.make_active_pilot(telemetry=None)
        plan = SimpleNamespace(waypoints=["DOH", "LHR"], items=[])
        route = SimpleNamespace(points=[])

        gate = FakeGate(
            pilot,
            flight_plan=plan,
            route=route,
            history=self.make_history(),
        )

        result = await self.call_endpoint(gate)

        self.assertTrue(result["active"])
        self.assertIsNone(result["latitude"])
        self.assertIsNone(result["longitude"])
        self.assertEqual(result["altitude"], 0)
        self.assertIsNone(result["speed"])
        self.assertIsNone(result["heading"])
        self.assertIsNone(result["track"])
        self.assertEqual(result["flownRoute"], [])
        self.assertEqual(result["status"], "On the Ground")

    async def test_gateway_failure_returns_502_and_request_id(self):
        class FailingGate(FakeGate):
            async def get_pilot(self, identifier):
                raise OryxGateConnectionError(
                    "Gateway unavailable",
                    code="CONNECTION_ERROR",
                    request_id="request-test-123",
                )

        gate = FailingGate(pilot=None)

        with self.assertRaises(HTTPException) as caught:
            await self.call_endpoint(gate)

        self.assertEqual(caught.exception.status_code, 502)
        self.assertEqual(
            caught.exception.detail,
            "Live telemetry is temporarily unavailable.",
        )
        self.assertEqual(
            caught.exception.headers["X-OryxGate-Request-ID"],
            "request-test-123",
        )
        self.assertNotIn(123, tracker._telemetry_cache)


if __name__ == "__main__":
    unittest.main()
