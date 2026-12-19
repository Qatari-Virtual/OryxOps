from __future__ import annotations

import json
import unittest
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.guards import get_oryxgate_client, router as guards_router
from app.core.database import get_db
from app.core.dependencies import get_current_pilot
from app.models.guard_alert import GroundTakeoffMonitorState, StoppedFlightIncident
from app.models.live_models import LiveAircraft, LiveFlightBooking, LiveFlightSchedule, Pilot
from app.schemas.telemetry import ReleaseAircraftData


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


class FakeGuardsApiDB:
    def __init__(
        self,
        *,
        incidents=None,
        monitors=None,
        aircraft=None,
        pilots=None,
        schedules=None,
        bookings=None,
        staff_roles=None,
        permissions=None,
    ):
        self.incidents = incidents or []
        self.monitors = monitors or []
        self.aircraft = aircraft or []
        self.pilots = pilots or []
        self.schedules = schedules or []
        self.bookings = bookings or []
        self.staff_roles = staff_roles or []
        self.permissions = permissions or []
        self.committed = False

    async def execute(self, statement):
        sql = str(statement)
        if "FROM if_stopped_flight_incidents" in sql:
            return _FakeResult(self.incidents)
        if "FROM if_ground_takeoff_monitor_state" in sql:
            return _FakeResult(self.monitors)
        if "FROM live_aircraft" in sql:
            return _FakeResult(self.aircraft)
        if "FROM pilots" in sql:
            return _FakeResult(self.pilots)
        if "FROM live_flight_schedule" in sql:
            return _FakeResult(self.schedules)
        if "FROM live_flight_bookings" in sql:
            return _FakeResult(self.bookings)
        if "FROM staff_roles" in sql:
            return _FakeResult(self.staff_roles)
        if "FROM permissions" in sql:
            return _FakeResult(self.permissions)
        return _FakeResult([])

    async def commit(self):
        self.committed = True


def _make_app(mock_client, db: FakeGuardsApiDB, *, pilot: Pilot) -> FastAPI:
    app = FastAPI()
    app.include_router(guards_router, prefix="/api")
    app.dependency_overrides[get_current_pilot] = lambda: pilot

    async def _override_client():
        yield mock_client

    async def _override_db():
        yield db

    app.dependency_overrides[get_oryxgate_client] = _override_client
    app.dependency_overrides[get_db] = _override_db
    return app


