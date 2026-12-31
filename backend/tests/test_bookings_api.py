"""Tests for POST /api/v1/bookings (TASK-6.6), run against a real SQL schema."""

from __future__ import annotations

import unittest
from datetime import datetime, timedelta, timezone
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
from app.models.live_models import (
    Aircraft,
    LiveAircraft,
    LiveFlightBooking,
    LiveFlightSchedule,
    Pilot,
)
from app.schemas.monitors import MonitorData, MonitorsData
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


def takeoff_monitor(lifecycle="monitoring", *, started=None, hours=6, schedule_id=GATE_SCHEDULE_ID):
    return MonitorData(
        schedule_id=schedule_id,
        monitor_type="takeoff",
        lifecycle=lifecycle,
        timer_started_at=started or datetime.now(timezone.utc),
        limit_hours=hours,
    )


def _gate() -> AsyncMock:
    gate = AsyncMock()
    gate.monitors = []

    gate.get_fleet_schedules.return_value = FleetSchedulesData()

    async def get_monitors(lifecycle=None, **_):
        return MonitorsData(monitors=[m for m in gate.monitors if m.lifecycle == lifecycle])

    async def get_monitor(schedule_id):
        for monitor in gate.monitors:
            if monitor.schedule_id == schedule_id:
                return monitor
        raise OryxGateNotFoundError("No such monitor")

    gate.get_monitors.side_effect = get_monitors
    gate.get_monitor.side_effect = get_monitor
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

    async def get_monitor(self, schedule_id):
        raise OryxGateNotFoundError("No such monitor")

    async def get_monitors(self, **_):
        return MonitorsData()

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
                ]
            )
            s.commit()
        # Staff schedules: two consecutive legs and a later flight on A7-APA, one flight on A7-APB.
        self.start = datetime.utcnow().replace(microsecond=0) + timedelta(hours=2)
        self.add_schedule(11, "OTHH", "EGLL", 0, 7, flight_number="QR1")
        self.add_schedule(12, "EGLL", "OTHH", 9, 6, flight_number="QR2")
        self.add_schedule(13, "OTHH", "EIDW", 24, 7, flight_number="QR17")
        self.add_schedule(21, "OTHH", "EIDW", 0, 7, aircraft_id=2, flight_number="QR19")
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

    def book(self, schedule_ids, **kwargs):
        return self.client(**kwargs).post("/api/v1/bookings", json={"schedule_ids": schedule_ids})

    def rows(self, model):
        with Session(self.engine) as s:
            return list(s.execute(select(model)).scalars().all())

    def update(self, model, pk, **values):
        with Session(self.engine) as s:
            obj = s.get(model, pk)
            for key, value in values.items():
                setattr(obj, key, value)
            s.commit()

    def add_schedule(self, schedule_id, departure, arrival, start_hours, hours, **values):
        """Add an approved schedule ``start_hours`` after ``self.start``."""
        off_blocks = self.start + timedelta(hours=start_hours)
        with Session(self.engine) as s:
            s.add(
                LiveFlightSchedule(
                    **{
                        "id": schedule_id,
                        "aircraft_id": 1,
                        "departure": departure,
                        "arrival": arrival,
                        "scheduled_departure": off_blocks,
                        "scheduled_arrival": off_blocks + timedelta(hours=hours),
                        "status": "approved",
                        "created_by": 2,
                        "week_start": off_blocks.date(),
                        **values,
                    }
                )
            )
            s.commit()

    def schedules(self):
        """Schedules as staff entered them. Only the Infinite Flight link may change."""
        return [
            (s.id, s.aircraft_id, s.scheduled_departure, s.scheduled_arrival, s.status)
            for s in self.rows(LiveFlightSchedule)
        ]

    def assert_nothing_stored(self):
        self.assertEqual(self.rows(LiveFlightBooking), [])
        self.assertTrue(all(s.if_schedule_id is None for s in self.rows(LiveFlightSchedule)))
        self.assertTrue(all(a.current_pilot_id is None for a in self.rows(LiveAircraft)))


