"""TASK-8.1 Staff Operations Board: endpoint, flags and summary (docs/staff-operations-spec.md)."""

from __future__ import annotations

import unittest
from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.staff_ops import get_oryxgate_client, router as staff_ops_router
from app.core.database import get_db
from app.core.dependencies import get_current_pilot
from app.models.live_models import Aircraft, LiveSetting, Pilot, Pirep, StaffRole
from app.schemas.telemetry import (
    FleetSchedulesData,
    LiveAircraft,
    LiveFleetData,
    OrganizationScheduleData,
    ScheduleCrewData,
    StoppedAircraft,
    StoppedFleetData,
    TelemetryData,
)
from app.services.oryxgate import OryxGateError, OryxGateTimeoutError

DOHA = TelemetryData(latitude=25.2731, longitude=51.6081)
VIENNA = TelemetryData(latitude=48.1103, longitude=16.5697)


def zulu(moment: datetime) -> str:
    """An ISO 8601 UTC timestamp, the shape OryxGate #107 will send."""
    return moment.astimezone(timezone.utc).replace(tzinfo=None, microsecond=0).isoformat() + "Z"

STAFF_PILOT = SimpleNamespace(id=5, callsign="QRV777", ifuserid="if-staff")
PLAIN_PILOT = SimpleNamespace(id=9, callsign="QRV999", ifuserid="if-pilot")
ADMIN_PILOT = SimpleNamespace(id=1, callsign="QRV001", ifuserid="if-admin")

STAFF_ROLE = StaffRole(id=1, user_id=5, level="Staff", role_name="Scheduler")


class _FakeResult:
    def __init__(self, items):
        self._items = items

    def scalars(self):
        return SimpleNamespace(all=lambda: list(self._items))

    def scalar_one_or_none(self):
        return self._items[0] if self._items else None

    def all(self):
        return list(self._items)


class FakeStaffOpsDB:
    """Answers the staff operations service's queries from in-memory rows."""

    def __init__(self, *, types=(), pilots=(), pireps=(), settings=(), staff_roles=()):
        self.types = list(types)
        self.pilots = list(pilots)
        self.pireps = list(pireps)
        self.settings = list(settings)
        self.staff_roles = list(staff_roles)

    async def execute(self, statement):
        name = statement.column_descriptions[0]["entity"].__name__
        if name == "Pirep":
            latest: dict[int, date] = {}
            for pirep in self.pireps:
                if pirep.date and (pirep.aircraftid not in latest or pirep.date > latest[pirep.aircraftid]):
                    latest[pirep.aircraftid] = pirep.date
            return _FakeResult(list(latest.items()))
        items = {
            "Aircraft": self.types,
            "Pilot": self.pilots,
            "LiveSetting": self.settings,
            "StaffRole": self.staff_roles,
        }.get(name, [])
        return _FakeResult(list(items))


def aircraft(registration, *, on_ground=True, telemetry=DOHA, **extra):
    return LiveAircraft(
        aircraft_id=f"id-{registration}",
        registration=registration,
        livery_content_id="LIV-359",
        is_on_ground=on_ground,
        telemetry=telemetry,
        **extra,
    )


def schedule(schedule_id, registration, origin, destination, sequence, crew=(), **extra):
    return OrganizationScheduleData(
        id=schedule_id,
        registration=registration,
        callsign=schedule_id.upper(),
        origin_icao=origin,
        destination_icao=destination,
        sequence=sequence,
        crew=[ScheduleCrewData(user_id=user, username=f"ifc-{user}") for user in crew],
        **extra,
    )


def stopped_aircraft(registration, *, active=None):
    return StoppedAircraft(
        aircraft_id=f"id-{registration}",
        registration=registration,
        stopped_since="2026-12-30T06:00:00Z",
        stopped_duration_seconds=25_000,
        active_schedule=active,
    )


