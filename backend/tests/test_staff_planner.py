"""TASK-8.2 Staff Schedule Planner (docs/staff-operations-spec.md section 5)."""

from __future__ import annotations

import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.staff_ops import get_oryxgate_client
from app.api.staff_planner import router
from app.core.database import get_db
from app.core.dependencies import get_current_pilot
from app.models.live_models import Aircraft, Route, StaffRole
from app.schemas.telemetry import (
    FleetSchedulesData,
    LiveAircraft,
    LiveFleetData,
    OrganizationScheduleData,
    ScheduleCrewData,
)
from app.services.oryxgate import OryxGateTimeoutError

STAFF = SimpleNamespace(id=5, callsign="QRV777", ifuserid="if-staff")
PILOT = SimpleNamespace(id=9, callsign="QRV999", ifuserid="if-pilot")
PAX = Aircraft(id=1, name="Airbus A350-900", icao="A359", liveryname="Qatar Airways", ifliveryid="pax")
CARGO = Aircraft(id=2, name="Boeing 777F", icao="B77F", liveryname="Qatar Cargo", ifliveryid="cargo")
OUT = Route(id=10, fltnum="QTR1,QTR1A", dep="OTHH", arr="EGLL", duration=25200)
BACK = Route(id=11, fltnum="QTR2", dep="EGLL", arr="OTHH", duration=23400)


class _Result:
    def __init__(self, items):
        self._items = items

    def scalars(self):
        return SimpleNamespace(all=lambda: list(self._items))

    def all(self):
        return list(self._items)

    def scalar_one_or_none(self):
        return self._items[0] if self._items else None


class FakeDB:
    def __init__(self, staff=True):
        self.staff = staff

    async def execute(self, statement):
        name = statement.column_descriptions[0]["entity"].__name__
        if name == "Aircraft":
            return _Result([PAX, CARGO])
        if name == "Route":
            return _Result([OUT, BACK])
        if name == "StaffRole":
            role = StaffRole(id=1, user_id=5, level="Staff", role_name="Scheduler")
            return _Result([role] if self.staff else [])
        return _Result([])


def queued(schedule_id, origin, destination, *, sequence, callsign="QTR1", crew=False, **extra):
    return OrganizationScheduleData(
        id=schedule_id,
        registration="A7-ALA",
        callsign=callsign,
        origin_icao=origin,
        destination_icao=destination,
        status="Scheduled",
        sequence=sequence,
        crew=[ScheduleCrewData(user_id="u1", username="Ifc")] if crew else [],
        **extra,
    )


def gateway(queue=(), livery="pax"):
    fake = AsyncMock()
    fake.get_live_fleet.return_value = LiveFleetData(
        aircraft=[LiveAircraft(registration="A7-ALA", livery_content_id=livery, is_on_ground=True)]
    )
    fake.get_aircraft_schedules.return_value = FleetSchedulesData(schedules=list(queue))
    fake.create_aircraft_schedules.side_effect = lambda reg, legs: [
        {"index": i, "status": "created", "schedule_id": f"new{i}"} for i in range(len(legs))
    ]
    return fake


