"""OryxGate releases expired bookings; OryxOps follows it (OPS-2)."""

from __future__ import annotations

import asyncio
import re
import unittest
from pathlib import Path
from unittest.mock import patch

from app.models.live_models import LiveAircraft, LiveFlightBooking
from app.services.oryxgate import OryxGateServerError

import test_bookings_api
from test_bookings_api import takeoff_monitor

APP = Path(__file__).resolve().parents[1] / "app"


class ExpiredClaimTests(test_bookings_api.BookingsTestCase):
    def setUp(self):
        super().setUp()
        self.assertEqual(self.book([11, 12]).status_code, 201)

    def statuses(self):
        return [b.status for b in self.rows(LiveFlightBooking)]

    def test_another_pilot_can_book_the_aircraft_after_oryxgate_released_it(self):
        self.assertEqual(self.book([11, 12], pilot_id=2).status_code, 409)

        self.gate.monitors = [takeoff_monitor("unassigned")]
        res = self.book([11, 12], pilot_id=2)

        self.assertEqual(res.status_code, 201, res.text)
        self.assertEqual(self.statuses(), ["released", "released", "booked", "booked"])
        self.assertEqual(self.rows(LiveAircraft)[0].current_pilot_id, 2)

    def test_another_pilot_can_claim_the_aircraft_after_oryxgate_released_it(self):
        def claim():
            return self.client(pilot_id=2).post("/api/v1/fleet/if-ac-1/claim", json={})

        self.assertEqual(claim().status_code, 409)
        self.gate.monitors = [takeoff_monitor("unassigned")]
        res = claim()
        self.assertEqual(res.status_code, 200, res.text)
        self.assertEqual(self.rows(LiveAircraft)[0].current_pilot_id, 2)

    def test_the_pilot_can_book_another_aircraft_after_oryxgate_released_theirs(self):
        self.assertEqual(self.book([21]).status_code, 409)

        self.gate.monitors = [takeoff_monitor("unassigned")]
        self.assertEqual(self.book([21]).status_code, 201)
        self.assertEqual(self.statuses(), ["released", "released", "booked"])
        self.assertEqual([a.current_pilot_id for a in self.rows(LiveAircraft)], [None, 1])

    def test_a_running_or_unreadable_timer_keeps_the_booking(self):
        self.gate.monitors = [takeoff_monitor("warned")]
        self.assertEqual(self.book([11, 12], pilot_id=2).status_code, 409)
        self.gate.get_monitor.side_effect = OryxGateServerError("down")
        self.assertEqual(self.book([11, 12], pilot_id=2).status_code, 409)
        self.assertEqual(self.statuses(), ["booked", "booked"])


class OryxGateOwnsTheMonitorsTests(unittest.IsolatedAsyncioTestCase):
    def test_the_app_never_touches_oryxgates_tables(self):
        table = re.compile(r"\bif_(stopped_flight|ground_takeoff|schedule_monitor|aircraft_alerts|dm_events)")
        for path in APP.rglob("*.py"):
            self.assertIsNone(table.search(path.read_text(encoding="utf-8-sig")), path)

    async def test_the_app_starts_no_background_worker(self):
        from app import main

        with patch("app.core.database.async_session", side_effect=RuntimeError("no db")):
            before = asyncio.all_tasks()
            async with main.lifespan(main.app):
                self.assertEqual(asyncio.all_tasks(), before)


if __name__ == "__main__":
    unittest.main()
