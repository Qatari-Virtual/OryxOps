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
    OryxGateMeta,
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


class FakeAsyncDB:
    """Minimal async DB stub returning pre-configured query result batches in order."""

    def __init__(self, *, aircraft=None, schedules=None, bookings=None):
        self._batches = [
            aircraft or [],
            schedules or [],
            bookings or [],
        ]
        self._index = 0
        self.executed_statements = []

    async def execute(self, statement):
        self.executed_statements.append(statement)
        if self._index < len(self._batches):
            items = self._batches[self._index]
            self._index += 1
        else:
            items = []
        return _FakeResult(items)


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


def _db_aircraft(
    *,
    id: int,
    registration: str,
    icao: str,
    name: str,
    liveryname: str = "Qatar Airways",
    current_airport: str = "OTHH",
    home_base: str = "OTHH",
    if_aircraft_id: str | None = None,
):
    return SimpleNamespace(
        id=id,
        registration=registration,
        if_aircraft_id=if_aircraft_id,
        current_airport=current_airport,
        home_base=home_base,
        aircraft_type=SimpleNamespace(
            icao=icao,
            name=name,
            liveryname=liveryname,
        ),
    )


def _db_schedule(
    *,
    id: int,
    aircraft_id: int,
    departure: str,
    arrival: str,
    flight_number: str,
    scheduled_departure: datetime,
    scheduled_arrival: datetime,
    status: str = "approved",
    actual_arrival: datetime | None = None,
):
    return SimpleNamespace(
        id=id,
        aircraft_id=aircraft_id,
        departure=departure,
        arrival=arrival,
        flight_number=flight_number,
        scheduled_departure=scheduled_departure,
        scheduled_arrival=scheduled_arrival,
        status=status,
        actual_arrival=actual_arrival,
    )


def _db_booking(
    *,
    id: int,
    schedule_id: int,
    status: str = "booked",
    departure_pilot_id: int | None = 42,
    arrival_pilot_id: int | None = None,
    released_at: datetime | None = None,
    released_by: int | None = None,
):
    return SimpleNamespace(
        id=id,
        schedule_id=schedule_id,
        status=status,
        departure_pilot_id=departure_pilot_id,
        arrival_pilot_id=arrival_pilot_id,
        released_at=released_at,
        released_by=released_by,
    )


