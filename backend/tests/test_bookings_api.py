"""Tests for POST /api/v1/bookings (TASK-6.6), run against a real SQL schema."""

from __future__ import annotations

import json
import unittest
from datetime import datetime, timedelta
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, select
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.api.bookings import router as bookings_router
from app.api.endpoints.bookings import router as booking_list_router
from app.api.fleet_ops import get_oryxgate_client, router as fleet_ops_router
from app.core.config import settings
from app.core.database import Base, get_db
from app.core.dependencies import get_current_pilot
from app.models.guard_alert import GroundTakeoffMonitorState
from app.models.live_models import (
    Aircraft,
    LiveAircraft,
    LiveFlightBooking,
    LiveFlightSchedule,
    LiveFlyingGroup,
    LiveGroupAircraft,
    Pilot,
    Route,
    RouteAircraft,
)
from app.schemas.telemetry import ClaimAircraftData, FleetSchedulesData, ReleaseAircraftData
from app.services.oryxgate import (
    OryxGateConflictError,
    OryxGateNotFoundError,
    OryxGateServerError,
    OryxGateTimeoutError,
)

GATE_SCHEDULE_ID = "7df12345-0000-0000-0000-000000000001"


class AsyncSessionAdapter:
    """AsyncSession look-alike over SQLite; implicit IO raises, as it does with a real AsyncSession."""

    def __init__(self, engine):
        self._session = Session(engine, expire_on_commit=False)
        self._awaited = False
        self._flushed = False
        self.fail_next_commit_with_changes = False
        event.listen(self._session, "do_orm_execute", self._reject_implicit_io)

    def _reject_implicit_io(self, _state):
        if not self._awaited:
            raise AssertionError("Implicit lazy load outside an awaited call")

    def _run(self, fn, *args):
        self._awaited = True
        try:
            return fn(*args)
        finally:
            self._awaited = False

    async def execute(self, statement):
        # AsyncSession also buffers rows, so eager loads run inside the awaited call.
        return self._run(
            lambda: self._session.execute(statement, execution_options={"prebuffer_rows": True})
        )

    async def flush(self):
        self._run(self._session.flush)
        self._flushed = True

    async def merge(self, obj):
        return self._run(self._session.merge, obj)

    async def commit(self):
        if self.fail_next_commit_with_changes and self._flushed:
            raise RuntimeError("database went away")
        self._run(self._session.commit)

    async def rollback(self):
        self._run(self._session.rollback)

    def add(self, obj):
        self._session.add(obj)

    def close(self):
        self._session.close()


def _gate() -> AsyncMock:
    gate = AsyncMock()
    gate.claim_aircraft.return_value = ClaimAircraftData(
        aircraft_id="if-ac-1",
        registration="A7-APA",
        schedule_id=GATE_SCHEDULE_ID,
        assigned_pilot_if_user_id="if-user-1",
        status="CLAIMED",
    )
    gate.release_aircraft.return_value = ReleaseAircraftData(
        aircraft_id="if-ac-1",
        registration="A7-APA",
        released_schedule_id=GATE_SCHEDULE_ID,
        status="AVAILABLE",
    )
    return gate


