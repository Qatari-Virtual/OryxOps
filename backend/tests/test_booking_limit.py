"""The limit on how many aircraft a pilot can hold at once (TASK-7.22)."""

from __future__ import annotations

import asyncio
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from sqlalchemy.exc import OperationalError

from app.api.fleet_ops import get_oryxgate_client, router as fleet_ops_router
from app.core.config import Settings, settings
from app.core.database import get_db
from app.core.dependencies import get_current_pilot
from app.schemas.telemetry import ClaimAircraftData, FleetSchedulesData, OrganizationScheduleData
from app.services.assignment import claim_round_trip
from app.services.booking_limit import held_aircraft
from app.services.oryxgate import OryxGateServerError, OryxGateTimeoutError

PILOT = SimpleNamespace(id=1, callsign="QRV001", ifuserid="ME")


def leg(registration, origin, destination, sequence=1, *, crew=("me",), status="Scheduled"):
    return OrganizationScheduleData.model_validate(
        {
            "id": f"{registration}-{sequence}",
            "aircraft_id": f"id-{registration}",
            "registration": registration,
            "origin_icao": origin,
            "destination_icao": destination,
            "sequence": sequence,
            "status": status,
            "crew": [{"user_id": user_id} for user_id in crew],
        }
    )


def round_trip(registration, first=1, **kwargs):
    return [
        leg(registration, "OTHH", "LOWW", first, **kwargs),
        leg(registration, "LOWW", "OTHH", first + 1, **kwargs),
    ]


HOLDS_THREE = [*round_trip("A7-AAA"), *round_trip("A7-BBB"), *round_trip("A7-CCC")]


class HeldAircraftTests(unittest.TestCase):
    def held(self, *schedules, pilot="ME"):
        return [aircraft.registration for aircraft in held_aircraft(list(schedules), pilot)]

    def test_counts_aircraft_not_flights(self):
        self.assertEqual(
            self.held(*round_trip("A7-AAA"), *round_trip("A7-AAA", 3), *round_trip("A7-BBB")),
            ["A7-AAA", "A7-BBB"],
        )

    def test_other_pilots_flights_do_not_count(self):
        self.assertEqual(self.held(*round_trip("A7-AAA", crew=("other",))), [])
        self.assertEqual(self.held(*round_trip("A7-AAA", crew=("other", "me"))), ["A7-AAA"])
        self.assertEqual(self.held(*round_trip("A7-AAA", crew=())), [])

    def test_a_pilot_without_an_infinite_flight_id_holds_nothing(self):
        for missing in (None, "", " "):
            self.assertEqual(self.held(*round_trip("A7-AAA", crew=("",)), pilot=missing), [])

    def test_oryxies_closed_statuses_do_not_count(self):
        # 6 InFlight, 7 Diverted, 9 Cancelled, 11 Arrived
        for status in ("InFlight", "Diverted", "Cancelled", "Arrived", "Completed", "IN_FLIGHT"):
            with self.subTest(status):
                self.assertEqual(self.held(leg("A7-AAA", "OTHH", "LOWW", status=status)), [])

    def test_every_other_status_counts(self):
        for status in ("Unknown", "Scheduled", "Boarding", "Boarded", "TaxiingToRunway", "Takeoff",
                       "Delayed", "TaxiingToParking", None):
            with self.subTest(status):
                self.assertEqual(self.held(leg("A7-AAA", "OTHH", "LOWW", status=status)), ["A7-AAA"])

    def test_a_return_leg_does_not_count(self):
        for outbound in (
            leg("A7-AAA", "OTHH", "LOWW", 1, status="Arrived"),
            leg("A7-AAA", "OTHH", "LOWW", 1, status="InFlight"),
            leg("A7-AAA", "OTHH", "LOWW", 1, crew=("other",)),
        ):
            back = leg("A7-AAA", "LOWW", "OTHH", 2)
            # The order they arrive in does not matter, the sequence does.
            self.assertEqual(self.held(back, outbound), [])

    def test_a_leg_that_is_not_a_return_counts(self):
        outbound = leg("A7-AAA", "OTHH", "LOWW", 1, crew=("other",))
        self.assertEqual(self.held(outbound, leg("A7-AAA", "LOWW", "EGLL", 2)), ["A7-AAA"])
        # The previous leg of another aircraft says nothing about this one.
        self.assertEqual(self.held(outbound, leg("A7-BBB", "LOWW", "OTHH", 2)), ["A7-BBB"])
        # Two legs without airports are not each other's return.
        self.assertEqual(
            self.held(leg("A7-AAA", None, None, 1, crew=()), leg("A7-AAA", None, None, 2)), ["A7-AAA"]
        )


class LockingDB:
    """A database whose pilot row lock is held until the transaction ends, as in MySQL."""

    def __init__(self, lock):
        self.lock = lock
        self.holding = False

    async def execute(self, statement):
        if "FOR UPDATE" in str(statement):
            await self.lock.acquire()
            self.holding = True

    async def end(self):
        if self.holding:
            self.lock.release()
            self.holding = False

    commit = rollback = end


