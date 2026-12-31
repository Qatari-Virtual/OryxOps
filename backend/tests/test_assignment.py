from __future__ import annotations

import asyncio
import unittest
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.fleet_ops import get_oryxgate_client, router as fleet_ops_router
from app.core.database import get_db
from app.core.dependencies import get_current_pilot
from app.schemas.telemetry import (
    StoppedAircraft,
    FleetSchedulesData,
    OrganizationScheduleData,
    ScheduleCrewData,
    ClaimAircraftData,
    FleetSchedulesData,
    LiveAircraft as GateLiveAircraft,
    LiveFleetData,
    ReleaseAircraftData,
    StoppedFleetData,
)
from app.services.oryxgate import (
    OryxGateConflictError,
    OryxGateNotFoundError,
    OryxGateServerError,
)


class _FakeScalars:
    def __init__(self, items):
        self._items = items

    def all(self):
        return list(self._items)


class _FakeResult:
    def __init__(self, items=None, *, rowcount: int = 1):
        self._items = items or []
        self.rowcount = rowcount

    def scalars(self):
        return _FakeScalars(self._items)

    def scalar_one_or_none(self):
        return self._items[0] if self._items else None

    def all(self):
        """Column rows, which only the check for expired claims reads (test_takeoff_guard.py)."""
        return []


class InMemoryAssignmentStore:
    """Thread/async-safe in-memory DB state simulating atomic row locking."""

    def __init__(self):
        self._lock = asyncio.Lock()
        self.aircraft = [
            SimpleNamespace(
                id=1,
                registration="A7-APA",
                if_aircraft_id="if-ac-1",
                current_airport="OTHH",
                home_base="OTHH",
                current_pilot_id=None,
                status="parked",
                aircraft_type=SimpleNamespace(icao="A359", name="Airbus A350-900", liveryname="Qatar Airways"),
            )
        ]
        now = datetime.now(timezone.utc)
        self.schedules = [
            SimpleNamespace(
                id=10,
                aircraft_id=1,
                departure="OTHH",
                arrival="EGLL",
                flight_number="QR001",
                scheduled_departure=now + timedelta(hours=1),
                scheduled_arrival=now + timedelta(hours=8),
                status="approved",
                actual_arrival=None,
                if_schedule_id=None,
            )
        ]
        self.bookings: list[SimpleNamespace] = []


class FakeAssignmentDB:
    """Simulates SQLAlchemy AsyncSession against InMemoryAssignmentStore."""

    def __init__(self, store: InMemoryAssignmentStore):
        self.store = store
        self._pending_pilot_id: int | None = None
        self._pending_booking: SimpleNamespace | None = None
        self.rolled_back = False
        self.committed = False

    async def execute(self, statement):
        sql_text = str(statement)
        if "UPDATE live_aircraft" in sql_text:
            async with self.store._lock:
                ac = self.store.aircraft[0]
                if ac.current_pilot_id is not None:
                    return _FakeResult(rowcount=0)
                params = statement.compile().params
                pilot_id = next(
                    (v for k, v in params.items() if "current_pilot_id" in k),
                    1,
                )
                ac.current_pilot_id = pilot_id
                self._pending_pilot_id = pilot_id
                return _FakeResult(rowcount=1)

        if "FROM live_aircraft" in sql_text:
            return _FakeResult(self.store.aircraft)

        if "FROM live_flight_schedule" in sql_text:
            return _FakeResult(self.store.schedules)

        if "FROM live_flight_bookings" in sql_text:
            return _FakeResult(self.store.bookings)

        return _FakeResult([])

    def add(self, obj):
        self._pending_booking = obj
        if getattr(obj, "id", None) is None:
            obj.id = len(self.store.bookings) + 1
        self.store.bookings.append(obj)

    async def commit(self):
        self.committed = True
        self._pending_pilot_id = None
        self._pending_booking = None

    async def rollback(self):
        self.rolled_back = True
        async with self.store._lock:
            if self._pending_pilot_id is not None:
                self.store.aircraft[0].current_pilot_id = None
                self._pending_pilot_id = None
            if self._pending_booking is not None and self._pending_booking in self.store.bookings:
                self.store.bookings.remove(self._pending_booking)
                self._pending_booking = None


