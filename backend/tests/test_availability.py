from __future__ import annotations

import ast
import pathlib
import unittest
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.fleet_ops import get_oryxgate_client, router as fleet_ops_router
from app.core.database import get_db
from app.core.dependencies import get_current_pilot
from app.schemas.telemetry import (
    ActiveScheduleData,
    LiveAircraft,
    LiveFleetData,
    FleetSchedulesData,
    OrganizationScheduleData,
    PilotData,
    ScheduleCrewData,
    StoppedAircraft,
    StoppedFleetData,
)
from app.services.oryxgate import OryxGateError, OryxGateTimeoutError


class DummyPilot:
    id = 1
    callsign = "QRV101"


class _FakeScalars:
    def __init__(self, items):
        self._items = items

    def all(self):
        return list(self._items)


class _FakeResult:
    def __init__(self, items):
        self._items = items

    def scalars(self):
        return _FakeScalars(self._items)

    def scalar_one_or_none(self):
        return self._items[0] if self._items else None


class FakeAsyncDB:
    """Answers the Crew Center lookups for aircraft types and route durations."""

    def __init__(self, *, types=(), routes=()):
        self.types = list(types)
        self.routes = list(routes)

    async def execute(self, statement):
        name = statement.column_descriptions[0]["entity"].__name__
        return _FakeResult({"Aircraft": self.types, "Route": self.routes}.get(name, []))


def _make_app(mock_client, db: FakeAsyncDB) -> FastAPI:
    app = FastAPI()
    app.include_router(fleet_ops_router, prefix="/api")
    app.dependency_overrides[get_current_pilot] = lambda: DummyPilot()

    async def _override_client():
        yield mock_client

    async def _override_db():
        yield db

    app.dependency_overrides[get_oryxgate_client] = _override_client
    app.dependency_overrides[get_db] = _override_db
    return app


def _plane(registration, *, state="ON_GROUND", on_ground=True, stopped=False, livery="l-a359"):
    return LiveAircraft(
        aircraft_id=f"if-{registration}",
        registration=registration,
        livery_content_id=livery,
        state=state,
        is_on_ground=on_ground,
        is_stopped=stopped,
    )


def _leg(registration, sequence, departure="OTHH", arrival="LOWW", *, crew=(), status="Scheduled"):
    return OrganizationScheduleData(
        id=f"s-{registration}-{sequence}",
        aircraft_id=f"if-{registration}",
        registration=registration,
        callsign=f"QR{sequence}",
        origin_icao=departure,
        destination_icao=arrival,
        status=status,
        crew=[ScheduleCrewData(user_id=u) for u in crew],
        sequence=sequence,
    )


def _client(*, planes, schedules=(), stopped=()):
    client = AsyncMock()
    client.get_live_fleet.return_value = LiveFleetData(aircraft=list(planes))
    client.get_stopped_fleet.return_value = StoppedFleetData(
        count=len(stopped), stopped_aircraft=list(stopped)
    )
    client.get_fleet_schedules.return_value = FleetSchedulesData(schedules=list(schedules))
    return client


def _fetch(client, db=None):
    """The claimable part of the fleet: what Available Fleet shows."""
    app = _make_app(client, db or FakeAsyncDB())
    response = TestClient(app).get("/api/v1/fleet/live")
    assert response.status_code == 200, response.text
    return [item for item in response.json()["aircraft"] if item["trips"]]