class ClaimLimitTests(unittest.TestCase):
    def setUp(self):
        self.gate = AsyncMock()
        self.offer(*HOLDS_THREE)
        self.gate.claim_aircraft.return_value = ClaimAircraftData(
            aircraft_id="id", registration="A7-NEW", schedule_id="s", assigned_pilot_if_user_id="ME"
        )

    def offer(self, *schedules):
        """What Infinite Flight has, with a free round trip on a new and on a held aircraft."""
        self.gate.get_fleet_schedules.return_value = FleetSchedulesData(
            schedules=[
                *schedules,
                *round_trip("A7-NEW", crew=()),
                *(round_trip("A7-AAA", 3, crew=()) if schedules else []),
            ]
        )

    def app(self):
        app = FastAPI()
        app.include_router(fleet_ops_router)
        app.dependency_overrides[get_current_pilot] = lambda: PILOT
        app.dependency_overrides[get_db] = lambda: AsyncMock()
        app.dependency_overrides[get_oryxgate_client] = lambda: self.gate
        return TestClient(app)

    def claim(self, registration, first=1):
        ids = [f"{registration}-{first}", f"{registration}-{first + 1}"]
        return self.app().post(f"/v1/fleet/{registration}/claim", json={"schedule_ids": ids})

    def assert_nothing_claimed(self):
        self.gate.reorder_aircraft_schedules.assert_not_awaited()
        self.gate.claim_aircraft.assert_not_awaited()

    def test_a_fourth_aircraft_is_refused_and_leaves_nothing_behind(self):
        res = self.claim("A7-NEW")

        self.assertEqual(res.status_code, 409)
        # frontend/src/pages/Fleet.tsx tells the limit by these first words.
        self.assertTrue(res.json()["detail"].startswith("Booking limit reached"))
        self.assertIn("3 aircraft", res.json()["detail"])
        self.assertIn("A7-AAA, A7-BBB, A7-CCC", res.json()["detail"])
        self.assert_nothing_claimed()
        self.gate.get_fleet_schedules.assert_awaited_once_with(include_inactive=True)

    def test_more_legs_on_a_held_aircraft_are_allowed(self):
        self.assertEqual(self.claim("A7-AAA", 3).status_code, 200)
        self.assertEqual(self.gate.claim_aircraft.await_count, 2)

    def test_a_third_aircraft_is_allowed(self):
        self.offer(*round_trip("A7-AAA"), *round_trip("A7-BBB"))
        self.assertEqual(self.claim("A7-NEW").status_code, 200)

    def test_flown_flights_and_return_legs_free_a_place(self):
        flown = [leg("A7-CCC", "OTHH", "LOWW", 1, status="Arrived"), leg("A7-CCC", "LOWW", "OTHH", 2)]
        self.offer(*round_trip("A7-AAA"), *round_trip("A7-BBB"), *flown)
        self.assertEqual(self.claim("A7-NEW").status_code, 200)

    def test_the_limit_is_a_setting(self):
        self.assertEqual(Settings.model_fields["max_booked_aircraft"].default, 3)
        with patch.object(settings, "max_booked_aircraft", 4):
            self.assertEqual(self.claim("A7-NEW").status_code, 200)

    def test_nothing_is_claimed_when_the_schedules_cannot_be_read(self):
        for error, code in ((OryxGateServerError("down", status_code=502), 502),
                            (OryxGateTimeoutError("slow"), 504)):
            with self.subTest(code):
                self.gate.get_fleet_schedules.side_effect = error
                res = self.claim("A7-NEW")
                self.assertEqual(res.status_code, code)
                self.assertIn("nothing was claimed. Try again", res.json()["detail"])
                self.assert_nothing_claimed()

    def test_two_claims_at_once_cannot_both_pass(self):
        crews = {"A7-NEW": (), "A7-NEX": ()}

        async def schedules(**_):
            data = [*round_trip("A7-AAA"), *round_trip("A7-BBB")]
            for registration, crew in crews.items():
                data += round_trip(registration, crew=crew)
            await asyncio.sleep(0)
            return FleetSchedulesData(schedules=data)

        async def claim(registration, **_):
            await asyncio.sleep(0.01)
            crews[registration] = ("me",)
            return self.gate.claim_aircraft.return_value

        self.gate.get_fleet_schedules.side_effect = schedules
        self.gate.claim_aircraft.side_effect = claim

        async def request(lock, registration):
            db = LockingDB(lock)
            try:
                return await claim_round_trip(
                    db, self.gate, PILOT, registration, [f"{registration}-1", f"{registration}-2"]
                )
            except HTTPException as exc:
                return exc.status_code
            finally:
                await db.end()  # the session closes with the request

        async def both():
            lock = asyncio.Lock()
            return await asyncio.gather(*(request(lock, registration) for registration in crews))

        first, second = asyncio.run(both())
        self.assertEqual(first.status, "CLAIMED")
        self.assertEqual(second, 409)
        self.assertEqual([r for r, crew in crews.items() if crew], ["A7-NEW"])

    def test_waiting_too_long_for_another_claim_is_explained(self):
        db = AsyncMock()
        db.execute.side_effect = OperationalError("SELECT", {}, Exception(1205, "Lock wait timeout"))
        with self.assertRaises(HTTPException) as raised:
            asyncio.run(claim_round_trip(db, self.gate, PILOT, "A7-NEW", ["A7-NEW-1", "A7-NEW-2"]))
        self.assertEqual(raised.exception.status_code, 503)
        self.assert_nothing_claimed()

    def test_the_page_can_read_the_limit(self):
        res = self.app().get("/v1/fleet/booking-limit")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json(), {"limit": 3, "held": ["A7-AAA", "A7-BBB", "A7-CCC"]})

        self.gate.get_fleet_schedules.side_effect = OryxGateServerError("down", status_code=502)
        self.assertEqual(self.app().get("/v1/fleet/booking-limit").status_code, 502)


if __name__ == "__main__":
    unittest.main()