def make_gate(*, live=(), schedules=(), stopped=()):
    return SimpleNamespace(
        get_live_fleet=AsyncMock(return_value=LiveFleetData(aircraft=list(live))),
        get_stopped_fleet=AsyncMock(return_value=StoppedFleetData(stopped_aircraft=list(stopped))),
        get_fleet_schedules=AsyncMock(return_value=FleetSchedulesData(schedules=list(schedules))),
    )


def make_client(gate, db, pilot=STAFF_PILOT):
    app = FastAPI()
    app.include_router(staff_ops_router, prefix="/api")
    app.dependency_overrides[get_current_pilot] = lambda: pilot
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_oryxgate_client] = lambda: gate
    return TestClient(app)


def rows(response):
    return {item["registration"]: item for item in response.json()["aircraft"]}


def the_board(db=None, live=(), schedules=(), stopped=(), settings=(), pilot=STAFF_PILOT):
    client = make_client(
        make_gate(live=live, schedules=schedules, stopped=stopped),
        db or FakeStaffOpsDB(settings=settings, staff_roles=[STAFF_ROLE]),
        pilot=pilot,
    )
    return client.get("/api/v1/staff/operations")


class StaffOperationsAccessTests(unittest.TestCase):
    def test_rejects_a_pilot_without_any_staff_role(self):
        response = the_board(db=FakeStaffOpsDB(), pilot=PLAIN_PILOT)
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json()["detail"], "Staff access required")

    def test_allows_a_pilot_with_a_staff_roles_row(self):
        db = FakeStaffOpsDB(staff_roles=[STAFF_ROLE])
        response = the_board(db=db)
        self.assertEqual(response.status_code, 200)

    def test_allows_a_global_admin_without_a_staff_roles_row(self):
        response = the_board(db=FakeStaffOpsDB(), pilot=ADMIN_PILOT)
        self.assertEqual(response.status_code, 200)