class AvailabilityApiTests(unittest.TestCase):
    def test_modules_use_oryxgate_and_never_call_infinite_flight_directly(self):
        base = pathlib.Path(__file__).resolve().parents[1] / "app"
        for rel in ("api/fleet_ops.py", "services/availability.py", "services/live_fleet.py"):
            source = (base / rel).read_text(encoding="utf-8")
            tree = ast.parse(source)
            imported: list[str] = []
            for node in ast.walk(tree):
                if isinstance(node, ast.Import):
                    imported.extend(alias.name for alias in node.names)
                elif isinstance(node, ast.ImportFrom) and node.module:
                    imported.append(node.module)

            forbidden = (
                "if_live_client",
                "if_live_v2_client",
                "if_v2_client",
                "if_sync_service",
                "if_tracking_service",
            )
            for mod in imported:
                for banned in forbidden:
                    self.assertNotIn(banned, mod)
            self.assertNotIn("api.infiniteflight.com", source)

    def test_offers_round_trips_that_end_at_the_hub(self):
        client = _client(
            planes=[_plane("A7-APA"), _plane("A7-APB")],
            schedules=[
                _leg("A7-APA", 1, "OTHH", "KJFK", crew=["someone"]),
                _leg("A7-APA", 2, "KJFK", "OTHH", crew=["someone"]),
                _leg("A7-APA", 3, "OTHH", "LOWW"),
                _leg("A7-APA", 4, "LOWW", "OTHH"),
                _leg("A7-APA", 5, "OTHH", "EGLL"),
                _leg("A7-APA", 6, "EGLL", "OTHH", status="Cancelled"),
                _leg("A7-APA", 7, "OTHH", "OMDB"),
                _leg("A7-APA", 8, "OMDB", "OTHH"),
                # Only an outbound with no way home.
                _leg("A7-APB", 1, "OTHH", "LOWW"),
            ],
        )

        items = _fetch(client)

        self.assertEqual([i["registration"] for i in items], ["A7-APA"])
        trips = items[0]["trips"]
        self.assertEqual(
            [[leg["schedule_id"] for leg in trip["legs"]] for trip in trips],
            [["s-A7-APA-3", "s-A7-APA-4"], ["s-A7-APA-7", "s-A7-APA-8"]],
        )
        self.assertEqual(trips[0]["flights_ahead"], 2)
        self.assertEqual(trips[0]["legs"][0]["departure_city"], "Doha")

    def test_a_four_leg_rotation_home_is_one_trip(self):
        client = _client(
            planes=[_plane("A7BFA")],
            schedules=[
                _leg("A7BFA", 1, "OTHH", "WMKK"),
                _leg("A7BFA", 2, "WMKK", "UACC"),
                _leg("A7BFA", 3, "UACC", "VHHH"),
                _leg("A7BFA", 4, "VHHH", "OTHH"),
            ],
        )

        trips = _fetch(client)[0]["trips"]

        self.assertEqual([len(trip["legs"]) for trip in trips], [4])

    def test_says_how_many_flights_are_ahead_and_leaves_out_flying_and_retired(self):
        def pair(reg, first):
            return [_leg(reg, first, "OTHH", "LOWW"), _leg(reg, first + 1, "LOWW", "OTHH")]

        client = _client(
            planes=[
                _plane("A7-APA"),
                _plane("A7-APB"),
                _plane("A7-APC", state="IN_FLIGHT", on_ground=False),
                _plane("A7BFC"),
            ],
            schedules=[
                _leg("A7-APA", 1, crew=["x"]),
                *pair("A7-APA", 2),
                *pair("A7-APB", 1),
                *pair("A7-APC", 1),
                *pair("A7BFC", 1),
            ],
        )

        self.assertEqual(
            [(i["registration"], i["trips"][0]["flights_ahead"]) for i in _fetch(client)],
            [("A7-APA", 1), ("A7-APB", 0)],
        )

    def test_a_stopped_flight_is_offered_as_it_is(self):
        client = _client(
            planes=[_plane("A7-APA"), _plane("A7-APZ", state="STOPPED", on_ground=False, stopped=True)],
            schedules=[_leg("A7-APA", 1, "LOWW", "OTHH")],
            stopped=[
                StoppedAircraft(
                    aircraft_id="if-A7-APZ",
                    registration="A7-APZ",
                    stopped_at_tod=True,
                    stopped_display_time="7.0h ago",
                    stopped_duration_seconds=7 * 3600,
                    last_pilot=PilotData(username="Hamza"),
                    active_schedule=ActiveScheduleData(origin_icao="OTHH", destination_icao="LOWW", callsign="QR9"),
                )
            ],
        )

        items = _fetch(client)

        self.assertEqual([i["registration"] for i in items], ["A7-APA", "A7-APZ"])
        stopped = items[1]
        self.assertTrue(stopped["state"] == "stopped" and stopped["stopped_at_tod"])
        self.assertEqual((stopped["stopped_for"], stopped["last_pilot"]), ("7.0h ago", "Hamza"))
        self.assertIn("/hamza/", stopped["last_pilot_avatar_url"])
        self.assertEqual(stopped["trips"][0]["legs"][0]["flight_number"], "QR9")

    def test_hides_stopped_flights_that_cannot_be_taken_over_yet_or_anymore(self):
        def stopped(reg, hours, pilot="old"):
            return StoppedAircraft(
                registration=reg,
                stopped_duration_seconds=hours * 3600,
                last_pilot=PilotData(user_id=pilot),
                active_schedule=ActiveScheduleData(
                    id=f"s-{reg}-1", origin_icao="OTHH", destination_icao="LOWW"
                ),
            )

        regs = ["A7-NEW", "A7-OLD", "A7-GONE"]
        client = _client(
            planes=[_plane(r, state="STOPPED", on_ground=False, stopped=True) for r in regs],
            schedules=[
                _leg("A7-OLD", 1, crew=["old"]),
                # Its crew is no longer the pilot who stopped.
                _leg("A7-GONE", 1, crew=["rescuer"]),
            ],
            stopped=[stopped("A7-NEW", 5.9), stopped("A7-OLD", 6), stopped("A7-GONE", 30)],
        )

        self.assertEqual([i["registration"] for i in _fetch(client)], ["A7-OLD"])

    def test_adds_crew_center_type_and_route_duration(self):
        client = _client(planes=[_plane("A7-APA")], schedules=[_leg("A7-APA", 1, "LOWW", "OTHH")])
        db = FakeAsyncDB(
            types=[SimpleNamespace(ifliveryid="L-A359", icao="A359", name="Airbus A350-900", liveryname="Qatar Airways")],
            routes=[SimpleNamespace(dep="LOWW", arr="OTHH", fltnum="QR1", duration=20400)],
        )

        item = _fetch(client, db)[0]

        self.assertEqual(
            (item["aircraft_icao"], item["livery_name"], item["category"]),
            ("A359", "Qatar Airways", "Widebody"),
        )
        self.assertEqual(item["trips"][0]["legs"][0]["duration_seconds"], 20400)

    def test_oryxgate_timeout_returns_504_and_error_returns_502(self):
        mock_timeout = AsyncMock()
        mock_timeout.get_live_fleet.side_effect = OryxGateTimeoutError("timeout")
        res_504 = TestClient(_make_app(mock_timeout, FakeAsyncDB())).get("/api/v1/fleet/live")
        self.assertEqual(res_504.status_code, 504)

        mock_err = AsyncMock()
        mock_err.get_live_fleet.side_effect = OryxGateError("upstream down")
        res_502 = TestClient(_make_app(mock_err, FakeAsyncDB())).get("/api/v1/fleet/live")
        self.assertEqual(res_502.status_code, 502)
