"""Only staff add or change schedules; pilots see and book them (TASK-7.15)."""

from __future__ import annotations

import asyncio
import unittest
from datetime import date, datetime, timedelta
from unittest.mock import AsyncMock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.api.endpoints.auth import router as auth_router
from app.api.endpoints.bookings import router as bookings_router
from app.api.endpoints.pilots import router as pilots_router
from app.api.endpoints.schedules import router as schedules_router
from app.core.database import Base, get_db
from app.core.dependencies import get_current_pilot
from app.services import schedule_service
from app.models.live_models import (
    Aircraft,
    LiveAircraft,
    LiveCurrency,
    LiveCurrencyTransaction,
    LiveFlightBooking,
    LiveFlightSchedule,
    LiveFlyingGroup,
    Permission,
    Pilot,
    StaffRole,
)

from test_bookings_api import AsyncSessionAdapter

PILOT = 50
STAFF = {"staff role": 51, "executive": 1}
# `staff_roles` is the only source of staff membership: these rows alone do not count.
PERMISSION_ONLY = {"scheduler permission": 52, "admin permission": 53}
WEEK = date(2027, 1, 4)


class _Session(AsyncSessionAdapter):
    async def refresh(self, obj):
        self._run(self._session.refresh, obj)


class SchedulePermissionTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
        )
        Base.metadata.create_all(self.engine)
        with Session(self.engine) as s:
            s.add_all(
                [
                    Pilot(id=1, callsign="QRV001"),
                    Pilot(id=PILOT, callsign="QRV500"),
                    Pilot(id=51, callsign="QRV501"),
                    Pilot(id=52, callsign="QRV502"),
                    Pilot(id=53, callsign="QRV503"),
                    StaffRole(user_id=51, level="Staff"),
                    Permission(id=1, userid=52, name="scheduler"),
                    Permission(id=2, userid=53, name="admin"),
                    Aircraft(id=5, name="Airbus A359", icao="A359"),
                    LiveAircraft(id=1, aircraft_type_id=5, registration="A7-APA"),
                    LiveFlyingGroup(
                        id=1, name="Alpha", period_start=WEEK, period_end=WEEK + timedelta(days=90)
                    ),
                    LiveCurrency(pilot_id=PILOT, balance=5000, total_spent=1000),
                    LiveCurrencyTransaction(
                        id=1,
                        pilot_id=PILOT,
                        amount=-1000,
                        transaction_type="extra_proposal_slot",
                        reference_id=0,
                        description="Pre-purchased Short-Haul Slot Token",
                    ),
                ]
            )
            s.commit()
        for target in (
            "app.services.schedule_service.queue_approval_notification",
            "app.services.schedule_service.queue_proposal_notification",
            "app.api.endpoints.schedules.try_auto_sync_to_if",
            "app.api.endpoints.bookings.reconcile_all_payouts",
        ):
            mock = AsyncMock() if "queue" not in target else unittest.mock.Mock()
            patcher = patch(target, mock)
            patcher.start()
            self.addCleanup(patcher.stop)
        self.addCleanup(self.engine.dispose)

    def client(self, pilot_id):
        app = FastAPI()
        for router in (schedules_router, bookings_router, pilots_router, auth_router):
            app.include_router(router, prefix="/api")

        async def override_db():
            db = _Session(self.engine)
            try:
                yield db
            finally:
                db.close()

        async def override_pilot():
            with Session(self.engine) as s:
                return s.get(Pilot, pilot_id)

        app.dependency_overrides[get_db] = override_db
        app.dependency_overrides[get_current_pilot] = override_pilot
        return TestClient(app)

    def add_schedule(self, status="approved", schedule_id=10):
        with Session(self.engine) as s:
            departure = datetime(2027, 1, 5, 8)
            s.add(
                LiveFlightSchedule(
                    id=schedule_id,
                    group_id=1,
                    aircraft_id=1,
                    departure="OTHH",
                    arrival="EGLL",
                    flight_number="QR1",
                    scheduled_departure=departure,
                    scheduled_arrival=departure + timedelta(hours=7),
                    week_start=WEEK,
                    status=status,
                    created_by=1,
                )
            )
            s.commit()

    def rows(self, model):
        with Session(self.engine) as s:
            return list(s.execute(select(model)).scalars().all())

    @staticmethod
    def payload(day=5):
        return {
            "aircraft_id": 1,
            "departure": "OTHH",
            "arrival": "EGLL",
            "flight_number": "QR1",
            "scheduled_departure": f"2027-01-{day:02d}T08:00:00",
            "scheduled_arrival": f"2027-01-{day:02d}T15:00:00",
            "week_start": WEEK.isoformat(),
        }

    def test_pilots_cannot_add_or_change_schedules(self):
        self.add_schedule()
        self.add_schedule(status="draft", schedule_id=11)
        api = self.client(PILOT)
        calls = {
            "create": api.post("/api/schedules", json=self.payload()),
            "auto-generate": api.post(
                "/api/schedules/auto-generate",
                json={"aircraft_id": 1, "num_roundtrips": 1, "haul_preference": "any", "start_time": "2027-01-05T08:00"},
            ),
            "propose": api.post("/api/schedules/11/propose"),
            "approve": api.post("/api/schedules/11/approve"),
            "edit": api.patch("/api/schedules/10", json={"arrival": "KJFK"}),
            "delete": api.delete("/api/schedules/10"),
        }
        for name, res in calls.items():
            with self.subTest(name):
                self.assertEqual(res.status_code, 403, res.text)
        self.assertEqual(
            [(s.id, s.arrival, s.status) for s in self.rows(LiveFlightSchedule)],
            [(10, "EGLL", "approved"), (11, "EGLL", "draft")],
        )

    def test_all_staff_can_add_and_approve_without_a_weekly_limit(self):
        for name, pilot_id in STAFF.items():
            api = self.client(pilot_id)
            for day in range(5, 10):
                with self.subTest(name, day=day):
                    created = api.post("/api/schedules", json=self.payload(day))
                    self.assertEqual(created.status_code, 200, created.text)
                    schedule_id = created.json()["id"]
                    for action, expected in (("propose", "proposed"), ("approve", "approved")):
                        res = api.post(f"/api/schedules/{schedule_id}/{action}")
                        self.assertEqual(res.status_code, 200, res.text)
                        self.assertEqual(res.json()["status"], expected)

    def test_staff_can_edit_and_delete(self):
        self.add_schedule()
        api = self.client(STAFF["staff role"])
        self.assertEqual(
            api.patch("/api/schedules/10", json={"arrival": "KJFK"}).json()["arrival"], "KJFK"
        )
        self.assertEqual(api.delete("/api/schedules/10").status_code, 200)
        self.assertEqual(self.rows(LiveFlightSchedule)[0].status, "cancelled")

    def test_pilots_can_see_and_book_schedules(self):
        self.add_schedule()
        api = self.client(PILOT)
        self.assertEqual([s["id"] for s in api.get("/api/schedules").json()], [10])
        res = api.post("/api/bookings", json={"schedule_id": 10, "booking_type": "both"})
        self.assertEqual(res.status_code, 200, res.text)
        self.assertEqual(self.rows(LiveFlightBooking)[0].departure_pilot_id, PILOT)

    def test_tokens_cannot_be_bought_and_past_purchases_are_kept(self):
        for pilot_id in (PILOT, STAFF["executive"]):
            api = self.client(pilot_id)
            for slot_type in ("short", "long"):
                res = api.post("/api/schedules/buy-proposal-token", params={"slot_type": slot_type})
                self.assertIn(res.status_code, (404, 405))
        (wallet,) = self.rows(LiveCurrency)
        self.assertEqual((wallet.balance, wallet.total_spent), (5000, 1000))
        history = self.client(PILOT).get("/api/pilots/me/proposal-transactions")
        self.assertEqual(history.status_code, 200, history.text)
        self.assertEqual(len(self.rows(LiveCurrencyTransaction)), 1)

    def test_used_token_is_returned_when_staff_reject_the_flight(self):
        self.add_schedule(status="proposed")
        with Session(self.engine) as s:
            s.get(LiveCurrencyTransaction, 1).reference_id = 10
            s.commit()
        res = self.client(STAFF["staff role"]).post("/api/schedules/10/reject")
        self.assertEqual(res.status_code, 200, res.text)
        self.assertEqual(self.rows(LiveCurrencyTransaction)[0].reference_id, 0)

    def test_profile_says_who_is_staff(self):
        for name, pilot_id in {**STAFF, **PERMISSION_ONLY, "pilot": PILOT}.items():
            with self.subTest(name):
                me = self.client(pilot_id).get("/api/auth/me").json()
                self.assertEqual(me["is_staff"], name in STAFF)


class StaffApprovalMessageTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        schedule_service._pending_proposals.clear()
        schedule_service._pending_proposal_timers.clear()
        self.db = unittest.mock.MagicMock()
        self.db.execute = AsyncMock()
        self.db.execute.return_value.scalar_one_or_none = lambda: Pilot(id=51, callsign="QRV501")
        self.db.execute.return_value.scalars = lambda: unittest.mock.Mock(all=lambda: ["flight"])
        session = unittest.mock.MagicMock()
        session.return_value.__aenter__ = AsyncMock(return_value=self.db)
        session.return_value.__aexit__ = AsyncMock(return_value=False)
        self.send = AsyncMock(return_value=True)
        for target, mock in (
            ("app.core.database.async_session", session),
            ("app.services.schedule_service.send_staff_proposal_webhook", self.send),
        ):
            patcher = patch(target, mock)
            patcher.start()
            self.addCleanup(patcher.stop)

    async def start_timer(self):
        schedule_service._pending_proposals[51] = {10}
        # Yield while "querying", as a real database does
        async def execute(*_args):
            await asyncio.sleep(0)
            return self.db.execute.return_value

        self.db.execute.side_effect = execute
        timer = asyncio.create_task(schedule_service._auto_flush_proposals_after_delay(51, 0))
        schedule_service._pending_proposal_timers[51] = timer
        return timer

    async def test_staff_are_told_a_flight_is_waiting(self):
        await (await self.start_timer())
        self.send.assert_awaited_once()

    async def test_no_message_when_already_approved(self):
        timer = await self.start_timer()
        with patch("app.services.schedule_service._auto_flush_approvals_after_delay", AsyncMock()):
            schedule_service.queue_approval_notification(10)
            await timer
        schedule_service._pending_approvals.clear()
        self.send.assert_not_awaited()


if __name__ == "__main__":
    unittest.main()