class StaffOperationsBoardTests(unittest.TestCase):
    def test_lists_every_aircraft_once_with_open_and_claimed_counts(self):
        response = the_board(
            live=[aircraft("A7-ALA"), aircraft("A7-BAA"), aircraft("A7-CAA")],
            schedules=[
                schedule("s1", "A7-ALA", "OTHH", "EGLL", 1, crew=("if-user-7",)),
                schedule("s2", "A7-ALA", "EGLL", "OTHH", 2, crew=("if-user-7",)),
                schedule("s3", "A7-ALA", "OTHH", "OMDB", 3),
                schedule("s4", "A7-BAA", "OTHH", "KJFK", 1),
            ],
        )
        self.assertEqual(response.status_code, 200)
        board = rows(response)
        # Urgency first: nothing to fly, then nobody booking, then the healthy queue.
        self.assertEqual(list(board), ["A7-CAA", "A7-BAA", "A7-ALA"])
        self.assertEqual(board["A7-ALA"]["open_legs"], 3)
        self.assertEqual(board["A7-ALA"]["claimed_legs"], 2)
        self.assertEqual(board["A7-BAA"]["open_legs"], 1)
        self.assertEqual(board["A7-CAA"]["open_legs"], 0)
        self.assertEqual(board["A7-ALA"]["next_leg"]["flight_number"], "S1")
        self.assertEqual(board["A7-CAA"]["next_leg"], None)

    def test_excludes_retired_airframes(self):
        response = the_board(live=[aircraft("A7BFC"), aircraft("A7-ALA")])
        self.assertEqual(list(rows(response)), ["A7-ALA"])

    def test_resolves_crew_callsigns_with_the_ifc_name_as_fallback(self):
        response = the_board(
            live=[aircraft("A7-ALA")],
            schedules=[schedule("s1", "A7-ALA", "OTHH", "EGLL", 1, crew=("if-user-7", "if-user-404"))],
            db=FakeStaffOpsDB(
                staff_roles=[STAFF_ROLE],
                pilots=[Pilot(id=7, callsign="QRV007", ifuserid="if-user-7", name="Sam")],
            ),
        )
        row = rows(response)["A7-ALA"]
        self.assertEqual(row["crew"], ["QRV007", "ifc-if-user-404"])
        self.assertEqual(row["next_leg"]["crew"], ["QRV007", "ifc-if-user-404"])

    def test_reports_days_since_the_last_pirep_of_the_type(self):
        three_days_ago = date.today() - timedelta(days=3)
        response = the_board(
            live=[aircraft("A7-ALA")],
            db=FakeStaffOpsDB(
                staff_roles=[STAFF_ROLE],
                types=[Aircraft(id=359, icao="A359", name="Airbus A350-900", ifliveryid="liv-359")],
                pireps=[
                    Pirep(id=1, aircraftid=359, date=three_days_ago),
                    Pirep(id=2, aircraftid=359, date=three_days_ago - timedelta(days=10)),
                ],
            ),
        )
        self.assertEqual(rows(response)["A7-ALA"]["days_since_last_pirep"], 3)

    def test_flags_an_aircraft_without_open_legs_as_no_routes(self):
        response = the_board(
            live=[aircraft("A7-ALA")],
            schedules=[schedule("s1", "A7-ALA", "OTHH", "EGLL", 1, status="arrived")],
        )
        self.assertEqual(rows(response)["A7-ALA"]["flags"], ["no_routes"])

    def test_flags_few_routes_below_the_threshold_setting(self):
        response = the_board(
            live=[aircraft("A7-ALA")],
            schedules=[schedule("s1", "A7-ALA", "OTHH", "EGLL", 1, crew=("if-user-7",))],
        )
        self.assertEqual(rows(response)["A7-ALA"]["flags"], ["few_routes"])

    def test_the_threshold_setting_can_lower_the_few_routes_limit(self):
        response = the_board(
            live=[aircraft("A7-ALA")],
            schedules=[
                schedule("s1", "A7-ALA", "OTHH", "EGLL", 1, crew=("if-user-7",)),
            ],
            settings=[LiveSetting(setting_key="ops_few_routes_threshold", setting_value="1")],
        )
        self.assertEqual(rows(response)["A7-ALA"]["flags"], [])

    def test_flags_open_legs_that_no_crew_has_booked_as_needs_bookings(self):
        response = the_board(
            live=[aircraft("A7-ALA"), aircraft("A7-BAA")],
            schedules=[
                schedule("s1", "A7-ALA", "OTHH", "EGLL", 1),
                schedule("s2", "A7-BAA", "OTHH", "KJFK", 1, crew=("if-user-7",)),
            ],
        )
        board = rows(response)
        self.assertIn("needs_bookings", board["A7-ALA"]["flags"])
        self.assertNotIn("needs_bookings", board["A7-BAA"]["flags"])

    def test_flags_a_next_leg_that_does_not_start_where_the_aircraft_is(self):
        response = the_board(
            live=[aircraft("A7-ALA", telemetry=VIENNA)],
            schedules=[
                schedule("s1", "A7-ALA", "OTHH", "EGLL", 1, crew=("if-user-7",)),
                schedule("s2", "A7-ALA", "EGLL", "OMDB", 2),
            ],
        )
        self.assertEqual(rows(response)["A7-ALA"]["flags"], ["chain_broken"])

    def test_flags_queued_legs_that_do_not_connect(self):
        response = the_board(
            schedules=[
                schedule("s1", "A7-ALA", "OTHH", "EGLL", 1, crew=("if-user-7",)),
                schedule("s2", "A7-ALA", "OMDB", "OTHH", 2),
                schedule("s3", "A7-ALA", "OTHH", "KJFK", 3),
            ],
            live=[aircraft("A7-ALA")],
        )
        self.assertEqual(rows(response)["A7-ALA"]["flags"], ["chain_broken"])

    def test_a_connected_queue_starting_where_the_aircraft_is_has_no_chain_flag(self):
        response = the_board(
            live=[aircraft("A7-ALA")],
            schedules=[
                schedule("s1", "A7-ALA", "OTHH", "EGLL", 1, crew=("if-user-7",)),
                schedule("s2", "A7-ALA", "EGLL", "OTHH", 2),
            ],
        )
        self.assertEqual(rows(response)["A7-ALA"]["flags"], [])

    def test_flags_a_stopped_aircraft_and_keeps_its_state(self):
        response = the_board(
            live=[aircraft("A7-ALA", on_ground=False, is_stopped=True)],
            stopped=[stopped_aircraft("A7-ALA")],
            schedules=[
                schedule("s1", "A7-ALA", "OTHH", "EGLL", 1, crew=("if-user-7",)),
                schedule("s2", "A7-ALA", "EGLL", "OTHH", 2),
            ],
        )
        row = rows(response)["A7-ALA"]
        self.assertEqual(row["state"], "stopped")
        self.assertEqual(row["flags"], ["stopped"])

    def test_orders_rows_and_flags_most_urgent_first(self):
        response = the_board(
            live=[
                aircraft("A7-ZZZ"),
                aircraft("A7-healthy"),
                aircraft("A7-noq"),
                aircraft("A7-stopped", on_ground=False, is_stopped=True),
                aircraft("A7-chain", telemetry=VIENNA),
                aircraft("A7-booking"),
                aircraft("A7-few"),
            ],
            stopped=[stopped_aircraft("A7-stopped")],
            schedules=[
                schedule("s1", "A7-noq", "OTHH", "EGLL", 1, status="arrived"),
                schedule("s2", "A7-chain", "OTHH", "EGLL", 1, crew=("if-user-7",)),
                schedule("s3", "A7-chain", "EGLL", "OMDB", 2),
                schedule("s4", "A7-booking", "OTHH", "KJFK", 1),
                schedule("s5", "A7-few", "OTHH", "OMDB", 1, crew=("if-user-7",)),
                schedule("s6", "A7-healthy", "OTHH", "EGLL", 1, crew=("if-user-7",)),
                schedule("s7", "A7-healthy", "EGLL", "OTHH", 2),
            ],
        )
        self.assertEqual(
            [item["registration"] for item in response.json()["aircraft"]],
            ["A7-STOPPED", "A7-CHAIN", "A7-NOQ", "A7-ZZZ", "A7-BOOKING", "A7-FEW", "A7-HEALTHY"],
        )
        self.assertEqual(rows(response)["A7-NOQ"]["flags"], ["no_routes"])

    def test_summary_counts_the_whole_board(self):
        response = the_board(
            live=[
                aircraft("A7-ava"),
                aircraft("A7-fly", on_ground=False),
                aircraft("A7-stop", on_ground=False, is_stopped=True),
                aircraft("A7-idle"),
            ],
            stopped=[stopped_aircraft("A7-stop")],
            schedules=[
                schedule("s1", "A7-ava", "OTHH", "EGLL", 1),
                schedule("s2", "A7-ava", "EGLL", "OTHH", 2, crew=("if-user-7",)),
                schedule("s3", "A7-fly", "LOWW", "OTHH", 1, crew=("if-user-7",)),
            ],
        )
        self.assertEqual(
            response.json()["summary"],
            {
                "aircraft_total": 4,
                "available": 2,
                "flying": 1,
                "stopped": 1,
                "without_routes": 2,
                "open_legs": 3,
                "claimed_legs": 2,
            },
        )

    def test_a_hangared_aircraft_without_a_position_keeps_its_state_and_airport(self):
        response = the_board(
            live=[aircraft("A7-HGR", telemetry=None, is_hangared=True, next_departure_icao="OTHH")],
        )
        row = rows(response)["A7-HGR"]
        self.assertTrue(row["is_hangared"])
        self.assertEqual(row["airport"]["code"], "OTHH")


