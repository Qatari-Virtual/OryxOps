"""Takeoff deadline guard run against real SQL, from booking to automatic release (TASK-6.6)."""

from __future__ import annotations

import asyncio
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, MagicMock, patch

from sqlalchemy.orm import Session

from app.models.guard_alert import GroundTakeoffMonitorState
from app.models.live_models import LiveAircraft, LiveFlightBooking, LiveFlightSchedule
from app.schemas.telemetry import PilotFlightHistoryItem, PilotFlightsData
from app.services.guards import enforce_takeoff_deadline_guard
from app.services.oryxgate import OryxGateNotFoundError, OryxGateTimeoutError

import test_bookings_api
from test_bookings_api import AsyncSessionAdapter


def _flights(*flights: dict) -> PilotFlightsData:
    return PilotFlightsData(
        if_user_id="if-user-1",
        count=len(flights),
        flights=[
            PilotFlightHistoryItem(flight_id=f"fl-{i}", **{"has_taken_off": True, **flight})
            for i, flight in enumerate(flights)
        ],
    )


class TakeoffGuardTests(unittest.TestCase):
    def setUp(self):
        self.api = test_bookings_api.BookingsApiTests()
        self.api.setUp()
        self.gate = self.api.gate
        self.gate.get_pilot_flights.return_value = _flights()

    def tearDown(self):
        self.api.tearDown()

    def run_guard(self, hours: float = 7):
        async def run():
            db = AsyncSessionAdapter(self.api.engine)
            try:
                return await enforce_takeoff_deadline_guard(
                    db, self.gate, now=datetime.now(timezone.utc) + timedelta(hours=hours)
                )
            finally:
                db.close()

        return asyncio.run(run())

    def book_two_legs(self):
        res = self.api.book([11, 12])
        self.assertEqual(res.status_code, 201, res.text)

    def statuses(self):
        return [b.status for b in self.api.rows(LiveFlightBooking)]

    def test_expired_booking_is_released_and_can_be_booked_by_another_pilot(self):
        self.book_two_legs()
        self.assertEqual(self.run_guard(hours=5).released_bookings, 0)

        self.assertEqual(self.run_guard().released_bookings, 2)

        self.assertEqual(self.statuses(), ["released", "released"])
        self.assertIsNone(self.api.rows(LiveAircraft)[0].current_pilot_id)
        self.gate.release_aircraft.assert_awaited_once()
        self.run_guard()  # already closed: not released twice
        self.gate.release_aircraft.assert_awaited_once()
        self.assertEqual(self.api.book([11, 12], pilot_id=2).status_code, 201)

    def test_a_booking_is_never_released_before_its_departure(self):
        """Whatever can be booked departs while the deadline is still running."""
        for minutes in range(15, 24 * 60, 45):
            off_blocks = datetime.utcnow() + timedelta(minutes=minutes)
            self.api.update(
                LiveFlightSchedule,
                11,
                scheduled_departure=off_blocks,
                scheduled_arrival=off_blocks + timedelta(hours=7),
            )
            self.api.update(
                LiveFlightSchedule,
                12,
                scheduled_departure=off_blocks + timedelta(hours=9),
                scheduled_arrival=off_blocks + timedelta(hours=15),
            )
            with self.subTest(departs_in_minutes=minutes):
                if self.api.book([11, 12]).status_code != 201:
                    self.assertGreater(minutes, 5 * 60 - 1)
                    continue
                self.assertEqual(self.run_guard(hours=minutes / 60).released_bookings, 0)
                self.api.client().post("/api/v1/fleet/if-ac-1/release", json={})

    def test_only_a_takeoff_in_the_booked_aircraft_counts(self):
        self.api.update(LiveAircraft, 1, if_organization_aircraft_id="org-ac-1")
        cases = (
            ("booked aircraft", {"aircraft_id": "if-ac-1"}, True),
            ("booked aircraft, organization ID", {"aircraft_id": "org-ac-1"}, True),
            ("another fleet aircraft", {"aircraft_id": "if-ac-2", "origin_icao": "OTHH"}, False),
            ("unknown aircraft elsewhere", {"aircraft_id": "x", "origin_icao": "KJFK"}, False),
            ("unknown aircraft, no origin", {"aircraft_id": "x"}, False),
            ("unknown ID, booked origin", {"aircraft_id": "x", "origin_icao": "OTHH"}, True),
            ("no ID, other origin", {"origin_icao": "KJFK"}, False),
            ("booked aircraft on the ground", {"aircraft_id": "if-ac-1", "has_taken_off": False}, False),
        )
        for name, flight, preserved in cases:
            with self.subTest(name):
                self.book_two_legs()
                self.gate.get_pilot_flights.return_value = _flights(flight)
                res = self.run_guard()
                self.assertEqual(res.preserved_groups, int(preserved))
                self.assertEqual(res.released_bookings, 0 if preserved else 2)
                self.api.client().post("/api/v1/fleet/if-ac-1/release", json={})

    def test_monitors_without_a_two_leg_booking_are_left_alone(self):
        """Other services write to the same table, also for 1-leg assignments."""
        self.assertEqual(self.api.book([11]).status_code, 201)
        with Session(self.api.engine) as s:
            for n in (1, 2):
                s.add(
                    GroundTakeoffMonitorState(
                        schedule_id=f"other-{n}",
                        aircraft_id=f"if-ac-{n}",
                        registration="A7-APA" if n == 1 else "A7-APB",
                        callsign="QR1",
                        origin_icao="OTHH",
                        destination_icao="EGLL",
                        parked_icao="OTHH",
                        crew_json='["if-user-1"]',
                        assigned_since=datetime.now(timezone.utc).replace(tzinfo=None),
                        takeoff_limit_hours=6,
                    )
                )
            s.commit()

        self.assertEqual(self.run_guard().checked_groups, 0)
        self.gate.release_aircraft.assert_not_awaited()
        self.assertEqual(self.statuses(), ["booked"])

    def test_oryxgate_error_keeps_the_booking_and_other_monitors_still_run(self):
        self.book_two_legs()
        self.gate.get_pilot_flights.side_effect = OryxGateTimeoutError("slow")
        self.assertEqual(self.run_guard().released_bookings, 0)
        self.assertEqual(self.statuses(), ["booked", "booked"])

        self.gate.get_pilot_flights.side_effect = None
        self.gate.release_aircraft.side_effect = OryxGateTimeoutError("slow")
        self.assertEqual(self.run_guard().released_bookings, 0)
        self.assertEqual(self.statuses(), ["booked", "booked"])

        self.gate.release_aircraft.side_effect = OryxGateNotFoundError("already released")
        self.assertEqual(self.run_guard().released_bookings, 2)

    def test_booking_released_during_the_takeoff_check_is_not_released_again(self):
        self.book_two_legs()

        async def release_meanwhile(*_args, **_kwargs):
            with Session(self.api.engine) as s:
                s.get(GroundTakeoffMonitorState, self.monitor_id).unassigned = True
                s.commit()
            return _flights()

        self.monitor_id = self.api.rows(GroundTakeoffMonitorState)[0].schedule_id
        self.gate.get_pilot_flights.side_effect = release_meanwhile
        self.assertEqual(self.run_guard().released_bookings, 0)
        self.gate.release_aircraft.assert_not_awaited()


