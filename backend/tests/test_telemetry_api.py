from __future__ import annotations

import ast
import pathlib
import unittest
from unittest.mock import AsyncMock

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.telemetry import get_oryxgate_client, router as telemetry_router
from app.core.dependencies import get_current_pilot
from app.schemas.telemetry import (
    ActiveScheduleData,
    FleetEventData,
    FleetEventsData,
    LiveAircraft,
    LiveFleetData,
    MultiplayerData,
    OryxGateMeta,
    PilotData,
    StoppedAircraft,
    StoppedFleetData,
    TelemetryData,
)
from app.services.oryxgate import OryxGateTimeoutError


class DummyPilot:
    id = 1
    callsign = "QRV101"


def _make_app(mock_client) -> FastAPI:
    app = FastAPI()
    app.include_router(telemetry_router, prefix="/api")
    app.dependency_overrides[get_current_pilot] = lambda: DummyPilot()

    async def _override_client():
        yield mock_client

    app.dependency_overrides[get_oryxgate_client] = _override_client
    return app


class TelemetryApiTests(unittest.TestCase):
    def test_telemetry_module_has_zero_direct_if_api_calls(self):
        telemetry_path = pathlib.Path(__file__).resolve().parents[1] / "app" / "api" / "telemetry.py"
        source = telemetry_path.read_text(encoding="utf-8")
        tree = ast.parse(source)
        imported_modules: list[str] = []
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                imported_modules.extend(alias.name for alias in node.names)
            elif isinstance(node, ast.ImportFrom) and node.module:
                imported_modules.append(node.module)

        forbidden = ("if_live_client", "if_live_v2_client", "if_v2_client", "if_sync_service", "if_tracking_service")
        for mod in imported_modules:
            for banned in forbidden:
                self.assertNotIn(banned, mod)
        self.assertNotIn("api.infiniteflight.com", source)

    def test_get_live_telemetry_enriches_flights_from_oryxgate(self):
        mock_client = AsyncMock()
        mock_client.get_live_fleet.return_value = LiveFleetData(
            total_aircraft=2,
            active_flights_count=1,
            stopped_aircraft_count=1,
            parked_aircraft_count=0,
            meta=OryxGateMeta(cached=True, cache_age_seconds=2.5, timestamp="2026-12-16T12:00:00Z"),
            aircraft=[
                LiveAircraft(
                    aircraft_id="ac-1",
                    registration="A7-APA",
                    state="IN_FLIGHT",
                    is_on_ground=False,
                    is_stopped=False,
                    is_actively_flying=True,
                    telemetry=TelemetryData(
                        latitude=25.2609,
                        longitude=51.5651,
                        altitude=36000,
                        ground_speed=480.0,
                        heading=135.0,
                        vertical_speed=0.0,
                    ),
                    multiplayer=MultiplayerData(is_in_multiplayer=True, flight_id="fl-1", callsign="QTR101"),
                    pilot=PilotData(user_id="p-1", username="PilotOne"),
                    active_schedule=ActiveScheduleData(
                        id="sched-1",
                        callsign="QTR101",
                        origin_icao="OTHH",
                        destination_icao="EGLL",
                    ),
                ),
                LiveAircraft(
                    aircraft_id="ac-2",
                    registration="A7-APC",
                    state="STOPPED",
                    is_on_ground=False,
                    is_stopped=True,
                    is_actively_flying=False,
                    telemetry=TelemetryData(
                        latitude=51.1537,
                        longitude=-0.1821,
                        altitude=12000,
                        ground_speed=0.0,
                        heading=260.0,
                    ),
                    multiplayer=MultiplayerData(is_in_multiplayer=True, flight_id="fl-2", callsign="QTR003"),
                    pilot=PilotData(user_id="p-2", username="PilotTwo"),
                    active_schedule=ActiveScheduleData(
                        id="sched-2",
                        callsign="QTR003",
                        origin_icao="OTHH",
                        destination_icao="EGLL",
                    ),
                ),
                LiveAircraft(
                    aircraft_id="ac-3",
                    registration="A7-APD",
                    state="STOPPED",
                    is_on_ground=False,
                    is_stopped=True,
                    is_actively_flying=False,
                    telemetry=TelemetryData(
                        latitude=40.0,
                        longitude=20.0,
                        altitude=34000,
                        ground_speed=0.0,
                        heading=300.0,
                    ),
                    multiplayer=MultiplayerData(is_in_multiplayer=True, flight_id="fl-3", callsign="QTR004"),
                    pilot=PilotData(user_id="p-3", username="PilotThree"),
                    active_schedule=ActiveScheduleData(
                        id="sched-3",
                        callsign="QTR004",
                        origin_icao="OTHH",
                        destination_icao="EGLL",
                    ),
                ),
            ],
        )
        mock_client.get_stopped_fleet.return_value = StoppedFleetData(
            count=2,
            stopped_aircraft=[
                StoppedAircraft(aircraft_id="ac-2", registration="A7-APC", stopped_at_tod=True),
                StoppedAircraft(aircraft_id="ac-3", registration="A7-APD", stopped_at_tod=False),
            ],
        )

        client = TestClient(_make_app(mock_client))
        res = client.get("/api/v1/telemetry/live")

        self.assertEqual(res.status_code, 200)
        mock_client.get_live_fleet.assert_awaited_once_with(status=None)
        mock_client.get_stopped_fleet.assert_awaited_once()
        body = res.json()
        self.assertEqual(body["total_aircraft"], 2)
        self.assertEqual(len(body["flights"]), 3)

        first, second, third = body["flights"]
        self.assertEqual(first["callsign"], "QTR101")
        self.assertFalse(first["is_stopped_at_tod"])
        self.assertIsNotNone(first["route_progress_percent"])
        self.assertGreaterEqual(first["route_progress_percent"], 0.0)
        self.assertLessEqual(first["route_progress_percent"], 100.0)
        self.assertIsNotNone(first["tod_distance_nm"])
        self.assertIsNotNone(first["tod_eta_minutes"])
        self.assertIsNotNone(first["step_climb_advisory"])

        self.assertEqual(second["callsign"], "QTR003")
        self.assertTrue(second["is_stopped_at_tod"])

        self.assertEqual(third["callsign"], "QTR004")
        self.assertFalse(third["is_stopped_at_tod"])

    def test_get_acars_logs_filters_by_callsign_and_sorts_chronologically(self):
        mock_client = AsyncMock()
        mock_client.get_fleet_events.return_value = FleetEventsData(
            count=3,
            meta=OryxGateMeta(cached=False, timestamp="2026-12-16T12:10:00Z"),
            events=[
                FleetEventData(
                    event_id="evt-2",
                    event_type="STOPPED_TOD",
                    occurred_at="2026-12-16T12:05:00Z",
                    aircraft_id="ac-1",
                    registration="A7-APA",
                    flight_id="fl-1",
                    callsign="QTR101",
                    telemetry=TelemetryData(altitude=38000, ground_speed=0.0),
                ),
                FleetEventData(
                    event_id="evt-other",
                    event_type="TAKEOFF",
                    occurred_at="2026-12-16T12:01:00Z",
                    aircraft_id="ac-9",
                    registration="A7-APZ",
                    flight_id="fl-9",
                    callsign="QTR999",
                ),
                FleetEventData(
                    event_id="evt-1",
                    event_type="TAKEOFF",
                    occurred_at="2026-12-16T11:30:00Z",
                    aircraft_id="ac-1",
                    registration="A7-APA",
                    flight_id="fl-1",
                    callsign="qtr101",
                    telemetry=TelemetryData(altitude=1850, ground_speed=168.0),
                ),
            ],
        )

        client = TestClient(_make_app(mock_client))
        res = client.get("/api/v1/telemetry/acars/QTR101?since=2026-12-16T11:00:00Z&limit=50")

        self.assertEqual(res.status_code, 200)
        mock_client.get_fleet_events.assert_awaited_once_with(
            since="2026-12-16T11:00:00Z",
            limit=50,
        )
        body = res.json()
        self.assertEqual(body["callsign"], "QTR101")
        self.assertEqual(body["count"], 2)
        self.assertEqual([e["event_id"] for e in body["entries"]], ["evt-1", "evt-2"])
        self.assertEqual(body["entries"][0]["utc_time"], "11:30Z")

    def test_oryxgate_timeout_returns_504(self):
        mock_client = AsyncMock()
        mock_client.get_live_fleet.side_effect = OryxGateTimeoutError("OryxGate timed out")

        client = TestClient(_make_app(mock_client))
        res = client.get("/api/v1/telemetry/live")

        self.assertEqual(res.status_code, 504)