class BookingsApiTests(BookingsTestCase):
    # -- booking window ------------------------------------------------

    def depart_in(self, **delta):
        """Move the two legs so that the first departs after ``delta``."""
        first = datetime.utcnow() + timedelta(**delta)
        for schedule_id, start, hours in ((11, 0, 7), (12, 9, 6)):
            off_blocks = first + timedelta(hours=start)
            self.update(
                LiveFlightSchedule,
                schedule_id,
                scheduled_departure=off_blocks,
                scheduled_arrival=off_blocks + timedelta(hours=hours),
            )

    def test_a_flight_opens_for_booking_an_hour_inside_the_takeoff_deadline(self):
        for schedule_ids in ([11], [11, 12]):
            with self.subTest(schedule_ids=schedule_ids):
                self.depart_in(hours=5, minutes=5)
                res = self.book(schedule_ids)
                self.assertEqual(res.status_code, 409, res.text)
                self.assertEqual(
                    res.json()["detail"],
                    "Schedule OTHH-EGLL can be booked from 5 hours before departure",
                )
                self.assert_nothing_stored()
                self.gate.claim_aircraft.assert_not_awaited()

        self.depart_in(hours=4, minutes=55)
        self.assertEqual(self.book([11, 12]).status_code, 201)

    def test_booking_window_follows_the_configured_deadline(self):
        self.depart_in(hours=7, minutes=55)
        with patch.object(settings, "takeoff_deadline_hours", 9):
            self.assertEqual(self.book([11, 12]).status_code, 201)

    def test_a_far_flight_does_not_lock_the_aircraft_for_an_earlier_one(self):
        self.assertEqual(self.book([13]).status_code, 409)
        self.assertEqual(self.book([11], pilot_id=2).status_code, 201)

    # -- takeoff deadline in GET /bookings (TASK-7.2) ------------------

    def listed_deadlines(self):
        with patch("app.api.endpoints.bookings.reconcile_all_payouts", AsyncMock()):
            res = self.client().get("/api/bookings", params={"pilot_id": 1})
        self.assertEqual(res.status_code, 200, res.text)
        rows = sorted(res.json(), key=lambda row: row["id"])
        return [row["takeoff_deadline_at"] for row in rows]

    def test_list_returns_oryxgates_deadline_on_first_of_two_legs(self):
        self.book([11, 12])
        started = datetime(2027, 1, 15, 8, tzinfo=timezone.utc)
        for lifecycle in ("monitoring", "warned"):
            self.gate.monitors = [takeoff_monitor(lifecycle, started=started, hours=9)]
            self.assertEqual(self.listed_deadlines(), ["2027-01-15T17:00:00Z", None])

    def test_list_returns_the_deadline_of_one_leg_too(self):
        self.book([11])
        started = datetime(2027, 1, 15, 8, tzinfo=timezone.utc)
        self.gate.monitors = [takeoff_monitor(started=started, hours=12)]
        self.assertEqual(self.listed_deadlines(), ["2027-01-15T20:00:00Z"])

    def test_list_has_no_deadline_once_dispatched_or_closed(self):
        self.book([11, 12])
        self.gate.monitors = [takeoff_monitor()]
        first = min(row.id for row in self.rows(LiveFlightBooking))
        self.update(LiveFlightBooking, first, status="dispatched")
        self.assertEqual(self.listed_deadlines(), [None, None])

        self.update(LiveFlightBooking, first, status="booked")
        self.assertIsNotNone(self.listed_deadlines()[0])
        self.gate.monitors = [takeoff_monitor("resolved")]
        self.assertEqual(self.listed_deadlines(), [None, None])

    def test_list_still_works_when_oryxgate_is_down(self):
        self.book([11, 12])
        self.gate.get_monitors.side_effect = OryxGateServerError("down")
        self.assertEqual(self.listed_deadlines(), [None, None])

    # -- success -------------------------------------------------------

    def test_one_leg_booking(self):
        before = self.schedules()
        res = self.book([11])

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
        self.assertEqual((booking.status, booking.schedule_id), ("booked", 11))
        self.assertEqual(body["legs"][0]["booking_id"], booking.id)
        self.assertEqual(body["legs"][0]["schedule_id"], 11)
        self.assertEqual(self.schedules(), before)
        self.assertEqual(self.rows(LiveFlightSchedule)[0].if_schedule_id, GATE_SCHEDULE_ID)
        self.assertEqual(self.rows(LiveAircraft)[0].current_pilot_id, 1)
        self.gate.claim_aircraft.assert_awaited_once_with(
            "if-ac-1",
            pilot_if_user_id="if-user-1",
            schedule_id=None,
            callsign="QR1",
            origin_icao="OTHH",
            destination_icao="EGLL",
        )

    def test_briefing_has_the_deadline_that_oryxgate_enforces(self):
        started = datetime(2027, 1, 15, 8, tzinfo=timezone.utc)
        for schedule_ids in ([11], [11, 12]):
            with self.subTest(schedule_ids=schedule_ids):
                self.tearDown()
                self.setUp()
                self.gate.monitors = [takeoff_monitor(started=started, hours=12)]
                self.assertEqual(
                    self.book(schedule_ids).json()["takeoff_deadline_at"], "2027-01-15T20:00:00Z"
                )

    def test_briefing_has_no_deadline_when_nothing_enforces_one(self):
        for monitors in ([], [takeoff_monitor("resolved")]):
            with self.subTest(monitors=monitors):
                self.tearDown()
                self.setUp()
                self.gate.monitors = monitors
                res = self.book([11, 12])
                self.assertEqual(res.status_code, 201, res.text)
                self.assertIsNone(res.json()["takeoff_deadline_at"])

    def test_a_booking_succeeds_when_its_deadline_cannot_be_read(self):
        self.gate.get_monitor.side_effect = OryxGateServerError("down")
        res = self.book([11])
        self.assertEqual((res.status_code, res.json()["takeoff_deadline_at"]), (201, None))

    def test_two_leg_booking(self):
        before = self.schedules()
        res = self.book([11, 12])

        self.assertEqual(res.status_code, 201, res.text)
        body = res.json()
        self.assertEqual(body["route"], "OTHH-EGLL-OTHH")
        self.assertEqual([leg["callsign"] for leg in body["legs"]], ["QR1", "QR2"])
        self.assertEqual([leg["ete_minutes"] for leg in body["legs"]], [420, 360])
        self.assertEqual(body["legs"][1]["cruise_flight_level"], "FL330")  # eastbound

        self.assertEqual([b.schedule_id for b in self.rows(LiveFlightBooking)], [11, 12])
        self.assertEqual(self.schedules(), before)

    def test_claims_the_linked_infinite_flight_schedule(self):
        self.update(LiveFlightSchedule, 11, if_schedule_id="if-sched-11")
        self.assertEqual(self.book([11]).status_code, 201)
        self.assertEqual(self.gate.claim_aircraft.await_args.kwargs["schedule_id"], "if-sched-11")
        self.assertEqual(self.rows(LiveFlightSchedule)[0].if_schedule_id, "if-sched-11")

    def test_schedule_without_flight_number_uses_the_pilot_callsign(self):
        self.update(LiveFlightSchedule, 11, flight_number=None)
        self.assertEqual(self.book([11]).json()["callsign"], "QRV001")
        self.assertEqual(self.gate.claim_aircraft.await_args.kwargs["callsign"], "QRV001")
        self.assertIsNone(self.rows(LiveFlightSchedule)[0].flight_number)

    def test_unknown_type_profile_returns_no_cruise_level(self):
        self.update(Aircraft, 5, icao="XXXX")
        res = self.book([11])
        self.assertEqual(res.status_code, 201, res.text)
        self.assertIsNone(res.json()["cruise_flight_level"])

    # -- validation ----------------------------------------------------

    def test_rejects_invalid_leg_counts(self):
        for schedule_ids in ([], [11, 12, 13]):
            with self.subTest(schedule_ids=schedule_ids):
                self.assertEqual(self.book(schedule_ids).status_code, 400)
        self.assert_nothing_stored()
        self.gate.claim_aircraft.assert_not_awaited()

    def test_route_ids_are_no_longer_accepted(self):
        res = self.client().post(
            "/api/v1/bookings", json={"aircraft_id": "A7-APA", "route_ids": [1]}
        )
        self.assertEqual(res.status_code, 422)

    def test_rejects_non_consecutive_schedules(self):
        self.add_schedule(22, "EGLL", "OTHH", 9, 6, aircraft_id=2)  # other aircraft
        self.add_schedule(14, "EGLL", "OTHH", 3, 6)  # leaves before leg 1 arrives
        self.add_schedule(15, "EGLL", "OTHH", 60, 6)  # other flights in between
        for schedule_ids in ([11, 13], [12, 11], [11, 11], [11, 22], [11, 14], [11, 15]):
            with self.subTest(schedule_ids=schedule_ids):
                res = self.book(schedule_ids)
                self.assertEqual(res.status_code, 400, res.text)
        self.assert_nothing_stored()

    def test_rejects_unknown_schedule(self):
        self.assertEqual(self.book([999]).status_code, 404)
        self.assertEqual(self.book([11, 999]).status_code, 404)
        self.assert_nothing_stored()

    def test_rejects_schedules_that_are_not_open(self):
        original = self.rows(LiveFlightSchedule)[0].scheduled_departure
        past = datetime.utcnow() - timedelta(minutes=5)
        cases = (
            {"status": "draft"},
            {"status": "proposed"},
            {"status": "cancelled"},
            {"scheduled_departure": past},
            {"actual_departure": past},
            {"actual_arrival": past},
        )
        for values in cases:
            with self.subTest(values=values):
                self.update(LiveFlightSchedule, 11, **values)
                for schedule_ids in ([11], [11, 12]):
                    self.assertEqual(self.book(schedule_ids).status_code, 409)
                self.update(
                    LiveFlightSchedule,
                    11,
                    status="approved",
                    scheduled_departure=original,
                    actual_departure=None,
                    actual_arrival=None,
                )
        self.update(LiveFlightSchedule, 12, status="draft")
        self.assertEqual(self.book([11, 12]).status_code, 409)
        self.assert_nothing_stored()

    def test_rejects_pilot_without_if_account(self):
        self.assertEqual(self.book([11], ifuserid="").status_code, 400)
        self.assert_nothing_stored()

    def test_rejects_aircraft_that_is_not_ready(self):
        self.assertEqual(self.book([12]).status_code, 409)  # departs EGLL, aircraft at OTHH
        self.update(LiveAircraft, 1, status="maintenance")
        self.assertEqual(self.book([11]).status_code, 409)
        self.assert_nothing_stored()

    # -- conflicts -----------------------------------------------------

    def test_rejects_second_active_booking_for_same_pilot(self):
        self.assertEqual(self.book([11]).status_code, 201)
        res = self.book([21])
        self.assertEqual(res.status_code, 409)
        self.assertIn("active booking", res.json()["detail"])
        self.assertEqual(len(self.rows(LiveFlightBooking)), 1)

    def test_finished_booking_does_not_block_a_new_one(self):
        self.assertEqual(self.book([11]).status_code, 201)
        self.update(LiveFlightBooking, 1, status="completed")
        self.assertEqual(self.book([21]).status_code, 201)

    def test_rejects_schedule_booked_by_another_pilot_on_either_leg(self):
        # Booked on the calendar, which does not lock the aircraft.
        for booked, schedule_ids in ((11, [11]), (11, [11, 12]), (12, [11, 12])):
            with self.subTest(booked=booked, schedule_ids=schedule_ids):
                with Session(self.engine) as s:
                    s.query(LiveFlightBooking).delete()
                    s.add(LiveFlightBooking(schedule_id=booked, arrival_pilot_id=2, status="booked"))
                    s.commit()
                res = self.book(schedule_ids)
                self.assertEqual(res.status_code, 409, res.text)
                self.assertIn("already booked", res.json()["detail"])
        self.gate.claim_aircraft.assert_not_awaited()

    def test_rejects_claimed_aircraft(self):
        self.update(LiveAircraft, 1, current_pilot_id=2)
        self.assertEqual(self.book([11]).status_code, 409)
        self.assertEqual(self.rows(LiveFlightBooking), [])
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
                self.assertEqual(self.book([11, 12]).status_code, expected)
                self.assert_nothing_stored()

    def test_commit_failure_releases_the_oryxgate_claim(self):
        res = self.book([11, 12], fail_commit=True)
        self.assertEqual(res.status_code, 500)
        self.gate.release_aircraft.assert_awaited_once()
        self.assertEqual(self.gate.release_aircraft.await_args.args, ("if-ac-1",))
        self.assert_nothing_stored()

    # -- release -------------------------------------------------------

    def test_released_aircraft_can_be_rebooked(self):
        self.assertEqual(self.book([11, 12]).status_code, 201)
        self.assertEqual(self.client().post("/api/v1/fleet/if-ac-1/release", json={}).status_code, 200)
        self.assertTrue(all(b.status == "released" for b in self.rows(LiveFlightBooking)))
        self.assertEqual(self.book([11, 12], pilot_id=2).status_code, 201)