class TakeoffGuardWorkerTests(unittest.IsolatedAsyncioTestCase):
    async def test_worker_keeps_running_after_a_failed_cycle(self):
        from app import main

        guard = AsyncMock(side_effect=[RuntimeError("db down"), None])
        sleep = AsyncMock(side_effect=[None, asyncio.CancelledError])
        with (
            patch("app.services.guards.enforce_takeoff_deadline_guard", guard),
            patch("app.core.database.async_session", MagicMock()) as session,
            patch("app.services.oryxgate.OryxGateClient", MagicMock()) as client,
            patch.object(main.asyncio, "sleep", sleep),
            patch.object(main.settings, "takeoff_guard_interval_seconds", 45),
        ):
            for ctx in (session.return_value, client.return_value):
                ctx.__aenter__ = AsyncMock()
                ctx.__aexit__ = AsyncMock(return_value=False)
            with self.assertRaises(asyncio.CancelledError):
                await main._takeoff_guard_loop()
        self.assertEqual(guard.await_count, 2)
        sleep.assert_awaited_with(45)

    async def test_app_starts_the_worker_only_when_configured(self):
        from app import main

        for token, interval, expected in (("t", 60, 1), ("", 60, 0), ("t", 0, 0)):
            with self.subTest(token=token, interval=interval):
                guard_loop = AsyncMock()
                with (
                    patch("app.core.database.async_session", side_effect=RuntimeError("no db")),
                    patch.object(main, "_takeoff_guard_loop", guard_loop),
                    patch.object(main.settings, "oryxgate_api_token", token),
                    patch.object(main.settings, "takeoff_guard_interval_seconds", interval),
                ):
                    async with main.lifespan(main.app):
                        await asyncio.sleep(0)
                self.assertEqual(guard_loop.await_count, expected)


if __name__ == "__main__":
    unittest.main()