class StaffOperationsTodayTests(unittest.TestCase):
    def test_has_no_today_legs_until_oryxgate_sends_schedule_times(self):
        response = the_board(
            live=[aircraft("A7-ALA")],
            schedules=[schedule("s1", "A7-ALA", "OTHH", "EGLL", 1)],
        )
        self.assertEqual(response.json()["today_legs"], [])

    def test_lists_todays_timed_legs_in_time_order_with_crew(self):
        today = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
        soon = today + timedelta(hours=23)
        later = today + timedelta(hours=23, minutes=30)
        response = the_board(
            live=[aircraft("A7-ALA")],
            schedules=[
                schedule(
                    "s2", "A7-ALA", "EGLL", "OTHH", 2,
                    scheduled_departure_utc=zulu(later),
                ),
                schedule(
                    "s1", "A7-ALA", "OTHH", "EGLL", 1,
                    crew=("if-user-7",),
                    scheduled_departure_utc=zulu(soon),
                ),
            ],
            db=FakeStaffOpsDB(
                staff_roles=[STAFF_ROLE],
                pilots=[Pilot(id=7, callsign="QRV007", ifuserid="if-user-7", name="Sam")],
            ),
        )
        legs = response.json()["today_legs"]
        self.assertEqual([leg["schedule_id"] for leg in legs], ["s1", "s2"])
        self.assertEqual(legs[0]["crew"], ["QRV007"])
        self.assertEqual(legs[1]["crew"], [])
        # Uncrewed and still to come: needs bookings. The rule, not the clock, decides.
        now = datetime.now(timezone.utc)
        self.assertEqual(
            legs[1]["needs_bookings"],
            now < later and (later - now) <= timedelta(hours=24),
        )
        self.assertFalse(legs[0]["needs_bookings"])

    def test_today_never_includes_other_days_or_timeless_legs(self):
        now = datetime.now(timezone.utc)
        yesterday = (now - timedelta(days=1)).replace(hour=12, minute=0, second=0, microsecond=0)
        tomorrow = (now + timedelta(days=1)).replace(hour=12, minute=0, second=0, microsecond=0)
        today_noon = now.replace(hour=12, minute=0, second=0, microsecond=0)
        response = the_board(
            live=[aircraft("A7-ALA")],
            schedules=[
                schedule("s1", "A7-ALA", "OTHH", "EGLL", 1, scheduled_departure_utc=zulu(yesterday)),
                schedule("s2", "A7-ALA", "OTHH", "OMDB", 2, scheduled_departure_utc=zulu(tomorrow)),
                schedule("s3", "A7-ALA", "OTHH", "KJFK", 3, scheduled_departure_utc=zulu(today_noon)),
                schedule("s4", "A7-ALA", "OTHH", "VIENNA", 4, is_timeless=True),
            ],
        )
        legs = response.json()["today_legs"]
        self.assertEqual([leg["schedule_id"] for leg in legs], ["s3"])


class StaffOperationsOutageTests(unittest.TestCase):
    def test_an_oryxgate_outage_is_an_error_not_an_empty_fleet(self):
        gate = make_gate()
        gate.get_live_fleet = AsyncMock(side_effect=OryxGateError("gateway down"))
        response = make_client(gate, FakeStaffOpsDB(staff_roles=[STAFF_ROLE])).get(
            "/api/v1/staff/operations"
        )
        self.assertEqual(response.status_code, 502)
        self.assertEqual(response.json()["detail"], "gateway down")

    def test_an_oryxgate_timeout_maps_to_504(self):
        gate = make_gate()
        gate.get_live_fleet = AsyncMock(side_effect=OryxGateTimeoutError("gateway slow"))
        response = make_client(gate, FakeStaffOpsDB(staff_roles=[STAFF_ROLE])).get(
            "/api/v1/staff/operations"
        )
        self.assertEqual(response.status_code, 504)
        self.assertEqual(response.json()["detail"], "gateway slow")


if __name__ == "__main__":
    unittest.main()