class AvailabilityApiTests(unittest.TestCase):
    def test_modules_use_oryxgate_and_never_call_infinite_flight_directly(self):
        base = pathlib.Path(__file__).resolve().parents[1] / "app"
        for rel in ("api/fleet_ops.py", "services/availability.py"):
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

    def test_excludes_aircraft_with_claimed_next_route(self):
        now = datetime.now(timezone.utc)
        mock_client = AsyncMock()
        mock_client.get_live_fleet.return_value = LiveFleetData(
            meta=OryxGateMeta(cached=False, timestamp="2026-12-17T12:00:00Z"),
            aircraft=[
                LiveAircraft(
                    aircraft_id="if-1",
                    registration="A7-APA",
                    state="PARKED",
                    is_on_ground=True,
                    is_stopped=False,
                ),
                LiveAircraft(
                    aircraft_id="if-2",
                    registration="A7-APB",
                    state="PARKED",
                    is_on_ground=True,
                    is_stopped=False,
                ),
            ],
        )
        mock_client.get_stopped_fleet.return_value = StoppedFleetData(
            count=0,
            stopped_aircraft=[],
        )

        db = FakeAsyncDB(
            aircraft=[
                _db_aircraft(id=1, registration="A7-APA", icao="A359", name="Airbus A350-900", current_airport="OTHH"),
                _db_aircraft(id=2, registration="A7-APB", icao="A359", name="Airbus A350-900", current_airport="OTHH"),
            ],
            schedules=[
                _db_schedule(
                    id=10,
                    aircraft_id=1,
                    departure="OTHH",
                    arrival="EGLL",
                    flight_number="QR001",
                    scheduled_departure=now + timedelta(hours=1),
                    scheduled_arrival=now + timedelta(hours=8),
                ),
                _db_schedule(
                    id=20,
                    aircraft_id=2,
                    departure="OTHH",
                    arrival="OMDB",
                    flight_number="QR1002",
                    scheduled_departure=now + timedelta(hours=2),
                    scheduled_arrival=now + timedelta(hours=3),
                ),
            ],
            bookings=[
                _db_booking(id=100, schedule_id=10, status="booked", departure_pilot_id=55),
            ],
        )

        client = TestClient(_make_app(mock_client, db))
        res = client.get("/api/v1/fleet/available")

        self.assertEqual(res.status_code, 200)
        mock_client.get_live_fleet.assert_awaited_once()
        mock_client.get_stopped_fleet.assert_awaited_once()

        body = res.json()
        self.assertEqual(body["count"], 1)
        self.assertEqual(len(body["aircraft"]), 1)
        self.assertEqual(body["aircraft"][0]["registration"], "A7-APB")
        self.assertEqual(body["aircraft"][0]["next_schedule"]["flight_number"], "QR1002")
        self.assertFalse(body["aircraft"][0]["released_from_stopped"])

    def test_lists_only_aircraft_with_an_open_schedule(self):
        now = datetime.now(timezone.utc)

        def flight(id, aircraft_id, hours):
            departure = now + timedelta(hours=hours)
            return _db_schedule(
                id=id,
                aircraft_id=aircraft_id,
                departure="OTHH",
                arrival="EGLL",
                flight_number=f"QR{id}",
                scheduled_departure=departure,
                scheduled_arrival=departure + timedelta(hours=7),
            )

        # 1: no schedule, 2: overdue only, 3: overdue then upcoming, 4: being flown,
        # 5: released by a guard after departure, 6: released by its pilot after departure
        schedules = [
            flight(20, 2, -3),
            flight(30, 3, -3),
            flight(31, 3, 5),
            flight(40, 4, -3),
            flight(41, 4, 9),
            flight(50, 5, -3),
            flight(60, 6, -3),
        ]
        bookings = [
            _db_booking(id=1, schedule_id=40, status="dispatched"),
            _db_booking(id=2, schedule_id=50, status="released", released_at=now),
            _db_booking(id=3, schedule_id=60, status="released", released_at=now, released_by=42),
        ]
        registrations = [f"A7-AA{n}" for n in range(1, 7)]
        mock_client = AsyncMock()
        mock_client.get_live_fleet.return_value = LiveFleetData(
            aircraft=[LiveAircraft(aircraft_id=reg, registration=reg) for reg in registrations]
        )
        mock_client.get_stopped_fleet.return_value = StoppedFleetData(count=0, stopped_aircraft=[])
        db = FakeAsyncDB(
            aircraft=[
                _db_aircraft(id=n, registration=reg, icao="A359", name="Airbus A350-900")
                for n, reg in enumerate(registrations, start=1)
            ],
            schedules=schedules,
            bookings=bookings,
        )

        body = TestClient(_make_app(mock_client, db)).get("/api/v1/fleet/available").json()

        self.assertEqual(
            {a["registration"]: a["next_schedule"]["schedule_id"] for a in body["aircraft"]},
            {"A7-AA3": 31, "A7-AA5": 50},
        )

    def test_flags_aircraft_recently_released_from_stopped_tod(self):
        now = datetime.now(timezone.utc)
        mock_client = AsyncMock()
        mock_client.get_live_fleet.return_value = LiveFleetData(
            aircraft=[
                LiveAircraft(
                    aircraft_id="if-stopped",
                    registration="A7-BAB",
                    state="STOPPED",
                    is_on_ground=False,
                    is_stopped=True,
                ),
                LiveAircraft(
                    aircraft_id="if-parked",
                    registration="A7-APC",
                    state="PARKED",
                    is_on_ground=True,
                    is_stopped=False,
                ),
            ],
        )
        mock_client.get_stopped_fleet.return_value = StoppedFleetData(
            count=1,
            stopped_aircraft=[
                StoppedAircraft(
                    aircraft_id="if-stopped",
                    registration="A7-BAB",
                    stopped_at_tod=True,
                ),
            ],
        )

        db = FakeAsyncDB(
            aircraft=[
                _db_aircraft(id=1, registration="A7-BAB", icao="B77W", name="Boeing 777-300ER", current_airport="OTHH"),
                _db_aircraft(id=2, registration="A7-APC", icao="A321", name="Airbus A321neo", current_airport="OTHH"),
            ],
            schedules=[
                _db_schedule(
                    id=11,
                    aircraft_id=1,
                    departure="OTHH",
                    arrival="KJFK",
                    flight_number="QR701",
                    scheduled_departure=now + timedelta(hours=1),
                    scheduled_arrival=now + timedelta(hours=15),
                ),
                _db_schedule(
                    id=12,
                    aircraft_id=2,
                    departure="OTHH",
                    arrival="OMDB",
                    flight_number="QR1002",
                    scheduled_departure=now + timedelta(hours=1),
                    scheduled_arrival=now + timedelta(hours=2),
                ),
            ],
            bookings=[
                _db_booking(
                    id=101,
                    schedule_id=11,
                    status="released",
                    departure_pilot_id=None,
                    released_at=now - timedelta(minutes=10),
                    released_by=None,
                ),
            ],
        )

        client = TestClient(_make_app(mock_client, db))
        res = client.get("/api/v1/fleet/available")

        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertEqual(body["count"], 2)
        by_reg = {item["registration"]: item for item in body["aircraft"]}
        self.assertTrue(by_reg["A7-BAB"]["released_from_stopped"])
        self.assertFalse(by_reg["A7-APC"]["released_from_stopped"])

    def test_category_search_and_hub_filters(self):
        now = datetime.now(timezone.utc)
        mock_client = AsyncMock()
        mock_client.get_live_fleet.return_value = LiveFleetData(
            aircraft=[
                LiveAircraft(aircraft_id="if-w", registration="A7-ALA", state="PARKED", is_on_ground=True),
                LiveAircraft(aircraft_id="if-n", registration="A7-AHA", state="PARKED", is_on_ground=True),
                LiveAircraft(aircraft_id="if-c", registration="A7-BFA", state="PARKED", is_on_ground=True),
                LiveAircraft(aircraft_id="if-away", registration="A7-ALB", state="PARKED", is_on_ground=True),
            ],
        )
        mock_client.get_stopped_fleet.return_value = StoppedFleetData(count=0, stopped_aircraft=[])

        def _base_db():
            return FakeAsyncDB(
                aircraft=[
                    _db_aircraft(id=1, registration="A7-ALA", icao="A35K", name="Airbus A350-1000", current_airport="OTHH"),
                    _db_aircraft(id=2, registration="A7-AHA", icao="A21N", name="Airbus A321neo", current_airport="OTHH"),
                    _db_aircraft(
                        id=3,
                        registration="A7-BFA",
                        icao="B77F",
                        name="Boeing 777F",
                        liveryname="Qatar Airways Cargo",
                        current_airport="OTHH",
                    ),
                    _db_aircraft(id=4, registration="A7-ALB", icao="A35K", name="Airbus A350-1000", current_airport="EGLL"),
                ],
                schedules=[
                    _db_schedule(
                        id=n,
                        aircraft_id=n,
                        departure="OTHH",
                        arrival="OMDB",
                        flight_number="QR1002",
                        scheduled_departure=now + timedelta(hours=1),
                        scheduled_arrival=now + timedelta(hours=2),
                    )
                    for n in range(1, 5)
                ],
                bookings=[],
            )

        # Category: Widebody
        res_wide = TestClient(_make_app(mock_client, _base_db())).get("/api/v1/fleet/available?category=Widebody")
        self.assertEqual(res_wide.status_code, 200)
        self.assertEqual([a["registration"] for a in res_wide.json()["aircraft"]], ["A7-ALA", "A7-ALB"])

        # Category: Narrowbody
        res_narrow = TestClient(_make_app(mock_client, _base_db())).get("/api/v1/fleet/available?category=Narrowbody")
        self.assertEqual(res_narrow.status_code, 200)
        self.assertEqual([a["registration"] for a in res_narrow.json()["aircraft"]], ["A7-AHA"])

        # Category: Cargo
        res_cargo = TestClient(_make_app(mock_client, _base_db())).get("/api/v1/fleet/available?category=Cargo")
        self.assertEqual(res_cargo.status_code, 200)
        self.assertEqual([a["registration"] for a in res_cargo.json()["aircraft"]], ["A7-BFA"])

        # Search by registration
        res_search_reg = TestClient(_make_app(mock_client, _base_db())).get("/api/v1/fleet/available?search=A7-BFA")
        self.assertEqual(res_search_reg.status_code, 200)
        self.assertEqual([a["registration"] for a in res_search_reg.json()["aircraft"]], ["A7-BFA"])

        # Search by ICAO
        res_search_icao = TestClient(_make_app(mock_client, _base_db())).get("/api/v1/fleet/available?search=A21N")
        self.assertEqual(res_search_icao.status_code, 200)
        self.assertEqual([a["registration"] for a in res_search_icao.json()["aircraft"]], ["A7-AHA"])

        # Hub filter (OTHH)
        res_hub = TestClient(_make_app(mock_client, _base_db())).get("/api/v1/fleet/available?hub=OTHH")
        self.assertEqual(res_hub.status_code, 200)
        self.assertEqual([a["registration"] for a in res_hub.json()["aircraft"]], ["A7-ALA", "A7-AHA", "A7-BFA"])

    def test_oryxgate_timeout_returns_504_and_error_returns_502(self):
        mock_timeout = AsyncMock()
        mock_timeout.get_live_fleet.side_effect = OryxGateTimeoutError("timeout")
        res_504 = TestClient(_make_app(mock_timeout, FakeAsyncDB())).get("/api/v1/fleet/available")
        self.assertEqual(res_504.status_code, 504)

        mock_err = AsyncMock()
        mock_err.get_live_fleet.side_effect = OryxGateError("upstream down")
        res_502 = TestClient(_make_app(mock_err, FakeAsyncDB())).get("/api/v1/fleet/available")
        self.assertEqual(res_502.status_code, 502)