class FakeOryxGate:
    """OryxGate's claim rules: one crew per schedule, addressed by Infinite Flight schedule ID."""

    def __init__(self):
        self.crews: dict[str, str | None] = {}
        self.active: str | None = None
        self.fail_next: dict[str, Exception] = {}
        self.calls: list[tuple[str, str | None]] = []

    def _start(self, action, schedule_id):
        self.calls.append((action, schedule_id))
        if action in self.fail_next:
            raise self.fail_next.pop(action)
        if schedule_id is not None and schedule_id not in self.crews:
            raise OryxGateNotFoundError(f"Schedule '{schedule_id}' was not found")

    async def claim_aircraft(
        self,
        ref,
        *,
        pilot_if_user_id,
        schedule_id=None,
        callsign=None,
        origin_icao=None,
        destination_icao=None,
    ):
        self._start("claim", schedule_id)
        target = schedule_id or self.active
        if target is None:
            if not (callsign and origin_icao and destination_icao):
                raise OryxGateServerError("callsign, origin_icao and destination_icao are required")
            target = f"if-schedule-{len(self.crews) + 1}"
        elif self.crews[target]:
            raise OryxGateConflictError(f"Schedule '{target}' already has crew assigned.")
        self.crews[target] = pilot_if_user_id
        self.active = target
        return ClaimAircraftData(
            aircraft_id=ref,
            registration="A7-APA",
            schedule_id=target,
            assigned_pilot_if_user_id=pilot_if_user_id,
        )

    async def get_fleet_schedules(self, *, registration_or_id=None, **_):
        return FleetSchedulesData.model_validate(
            {
                "schedules": [
                    {"id": sid, "aircraft_id": registration_or_id, "crew": [{"user_id": user}]}
                    for sid, user in self.crews.items()
                    if user is not None
                ]
            }
        )

    async def release_aircraft(self, ref, *, pilot_if_user_id=None, schedule_id=None, reason=None):
        self._start("release", schedule_id)
        target = schedule_id or self.active
        if target is None or self.crews[target] != pilot_if_user_id:
            raise OryxGateConflictError("Nothing to release")
        self.crews[target] = None
        return ReleaseAircraftData(
            aircraft_id=ref, registration="A7-APA", released_schedule_id=target
        )


