from __future__ import annotations

import ast
import json
import pathlib
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock

from app.models.guard_alert import GroundTakeoffMonitorState, StoppedFlightIncident
from app.models.live_models import LiveAircraft, LiveFlightBooking, LiveFlightSchedule
from app.schemas.telemetry import (
    PilotData,
    PilotFlightHistoryItem,
    PilotFlightsData,
    ReleaseAircraftData,
    StoppedAircraft,
    StoppedFleetData,
)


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


class FakeGuardDB:
    def __init__(
        self,
        *,
        aircraft=None,
        incidents=None,
        monitors=None,
        bookings=None,
        schedules=None,
    ):
        self.aircraft = aircraft or []
        self.incidents = incidents or []
        self.monitors = monitors or []
        self.bookings = bookings or []
        self.schedules = schedules or []
        self.committed = False

    async def execute(self, statement):
        sql = str(statement)
        if "FROM if_stopped_flight_incidents" in sql:
            return _FakeResult(self.incidents)
        if "FROM if_ground_takeoff_monitor_state" in sql:
            return _FakeResult(self.monitors)
        if "FROM live_aircraft" in sql:
            return _FakeResult(self.aircraft)
        if "FROM live_flight_bookings" in sql:
            return _FakeResult(self.bookings)
        if "FROM live_flight_schedule" in sql:
            return _FakeResult(self.schedules)
        return _FakeResult([])

    def add(self, obj):
        if isinstance(obj, StoppedFlightIncident):
            if any(inc.schedule_id == obj.schedule_id for inc in self.incidents):
                raise AssertionError(f"Duplicate PK schedule_id={obj.schedule_id}")
            self.incidents.append(obj)
        elif isinstance(obj, GroundTakeoffMonitorState):
            if any(mon.schedule_id == obj.schedule_id for mon in self.monitors):
                raise AssertionError(f"Duplicate PK schedule_id={obj.schedule_id}")
            self.monitors.append(obj)

    async def commit(self):
        self.committed = True