class BookingLimitTests(BookingsTestCase):
    """The limit on aircraft held at once also covers this endpoint (TASK-7.22)."""

    def hold(self, *registrations):
        self.gate.get_fleet_schedules.return_value = FleetSchedulesData.model_validate(
            {
                "schedules": [
                    {
                        "id": registration,
                        "registration": registration,
                        "origin_icao": "OTHH",
                        "destination_icao": "LOWW",
                        "status": "Scheduled",
                        "crew": [{"user_id": "if-user-1"}],
                    }
                    for registration in registrations
                ]
            }
        )

    def test_a_fourth_aircraft_is_refused(self):
        self.hold("A7-X", "A7-Y", "A7-Z")
        res = self.book([11, 12])
        self.assertEqual(res.status_code, 409)
        self.assertIn("Booking limit reached", res.json()["detail"])
        self.assertEqual(self.rows(LiveFlightBooking), [])
        self.assertEqual([a.current_pilot_id for a in self.rows(LiveAircraft)], [None, None])
        self.gate.claim_aircraft.assert_not_awaited()

    def test_a_held_aircraft_can_still_be_booked(self):
        self.hold("A7-X", "A7-Y", "A7-APA")
        self.assertEqual(self.book([11, 12]).status_code, 201)

    def test_nothing_is_booked_when_the_schedules_cannot_be_read(self):
        self.gate.get_fleet_schedules.side_effect = OryxGateServerError("down", status_code=502)
        self.assertEqual(self.book([11, 12]).status_code, 502)
        self.assertEqual(self.rows(LiveFlightBooking), [])
        self.gate.claim_aircraft.assert_not_awaited()