class BookingsTestCase(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(self.engine)
        with Session(self.engine) as s:
            s.add_all(
                [
                    Pilot(id=1, callsign="QRV001", ifuserid="if-user-1"),
                    Pilot(id=2, callsign="QRV002", ifuserid="if-user-2"),
                    Aircraft(id=5, name="Airbus A359", icao="A359"),
                    Aircraft(id=6, name="Airbus A320", icao="A320"),
                    # routes.duration is stored in seconds and fltnum can list several numbers.
                    Route(id=1, fltnum="QR1,QR3", dep="OTHH", arr="EGLL", duration=25200),
                    Route(id=2, fltnum="QR2,QR4", dep="EGLL", arr="OTHH", duration=21600),
                    Route(id=3, fltnum="QR17", dep="OTHH", arr="EIDW", duration=25800),
                    Route(id=4, fltnum="QR99", dep="OTHH", arr="OMDB", duration=3600),
                    RouteAircraft(id=1, routeid=1, aircraftid=5),
                    RouteAircraft(id=2, routeid=2, aircraftid=5),
                    RouteAircraft(id=3, routeid=3, aircraftid=5),
                    RouteAircraft(id=4, routeid=4, aircraftid=6),
                    LiveFlyingGroup(
                        id=3,
                        name="Alpha",
                        period_start=datetime(2026, 1, 1).date(),
                        period_end=datetime(2027, 1, 1).date(),
                    ),
                    LiveFlyingGroup(
                        id=7,
                        name="Bravo",
                        period_start=datetime(2026, 1, 1).date(),
                        period_end=datetime(2027, 1, 1).date(),
                    ),
                    LiveAircraft(
                        id=1,
                        aircraft_type_id=5,
                        registration="A7-APA",
                        if_aircraft_id="if-ac-1",
                        current_airport="OTHH",
                        status="parked",
                    ),
                    LiveAircraft(
                        id=2,
                        aircraft_type_id=5,
                        registration="A7-APB",
                        if_aircraft_id="if-ac-2",
                        current_airport="OTHH",
                        status="parked",
                    ),
                    LiveGroupAircraft(id=1, group_id=7, aircraft_id=1),
                ]
            )
            s.commit()
        self.gate = _gate()

    def tearDown(self):
        self.engine.dispose()

    # -- helpers -------------------------------------------------------

    def client(self, pilot_id: int = 1, ifuserid: str | None = None, *, fail_commit=False):
        app = FastAPI()
        app.include_router(bookings_router, prefix="/api")
        app.include_router(fleet_ops_router, prefix="/api")
        app.include_router(booking_list_router, prefix="/api")

        async def override_db():
            db = AsyncSessionAdapter(self.engine)
            db.fail_next_commit_with_changes = fail_commit
            try:
                yield db
            finally:
                db.close()

        async def override_gate():
            yield self.gate

        app.dependency_overrides[get_db] = override_db
        app.dependency_overrides[get_oryxgate_client] = override_gate
        app.dependency_overrides[get_current_pilot] = lambda: SimpleNamespace(
            id=pilot_id,
            callsign=f"QRV00{pilot_id}",
            ifuserid=f"if-user-{pilot_id}" if ifuserid is None else ifuserid,
        )
        return TestClient(app, raise_server_exceptions=False)

    def book(self, route_ids, aircraft_id="A7-APA", **kwargs):
        return self.client(**kwargs).post(
            "/api/v1/bookings",
            json={"aircraft_id": aircraft_id, "route_ids": route_ids},
        )

    def rows(self, model):
        with Session(self.engine) as s:
            return list(s.execute(select(model)).scalars().all())

    def update(self, model, pk, **values):
        with Session(self.engine) as s:
            obj = s.get(model, pk)
            for key, value in values.items():
                setattr(obj, key, value)
            s.commit()

    def add_schedule(self, schedule_id=50, route_id=1, departure=None, **values):
        departure = departure or datetime.utcnow().replace(microsecond=0) + timedelta(days=1)
        with Session(self.engine) as s:
            s.add(
                LiveFlightSchedule(
                    id=schedule_id,
                    group_id=3,
                    aircraft_id=1,
                    route_id=route_id,
                    departure="OTHH",
                    arrival="EGLL",
                    flight_number="QR7",
                    scheduled_departure=departure,
                    scheduled_arrival=departure + timedelta(hours=7),
                    status="approved",
                    created_by=2,
                    week_start=departure.date(),
                    **values,
                )
            )
            s.commit()
        return departure

    def assert_nothing_stored(self):
        self.assertEqual(self.rows(LiveFlightBooking), [])
        self.assertEqual(self.rows(LiveFlightSchedule), [])
        self.assertEqual(self.rows(GroundTakeoffMonitorState), [])
        self.assertTrue(all(a.current_pilot_id is None for a in self.rows(LiveAircraft)))


class BookingsApiTests(BookingsTestCase):
    # -- takeoff deadline in GET /bookings (TASK-7.2) ------------------

    def listed_deadlines(self):
        with patch("app.api.endpoints.bookings.reconcile_all_payouts", AsyncMock()):
            res = self.client().get("/api/bookings", params={"pilot_id": 1})
        self.assertEqual(res.status_code, 200, res.text)
        rows = sorted(res.json(), key=lambda row: row["id"])
        return [row["takeoff_deadline_at"] for row in rows]

    def test_list_returns_deadline_on_first_of_two_legs(self):
        with patch.object(settings, "takeoff_deadline_hours", 9):
            booked = self.book([1, 2]).json()

        first, second = self.listed_deadlines()
        self.assertEqual(
            datetime.fromisoformat(first), datetime.fromisoformat(booked["takeoff_deadline_at"])
        )
        self.assertIsNone(second)

    def test_list_finds_monitor_stored_under_local_schedule_id(self):
        self.gate.claim_aircraft.return_value.schedule_id = None
        self.book([1, 2])
        self.assertIsNotNone(self.listed_deadlines()[0])

    def test_list_has_no_deadline_for_one_leg(self):
        self.book([1])
        self.assertEqual(self.listed_deadlines(), [None])

    def test_list_has_no_deadline_once_dispatched_or_closed(self):
        self.book([1, 2])
        first = min(row.id for row in self.rows(LiveFlightBooking))
        self.update(LiveFlightBooking, first, status="dispatched")
        self.assertEqual(self.listed_deadlines(), [None, None])

        self.update(LiveFlightBooking, first, status="booked")
        self.assertIsNotNone(self.listed_deadlines()[0])
        self.update(GroundTakeoffMonitorState, GATE_SCHEDULE_ID, unassigned=True)
        self.assertEqual(self.listed_deadlines(), [None, None])

    def test_list_ignores_monitor_of_another_assignment(self):
        self.book([1, 2])
        self.update(
            GroundTakeoffMonitorState,
            GATE_SCHEDULE_ID,
            assigned_since=datetime.utcnow() - timedelta(days=2),
        )
        self.assertEqual(self.listed_deadlines(), [None, None])

    # -- success -------------------------------------------------------

    def test_one_leg_booking_has_no_deadline(self):
        res = self.book([1])

        self.assertEqual(res.status_code, 201, res.text)
        body = res.json()
        self.assertIsNone(body["takeoff_deadline_at"])
        self.assertEqual(body["callsign"], "QR1")
        self.assertEqual(body["route"], "OTHH-EGLL")
        self.assertEqual(body["registration"], "A7-APA")
        self.assertEqual(body["aircraft_icao"], "A359")
        self.assertEqual(body["ete_minutes"], 420)
        self.assertEqual(body["ete"], "07:00")
        self.assertEqual(body["cruise_flight_level"], "FL340")  # westbound, 80% load
        # 5800 kg/h: 40600 trip + 2030 contingency + 2900 reserve = 45530 -> 45600
        self.assertEqual(body["block_fuel_kg"], 45600)

        (booking,) = self.rows(LiveFlightBooking)
        self.assertEqual((booking.departure_pilot_id, booking.arrival_pilot_id), (1, 1))
        self.assertEqual(booking.status, "booked")
        self.assertEqual(body["legs"][0]["booking_id"], booking.id)
        (schedule,) = self.rows(LiveFlightSchedule)
        self.assertEqual(schedule.status, "approved")
        self.assertEqual(schedule.group_id, 7)
        self.assertEqual(schedule.route_id, 1)
        self.assertEqual(schedule.if_schedule_id, GATE_SCHEDULE_ID)
        self.assertEqual(self.rows(GroundTakeoffMonitorState), [])
        self.assertEqual(self.rows(LiveAircraft)[0].current_pilot_id, 1)
        self.gate.claim_aircraft.assert_awaited_once_with(
            "if-ac-1",
            pilot_if_user_id="if-user-1",
            schedule_id=None,
            callsign="QR1",
            origin_icao="OTHH",
            destination_icao="EGLL",
        )

    def test_two_leg_booking_stores_and_returns_configured_deadline(self):
        with patch.object(settings, "takeoff_deadline_hours", 9):
            res = self.book([1, 2])

        self.assertEqual(res.status_code, 201, res.text)
        body = res.json()
        booked_at = datetime.fromisoformat(body["booked_at"])
        deadline = datetime.fromisoformat(body["takeoff_deadline_at"])
        self.assertIsNotNone(deadline.tzinfo)
        self.assertEqual(deadline, booked_at + timedelta(hours=9))
        self.assertEqual(body["route"], "OTHH-EGLL-OTHH")
        self.assertEqual([leg["callsign"] for leg in body["legs"]], ["QR1", "QR2"])
        self.assertEqual([leg["ete_minutes"] for leg in body["legs"]], [420, 360])
        self.assertEqual(body["legs"][1]["cruise_flight_level"], "FL330")  # eastbound

        self.assertEqual(len(self.rows(LiveFlightBooking)), 2)
        (monitor,) = self.rows(GroundTakeoffMonitorState)
        self.assertEqual(monitor.schedule_id, GATE_SCHEDULE_ID)
        self.assertEqual(monitor.takeoff_limit_hours, 9)
        self.assertEqual(monitor.assigned_since, booked_at.replace(tzinfo=None))
        self.assertEqual(json.loads(monitor.crew_json), ["if-user-1"])
        self.assertFalse(monitor.unassigned)

        first, second = sorted(self.rows(LiveFlightSchedule), key=lambda s: s.id)
        self.assertEqual(first.scheduled_departure, deadline.replace(tzinfo=None))
        self.assertEqual(second.scheduled_departure, first.scheduled_arrival + timedelta(hours=1))

    def test_reuses_the_aircrafts_approved_schedule(self):
        departure = self.add_schedule(if_schedule_id="if-sched-50")

        res = self.book([1])

        self.assertEqual(res.status_code, 201, res.text)
        (schedule,) = self.rows(LiveFlightSchedule)
        self.assertEqual(schedule.scheduled_departure, departure)
        self.assertEqual(schedule.if_schedule_id, "if-sched-50")
        self.assertEqual(res.json()["callsign"], "QR7")
        self.assertEqual(self.gate.claim_aircraft.await_args.kwargs["schedule_id"], "if-sched-50")

    def test_one_leg_overdue_schedule_is_moved_forward(self):
        self.add_schedule(departure=datetime.utcnow().replace(microsecond=0) - timedelta(days=3))

        res = self.book([1])

        self.assertEqual(res.status_code, 201, res.text)
        booked_at = datetime.fromisoformat(res.json()["booked_at"]).replace(tzinfo=None)
        (schedule,) = self.rows(LiveFlightSchedule)
        self.assertEqual(schedule.id, 50)
        self.assertEqual(schedule.scheduled_departure, booked_at + timedelta(hours=1))
        self.assertEqual(
            schedule.scheduled_arrival - schedule.scheduled_departure, timedelta(hours=7)
        )

    def test_two_leg_reused_schedule_cannot_no_show_before_the_deadline(self):
        self.add_schedule(departure=datetime.utcnow().replace(microsecond=0) + timedelta(hours=1))

        res = self.book([1, 2])

        self.assertEqual(res.status_code, 201, res.text)
        deadline = datetime.fromisoformat(res.json()["takeoff_deadline_at"]).replace(tzinfo=None)
        first = next(s for s in self.rows(LiveFlightSchedule) if s.id == 50)
        self.assertEqual(first.scheduled_departure, deadline)
        self.assertEqual(first.scheduled_arrival - first.scheduled_departure, timedelta(hours=7))

    def test_unknown_type_profile_returns_no_cruise_level(self):
        self.update(Aircraft, 5, icao="XXXX")
        res = self.book([1])
        self.assertEqual(res.status_code, 201, res.text)
        self.assertIsNone(res.json()["cruise_flight_level"])

    # -- validation ----------------------------------------------------

    def test_rejects_invalid_leg_counts(self):
        for route_ids in ([], [1, 2, 3]):
            with self.subTest(route_ids=route_ids):
                self.assertEqual(self.book(route_ids).status_code, 400)
        self.assert_nothing_stored()
        self.gate.claim_aircraft.assert_not_awaited()

    def test_rejects_non_consecutive_legs(self):
        for route_ids in ([1, 3], [2, 2], [1, 1]):
            with self.subTest(route_ids=route_ids):
                self.assertEqual(self.book(route_ids).status_code, 400)
        self.assert_nothing_stored()

    def test_rejects_unknown_route_and_aircraft(self):
        self.assertEqual(self.book([999]).status_code, 404)
        self.assertEqual(self.book([1], aircraft_id="A7-NOPE").status_code, 404)
        self.assert_nothing_stored()

    def test_rejects_pilot_without_if_account(self):
        self.assertEqual(self.book([1], ifuserid="").status_code, 400)
        self.assert_nothing_stored()

    def test_rejects_unsuitable_aircraft(self):
        self.assertEqual(self.book([4]).status_code, 400)  # A320 route, A359 aircraft
        self.assertEqual(self.book([2, 1]).status_code, 409)  # departs EGLL, aircraft at OTHH
        self.update(LiveAircraft, 1, status="maintenance")
        self.assertEqual(self.book([1]).status_code, 409)
        self.assert_nothing_stored()

    # -- conflicts -----------------------------------------------------

    def test_rejects_second_active_booking_for_same_pilot(self):
        self.assertEqual(self.book([1]).status_code, 201)
        res = self.book([3], aircraft_id="A7-APB")
        self.assertEqual(res.status_code, 409)
        self.assertIn("active booking", res.json()["detail"])
        self.assertEqual(len(self.rows(LiveFlightBooking)), 1)

    def test_finished_booking_does_not_block_a_new_one(self):
        self.assertEqual(self.book([1]).status_code, 201)
        self.update(LiveFlightBooking, 1, status="completed")
        self.assertEqual(self.book([3], aircraft_id="A7-APB").status_code, 201)

    def test_rejects_route_claimed_by_another_pilot_on_either_leg(self):
        self.assertEqual(self.book([1, 2]).status_code, 201)
        for route_ids in ([1], [1, 2]):
            with self.subTest(route_ids=route_ids):
                res = self.book(route_ids, aircraft_id="A7-APB", pilot_id=2)
                self.assertEqual(res.status_code, 409)
        # Second leg only
        self.update(LiveFlightBooking, 1, status="cancelled")
        res = self.book([1, 2], aircraft_id="A7-APB", pilot_id=2)
        self.assertEqual(res.status_code, 409)
        self.assertIn("EGLL-OTHH", res.json()["detail"])

    def test_rejects_claimed_aircraft(self):
        self.update(LiveAircraft, 1, current_pilot_id=2)
        self.assertEqual(self.book([1]).status_code, 409)
        self.assertEqual(self.rows(LiveFlightBooking), [])
        self.assertEqual(self.rows(LiveFlightSchedule), [])
        self.gate.claim_aircraft.assert_not_awaited()

    # -- OryxGate and database failures ---------------------------------

    def test_gateway_failures_store_nothing(self):
        cases = (
            (OryxGateConflictError("claimed"), 409),
            (OryxGateNotFoundError("missing"), 404),
            (OryxGateTimeoutError("slow"), 504),
            (OryxGateServerError("down"), 502),
        )
        for error, expected in cases:
            with self.subTest(expected=expected):
                self.gate.claim_aircraft.side_effect = error
                self.assertEqual(self.book([1, 2]).status_code, expected)
                self.assert_nothing_stored()

    def test_commit_failure_releases_the_oryxgate_claim(self):
        res = self.book([1, 2], fail_commit=True)
        self.assertEqual(res.status_code, 500)
        self.gate.release_aircraft.assert_awaited_once()
        self.assertEqual(self.gate.release_aircraft.await_args.args, ("if-ac-1",))
        self.assert_nothing_stored()

    # -- release -------------------------------------------------------

    def test_release_closes_monitor_and_aircraft_can_be_rebooked(self):
        self.assertEqual(self.book([1, 2]).status_code, 201)
        self.assertEqual(self.client().post("/api/v1/fleet/if-ac-1/release", json={}).status_code, 200)

        (monitor,) = self.rows(GroundTakeoffMonitorState)
        self.assertTrue(monitor.unassigned)
        self.assertIsNotNone(monitor.unassigned_at)
        self.assertTrue(all(b.status == "released" for b in self.rows(LiveFlightBooking)))

        # Same OryxGate schedule ID: the monitor row is reopened for the new pilot, not duplicated.
        self.assertEqual(self.book([1, 2], pilot_id=2).status_code, 201)
        (monitor,) = self.rows(GroundTakeoffMonitorState)
        self.assertFalse(monitor.unassigned)
        self.assertIsNone(monitor.unassigned_at)
        self.assertEqual(json.loads(monitor.crew_json), ["if-user-2"])


class BookClaimedAircraftTests(BookingsTestCase):
    """Booking an aircraft the pilot has already claimed (TASK-7.13)."""

    def setUp(self):
        super().setUp()
        self.gate = FakeOryxGate()

    def claim(self, pilot_id=1):
        res = self.client(pilot_id=pilot_id).post("/api/v1/fleet/A7-APA/claim")
        self.assertEqual(res.status_code, 200, res.text)

    def claim_with_schedule(self):
        """The aircraft has an upcoming OTHH-EGLL schedule, so the claim also books it."""
        self.add_schedule()
        self.claim()

    def active_bookings(self):
        return [b for b in self.rows(LiveFlightBooking) if b.status == "booked"]

    def crewed(self):
        return {key: crew for key, crew in self.gate.crews.items() if crew}

    def state(self):
        """Everything a failed booking must leave alone."""
        return (
            [(b.id, b.schedule_id, b.status, b.released_at) for b in self.rows(LiveFlightBooking)],
            [
                (s.id, s.if_schedule_id, s.scheduled_departure)
                for s in self.rows(LiveFlightSchedule)
            ],
            [a.current_pilot_id for a in self.rows(LiveAircraft)],
            self.rows(GroundTakeoffMonitorState),
            self.crewed(),
        )

    def test_claim_uses_infinite_flight_schedule_ids(self):
        self.claim_with_schedule()
        self.assertEqual(self.gate.calls, [("claim", None)])
        (schedule,) = self.rows(LiveFlightSchedule)
        self.assertEqual(schedule.if_schedule_id, "if-schedule-1")

    def test_claim_uses_the_linked_infinite_flight_schedule(self):
        self.gate.crews["if-linked"] = None
        self.add_schedule(if_schedule_id="if-linked")
        self.claim()
        self.assertEqual(self.crewed(), {"if-linked": "if-user-1"})

    def test_books_after_claim_without_schedule(self):
        for route_ids in ([1], [1, 2]):
            with self.subTest(route_ids=route_ids):
                self.setUp()
                self.gate.crews["if-open"] = None
                self.gate.active = "if-open"
                self.claim()
                self.assertEqual(self.rows(LiveFlightBooking), [])

                res = self.book(route_ids)
                self.assertEqual(res.status_code, 201, res.text)
                self.assertEqual(len(self.active_bookings()), len(route_ids))
                self.assertEqual(self.rows(LiveAircraft)[0].current_pilot_id, 1)
                self.assertEqual(list(self.crewed().values()), ["if-user-1"])

    def test_replaces_the_booking_made_by_the_claim(self):
        # Same route, same route plus a return leg, and a different route.
        for route_ids in ([1], [1, 2], [3]):
            with self.subTest(route_ids=route_ids):
                self.setUp()
                self.claim_with_schedule()
                (automatic,) = self.active_bookings()

                res = self.book(route_ids)
                self.assertEqual(res.status_code, 201, res.text)
                active = self.active_bookings()
                self.assertEqual(
                    [b.id for b in active], [leg["booking_id"] for leg in res.json()["legs"]]
                )
                self.assertNotIn(automatic.id, [b.id for b in active])
                replaced = next(
                    b for b in self.rows(LiveFlightBooking) if b.id == automatic.id
                )
                self.assertEqual((replaced.status, replaced.released_by), ("released", 1))
                self.assertIsNotNone(replaced.released_at)
                self.assertEqual(self.rows(LiveAircraft)[0].current_pilot_id, 1)

                # One crewed schedule in OryxGate, linked to the first leg only.
                (crewed,) = self.crewed()
                linked = [s.id for s in self.rows(LiveFlightSchedule) if s.if_schedule_id == crewed]
                self.assertEqual(linked, [active[0].schedule_id])

    def test_deadline_counts_from_the_booking(self):
        self.claim_with_schedule()
        self.update(LiveFlightBooking, 1, booked_at=datetime.utcnow() - timedelta(hours=5))
        body = self.book([1, 2]).json()
        booked_at = datetime.fromisoformat(body["booked_at"])
        self.assertLess(datetime.utcnow() - booked_at.replace(tzinfo=None), timedelta(minutes=1))
        self.assertEqual(
            datetime.fromisoformat(body["takeoff_deadline_at"]),
            booked_at + timedelta(hours=settings.takeoff_deadline_hours),
        )

    def test_books_when_oryxgate_no_longer_has_the_claim(self):
        self.claim_with_schedule()
        for schedule_id in self.gate.crews:
            self.gate.crews[schedule_id] = None
        self.assertEqual(self.book([1]).status_code, 201)
        self.assertEqual(list(self.crewed().values()), ["if-user-1"])

    def test_released_aircraft_after_rebooking_is_free_again(self):
        self.claim_with_schedule()
        self.assertEqual(self.book([1, 2]).status_code, 201)
        self.assertEqual(self.client().post("/api/v1/fleet/A7-APA/release").status_code, 200)
        self.assertEqual(self.crewed(), {})
        self.assertEqual(self.active_bookings(), [])
        self.assertEqual(self.book([1], pilot_id=2).status_code, 201)

    # -- still rejected ------------------------------------------------

    def assert_booking_rejected(self, route_ids, *, expected=409, **kwargs):
        before = self.state()
        res = self.book(route_ids, **kwargs)
        self.assertEqual(res.status_code, expected, res.text)
        self.assertEqual(self.state(), before)
        return res.text

    def test_aircraft_claimed_by_another_pilot(self):
        self.claim_with_schedule()
        calls = len(self.gate.calls)
        detail = self.assert_booking_rejected([3], pilot_id=2)
        self.assertIn("already claimed", detail)
        self.assertEqual(len(self.gate.calls), calls)

    def test_second_booking_after_a_real_one(self):
        self.claim_with_schedule()
        self.assertEqual(self.book([1]).status_code, 201)
        for route_ids in ([1], [3], [1, 2]):
            detail = self.assert_booking_rejected(route_ids)
            self.assertIn("active booking", detail)

    def test_dispatched_claim_booking_is_not_replaced(self):
        self.claim_with_schedule()
        self.update(LiveFlightBooking, 1, status="dispatched")
        self.assert_booking_rejected([1])

    def test_claim_booking_on_another_aircraft_is_not_replaced(self):
        self.claim_with_schedule()
        self.assert_booking_rejected([3], aircraft_id="A7-APB")

    # -- failures keep the original claim ------------------------------

    def test_gateway_failure_keeps_the_claim(self):
        cases = (
            ("release", OryxGateServerError("down"), 502),
            ("release", OryxGateTimeoutError("slow"), 504),
            ("claim", OryxGateServerError("down"), 502),
            ("claim", OryxGateConflictError("taken"), 409),
        )
        self.claim_with_schedule()
        for action, error, expected in cases:
            for route_ids in ([1, 2], [3]):
                with self.subTest(action=action, expected=expected, route_ids=route_ids):
                    self.gate.fail_next = {action: error}
                    self.assert_booking_rejected(route_ids, expected=expected)
        self.assertEqual(self.book([1, 2]).status_code, 201)

    def test_database_failure_keeps_the_claim(self):
        self.claim_with_schedule()
        # Route 3 already has its own Infinite Flight schedule, so OryxGate moves the pilot there.
        self.gate.crews["if-eidw"] = None
        self.add_schedule(schedule_id=60, route_id=3, if_schedule_id="if-eidw")
        for route_ids in ([1, 2], [3]):
            with self.subTest(route_ids=route_ids):
                self.assert_booking_rejected(route_ids, expected=500, fail_commit=True)


class RouterRegistrationTests(unittest.TestCase):
    def test_v1_and_legacy_booking_routes_coexist(self):
        from app.api.router import api_router

        posts = {r.path for r in api_router.routes if "POST" in getattr(r, "methods", ())}
        self.assertIn("/v1/bookings", posts)
        self.assertIn("/bookings", posts)


if __name__ == "__main__":
    unittest.main()