def _make_app(mock_client, store: InMemoryAssignmentStore, *, pilot_id: int = 1, ifuserid: str = "if-user-1") -> FastAPI:
    app = FastAPI()
    app.include_router(fleet_ops_router, prefix="/api")
    app.dependency_overrides[get_current_pilot] = lambda: SimpleNamespace(
        id=pilot_id,
        callsign=f"QRV{pilot_id:03d}",
        ifuserid=ifuserid,
    )

    async def _override_client():
        yield mock_client

    async def _override_db():
        yield FakeAssignmentDB(store)

    app.dependency_overrides[get_oryxgate_client] = _override_client
    app.dependency_overrides[get_db] = _override_db
    return app


class AssignmentApiTests(unittest.IsolatedAsyncioTestCase):
    async def test_concurrent_claim_one_succeeds_and_competing_gets_409(self):
        store = InMemoryAssignmentStore()

        async def _slow_claim(*args, **kwargs):
            await asyncio.sleep(0.05)
            return ClaimAircraftData(
                aircraft_id="if-ac-1",
                registration="A7-APA",
                schedule_id="10",
                assigned_pilot_if_user_id=kwargs["pilot_if_user_id"],
                status="CLAIMED",
            )

        mock_client = AsyncMock()
        mock_client.claim_aircraft.side_effect = _slow_claim
        mock_client.get_fleet_schedules.return_value = FleetSchedulesData()

        from app.services.assignment import claim_airframe

        db1 = FakeAssignmentDB(store)
        db2 = FakeAssignmentDB(store)
        pilot1 = SimpleNamespace(id=1, callsign="QRV001", ifuserid="if-user-1")
        pilot2 = SimpleNamespace(id=2, callsign="QRV002", ifuserid="if-user-2")

        results = await asyncio.gather(
            claim_airframe(db1, mock_client, pilot1, "1"),
            claim_airframe(db2, mock_client, pilot2, "1"),
            return_exceptions=True,
        )

        successes = [r for r in results if not isinstance(r, Exception)]
        errors = [r for r in results if isinstance(r, Exception)]

        self.assertEqual(len(successes), 1)
        self.assertEqual(len(errors), 1)
        self.assertEqual(getattr(errors[0], "status_code", None), 409)
        self.assertEqual(store.aircraft[0].current_pilot_id, successes[0].pilot_id)

    def test_takeover_needs_six_hours_stopped(self):
        from fastapi import HTTPException

        from app.services.assignment import take_over_flight

        def fleet(hours):
            return StoppedFleetData(
                count=1,
                stopped_aircraft=[
                    StoppedAircraft(registration="A7-APA", stopped_duration_seconds=hours * 3600)
                ],
            )

        client = AsyncMock()
        client.takeover_aircraft.return_value = ClaimAircraftData(
            aircraft_id="if-1", registration="A7-APA", schedule_id="s-1",
            assigned_pilot_if_user_id="if-user", status="TAKEN_OVER",
        )
        pilot = SimpleNamespace(id=7, ifuserid="if-user")

        client.get_stopped_fleet.return_value = fleet(5)
        with self.assertRaises(HTTPException) as early:
            asyncio.run(take_over_flight(client, pilot, "A7-APA"))
        self.assertEqual(early.exception.status_code, 409)
        client.takeover_aircraft.assert_not_awaited()

        client.get_stopped_fleet.return_value = fleet(6)
        result = asyncio.run(take_over_flight(client, pilot, "A7-APA"))
        self.assertEqual(result.status, "TAKEN_OVER")
        client.takeover_aircraft.assert_awaited_once_with("A7-APA", pilot_if_user_id="if-user")

    def test_round_trip_claim_takes_both_legs_or_neither(self):
        from fastapi import HTTPException

        from app.services.assignment import claim_round_trip

        def leg(ident, sequence, origin, destination):
            return OrganizationScheduleData(
                id=ident, registration="A7-APA", sequence=sequence,
                origin_icao=origin, destination_icao=destination,
            )

        client = AsyncMock()
        client.get_fleet_schedules.return_value = FleetSchedulesData(
            schedules=[leg("out", 1, "OTHH", "LOWW"), leg("back", 2, "LOWW", "OTHH")]
        )
        claimed = ClaimAircraftData(
            aircraft_id="if-1", registration="A7-APA", schedule_id="out",
            assigned_pilot_if_user_id="if-user",
        )
        pilot = SimpleNamespace(id=7, ifuserid="if-user")

        client.claim_aircraft.return_value = claimed
        asyncio.run(claim_round_trip(AsyncMock(), client, pilot, "A7-APA", ["out", "back"]))
        self.assertEqual(
            [c.kwargs["schedule_id"] for c in client.claim_aircraft.await_args_list], ["out", "back"]
        )

        # Half a round trip is not on offer.
        client.claim_aircraft.reset_mock()
        with self.assertRaises(HTTPException) as refused:
            asyncio.run(claim_round_trip(AsyncMock(), client, pilot, "A7-APA", ["out"]))
        self.assertEqual(refused.exception.status_code, 409)
        client.claim_aircraft.assert_not_awaited()

        # A short Infinite Flight rate limit is waited out.
        busy = OryxGateServerError("Infinite Flight v3 rate limit exceeded (retry_after=0.01s)", status_code=502)
        client.claim_aircraft.side_effect = [claimed, busy, claimed]
        asyncio.run(claim_round_trip(AsyncMock(), client, pilot, "A7-APA", ["out", "back"]))
        client.release_aircraft.assert_not_awaited()

        # A long one is reported as such, and the first leg is given back.
        client.claim_aircraft.side_effect = [claimed, OryxGateServerError(
            "Infinite Flight v3 rate limit exceeded (retry_after=90s)", status_code=502)]
        with self.assertRaises(HTTPException) as limited:
            asyncio.run(claim_round_trip(AsyncMock(), client, pilot, "A7-APA", ["out", "back"]))
        self.assertEqual(limited.exception.status_code, 429)
        self.assertIn("Try again in 90 seconds", limited.exception.detail)
        client.release_aircraft.reset_mock()

        # The second leg is taken meanwhile: the first is given back.
        client.claim_aircraft.side_effect = [claimed, OryxGateConflictError("taken", status_code=409)]
        with self.assertRaises(HTTPException) as lost:
            asyncio.run(claim_round_trip(AsyncMock(), client, pilot, "A7-APA", ["out", "back"]))
        self.assertEqual(lost.exception.status_code, 409)
        client.release_aircraft.assert_awaited_once_with(
            "A7-APA", pilot_if_user_id="if-user", schedule_id="out"
        )

    def test_round_trip_is_moved_up_before_it_is_claimed(self):
        from fastapi import HTTPException

        from app.services.assignment import claim_round_trip

        client = AsyncMock()
        client.get_fleet_schedules.return_value = FleetSchedulesData(
            schedules=[
                OrganizationScheduleData(
                    id="out", registration="A7-APA", sequence=1,
                    origin_icao="OTHH", destination_icao="LOWW",
                ),
                OrganizationScheduleData(
                    id="back", registration="A7-APA", sequence=2,
                    origin_icao="LOWW", destination_icao="OTHH",
                ),
            ]
        )
        client.claim_aircraft.return_value = ClaimAircraftData(
            aircraft_id="if-1", registration="A7-APA", schedule_id="out",
            assigned_pilot_if_user_id="if-user",
        )
        pilot = SimpleNamespace(id=7, ifuserid="if-user")

        asyncio.run(claim_round_trip(AsyncMock(), client, pilot, "A7-APA", ["out", "back"]))

        client.reorder_aircraft_schedules.assert_awaited_once_with(
            "A7-APA", schedule_ids=["out", "back"]
        )
        calls = [name for name, *_ in client.mock_calls]
        self.assertLess(calls.index("reorder_aircraft_schedules"), calls.index("claim_aircraft"))

        # A refused reorder claims nothing.
        client.claim_aircraft.reset_mock()
        client.reorder_aircraft_schedules.side_effect = OryxGateServerError(
            "Up to 1 schedule(s) may already have moved.", status_code=502
        )
        with self.assertRaises(HTTPException) as refused:
            asyncio.run(claim_round_trip(AsyncMock(), client, pilot, "A7-APA", ["out", "back"]))
        self.assertEqual(refused.exception.status_code, 502)
        self.assertIn("may already have moved", refused.exception.detail)
        client.claim_aircraft.assert_not_awaited()
        client.release_aircraft.assert_not_awaited()

    def test_claim_rolls_back_local_lock_on_oryxgate_409_or_5xx(self):
        # 409 AIRCRAFT_ALREADY_CLAIMED from OryxGate
        store_409 = InMemoryAssignmentStore()
        mock_409 = AsyncMock()
        mock_409.claim_aircraft.side_effect = OryxGateConflictError(
            "Aircraft already claimed",
            status_code=409,
            code="AIRCRAFT_ALREADY_CLAIMED",
        )
        res_409 = TestClient(_make_app(mock_409, store_409)).post("/api/v1/fleet/1/claim", json={})
        self.assertEqual(res_409.status_code, 409)
        self.assertIsNone(store_409.aircraft[0].current_pilot_id)
        self.assertEqual(len(store_409.bookings), 0)

        # 5xx from OryxGate
        store_502 = InMemoryAssignmentStore()
        mock_502 = AsyncMock()
        mock_502.claim_aircraft.side_effect = OryxGateServerError(
            "Upstream error",
            status_code=502,
        )
        res_502 = TestClient(_make_app(mock_502, store_502)).post("/api/v1/fleet/1/claim", json={})
        self.assertEqual(res_502.status_code, 502)
        self.assertIsNone(store_502.aircraft[0].current_pilot_id)
        self.assertEqual(len(store_502.bookings), 0)

    def test_claim_over_the_limit_leaves_no_local_claim(self):
        store = InMemoryAssignmentStore()
        mock_client = AsyncMock()

        def holding(*registrations):
            return FleetSchedulesData(schedules=[OrganizationScheduleData(
                id=reg, aircraft_id=f"id-{reg}", registration=reg, status="Scheduled",
                origin_icao="OTHH", destination_icao="LOWW",
                crew=[ScheduleCrewData(user_id="if-user-1")],
            ) for reg in registrations])

        mock_client.get_fleet_schedules.return_value = holding("A7-X", "A7-Y", "A7-Z")
        client = TestClient(_make_app(mock_client, store))
        res = client.post("/api/v1/fleet/1/claim", json={})
        self.assertEqual(res.status_code, 409)
        self.assertIn("Booking limit reached", res.json()["detail"])
        self.assertIsNone(store.aircraft[0].current_pilot_id)
        self.assertEqual(store.bookings, [])
        mock_client.claim_aircraft.assert_not_awaited()

        # One of the three is the aircraft being claimed.
        mock_client.get_fleet_schedules.return_value = holding("A7-X", "A7-Y", "A7-APA")
        mock_client.claim_aircraft.return_value = ClaimAircraftData(
            aircraft_id="if-ac-1", registration="A7-APA", schedule_id="10",
            assigned_pilot_if_user_id="if-user-1",
        )
        self.assertEqual(client.post("/api/v1/fleet/1/claim", json={}).status_code, 200)

    def test_release_clears_lock_and_makes_aircraft_available_again(self):
        store = InMemoryAssignmentStore()
        mock_client = AsyncMock()
        mock_client.claim_aircraft.return_value = ClaimAircraftData(
            aircraft_id="if-ac-1",
            registration="A7-APA",
            schedule_id="10",
            assigned_pilot_if_user_id="if-user-1",
            status="CLAIMED",
        )
        mock_client.release_aircraft.return_value = ReleaseAircraftData(
            aircraft_id="if-ac-1",
            registration="A7-APA",
            released_schedule_id="10",
            status="AVAILABLE",
        )
        mock_client.get_live_fleet.return_value = LiveFleetData(
            aircraft=[
                GateLiveAircraft(
                    aircraft_id="if-ac-1",
                    registration="A7-APA",
                    state="PARKED",
                    is_on_ground=True,
                )
            ]
        )
        mock_client.get_stopped_fleet.return_value = StoppedFleetData(count=0, stopped_aircraft=[])

        def schedules(*crew):
            return FleetSchedulesData(schedules=[OrganizationScheduleData(
                id="s-1", registration="A7-APA", callsign="QR1", origin_icao="LOWW",
                destination_icao="OTHH", status="Scheduled",
                crew=[ScheduleCrewData(user_id=u) for u in crew],
            )])

        mock_client.get_fleet_schedules.return_value = schedules("if-user-1")

        client = TestClient(_make_app(mock_client, store))

        # 1. Claim aircraft
        claim_res = client.post("/api/v1/fleet/1/claim", json={"schedule_id": 10})
        self.assertEqual(claim_res.status_code, 200)
        self.assertEqual(store.aircraft[0].current_pilot_id, 1)

        # 2. Verify not offered while claimed
        avail_while_claimed = client.get("/api/v1/fleet/live")
        self.assertEqual(avail_while_claimed.status_code, 200)
        self.assertEqual([i for i in avail_while_claimed.json()["aircraft"] if i["trips"]], [])

        # 3. Release aircraft
        release_res = client.post("/api/v1/fleet/1/release", json={"reason": "Pilot stepped down"})
        self.assertEqual(release_res.status_code, 200)
        self.assertEqual(release_res.json()["status"], "AVAILABLE")
        self.assertIsNone(store.aircraft[0].current_pilot_id)
        mock_client.release_aircraft.assert_awaited_once()

        mock_client.get_fleet_schedules.return_value = schedules()

        # 4. Verify immediately offered again
        avail_after_release = client.get("/api/v1/fleet/live")
        self.assertEqual(avail_after_release.status_code, 200)
        offered = [i for i in avail_after_release.json()["aircraft"] if i["trips"]]
        self.assertEqual([i["registration"] for i in offered], ["A7-APA"])

    def test_claim_binds_authenticated_pilot_and_release_enforces_ownership(self):
        store = InMemoryAssignmentStore()
        mock_client = AsyncMock()
        mock_client.claim_aircraft.return_value = ClaimAircraftData(
            aircraft_id="if-ac-1",
            registration="A7-APA",
            schedule_id="10",
            assigned_pilot_if_user_id="if-user-1",
            status="CLAIMED",
        )

        mock_client.get_fleet_schedules.return_value = FleetSchedulesData()

        # Even if pilot_if_user_id is sent in body, claim uses authenticated pilot's ifuserid
        res_claim = TestClient(_make_app(mock_client, store, pilot_id=1, ifuserid="if-user-1")).post(
            "/api/v1/fleet/1/claim",
            json={"pilot_if_user_id": "spoofed-other-user"},
        )
        self.assertEqual(res_claim.status_code, 200)
        self.assertEqual(
            mock_client.claim_aircraft.await_args.kwargs["pilot_if_user_id"],
            "if-user-1",
        )

        # Another pilot (pilot_id=2) cannot release pilot 1's claim
        res_forbidden = TestClient(_make_app(mock_client, store, pilot_id=2, ifuserid="if-user-2")).post(
            "/api/v1/fleet/1/release",
            json={},
        )
        self.assertEqual(res_forbidden.status_code, 403)
        self.assertEqual(store.aircraft[0].current_pilot_id, 1)
        mock_client.release_aircraft.assert_not_awaited()

    def _crew_client(self, *crew_ids):
        mock_client = AsyncMock()
        mock_client.get_fleet_schedules.return_value = FleetSchedulesData.model_validate(
            {
                "count": 2,
                "schedules": [
                    {
                        "id": sid,
                        "aircraft_id": "if-ac-9",
                        "registration": "A7-AJH",
                        "crew": [{"user_id": user_id} for user_id in crew_ids],
                    }
                    for sid in ("s-1", "s-2")
                ],
            }
        )
        mock_client.release_aircraft.return_value = ReleaseAircraftData(
            aircraft_id="if-ac-9", registration="A7-AJH", released_schedule_id="s-1", status="AVAILABLE"
        )
        return mock_client

    def test_crew_member_releases_every_leg_without_a_local_aircraft(self):
        store = InMemoryAssignmentStore()
        store.aircraft = []
        mock_client = self._crew_client("if-user-1")

        res = TestClient(_make_app(mock_client, store)).post("/api/v1/fleet/A7-AJH/release")

        self.assertEqual(res.status_code, 200)
        self.assertEqual(
            [call.kwargs["schedule_id"] for call in mock_client.release_aircraft.await_args_list],
            ["s-1", "s-2"],
        )

    def test_release_ignores_a_stale_local_aircraft_id(self):
        # The local row's IF id is wrong, and another pilot's flight is ahead of ours.
        store = InMemoryAssignmentStore()
        store.aircraft[0].registration = "A7-AJH"
        store.aircraft[0].if_aircraft_id = "if-stale"
        mock_client = self._crew_client("if-user-1")
        schedules = mock_client.get_fleet_schedules.return_value.schedules
        schedules[0].crew[0].user_id = "someone-else"

        res = TestClient(_make_app(mock_client, store)).post("/api/v1/fleet/A7-AJH/release")

        self.assertEqual(res.status_code, 200)
        mock_client.get_fleet_schedules.assert_awaited_once_with()
        mock_client.release_aircraft.assert_awaited_once()
        call = mock_client.release_aircraft.await_args
        self.assertEqual((call.args[0], call.kwargs["schedule_id"]), ("A7-AJH", "s-2"))

    def test_release_is_refused_to_someone_who_is_not_crew(self):
        for aircraft in ([], InMemoryAssignmentStore().aircraft):
            store = InMemoryAssignmentStore()
            store.aircraft = aircraft
            mock_client = self._crew_client("someone-else")

            res = TestClient(_make_app(mock_client, store)).post("/api/v1/fleet/A7-AJH/release")

            self.assertEqual(res.status_code, 403)
            mock_client.release_aircraft.assert_not_awaited()

    def test_release_reconciles_stale_lock_on_oryxgate_404_and_maps_409(self):
        store = InMemoryAssignmentStore()
        store.aircraft[0].current_pilot_id = 1

        mock_404 = AsyncMock()
        mock_404.release_aircraft.side_effect = OryxGateNotFoundError(
            "No active claim found upstream",
            status_code=404,
        )
        res_404 = TestClient(_make_app(mock_404, store, pilot_id=1, ifuserid="if-user-1")).post(
            "/api/v1/fleet/1/release",
            json={},
        )
        self.assertEqual(res_404.status_code, 404)
        self.assertIsNone(store.aircraft[0].current_pilot_id)

        store.aircraft[0].current_pilot_id = 1
        mock_409 = AsyncMock()
        mock_409.release_aircraft.side_effect = OryxGateConflictError(
            "Release conflict",
            status_code=409,
        )
        res_409 = TestClient(_make_app(mock_409, store, pilot_id=1, ifuserid="if-user-1")).post(
            "/api/v1/fleet/1/release",
            json={},
        )
        self.assertEqual(res_409.status_code, 409)