class BookClaimedAircraftTests(BookingsTestCase):
    """Booking an aircraft the pilot has already claimed (TASK-7.13)."""

    def setUp(self):
        super().setUp()
        # Schedule 13 is a day after the others; the booking window is tested above.
        deadline = patch.object(settings, "takeoff_deadline_hours", 48)
        deadline.start()
        self.addCleanup(deadline.stop)
        self.gate = FakeOryxGate()

    def claim(self, pilot_id=1, expected=200, aircraft="A7-APA", **body):
        res = self.client(pilot_id=pilot_id).post(f"/api/v1/fleet/{aircraft}/claim", json=body)
        self.assertEqual(res.status_code, expected, res.text)
        return res.json()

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
            self.crewed(),
        )

    def test_claim_books_the_next_schedule(self):
        self.claim()
        self.assertEqual(self.gate.calls, [("claim", None)])
        self.assertEqual([b.schedule_id for b in self.active_bookings()], [11])
        self.assertEqual(self.rows(LiveFlightSchedule)[0].if_schedule_id, "if-schedule-1")

    def test_claim_uses_the_linked_infinite_flight_schedule(self):
        self.gate.crews["if-linked"] = None
        self.update(LiveFlightSchedule, 11, if_schedule_id="if-linked")
        for schedule_id in (None, 11, "if-linked"):
            with self.subTest(schedule_id=schedule_id):
                self.claim(schedule_id=schedule_id)
                self.assertEqual(self.crewed(), {"if-linked": "if-user-1"})
                self.client().post("/api/v1/fleet/A7-APA/release")

    def test_claim_takes_over_a_flight_released_by_a_guard(self):
        self.update(
            LiveFlightSchedule, 11, scheduled_departure=datetime.utcnow() - timedelta(hours=6)
        )
        with Session(self.engine) as s:
            s.add(
                LiveFlightBooking(
                    schedule_id=11,
                    departure_pilot_id=2,
                    status="released",
                    released_at=datetime.utcnow() - timedelta(minutes=10),
                )
            )
            s.commit()
        self.claim()
        self.assertEqual([b.schedule_id for b in self.active_bookings()], [11])

    def test_replaces_the_booking_made_by_the_claim(self):
        # Same schedule, same schedule plus the return leg, and a later schedule.
        for schedule_ids in ([11], [11, 12], [13]):
            with self.subTest(schedule_ids=schedule_ids):
                self.setUp()
                self.claim()
                (automatic,) = self.active_bookings()

                res = self.book(schedule_ids)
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

    def test_books_when_oryxgate_no_longer_has_the_claim(self):
        self.claim()
        for schedule_id in self.gate.crews:
            self.gate.crews[schedule_id] = None
        self.assertEqual(self.book([11]).status_code, 201)
        self.assertEqual(list(self.crewed().values()), ["if-user-1"])

    def test_released_aircraft_after_rebooking_is_free_again(self):
        self.claim()
        self.assertEqual(self.book([11, 12]).status_code, 201)
        self.assertEqual(self.client().post("/api/v1/fleet/A7-APA/release").status_code, 200)
        self.assertEqual(self.crewed(), {})
        self.assertEqual(self.active_bookings(), [])
        self.assertEqual(self.book([11], pilot_id=2).status_code, 201)

    # -- still rejected ------------------------------------------------

    def assert_booking_rejected(self, schedule_ids, *, expected=409, **kwargs):
        before = self.state()
        res = self.book(schedule_ids, **kwargs)
        self.assertEqual(res.status_code, expected, res.text)
        self.assertEqual(self.state(), before)
        return res.text

    def test_aircraft_claimed_by_another_pilot(self):
        self.claim()
        calls = len(self.gate.calls)
        detail = self.assert_booking_rejected([13], pilot_id=2)
        self.assertIn("already claimed", detail)
        self.assertEqual(len(self.gate.calls), calls)

    def test_second_booking_after_a_real_one(self):
        self.claim()
        self.assertEqual(self.book([11]).status_code, 201)
        for schedule_ids in ([11], [13], [11, 12]):
            detail = self.assert_booking_rejected(schedule_ids)
            self.assertIn("active booking", detail)

    def test_dispatched_claim_booking_is_not_replaced(self):
        self.claim()
        self.update(LiveFlightBooking, 1, status="dispatched")
        self.assert_booking_rejected([11])

    def test_claim_booking_on_another_aircraft_is_not_replaced(self):
        self.claim()
        self.assert_booking_rejected([21])

    # -- failures keep the original claim ------------------------------

    def test_gateway_failure_keeps_the_claim(self):
        cases = (
            ("release", OryxGateServerError("down"), 502),
            ("release", OryxGateTimeoutError("slow"), 504),
            ("claim", OryxGateServerError("down"), 502),
            ("claim", OryxGateConflictError("taken"), 409),
        )
        self.claim()
        for action, error, expected in cases:
            for schedule_ids in ([11, 12], [13]):
                with self.subTest(action=action, expected=expected, schedule_ids=schedule_ids):
                    self.gate.fail_next = {action: error}
                    self.assert_booking_rejected(schedule_ids, expected=expected)
        self.assertEqual(self.book([11, 12]).status_code, 201)

    def test_database_failure_keeps_the_claim(self):
        self.claim()
        # This one already has its own Infinite Flight schedule, so OryxGate moves the pilot there.
        self.gate.crews["if-eidw"] = None
        self.update(LiveFlightSchedule, 13, if_schedule_id="if-eidw")
        for schedule_ids in ([11, 12], [13]):
            with self.subTest(schedule_ids=schedule_ids):
                self.assert_booking_rejected(schedule_ids, expected=500, fail_commit=True)


class RouterRegistrationTests(unittest.TestCase):
    def test_v1_and_legacy_booking_routes_coexist(self):
        from app.api.router import api_router

        posts = {r.path for r in api_router.routes if "POST" in getattr(r, "methods", ())}
        self.assertIn("/v1/bookings", posts)
        self.assertIn("/bookings", posts)


if __name__ == "__main__":
    unittest.main()