class GuardsApiTests(unittest.TestCase):
    def test_get_guard_alerts_returns_active_alerts_with_countdowns(self):
        now = datetime.now(timezone.utc)
        inc = StoppedFlightIncident(
            schedule_id="sched-tod-1",
            aircraft_id="if-bab",
            registration="A7-BAB",
            callsign="QR701",
            origin_icao="OTHH",
            destination_icao="KJFK",
            original_crew_json=json.dumps(["if-user-7"]),
            stopped_since=(now - timedelta(minutes=18)).replace(tzinfo=None),
            lifecycle="StoppedAlert",
        )
        mon = GroundTakeoffMonitorState(
            schedule_id="sched-to-1",
            aircraft_id="if-apa",
            registration="A7-APA",
            callsign="QR001",
            origin_icao="OTHH",
            destination_icao="EGLL",
            parked_icao="OTHH",
            crew_json=json.dumps(["if-user-9"]),
            assigned_since=(now - timedelta(hours=7)).replace(tzinfo=None),
            takeoff_limit_hours=6,
            unassigned=False,
        )
        pilots = [
            Pilot(id=7, callsign="QRV007", ifuserid="if-user-7", discordid="111"),
            Pilot(id=9, callsign="QRV009", ifuserid="if-user-9", discordid="222"),
        ]
        aircraft = [
            LiveAircraft(id=1, aircraft_type_id=1, registration="A7-BAB", if_aircraft_id="if-bab", current_pilot_id=7),
            LiveAircraft(id=2, aircraft_type_id=1, registration="A7-APA", if_aircraft_id="if-apa", current_pilot_id=9),
        ]
        db = FakeGuardsApiDB(incidents=[inc], monitors=[mon], aircraft=aircraft, pilots=pilots)
        client = TestClient(_make_app(AsyncMock(), db, pilot=pilots[0]))

        res = client.get("/api/v1/guards/alerts")
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertEqual(body["count"], 2)

        by_type = {a["alert_type"]: a for a in body["alerts"]}
        self.assertIn("stopped_at_tod", by_type)
        self.assertEqual(by_type["stopped_at_tod"]["registration"], "A7-BAB")
        self.assertEqual(by_type["stopped_at_tod"]["pilot_callsign"], "QRV007")
        self.assertIsNotNone(by_type["stopped_at_tod"]["escalates_at"])

        self.assertIn("takeoff_deadline_expired", by_type)
        self.assertEqual(by_type["takeoff_deadline_expired"]["registration"], "A7-APA")
        self.assertEqual(by_type["takeoff_deadline_expired"]["pilot_callsign"], "QRV009")

    def test_remind_enforces_10_minute_cooldown_and_returns_429(self):
        now = datetime.now(timezone.utc)
        inc = StoppedFlightIncident(
            schedule_id="sched-tod-1",
            aircraft_id="if-bab",
            registration="A7-BAB",
            callsign="QR701",
            origin_icao="OTHH",
            destination_icao="KJFK",
            original_crew_json=json.dumps(["if-user-7"]),
            stopped_since=(now - timedelta(minutes=18)).replace(tzinfo=None),
            lifecycle="StoppedAlert",
            eta_warning_last_attempt_at=None,
        )
        pilot = Pilot(id=7, callsign="QRV007", ifuserid="if-user-7", discordid="111")
        ac = LiveAircraft(id=1, aircraft_type_id=1, registration="A7-BAB", if_aircraft_id="if-bab", current_pilot_id=7)
        db = FakeGuardsApiDB(incidents=[inc], aircraft=[ac], pilots=[pilot])
        client = TestClient(_make_app(AsyncMock(), db, pilot=pilot))

        with patch("app.api.guards.send_fleet_log_webhook", new=AsyncMock(return_value=True)) as webhook_mock:
            first = client.post("/api/v1/guards/tod:sched-tod-1/remind")
            self.assertEqual(first.status_code, 200)
            self.assertTrue(first.json()["sent"])
            webhook_mock.assert_awaited_once()

            second = client.post("/api/v1/guards/tod:sched-tod-1/remind")
            self.assertEqual(second.status_code, 429)
            webhook_mock.assert_awaited_once()

    def test_force_release_rejects_unauthorized_403_and_frees_for_valid_callers(self):
        now = datetime.now(timezone.utc)
        inc = StoppedFlightIncident(
            schedule_id="sched-tod-1",
            aircraft_id="if-bab",
            registration="A7-BAB",
            callsign="QR701",
            origin_icao="OTHH",
            destination_icao="KJFK",
            original_crew_json=json.dumps(["if-user-7"]),
            stopped_since=(now - timedelta(minutes=20)).replace(tzinfo=None),
            lifecycle="StoppedAlert",
        )
        assigned_pilot = Pilot(id=7, callsign="QRV007", ifuserid="if-user-7")
        other_pilot = Pilot(id=99, callsign="QRV099", ifuserid="if-user-99")
        staff_pilot = Pilot(id=1, callsign="QRV001", ifuserid="if-user-1")

        ac = LiveAircraft(id=1, aircraft_type_id=1, registration="A7-BAB", if_aircraft_id="if-bab", current_pilot_id=7)
        sched = LiveFlightSchedule(
            id=100,
            aircraft_id=1,
            departure="OTHH",
            arrival="KJFK",
            scheduled_departure=now,
            scheduled_arrival=now + timedelta(hours=14),
            created_by=7,
            week_start=now.date(),
        )
        booking = LiveFlightBooking(id=10, schedule_id=100, departure_pilot_id=7, status="dispatched")

        mock_gate = AsyncMock()
        mock_gate.release_aircraft.return_value = ReleaseAircraftData(
            aircraft_id="if-bab",
            registration="A7-BAB",
            released_schedule_id="sched-tod-1",
            status="AVAILABLE",
        )

        # Unauthorized pilot -> 403
        db_unauth = FakeGuardsApiDB(
            incidents=[inc],
            aircraft=[ac],
            pilots=[assigned_pilot, other_pilot],
            schedules=[sched],
            bookings=[booking],
        )
        res_403 = TestClient(_make_app(mock_gate, db_unauth, pilot=other_pilot)).post(
            "/api/v1/guards/tod:sched-tod-1/force-release"
        )
        self.assertEqual(res_403.status_code, 403)
        self.assertEqual(ac.current_pilot_id, 7)
        mock_gate.release_aircraft.assert_not_awaited()

        # Staff caller -> 200 and clears lock/booking
        db_staff = FakeGuardsApiDB(
            incidents=[inc],
            aircraft=[ac],
            pilots=[assigned_pilot, staff_pilot],
            schedules=[sched],
            bookings=[booking],
        )
        res_200 = TestClient(_make_app(mock_gate, db_staff, pilot=staff_pilot)).post(
            "/api/v1/guards/tod:sched-tod-1/force-release"
        )
        self.assertEqual(res_200.status_code, 200)
        self.assertEqual(res_200.json()["status"], "AVAILABLE")
        self.assertIsNone(ac.current_pilot_id)
        self.assertEqual(booking.status, "released")
        self.assertEqual(inc.lifecycle, "completed")
        mock_gate.release_aircraft.assert_awaited_once()