class PlannerTests(unittest.TestCase):
    def client(self, fake, pilot=STAFF, staff=True):
        app = FastAPI()
        app.include_router(router, prefix="/api")
        app.dependency_overrides[get_current_pilot] = lambda: pilot
        app.dependency_overrides[get_db] = lambda: FakeDB(staff)
        app.dependency_overrides[get_oryxgate_client] = lambda: fake
        return TestClient(app)

    def publish(self, fake, legs, known=()):
        return self.client(fake).post(
            "/api/v1/staff/planner/A7-ALA/legs",
            json={"legs": legs, "known_schedule_ids": list(known)},
        )

    def test_staff_only(self):
        response = self.client(gateway(), PILOT, staff=False).get("/api/v1/staff/planner/A7-ALA")
        self.assertEqual(response.status_code, 403)

    def test_returns_queue_and_routes(self):
        fake = gateway([queued("a", "OTHH", "EGLL", sequence=1, crew=True)])
        body = self.client(fake).get("/api/v1/staff/planner/a7ala").json()
        self.assertEqual(body["aircraft"]["hubs"], ["OTHH"])
        self.assertFalse(body["queue"][0]["open"])
        self.assertEqual({r["id"] for r in body["routes"]}, {10, 11})
        self.assertEqual(body["routes"][-1]["flight_numbers"], ["QTR1", "QTR1A"])

    def test_cargo_is_refused(self):
        response = self.client(gateway(livery="cargo")).get("/api/v1/staff/planner/A7-ALA")
        self.assertEqual(response.status_code, 409)

    def test_route_of_another_type_publishes_nothing(self):
        fake = gateway()
        response = self.publish(fake, [{"route_id": 10, "callsign": "QTR1"}, {"route_id": 99, "callsign": "X"}])
        self.assertEqual(response.status_code, 422)
        fake.create_aircraft_schedules.assert_not_called()

    def test_timed_legs_are_published_in_time_order_with_arrivals(self):
        fake = gateway()
        response = self.publish(
            fake,
            [
                {"route_id": 11, "callsign": "qtr2", "departure_utc": "2026-12-31T20:00:00Z"},
                {"route_id": 10, "callsign": "QTR1", "departure_utc": "2026-12-31T08:00:00Z"},
            ],
        )
        legs = fake.create_aircraft_schedules.call_args.kwargs["legs"]
        self.assertEqual([leg["callsign"] for leg in legs], ["QTR1", "QTR2"])
        self.assertEqual(legs[0]["scheduled_arrival_utc"], "2026-12-31T15:00:00Z")
        self.assertEqual([leg["schedule_id"] for leg in response.json()["legs"]], ["new1", "new0"])

    def test_chain_not_ending_at_a_hub_is_warned_not_blocked(self):
        response = self.publish(gateway(), [{"route_id": 10, "callsign": "QTR1"}])
        self.assertEqual(response.json()["legs"][0]["status"], "created")
        self.assertIn("hub", response.json()["warnings"][0])

    def test_retry_skips_legs_that_appeared_since_but_not_known_ones(self):
        fake = gateway([
            queued("old", "OTHH", "EGLL", sequence=1),
            queued("lost-reply", "OTHH", "EGLL", sequence=2),
        ])
        leg = {"route_id": 10, "callsign": "QTR1"}
        response = self.publish(fake, [leg, leg], known=["old"])
        statuses = [item["status"] for item in response.json()["legs"]]
        self.assertEqual(statuses, ["already_there", "created"])
        self.assertEqual(len(fake.create_aircraft_schedules.call_args.kwargs["legs"]), 1)

    def test_partial_failure_reports_each_leg(self):
        fake = gateway()
        fake.create_aircraft_schedules.side_effect = lambda reg, legs: [
            {"index": 0, "status": "failed", "detail": "HTTP 400"}
        ]
        response = self.publish(fake, [{"route_id": 10, "callsign": "A"}, {"route_id": 11, "callsign": "B"}])
        legs = response.json()["legs"]
        self.assertEqual([leg["status"] for leg in legs], ["failed", "failed"])
        self.assertIn("Not attempted", legs[1]["detail"])

    def test_gateway_timeout_is_504(self):
        fake = gateway()
        fake.create_aircraft_schedules.side_effect = OryxGateTimeoutError("slow")
        self.assertEqual(self.publish(fake, [{"route_id": 10, "callsign": "A"}]).status_code, 504)

    def test_crewed_leg_cannot_be_deleted_or_changed(self):
        fake = gateway([queued("a", "OTHH", "EGLL", sequence=1, crew=True)])
        client = self.client(fake)
        self.assertEqual(client.delete("/api/v1/staff/planner/A7-ALA/legs/a").status_code, 409)
        self.assertEqual(client.put("/api/v1/staff/planner/A7-ALA/legs/a", json={}).status_code, 409)
        fake.delete_schedule.assert_not_called()
        fake.update_schedule.assert_not_called()

    def test_delete_open_leg(self):
        fake = gateway([queued("a", "OTHH", "EGLL", sequence=1)])
        response = self.client(fake).delete("/api/v1/staff/planner/A7-ALA/legs/a")
        self.assertEqual(response.status_code, 204)
        fake.delete_schedule.assert_awaited_once_with("a")

    def test_move_up_swaps_with_the_leg_above(self):
        fake = gateway([
            queued("top", "OTHH", "EGLL", sequence=1, crew=True),
            queued("b", "EGLL", "OTHH", sequence=2),
            queued("c", "OTHH", "EGLL", sequence=3),
        ])
        client = self.client(fake)
        self.assertEqual(client.post("/api/v1/staff/planner/A7-ALA/legs/c/move-up").status_code, 204)
        fake.reorder_aircraft_schedules.assert_awaited_once_with("A7-ALA", schedule_ids=["c", "b"])
        self.assertEqual(client.post("/api/v1/staff/planner/A7-ALA/legs/b/move-up").status_code, 409)

    def test_times_need_both_ends_in_order(self):
        fake = gateway([queued("a", "OTHH", "EGLL", sequence=1)])
        url = "/api/v1/staff/planner/A7-ALA/legs/a"
        client = self.client(fake)
        self.assertEqual(client.put(url, json={"departure_utc": "2026-12-31T08:00:00Z"}).status_code, 422)
        ok = client.put(url, json={"departure_utc": "2026-12-31T08:00:00Z", "arrival_utc": "2026-12-31T15:00:00Z"})
        self.assertEqual(ok.status_code, 204)
        self.assertFalse(fake.update_schedule.call_args.args[1]["is_timeless"])


if __name__ == "__main__":
    unittest.main()
