"""Staff guard alerts, read from and written to OryxGate's monitors (TASK-6.8, OPS-3)."""

from __future__ import annotations

import asyncio
import unittest
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.fleet_ops import get_oryxgate_client
from app.api.guards import remind_guard_pilot, router as guards_router
from app.core.database import get_db
from app.core.dependencies import get_current_pilot
from app.models.live_models import LiveAircraft, LiveFlightBooking, LiveFlightSchedule, Pilot
from app.schemas.monitors import MonitorData, MonitorsData
from app.schemas.telemetry import FleetSchedulesData
from app.services.oryxgate import OryxGateError, OryxGateNotFoundError, OryxGateTimeoutError

NOW = datetime.now(timezone.utc).replace(microsecond=0)
WEBHOOK = "app.api.guards.send_fleet_log_webhook"
REMIND = "/api/v1/guards/tod:sched-tod/remind"
RELEASE = "/api/v1/guards/tod:sched-tod/force-release"


class FakeDB:
    def __init__(self, **tables):
        self.tables = tables
        self.commit = AsyncMock()

    async def execute(self, statement):
        items = self.tables.get(statement.column_descriptions[0]["entity"].__name__, [])
        return SimpleNamespace(
            scalars=lambda: SimpleNamespace(all=lambda: list(items)),
            scalar_one_or_none=lambda: next(iter(items), None),
        )


class FakeGate:
    def __init__(self, *monitors):
        self.monitors = {m.schedule_id: m for m in monitors}
        self.release_monitor = AsyncMock()
        self.get_fleet_schedules = AsyncMock(
            return_value=FleetSchedulesData.model_validate(
                {
                    "schedules": [
                        {
                            "id": "sched-tod",
                            "callsign": "QR701",
                            "origin_icao": "OTHH",
                            "destination_icao": "KJFK",
                            "crew": [{"user_id": "if-user-7"}],
                        },
                        {"id": "sched-to", "callsign": "QR1", "crew": [{"user_id": "if-user-9"}]},
                    ]
                }
            )
        )

    async def get_monitors(self, lifecycle, limit):
        return MonitorsData(monitors=[m for m in self.monitors.values() if m.lifecycle == lifecycle])

    async def get_monitor(self, schedule_id):
        if schedule_id not in self.monitors:
            raise OryxGateNotFoundError("No such monitor")
        return self.monitors[schedule_id]

    async def ack_monitor(self, schedule_id, payload):
        self.monitors[schedule_id].warning_sent_at = payload.warning_sent_at


def _stopped(**extra):
    values = {
        "schedule_id": "sched-tod",
        "monitor_type": "stopped",
        "aircraft_id": "if-bab",
        "registration": "A7-BAB",
        "lifecycle": "warned",
        "timer_started_at": NOW - timedelta(minutes=18),
    }
    return MonitorData(**{**values, **extra})


def _takeoff(**extra):
    values = {
        "schedule_id": "sched-to",
        "monitor_type": "takeoff",
        "aircraft_id": "if-apa",
        "registration": "A7-APA",
        "lifecycle": "monitoring",
        "timer_started_at": NOW - timedelta(hours=4),
        "parked_icao": "OTHH",
        "limit_hours": 6,
    }
    return MonitorData(**{**values, **extra})


