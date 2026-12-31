from __future__ import annotations

import unittest
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.fleet_ops import get_oryxgate_client, router
from app.core.database import get_db
from app.core.dependencies import get_current_pilot
from app.services.my_assignment import _airports
from app.models.live_models import Aircraft, Route
from app.schemas.monitors import MonitorData, MonitorsData
from app.schemas.telemetry import FleetSchedulesData, LiveFleetData, PilotFlightsData, StoppedFleetData
from app.services.oryxgate import OryxGateError, OryxGateTimeoutError

ME = "if-user-me"


def schedule(sid, origin, destination, *, crew=(ME,), registration="A7-ANN"):
    return {
        "id": sid,
        "aircraft_id": f"id-{registration}",
        "registration": registration,
        "callsign": f"QTR{sid}",
        "origin_icao": origin,
        "destination_icao": destination,
        "crew": [{"user_id": user_id} for user_id in crew],
    }


class FakeDB:
    def __init__(self, rows):
        self.rows = rows

    async def execute(self, statement):
        items = self.rows.get(statement.column_descriptions[0]["entity"], [])
        return SimpleNamespace(scalars=lambda: SimpleNamespace(all=lambda: list(items)))


class MyAssignmentTests(unittest.TestCase):
    def get(self, schedules=(), *, ifuserid=ME, error=None, fleet=(), rows=None, flights=(), flights_error=None, stopped=(), stopped_error=None, monitors=(), monitors_error=None):
        self.client = AsyncMock()
        self.client.get_monitors.side_effect = monitors_error or (
            lambda lifecycle, limit: MonitorsData(monitors=[m for m in monitors if m.lifecycle == lifecycle])
        )
        if error:
            self.client.get_fleet_schedules.side_effect = error
        else:
            self.client.get_fleet_schedules.return_value = FleetSchedulesData.model_validate(
                {"count": len(schedules), "schedules": list(schedules)}
            )

        self.client.get_live_fleet.return_value = LiveFleetData.model_validate(
            {"aircraft": list(fleet)}
        )

        if stopped_error:
            self.client.get_stopped_fleet.side_effect = stopped_error
        else:
            self.client.get_stopped_fleet.return_value = StoppedFleetData.model_validate(
                {"stopped_aircraft": list(stopped)}
            )

        if flights_error:
            self.client.get_pilot_flights.side_effect = flights_error
        else:
            self.client.get_pilot_flights.return_value = PilotFlightsData.model_validate(
                {"if_user_id": ME, "flights": list(flights)}
            )

        async def db():
            yield FakeDB(rows or {})

        async def client():
            yield self.client

        app = FastAPI()
        app.include_router(router, prefix="/api")
        app.dependency_overrides[get_current_pilot] = lambda: SimpleNamespace(id=1, ifuserid=ifuserid)
        app.dependency_overrides[get_oryxgate_client] = client
        app.dependency_overrides[get_db] = db
        return TestClient(app).get("/api/v1/fleet/my-assignment")

    def test_returns_only_the_pilots_crew_assignment(self):
        body = self.get(
            [
                schedule("9", "OTHH", "LFPG", crew=("someone-else",), registration="A7-ZZZ"),
                schedule("1", "OTHH", "EGLL"),
            ]
        ).json()

        self.assertTrue(body["linked"])
        self.assertEqual(body["assignments"][0]["registration"], "A7-ANN")
        self.assertEqual([leg["schedule_id"] for leg in body["assignments"][0]["legs"]], ["1"])

    def test_orders_connecting_legs_and_skips_other_airframes(self):
        body = self.get(
            [
                schedule("2", "EGLL", "KJFK"),
                schedule("1", "OTHH", "EGLL"),
                schedule("3", "OTHH", "LFPG", registration="A7-ZZZ"),
            ]
        ).json()

        self.assertEqual(body["assignments"][0]["registration"], "A7-ANN")
        self.assertEqual([leg["schedule_id"] for leg in body["assignments"][0]["legs"]], ["1", "2"])

    def test_returns_every_aircraft_the_pilot_holds(self):
        body = self.get(
            [
                schedule("1", "OTHH", "EGLL"),
                schedule("3", "OTHH", "LFPG", registration="A7-ZZZ"),
                schedule("2", "EGLL", "OTHH"),
            ]
        ).json()

        self.assertEqual(
            [(a["registration"], [leg["schedule_id"] for leg in a["legs"]]) for a in body["assignments"]],
            [("A7-ANN", ["1", "2"]), ("A7-ZZZ", ["3"])],
        )

    def test_adds_airframe_route_and_airport_details(self):
        rows = {
            Aircraft: [SimpleNamespace(icao="A21N", name="Airbus A321 NEO", liveryname="Generic")],
            Route: [
                SimpleNamespace(dep="OTHH", arr="LOWW", fltnum="QR999", duration=1),
                SimpleNamespace(dep="OTHH", arr="LOWW", fltnum="QR181,QR183", duration=20400),
            ],
        }
        body = self.get(
            [schedule("1", "OTHH", "LOWW") | {"callsign": "QR183"}],
            fleet=[{"registration": "A7-ANN", "livery_content_id": "livery-1"}],
            rows=rows,
        ).json()["assignments"][0]

        self.assertEqual(
            (body["aircraft_icao"], body["aircraft_name"], body["livery_name"]),
            ("A21N", "Airbus A321 NEO", "Generic"),
        )
        leg = body["legs"][0]
        self.assertEqual(leg["duration_seconds"], 20400)
        self.assertEqual((leg["origin_city"], leg["origin_country"]), ("Doha", "QA"))
        self.assertEqual((leg["destination_city"], leg["destination_country"]), ("Vienna", "AT"))

    def test_missing_details_do_not_fail_the_request(self):
        body = self.get([schedule("1", "OTHH", "ZZZZ")]).json()["assignments"][0]

        self.assertIsNone(body["aircraft_name"])
        self.assertIsNone(body["legs"][0]["duration_seconds"])
        self.assertIsNone(body["legs"][0]["destination_city"])

    def test_assignments_carry_the_takeoff_deadline(self):
        def timer(schedule_id, hour, **extra):
            started = datetime(2027, 1, 15, hour, tzinfo=timezone.utc)
            values = {"monitor_type": "takeoff", "lifecycle": "monitoring", "limit_hours": 6}
            return MonitorData(schedule_id=schedule_id, timer_started_at=started, **{**values, **extra})

        two = [schedule("1", "OTHH", "EGLL"), schedule("2", "EGLL", "OTHH")]

        def deadline(schedules, **kwargs):
            return self.get(schedules, **kwargs).json()["assignments"][0]["takeoff_deadline_at"]

        timers = [timer("2", 9), timer("1", 8, lifecycle="warned"), timer("other", 1)]
        self.assertEqual(deadline(two, monitors=timers), "2027-01-15T14:00:00Z")
        self.assertEqual(deadline(two[:1], monitors=timers), "2027-01-15T14:00:00Z")
        self.assertIsNone(deadline(two))
        self.assertIsNone(deadline(two, monitors=[timer("1", 8, monitor_type="stopped")]))
        self.assertIsNone(deadline(two, monitors=[timer("1", 8, limit_hours=None)]))
        self.assertIsNone(deadline(two, monitors_error=OryxGateError("down")))

    def test_marks_the_stopped_leg_whether_or_not_the_track_was_read(self):
        two = [schedule("1", "OTHH", "EGLL"), schedule("2", "EGLL", "OTHH")]
        stopped = [{"registration": "A7ANN", "stopped_at_tod": False, "active_schedule": {"id": "2"}}]

        legs = self.get(two, stopped=stopped).json()["assignments"][0]["legs"]
        self.assertEqual([leg["stopped"] for leg in legs], [False, True])

        legs = self.get(two).json()["assignments"][0]["legs"]
        self.assertEqual([leg["stopped"] for leg in legs], [False, False])

    def test_a_failed_stopped_lookup_does_not_fail_the_request(self):
        response = self.get([schedule("1", "OTHH", "EGLL")], stopped_error=OryxGateError("down"))

        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.json()["assignments"][0]["legs"][0]["stopped"])

    def test_the_leg_being_flown_carries_its_takeoff_time(self):
        flight = {
            "flight_id": "f-1",
            "origin_icao": "OTHH",
            "destination_icao": "EGLL",
            "is_active": True,
            "has_taken_off": True,
            "takeoff_at": "2027-01-15T08:12:00Z",
        }
        two = [schedule("1", "OTHH", "EGLL"), schedule("2", "EGLL", "OTHH")]

        legs = self.get(two, flights=[flight]).json()["assignments"][0]["legs"]

        self.assertEqual([leg["takeoff_at"] for leg in legs], ["2027-01-15T08:12:00Z", None])
        self.client.get_pilot_flights.side_effect = None
        down = self.get(two, flights_error=OryxGateError("down")).json()["assignments"][0]["legs"]
        self.assertIsNone(down[0]["takeoff_at"])

    def test_no_assignment(self):
        self.assertEqual(self.get([]).json(), {"linked": True, "assignments": []})

    def test_unlinked_pilot_does_not_call_oryxgate(self):
        self.assertEqual(self.get(ifuserid=None).json(), {"linked": False, "assignments": []})
        self.client.get_fleet_schedules.assert_not_called()

    def test_gateway_failures(self):
        self.assertEqual(self.get(error=OryxGateError("down")).status_code, 502)
        self.assertEqual(self.get(error=OryxGateTimeoutError("slow")).status_code, 504)


class CityNameTests(unittest.TestCase):
    def test_districts_in_brackets_are_left_out(self):
        self.assertEqual(_airports()["LFPG"], ("Paris", "FR"))
        self.assertEqual(_airports()["YSSY"], ("Sydney", "AU"))
        self.assertEqual(_airports()["OTHH"], ("Doha", "QA"))


if __name__ == "__main__":
    unittest.main()