class GuardsWorkerTests(unittest.IsolatedAsyncioTestCase):
    def test_guards_module_has_zero_direct_if_api_calls(self):
        guards_path = pathlib.Path(__file__).resolve().parents[1] / "app" / "services" / "guards.py"
        source = guards_path.read_text(encoding="utf-8")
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

    async def test_stopped_at_tod_transitions_todhold_to_stopped_alert_to_escalated_unassign(self):
        from app.services.guards import enforce_stopped_at_tod_guard

        t0 = datetime(2026, 12, 17, 12, 0, 0, tzinfo=timezone.utc)
        ac = LiveAircraft(
            id=1,
            aircraft_type_id=1,
            registration="A7-BAB",
            if_aircraft_id="if-bab",
            current_pilot_id=7,
        )
        booking = LiveFlightBooking(
            id=10,
            schedule_id=100,
            departure_pilot_id=7,
            arrival_pilot_id=None,
            status="dispatched",
            released_at=None,
            released_by=None,
        )
        schedule = LiveFlightSchedule(
            id=100,
            aircraft_id=1,
            departure="OTHH",
            arrival="EGLL",
            scheduled_departure=t0,
            scheduled_arrival=t0 + timedelta(hours=7),
            created_by=7,
            week_start=t0.date(),
        )

        db = FakeGuardDB(aircraft=[ac], bookings=[booking], schedules=[schedule])
        mock_gate = AsyncMock()
        mock_gate.release_aircraft.return_value = ReleaseAircraftData(
            aircraft_id="if-bab",
            registration="A7-BAB",
            released_schedule_id="100",
            status="AVAILABLE",
        )

        # Step 1: Newly stopped at TOD (5 min) -> TODHold
        mock_gate.get_stopped_fleet.return_value = StoppedFleetData(
            count=1,
            stopped_aircraft=[
                StoppedAircraft(
                    aircraft_id="if-bab",
                    registration="A7-BAB",
                    stopped_at_tod=True,
                    stopped_duration_seconds=5 * 60,
                    last_pilot=PilotData(user_id="if-pilot-7", username="Pilot7"),
                )
            ],
        )
        res1 = await enforce_stopped_at_tod_guard(db, mock_gate, now=t0)
        self.assertEqual(len(db.incidents), 1)
        self.assertEqual(db.incidents[0].lifecycle, "TODHold")
        self.assertEqual(res1.tod_hold, 1)
        self.assertEqual(res1.alerts[0].status, "TODHold")
        mock_gate.release_aircraft.assert_not_awaited()

        # Step 2: 16 minutes elapsed -> StoppedAlert
        t1 = t0 + timedelta(minutes=16)
        mock_gate.get_stopped_fleet.return_value = StoppedFleetData(
            count=1,
            stopped_aircraft=[
                StoppedAircraft(
                    aircraft_id="if-bab",
                    registration="A7-BAB",
                    stopped_at_tod=True,
                    stopped_duration_seconds=16 * 60,
                    last_pilot=PilotData(user_id="if-pilot-7", username="Pilot7"),
                )
            ],
        )
        res2 = await enforce_stopped_at_tod_guard(db, mock_gate, now=t1)
        self.assertEqual(db.incidents[0].lifecycle, "StoppedAlert")
        self.assertEqual(res2.stopped_alert, 1)
        self.assertEqual(res2.alerts[0].status, "StoppedAlert")
        mock_gate.release_aircraft.assert_not_awaited()

        # Step 3: 31 minutes elapsed -> EscalatedUnassign + OryxGate /release + local cleanup
        t2 = t0 + timedelta(minutes=31)
        mock_gate.get_stopped_fleet.return_value = StoppedFleetData(
            count=1,
            stopped_aircraft=[
                StoppedAircraft(
                    aircraft_id="if-bab",
                    registration="A7-BAB",
                    stopped_at_tod=True,
                    stopped_duration_seconds=31 * 60,
                    last_pilot=PilotData(user_id="if-pilot-7", username="Pilot7"),
                )
            ],
        )
        res3 = await enforce_stopped_at_tod_guard(db, mock_gate, now=t2)
        self.assertEqual(db.incidents[0].lifecycle, "Escalated")
        self.assertEqual(res3.escalated_unassign, 1)
        self.assertEqual(res3.alerts[0].status, "EscalatedUnassign")
        self.assertEqual(res3.alerts[0].pilot_id, 7)
        mock_gate.release_aircraft.assert_awaited_once()
        self.assertIsNone(ac.current_pilot_id)
        self.assertEqual(booking.status, "released")
        self.assertIsNotNone(booking.released_at)
        self.assertIsNone(booking.released_by)

    async def test_stopped_at_tod_fast_escalation_preserves_pilot_id(self):
        from app.services.guards import enforce_stopped_at_tod_guard

        t0 = datetime(2026, 12, 17, 12, 0, 0, tzinfo=timezone.utc)
        ac = LiveAircraft(
            id=1,
            aircraft_type_id=1,
            registration="A7-BAB",
            if_aircraft_id="if-bab",
            current_pilot_id=7,
        )
        booking = LiveFlightBooking(
            id=10,
            schedule_id=100,
            departure_pilot_id=7,
            status="dispatched",
        )
        schedule = LiveFlightSchedule(
            id=100,
            aircraft_id=1,
            departure="OTHH",
            arrival="EGLL",
            scheduled_departure=t0,
            scheduled_arrival=t0 + timedelta(hours=7),
            created_by=7,
            week_start=t0.date(),
        )
        db = FakeGuardDB(aircraft=[ac], bookings=[booking], schedules=[schedule])
        mock_gate = AsyncMock()
        mock_gate.get_stopped_fleet.return_value = StoppedFleetData(
            count=1,
            stopped_aircraft=[
                StoppedAircraft(
                    aircraft_id="if-bab",
                    registration="A7-BAB",
                    stopped_at_tod=True,
                    stopped_duration_seconds=35 * 60,
                    last_pilot=PilotData(user_id="if-pilot-7", username="Pilot7"),
                )
            ],
        )
        mock_gate.release_aircraft.return_value = ReleaseAircraftData(
            aircraft_id="if-bab",
            registration="A7-BAB",
            released_schedule_id="100",
            status="AVAILABLE",
        )

        res = await enforce_stopped_at_tod_guard(db, mock_gate, now=t0)
        self.assertEqual(res.escalated_unassign, 1)
        self.assertEqual(db.incidents[0].lifecycle, "Escalated")
        self.assertEqual(res.alerts[0].pilot_id, 7)
        self.assertIsNone(ac.current_pilot_id)

        # Next poll while still in /fleet/stopped (propagation lag/cache) does NOT duplicate PK or re-release
        res_lag = await enforce_stopped_at_tod_guard(db, mock_gate, now=t0 + timedelta(seconds=30))
        self.assertEqual(len(db.incidents), 1)
        self.assertEqual(res_lag.escalated_unassign, 1)
        mock_gate.release_aircraft.assert_awaited_once()

        # Once aircraft leaves /fleet/stopped, Escalated closes out to completed
        mock_gate.get_stopped_fleet.return_value = StoppedFleetData(count=0, stopped_aircraft=[])
        res_closed = await enforce_stopped_at_tod_guard(db, mock_gate, now=t0 + timedelta(minutes=2))
        self.assertEqual(res_closed.resolved, 1)
        self.assertEqual(db.incidents[0].lifecycle, "completed")

        # Subsequent stopped event for same fallback schedule_id updates existing row instead of duplicate INSERT
        mock_gate.get_stopped_fleet.return_value = StoppedFleetData(
            count=1,
            stopped_aircraft=[
                StoppedAircraft(
                    aircraft_id="if-bab",
                    registration="A7-BAB",
                    stopped_at_tod=True,
                    stopped_duration_seconds=4 * 60,
                    last_pilot=PilotData(user_id="if-pilot-7", username="Pilot7"),
                )
            ],
        )
        res_reopened = await enforce_stopped_at_tod_guard(db, mock_gate, now=t0 + timedelta(minutes=10))
        self.assertEqual(len(db.incidents), 1)
        self.assertEqual(res_reopened.tod_hold, 1)
        self.assertEqual(db.incidents[0].lifecycle, "TODHold")

    async def test_two_leg_takeoff_deadline_releases_when_not_taken_off(self):
        from app.services.guards import enforce_takeoff_deadline_guard

        now = datetime(2026, 12, 17, 15, 0, 0, tzinfo=timezone.utc)
        assigned_since = now - timedelta(hours=7)

        ac = LiveAircraft(
            id=1,
            aircraft_type_id=1,
            registration="A7-APA",
            if_aircraft_id="if-apa",
            current_pilot_id=9,
        )
        monitor = GroundTakeoffMonitorState(
            schedule_id="sched-if-101",
            aircraft_id="if-apa",
            registration="A7-APA",
            callsign="QR001",
            origin_icao="OTHH",
            destination_icao="OMDB",
            parked_icao="OTHH",
            crew_json=json.dumps(["if-user-9"]),
            assigned_since=assigned_since.replace(tzinfo=None),
            takeoff_limit_hours=6,
            unassigned=False,
        )
        sched1 = LiveFlightSchedule(
            id=101,
            aircraft_id=1,
            departure="OTHH",
            arrival="OMDB",
            scheduled_departure=assigned_since,
            scheduled_arrival=assigned_since + timedelta(hours=1),
            created_by=9,
            week_start=assigned_since.date(),
        )
        sched2 = LiveFlightSchedule(
            id=102,
            aircraft_id=1,
            departure="OMDB",
            arrival="OTHH",
            scheduled_departure=assigned_since + timedelta(hours=2),
            scheduled_arrival=assigned_since + timedelta(hours=3),
            created_by=9,
            week_start=assigned_since.date(),
        )
        leg1 = LiveFlightBooking(
            id=201,
            schedule_id=101,
            departure_pilot_id=9,
            arrival_pilot_id=9,
            status="booked",
            booked_at=assigned_since,
            released_at=None,
            released_by=None,
        )
        leg2 = LiveFlightBooking(
            id=202,
            schedule_id=102,
            departure_pilot_id=9,
            arrival_pilot_id=9,
            status="booked",
            booked_at=assigned_since,
            released_at=None,
            released_by=None,
        )

        db = FakeGuardDB(
            aircraft=[ac],
            monitors=[monitor],
            schedules=[sched1, sched2],
            bookings=[leg1, leg2],
        )
        mock_gate = AsyncMock()
        mock_gate.get_pilot_flights.return_value = PilotFlightsData(
            if_user_id="if-user-9",
            count=1,
            flights=[PilotFlightHistoryItem(flight_id="fl-9", has_taken_off=False)],
        )
        mock_gate.release_aircraft.return_value = ReleaseAircraftData(
            aircraft_id="if-apa",
            registration="A7-APA",
            released_schedule_id="sched-if-101",
            status="AVAILABLE",
        )

        res = await enforce_takeoff_deadline_guard(db, mock_gate, now=now)

        mock_gate.get_pilot_flights.assert_awaited_once_with(
            "if-user-9",
            since=assigned_since.isoformat(),
        )
        mock_gate.release_aircraft.assert_awaited_once()
        self.assertTrue(monitor.unassigned)
        self.assertIsNotNone(monitor.unassigned_at)
        self.assertEqual(res.released_bookings, 2)
        self.assertEqual(leg1.status, "released")
        self.assertEqual(leg2.status, "released")
        self.assertIsNone(ac.current_pilot_id)
        self.assertEqual(res.alerts[0].alert_type, "takeoff_deadline_expired")

    async def test_two_leg_takeoff_deadline_preserves_when_has_taken_off_true(self):
        from app.services.guards import enforce_takeoff_deadline_guard

        now = datetime(2026, 12, 17, 15, 0, 0, tzinfo=timezone.utc)
        assigned_since = now - timedelta(hours=7)

        ac = LiveAircraft(
            id=1,
            aircraft_type_id=1,
            registration="A7-APA",
            if_aircraft_id="if-apa",
            current_pilot_id=9,
        )
        monitor = GroundTakeoffMonitorState(
            schedule_id="sched-if-101",
            aircraft_id="if-apa",
            registration="A7-APA",
            callsign="QR001",
            origin_icao="OTHH",
            destination_icao="OMDB",
            parked_icao="OTHH",
            crew_json=json.dumps(["if-user-9"]),
            assigned_since=assigned_since.replace(tzinfo=None),
            takeoff_limit_hours=6,
            unassigned=False,
        )
        sched1 = LiveFlightSchedule(
            id=101,
            aircraft_id=1,
            departure="OTHH",
            arrival="OMDB",
            scheduled_departure=assigned_since,
            scheduled_arrival=assigned_since + timedelta(hours=1),
            created_by=9,
            week_start=assigned_since.date(),
        )
        sched2 = LiveFlightSchedule(
            id=102,
            aircraft_id=1,
            departure="OMDB",
            arrival="OTHH",
            scheduled_departure=assigned_since + timedelta(hours=2),
            scheduled_arrival=assigned_since + timedelta(hours=3),
            created_by=9,
            week_start=assigned_since.date(),
        )
        leg1 = LiveFlightBooking(
            id=201,
            schedule_id=101,
            departure_pilot_id=9,
            arrival_pilot_id=9,
            status="booked",
            booked_at=assigned_since,
            released_at=None,
            released_by=None,
        )
        leg2 = LiveFlightBooking(
            id=202,
            schedule_id=102,
            departure_pilot_id=9,
            arrival_pilot_id=9,
            status="booked",
            booked_at=assigned_since,
            released_at=None,
            released_by=None,
        )

        db = FakeGuardDB(
            aircraft=[ac],
            monitors=[monitor],
            schedules=[sched1, sched2],
            bookings=[leg1, leg2],
        )
        mock_gate = AsyncMock()
        mock_gate.get_pilot_flights.return_value = PilotFlightsData(
            if_user_id="if-user-9",
            count=1,
            flights=[PilotFlightHistoryItem(flight_id="fl-9", has_taken_off=True)],
        )

        res = await enforce_takeoff_deadline_guard(db, mock_gate, now=now)

        mock_gate.get_pilot_flights.assert_awaited_once()
        mock_gate.release_aircraft.assert_not_awaited()
        self.assertFalse(monitor.unassigned)
        self.assertEqual(res.released_bookings, 0)
        self.assertEqual(res.preserved_groups, 1)
        self.assertEqual(leg1.status, "booked")
        self.assertEqual(leg2.status, "booked")
        self.assertEqual(ac.current_pilot_id, 9)