class GuardsApiTests(unittest.TestCase):
    def setUp(self):
        self.pilot = Pilot(id=7, callsign="QRV007", ifuserid="if-user-7", discordid="111")
        self.aircraft = LiveAircraft(
            id=1, aircraft_type_id=1, registration="A7-BAB", if_aircraft_id="if-bab", current_pilot_id=7
        )
        self.booking = LiveFlightBooking(id=10, schedule_id=100, departure_pilot_id=7, status="booked")
        self.db = FakeDB(
            Pilot=[self.pilot, Pilot(id=9, callsign="QRV009", ifuserid="IF-USER-9", discordid="222")],
            LiveAircraft=[self.aircraft],
            LiveFlightSchedule=[LiveFlightSchedule(id=100, aircraft_id=1)],
            LiveFlightBooking=[self.booking],
        )
        self.gate = FakeGate(_stopped(), _takeoff())

    def client(self, pilot=None):
        app = FastAPI()
        app.include_router(guards_router, prefix="/api")
        app.dependency_overrides[get_current_pilot] = lambda: pilot or self.pilot
        app.dependency_overrides[get_oryxgate_client] = lambda: self.gate
        app.dependency_overrides[get_db] = lambda: self.db
        return TestClient(app)

    def alerts(self):
        res = self.client().get("/api/v1/guards/alerts")
        self.assertEqual(res.status_code, 200, res.text)
        self.assertEqual(res.json()["count"], len(res.json()["alerts"]))
        return {a["alert_type"]: a for a in res.json()["alerts"]}

    def test_alerts_come_from_oryxgates_open_monitors(self):
        alerts = self.alerts()

        stopped = alerts["stopped_at_tod"]
        self.assertEqual(
            (stopped["alert_id"], stopped["registration"], stopped["pilot_id"], stopped["pilot_callsign"]),
            ("tod:sched-tod", "A7-BAB", 7, "QRV007"),
        )
        self.assertIsNone(stopped["escalates_at"])

        takeoff = alerts["takeoff_deadline_expired"]
        self.assertEqual((takeoff["alert_id"], takeoff["pilot_callsign"]), ("takeoff:sched-to", "QRV009"))
        self.assertEqual(datetime.fromisoformat(takeoff["escalates_at"]), NOW + timedelta(hours=2))
        self.assertTrue(7100 < takeoff["seconds_remaining"] <= 7200)

    def test_closed_monitors_are_not_alerts(self):
        self.gate = FakeGate(_stopped(lifecycle="claimed"), _takeoff(lifecycle="unassigned"))
        self.assertEqual(self.alerts(), {})
        self.gate.get_fleet_schedules.assert_not_awaited()

    def test_alerts_survive_a_failed_crew_lookup(self):
        self.gate.get_fleet_schedules.side_effect = OryxGateError("down")
        alerts = self.alerts()
        self.assertEqual(alerts["stopped_at_tod"]["pilot_callsign"], "QRV007")
        self.assertIsNone(alerts["takeoff_deadline_expired"]["pilot_callsign"])

    def test_the_pilot_of_an_ended_claim_has_no_say_in_the_next_flight(self):
        # Pilot 7 still holds our claim, but OryxGate gave the flight to pilot 9.
        self.gate.get_fleet_schedules.return_value.schedules[0].crew[0].user_id = "if-user-9"
        self.assertEqual(self.alerts()["stopped_at_tod"]["pilot_callsign"], "QRV009")
        with patch(WEBHOOK, AsyncMock(return_value=True)) as webhook:
            self.assertEqual(self.client().post(REMIND).status_code, 200)
        self.assertIn("222", webhook.await_args.args[1])
        self.db.tables.update(StaffRole=[], Permission=[])
        self.assertEqual(self.client().post(RELEASE).status_code, 403)
        self.gate.release_monitor.assert_not_awaited()

        self.gate.get_fleet_schedules.return_value.schedules[0].crew = []
        self.assertIsNone(self.alerts()["stopped_at_tod"]["pilot_callsign"])

    def test_our_claim_counts_when_oryxgate_cannot_name_the_crew(self):
        self.gate.get_fleet_schedules.side_effect = OryxGateError("down")
        self.assertEqual(self.client().post(RELEASE).status_code, 200)

    def test_gateway_failures(self):
        for error, code in ((OryxGateError("down"), 502), (OryxGateTimeoutError("slow"), 504)):
            self.gate.get_monitors = AsyncMock(side_effect=error)
            self.assertEqual(self.client().get("/api/v1/guards/alerts").status_code, code)
            self.gate.get_monitor = AsyncMock(side_effect=error)
            self.assertEqual(self.client().post(REMIND).status_code, code)
            self.assertEqual(self.client().post(RELEASE).status_code, code)

    def test_unknown_closed_or_mismatched_alert_is_404(self):
        for alert_id in ("tod:nope", "tod:sched-to"):
            self.assertEqual(self.client().post(f"/api/v1/guards/{alert_id}/remind").status_code, 404)
        self.gate = FakeGate(_stopped(lifecycle="resolved"))
        self.assertEqual(self.client().post(REMIND).status_code, 404)

    def test_remind_tells_oryxgate_and_waits_ten_minutes(self):
        with patch(WEBHOOK, AsyncMock(return_value=True)) as webhook:
            self.assertEqual(self.client().post(REMIND).status_code, 200)
            message = webhook.await_args.args[1]
            self.assertIn("A7-BAB (QR701)", message)
            self.assertIn("OTHH -> KJFK", message)
            self.assertIn("111", message)
            self.assertIsNotNone(self.alerts()["stopped_at_tod"]["last_reminded_at"])

            self.assertEqual(self.client().post(REMIND).status_code, 429)
            webhook.assert_awaited_once()

            self.gate.monitors["sched-tod"].warning_sent_at = NOW - timedelta(minutes=11)
            self.assertEqual(self.client().post(REMIND).status_code, 200)

    def test_failed_reminder_starts_no_cooldown(self):
        with patch(WEBHOOK, AsyncMock(return_value=False)):
            self.assertEqual(self.client().post(REMIND).status_code, 502)
        self.assertIsNone(self.gate.monitors["sched-tod"].warning_sent_at)

    def test_reminder_counts_as_sent_when_oryxgate_cannot_store_it(self):
        self.gate.ack_monitor = AsyncMock(side_effect=OryxGateError("down"))
        with patch(WEBHOOK, AsyncMock(return_value=True)):
            self.assertEqual(self.client().post(REMIND).status_code, 200)

    def test_concurrent_reminders_send_one(self):
        async def slow_webhook(*_):
            await asyncio.sleep(0.05)
            return True

        async def run():
            calls = [
                remind_guard_pilot("tod:sched-tod", _pilot=self.pilot, db=self.db, oryxgate=self.gate)
                for _ in range(2)
            ]
            return await asyncio.gather(*calls, return_exceptions=True)

        with patch(WEBHOOK, AsyncMock(side_effect=slow_webhook)) as webhook:
            results = asyncio.run(run())
        self.assertEqual([getattr(r, "status_code", 200) for r in results], [200, 429])
        webhook.assert_awaited_once()

    def test_only_staff_or_the_pilot_can_force_release(self):
        stranger = Pilot(id=99, callsign="QRV099", ifuserid="if-user-99")
        self.assertEqual(self.client(stranger).post(RELEASE).status_code, 403)
        self.gate.release_monitor.assert_not_awaited()
        self.assertEqual(self.aircraft.current_pilot_id, 7)

        res = self.client(Pilot(id=1, callsign="QRV001", ifuserid="if-user-1")).post(RELEASE)
        self.assertEqual((res.status_code, res.json()["status"]), (200, "AVAILABLE"))
        self.gate.release_monitor.assert_awaited_once_with("sched-tod", reason="force_release")
        self.assertIsNone(self.aircraft.current_pilot_id)
        self.assertEqual(self.booking.status, "released")
        self.db.commit.assert_awaited()

    def test_force_release_clears_our_claim_when_oryxgate_already_did(self):
        self.gate.release_monitor.side_effect = OryxGateNotFoundError("gone")
        self.assertEqual(self.client().post(RELEASE).status_code, 200)
        self.assertEqual(self.booking.status, "released")

    def test_failed_force_release_keeps_our_claim(self):
        self.gate.release_monitor.side_effect = OryxGateError("down")
        self.assertEqual(self.client().post(RELEASE).status_code, 502)
        self.assertEqual((self.aircraft.current_pilot_id, self.booking.status), (7, "booked"))


if __name__ == "__main__":
    unittest.main()
