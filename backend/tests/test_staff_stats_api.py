"""Staff statistics API tests (TASK-8.4, part of #190) against a real SQL schema.

Covers the acceptance criteria: rejected/pending PIREPs are not counted, a
two-pilot flight counts once per route and once per each pilot, plus filters,
paging, CSV, the source abstraction and the honesty envelope.
"""

from __future__ import annotations

import unittest
from datetime import date, timedelta
from types import SimpleNamespace
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.api.staff_stats import router as stats_router
from app.core.database import Base, get_db
from app.core.dependencies import get_current_pilot
from app.models.live_models import Aircraft, LiveAircraft, Pilot, Pirep, Route, StaffRole
from app.services.statistics import clear_statistics_cache

TODAY = date(2026, 12, 30)
PERIOD_FROM = date(2026, 12, 1)
PERIOD_TO = date(2026, 12, 31)
# Custom period 2026-12-01..2026-12-31 (31 days) -> previous window 2026-10-31..2026-11-30.
PREV_START = date(2026, 10, 31)
PREV_END = date(2026, 11, 30)


class AsyncSessionAdapter:
    """AsyncSession look-alike over SQLite (same pattern as test_bookings_api)."""

    def __init__(self, engine):
        self._session = Session(engine, expire_on_commit=False)
        self._awaited = False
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
        return self._run(
            lambda: self._session.execute(statement, execution_options={"prebuffer_rows": True})
        )

    async def flush(self):
        self._run(self._session.flush)

    async def merge(self, obj):
        return self._run(self._session.merge, obj)

    async def commit(self):
        self._run(self._session.commit)

    async def rollback(self):
        self._run(self._session.rollback)

    def add(self, obj):
        self._session.add(obj)

    def close(self):
        self._session.close()


class StaffStatsTestCase(unittest.TestCase):
    def setUp(self):
        clear_statistics_cache()
        self.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(self.engine)
        with Session(self.engine) as s:
            s.add_all(
                [
                    # 1: staff caller (staff_roles row), 2..4: flying pilots,
                    # 5: plain pilot without any staff role (403 case).
                    Pilot(id=1, callsign="QRV900", name="Staff Officer"),
                    Pilot(id=2, callsign="QRV902", name="Pilot Two"),
                    Pilot(id=3, callsign="QRV903", name="Pilot Three"),
                    Pilot(id=4, callsign="QRV904", name="Pilot Four"),
                    Pilot(id=5, callsign="QRV905", name="Plain Pilot"),
                    StaffRole(id=1, user_id=1, level="Staff", role_name="Route Coordinator"),
                    Aircraft(id=10, name="Airbus A359", icao="A359", codeshare=0),
                    Aircraft(id=11, name="ROTW (or Events)", icao="ROTW", codeshare=1),
                    Aircraft(id=12, name="Boeing 777F", icao="B77F", codeshare=0),
                    LiveAircraft(
                        id=1, aircraft_type_id=10, registration="A7-APA", current_airport="OTHH", status="parked"
                    ),
                    LiveAircraft(
                        id=2, aircraft_type_id=10, registration="A7-APB", current_airport="OTHH", status="parked"
                    ),
                    LiveAircraft(
                        id=3, aircraft_type_id=12, registration="A7-BFA", current_airport="OTHH", status="parked"
                    ),
                    LiveAircraft(
                        id=4, aircraft_type_id=10, registration="A7-APC", current_airport="OTHH", status="parked"
                    ),
                    Route(id=101, fltnum="QR1,QR101", dep="OTHH", arr="EGLL", codeshare=0),
                    Route(id=102, fltnum="QR2", dep="EGLL", arr="OTHH", codeshare=0),
                    Route(id=103, fltnum="XX77", dep="OTHH", arr="OMDB", codeshare=1),
                    Route(id=104, fltnum="QR5", dep="OMAA", arr="OTHH", codeshare=0),
                    # Same city pair as route 101 but flagged codeshare.
                    Route(id=105, fltnum="QR6,QR106", dep="OTHH", arr="EGLL", codeshare=1),
                ]
            )
            s.commit()
        self._add_pireps()
        self.client = self.make_client()

    def tearDown(self):
        clear_statistics_cache()
        self.engine.dispose()

    def _add_pireps(self):
        def p(pid, pilot, flightnum, dep, arr, seconds, day, status, aircraftid=10):
            return Pirep(
                id=pid,
                pilotid=pilot,
                flightnum=flightnum,
                departure=dep,
                arrival=arr,
                flighttime=seconds,
                date=day,
                aircraftid=aircraftid,
                fuelused=0,
                multi="1.5",
                status=status,
            )

        self._add_rows(
            [
                # Oldest accepted PIREP in the database -> data_starts_on.
                p(1, 1, "QR123", "EGLL", "OTHH", 3600, date(2019, 5, 1), 1),
                # Dual-pilot flight: two rows, same flight identity (2026-12-10).
                p(2, 2, "A7-APA", "OTHH", "EGLL", 5400, date(2026, 12, 10), 1),
                p(3, 3, "A7-APA", "OTHH", "EGLL", 5400, date(2026, 12, 10), 1),
                p(4, 2, "A7-APA", "EGLL", "OTHH", 7200, date(2026, 12, 12), 1),
                # Cargo callsign form "QC<digits> <registration>" (2026-12-15).
                p(5, 4, "QC002 A7-BFA", "OTHH", "EBLG", 9000, date(2026, 12, 15), 1, aircraftid=11),
                # Fleet rows without a live registration (2026-12-18).
                p(6, 3, "FLEET", "OTHH", "OMDB", 3600, date(2026, 12, 18), 1, aircraftid=11),
                # Cargo default callsign QTR8<manifest> (2026-12-23).
                p(7, 4, "QTR8012", "OTHH", "OTBD", 4320, date(2026, 12, 23), 1, aircraftid=11),
                # Pending and rejected rows inside the period: never counted.
                p(8, 2, "A7-APA", "OTHH", "OTBD", 3000, date(2026, 12, 20), 0),
                p(9, 2, "A7-APA", "OTHH", "OTBD", 3000, date(2026, 12, 22), 2),
                # Second solo flight on the same pair as the dual one (2026-12-25).
                p(10, 3, "A7-APA", "OTHH", "EGLL", 6000, date(2026, 12, 25), 1),
                # Previous period rows (2026-11-10 / 2026-11-20).
                p(11, 2, "A7-APA", "EGLL", "OTHH", 7200, date(2026, 11, 10), 1),
                p(12, 4, "A7-APC", "OTHH", "OMDB", 6000, date(2026, 11, 20), 1),
                # Pending row OUTSIDE the compared windows: figures stay complete.
                p(13, 2, "QR999", "OTHH", "OMDB", 600, date(2027, 6, 1), 0),
            ]
        )

    def _add_rows(self, rows):
        with Session(self.engine) as s:
            s.add_all(rows)
            s.commit()

    def make_client(self, pilot_id: int = 1, callsign: str = "QRV900") -> TestClient:
        app = FastAPI()
        app.include_router(stats_router, prefix="/api")
        engine = self.engine

        async def override_db():
            db = AsyncSessionAdapter(engine)
            try:
                yield db
            finally:
                db.close()

        app.dependency_overrides[get_db] = override_db
        # get_current_pilot normally resolves the JWT; the staff check inside
        # get_current_staff runs for real against staff_roles in the database.
        app.dependency_overrides[get_current_pilot] = lambda: SimpleNamespace(
            id=pilot_id, callsign=callsign
        )
        return TestClient(app, raise_server_exceptions=False)

    def stats(self, path: str, pilot_id: int = 1, **params):
        client = self.make_client(pilot_id=pilot_id) if pilot_id != 1 else self.client
        base_params = {
            "period": "custom",
            "from": PERIOD_FROM.isoformat(),
            "to": PERIOD_TO.isoformat(),
        }
        base_params.update({k: v for k, v in params.items() if v is not None})
        return client.get(f"/api/v1/staff/stats{path}", params=base_params)

    # ------------------------------------------------------------------
    # Access control
    # ------------------------------------------------------------------

    def test_non_staff_is_forbidden(self):
        resp = self.stats("/routes/ranking", pilot_id=5, callsign="QRV905")
        self.assertEqual(resp.status_code, 403)
        self.assertIn("Staff access required", resp.text)

    def test_global_admin_callsign_is_staff(self):
        client = self.make_client(pilot_id=99, callsign="QRV002")
        resp = client.get(
            "/api/v1/staff/stats/flights-per-day",
            params={
                "period": "custom",
                "from": PERIOD_FROM.isoformat(),
                "to": PERIOD_TO.isoformat(),
            },
        )
        self.assertEqual(resp.status_code, 200)

    def test_staff_role_row_grants_access(self):
        resp = self.stats("/flights-per-day")
        self.assertEqual(resp.status_code, 200)

    # ------------------------------------------------------------------
    # Envelope
    # ------------------------------------------------------------------

    def test_envelope_names_source_data_start_and_completeness(self):
        body = self.stats("/flights-per-day").json()
        self.assertEqual(body["source"], "pireps")
        self.assertEqual(body["source_label"], "Accepted PIREPs")
        self.assertEqual(body["data_starts_on"], "2019-05-01")
        # A pending PIREP exists inside the period -> not complete.
        self.assertFalse(body["complete"])
        self.assertIsNone(body["fetched_at"])
        self.assertEqual(body["hours_unit"], "credited_hour")
        self.assertIn("credited hours", body["hours_note"])
        self.assertEqual(body["period"]["start"], PERIOD_FROM.isoformat())
        self.assertEqual(body["period"]["end"], PERIOD_TO.isoformat())
        self.assertEqual(body["previous_period"]["start"], PREV_START.isoformat())
        self.assertEqual(body["previous_period"]["end"], PREV_END.isoformat())
        self.assertEqual(body["filters"]["operation"], "all")
        self.assertEqual(body["filters"]["codeshare"], "all")

    def test_complete_when_no_pending_pireps_in_window(self):
        body = self.stats(
            "/flights-per-day", **{"from": date(2026, 12, 24).isoformat(), "to": date(2026, 12, 26).isoformat()}
        ).json()
        # The pending row sits on 2026-12-20, outside this window and its previous window.
        self.assertTrue(body["complete"])

    def test_period_labels_echoed_and_custom_prev_window(self):
        body = self.stats("/routes/ranking").json()
        self.assertEqual(body["period"]["label"], "custom")
        self.assertEqual(body["previous_period"]["label"], "custom")

    def test_default_period_resolved_from_utc_today(self):
        with patch("app.api.staff_stats._utc_today", return_value=TODAY):
            resp = self.client.get("/api/v1/staff/stats/routes/ranking")
        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertEqual(body["period"]["label"], "last_30_days")
        self.assertEqual(body["period"]["end"], TODAY.isoformat())
        self.assertEqual(body["period"]["start"], (TODAY - timedelta(days=29)).isoformat())

    def test_bad_period_label_is_400(self):
        resp = self.stats("/routes/ranking", period="whenever")
        self.assertEqual(resp.status_code, 400)

    def test_custom_period_requires_dates(self):
        resp = self.client.get("/api/v1/staff/stats/routes/ranking", params={"period": "custom"})
        self.assertEqual(resp.status_code, 400)

    def test_custom_period_rejects_reversed_dates(self):
        resp = self.stats(
            "/routes/ranking",
            **{
                "from": PERIOD_TO.isoformat(),
                "to": PERIOD_FROM.isoformat(),
            },
        )
        self.assertEqual(resp.status_code, 400)

    def test_calendar_periods_resolved_from_utc_today(self):
        with patch("app.api.staff_stats._utc_today", return_value=TODAY):
            body = self.client.get("/api/v1/staff/stats/routes/ranking", params={"period": "this_week"}).json()
        # 2026-12-30 is a Wednesday; the UTC week starts Monday 2026-12-28.
        self.assertEqual(body["period"]["start"], "2026-12-28")
        self.assertEqual(body["period"]["end"], "2026-12-30")
        with patch("app.api.staff_stats._utc_today", return_value=TODAY):
            body = self.client.get("/api/v1/staff/stats/routes/ranking", params={"period": "this_month"}).json()
        self.assertEqual(body["period"]["start"], "2026-12-01")

    # ------------------------------------------------------------------
    # Source abstraction
    # ------------------------------------------------------------------

    def test_unknown_source_is_400(self):
        resp = self.stats("/routes/ranking", source="guesswork")
        self.assertEqual(resp.status_code, 400)

    def test_flight_log_source_not_implemented_yet(self):
        resp = self.stats("/routes/ranking", source="if_flight_log")
        self.assertEqual(resp.status_code, 501)
        self.assertIn("OryxGate", resp.json()["detail"])

    # ------------------------------------------------------------------
    # Route ranking
    # ------------------------------------------------------------------

    def test_route_ranking_counts_dual_pilot_flight_once_per_route(self):
        body = self.stats("/routes/ranking").json()
        self.assertEqual(body["total"], 5)
        top = body["items"][0]
        self.assertEqual((top["departure"], top["arrival"]), ("OTHH", "EGLL"))
        # Dual flight (2026-12-10) + solo (2026-12-25) = 2 flights, 3 pilots' rows.
        self.assertEqual(top["flights"], 2)
        self.assertAlmostEqual(top["credited_hours"], 4.7)
        self.assertEqual(top["pilots"], 2)
        self.assertTrue(top["scheduled"])
        self.assertTrue(top["codeshare"])  # route 105 is codeshare on this pair
        self.assertEqual(top["route_ids"], [101, 105])
        self.assertEqual(top["route_numbers"], ["QR1,QR101", "QR6,QR106"])
        self.assertEqual(top["prev_flights"], 0)  # previous window flew the reverse pair
        self.assertEqual(top["prev_pilots"], 0)

    def test_route_ranking_order_and_unscheduled_pairs(self):
        body = self.stats("/routes/ranking").json()
        pairs = [(i["departure"], i["arrival"]) for i in body["items"]]
        # 2-flight pair first, then 1-flight pairs by credited hours desc.
        self.assertEqual(
            pairs,
            [
                ("OTHH", "EGLL"),
                ("OTHH", "EBLG"),
                ("EGLL", "OTHH"),
                ("OTHH", "OTBD"),
                ("OTHH", "OMDB"),
            ],
        )
        unscheduled = body["items"][1]
        self.assertEqual(unscheduled["scheduled"], False)
        self.assertEqual(unscheduled["codeshare"], False)
        self.assertEqual(unscheduled["route_ids"], [])

    def test_route_ranking_excludes_pending_and_rejected(self):
        body = self.stats("/routes/ranking").json()
        by_pair = {(i["departure"], i["arrival"]): i for i in body["items"]}
        # The pending (2026-12-20) and rejected (2026-12-22) rows are on OTHH-OTBD.
        otbd = by_pair[("OTHH", "OTBD")]
        # Only the accepted QTR8012 row (2026-12-23) is there.
        self.assertEqual(otbd["flights"], 1)
        self.assertAlmostEqual(otbd["credited_hours"], 1.2)

    def test_route_ranking_prev_period_figures(self):
        body = self.stats("/routes/ranking").json()
        by_pair = {(i["departure"], i["arrival"]): i for i in body["items"]}
        # EGLL->OTHH flew in both windows: p4 (2026-12-12) and q1 (2026-11-10).
        egll = by_pair[("EGLL", "OTHH")]
        self.assertEqual(egll["flights"], 1)
        self.assertAlmostEqual(egll["credited_hours"], 2.0)
        self.assertEqual(egll["prev_flights"], 1)
        self.assertAlmostEqual(egll["prev_credited_hours"], 2.0)
        self.assertEqual(egll["prev_pilots"], 1)
        # OTHH->OMDB also flew in the previous window (q2, 2026-11-20).
        omdb = by_pair[("OTHH", "OMDB")]
        self.assertEqual(omdb["prev_flights"], 1)
        self.assertAlmostEqual(omdb["prev_credited_hours"], 1.7)

    # ------------------------------------------------------------------
    # Filters
    # ------------------------------------------------------------------

    def test_filter_operation_cargo(self):
        body = self.stats("/routes/ranking", operation="cargo").json()
        pairs = {(i["departure"], i["arrival"]) for i in body["items"]}
        self.assertEqual(pairs, {("OTHH", "EBLG"), ("OTHH", "OTBD")})

    def test_filter_operation_passenger(self):
        body = self.stats("/routes/ranking", operation="passenger").json()
        pairs = {(i["departure"], i["arrival"]) for i in body["items"]}
        self.assertEqual(pairs, {("OTHH", "EGLL"), ("EGLL", "OTHH"), ("OTHH", "OMDB")})

    def test_filter_aircraft_type(self):
        # Cargo and Oryxie-style fleet rows record type 11 ("ROTW (or Events)").
        body = self.stats("/routes/ranking", aircraft_type_id=11).json()
        pairs = {(i["departure"], i["arrival"]) for i in body["items"]}
        self.assertEqual(pairs, {("OTHH", "EBLG"), ("OTHH", "OTBD"), ("OTHH", "OMDB")})

    def test_filter_airport(self):
        body = self.stats("/routes/ranking", airport="EGLL").json()
        pairs = {(i["departure"], i["arrival"]) for i in body["items"]}
        self.assertEqual(pairs, {("OTHH", "EGLL"), ("EGLL", "OTHH")})

    def test_filter_codeshare_own_excludes_codeshare_pairs(self):
        # OTHH-EGLL has a codeshare route row (105) and OTHH-OMDB is codeshare
        # (103); own flying keeps the unscheduled pairs plus EGLL-OTHH (102).
        body = self.stats("/routes/ranking", codeshare="own").json()
        pairs = {(i["departure"], i["arrival"]) for i in body["items"]}
        self.assertEqual(pairs, {("OTHH", "EBLG"), ("OTHH", "OTBD"), ("EGLL", "OTHH")})

    def test_filter_codeshare_only(self):
        body = self.stats("/routes/ranking", codeshare="codeshare").json()
        pairs = {(i["departure"], i["arrival"]) for i in body["items"]}
        self.assertEqual(pairs, {("OTHH", "EGLL"), ("OTHH", "OMDB")})

    def test_bad_filter_values_are_400(self):
        self.assertEqual(self.stats("/routes/ranking", operation="military").status_code, 400)
        self.assertEqual(self.stats("/routes/ranking", codeshare="maybe").status_code, 400)

    # ------------------------------------------------------------------
    # Route gaps (never / least flown, from `routes`)
    # ------------------------------------------------------------------

    def test_route_gaps_never_and_least_flown(self):
        body = self.stats("/routes/gaps").json()
        self.assertEqual(body["total"], 5)
        # Order: the never-flown route first, then 1-flight routes by credited
        # hours ascending, then the 2-flight pair whose aggregate is carried by
        # both route rows 101 and 105.
        self.assertEqual([i["route_id"] for i in body["items"]], [104, 103, 102, 101, 105])
        never = body["items"][0]
        self.assertEqual(never["flights"], 0)
        self.assertEqual(never["prev_flights"], 0)
        self.assertEqual(never["ever_flown"], False)  # OMAA->OTHH never flown at all
        omdb = body["items"][1]
        self.assertEqual(omdb["flights"], 1)
        self.assertAlmostEqual(omdb["credited_hours"], 1.0)
        self.assertTrue(omdb["codeshare"])  # route 103 is codeshare
        self.assertEqual(omdb["prev_flights"], 1)  # q2 flew OTHH->OMDB in November
        egll = body["items"][2]
        self.assertEqual(egll["flights"], 1)
        self.assertAlmostEqual(egll["credited_hours"], 2.0)
        self.assertEqual(egll["ever_flown"], True)
        r101 = body["items"][3]
        self.assertEqual(r101["flights"], 2)
        self.assertAlmostEqual(r101["credited_hours"], 4.7)
        self.assertFalse(r101["codeshare"])
        r105 = body["items"][4]
        self.assertEqual(r105["flights"], 2)
        self.assertTrue(r105["codeshare"])

    def test_route_gaps_codeshare_filter_on_route_rows(self):
        body = self.stats("/routes/gaps", codeshare="codeshare").json()
        self.assertEqual({i["route_id"] for i in body["items"]}, {103, 105})
        body = self.stats("/routes/gaps", codeshare="own").json()
        self.assertEqual({i["route_id"] for i in body["items"]}, {101, 102, 104})

    def test_route_gaps_respect_pirep_filters(self):
        body = self.stats("/routes/gaps", operation="cargo").json()
        by_route = {i["route_id"]: i for i in body["items"]}
        # Cargo flights are on pairs without route rows, so every route shows 0.
        self.assertTrue(all(i["flights"] == 0 for i in body["items"]))
        self.assertEqual(by_route[102]["prev_flights"], 0)

    # ------------------------------------------------------------------
    # Flights per day
    # ------------------------------------------------------------------

    def test_flights_per_day_gap_fills_and_dedupes_dual_pilot(self):
        body = self.stats("/flights-per-day", page_size=100).json()
        self.assertEqual(body["total"], 31)  # every date in the period
        by_date = {i["date"]: i for i in body["items"]}
        self.assertIn("2026-12-01", by_date)
        self.assertIn("2026-12-31", by_date)
        # Zero days are gap-filled for charts.
        self.assertEqual(by_date["2026-12-02"]["flights"], 0)
        # The dual-pilot flight counts once on its day, both pilots' hours sum.
        self.assertEqual(by_date["2026-12-10"]["flights"], 1)
        self.assertAlmostEqual(by_date["2026-12-10"]["credited_hours"], 3.0)
        self.assertEqual(by_date["2026-12-10"]["pilots"], 2)
        self.assertAlmostEqual(by_date["2026-12-12"]["credited_hours"], 2.0)
        self.assertAlmostEqual(by_date["2026-12-25"]["credited_hours"], 1.7)
        # Pending (2026-12-20) and rejected (2026-12-22) days stay empty.
        self.assertEqual(by_date["2026-12-20"]["flights"], 0)
        self.assertEqual(by_date["2026-12-22"]["flights"], 0)

    def test_flights_per_day_previous_period_is_day_shift(self):
        body = self.stats("/flights-per-day", page_size=100).json()
        by_date = {i["date"]: i for i in body["items"]}
        # Previous window is 2026-10-31..2026-11-30; each day maps to the date
        # 31 days earlier, so the 2026-11-10 flight appears under 2026-12-11.
        self.assertEqual(by_date["2026-12-11"]["prev_flights"], 1)
        self.assertAlmostEqual(by_date["2026-12-11"]["prev_credited_hours"], 2.0)
        self.assertEqual(by_date["2026-12-10"]["prev_flights"], 0)
        self.assertEqual(by_date["2026-12-21"]["prev_flights"], 1)  # 2026-11-20 flight

    # ------------------------------------------------------------------
    # Pilot leaderboard
    # ------------------------------------------------------------------

    def test_pilot_leaderboard_default_order_hours(self):
        body = self.stats("/pilots/leaderboard").json()
        self.assertEqual(body["total"], 3)
        ids = [i["pilot_id"] for i in body["items"]]
        self.assertEqual(ids, [3, 4, 2])
        top = body["items"][0]
        self.assertEqual(top["callsign"], "QRV903")
        # P3: dual half (1.5h) + FLEET (1.0h) + solo (1.7h) = 3 flights, 4.2h.
        self.assertEqual(top["flights"], 3)
        self.assertAlmostEqual(top["credited_hours"], 4.2)
        self.assertEqual(top["routes"], 2)
        self.assertEqual(top["aircraft_types"], 2)
        self.assertEqual(top["prev_flights"], 0)
        self.assertTrue(top["newly_active"])

    def test_pilot_leaderboard_dual_pilot_counts_once_per_pilot(self):
        body = self.stats("/pilots/leaderboard").json()
        by_pilot = {i["pilot_id"]: i for i in body["items"]}
        # Each dual-pilot row keeps its own pilot credit.
        self.assertEqual(by_pilot[2]["flights"], 2)  # 2026-12-10 half + 2026-12-12
        self.assertAlmostEqual(by_pilot[2]["credited_hours"], 3.5)
        self.assertEqual(by_pilot[2]["prev_flights"], 1)
        self.assertAlmostEqual(by_pilot[2]["prev_credited_hours"], 2.0)
        self.assertFalse(by_pilot[2]["newly_active"])
        self.assertEqual(by_pilot[4]["flights"], 2)
        self.assertFalse(by_pilot[4]["newly_active"])

    def test_pilot_leaderboard_order_by_flights(self):
        body = self.stats("/pilots/leaderboard", order_by="flights").json()
        hours = [i["flights"] for i in body["items"]]
        self.assertEqual(hours, [3, 2, 2])
        # Tie between pilots 2 and 4 breaks on pilot_id ascending.
        self.assertEqual([i["pilot_id"] for i in body["items"]], [3, 2, 4])

    def test_pilot_leaderboard_bad_order_is_400(self):
        self.assertEqual(self.stats("/pilots/leaderboard", order_by="smiles").status_code, 400)

    def test_pilot_leaderboard_respects_filters(self):
        body = self.stats("/pilots/leaderboard", operation="cargo").json()
        self.assertEqual({i["pilot_id"] for i in body["items"]}, {4})

    # ------------------------------------------------------------------
    # Aircraft utilisation (registration matched in flightnum)
    # ------------------------------------------------------------------

    def test_aircraft_utilisation_matches_registration_in_flightnum(self):
        body = self.stats("/aircraft/utilisation").json()
        self.assertEqual(body["total"], 4)  # every live_aircraft row appears
        by_reg = {i["registration"]: i for i in body["items"]}
        apa = by_reg["A7-APA"]
        # Dual 2026-12-10 (once) + solo 2026-12-12 + solo 2026-12-25; both
        # halves of the dual sum into the credited hours.
        self.assertEqual(apa["flights"], 3)
        self.assertAlmostEqual(apa["credited_hours"], 6.7)
        self.assertEqual(apa["pilots"], 2)
        self.assertEqual(apa["days_flown"], 3)
        self.assertEqual(apa["days_idle"], 28)
        self.assertEqual(apa["prev_flights"], 1)
        self.assertAlmostEqual(apa["prev_credited_hours"], 2.0)
        self.assertEqual(apa["aircraft_type_icao"], "A359")
        # Cargo callsign form "QC002 A7-BFA" matches the A7-BFA registration.
        bfa = by_reg["A7-BFA"]
        self.assertEqual(bfa["flights"], 1)
        self.assertAlmostEqual(bfa["credited_hours"], 2.5)
        # Idle aircraft still appear with zero flights.
        self.assertEqual(by_reg["A7-APB"]["flights"], 0)
        self.assertEqual(by_reg["A7-APB"]["credited_hours"], 0.0)
        # Flew only in the previous period.
        apc = by_reg["A7-APC"]
        self.assertEqual(apc["flights"], 0)
        self.assertEqual(apc["prev_flights"], 1)

    def test_aircraft_utilisation_reports_unmatched_pireps(self):
        body = self.stats("/aircraft/utilisation").json()
        # "FLEET" and "QTR8012" match no live registration.
        self.assertEqual(body["unmatched"]["flights"], 2)
        self.assertAlmostEqual(body["unmatched"]["credited_hours"], 2.2)

    def test_aircraft_utilisation_order_by_registration(self):
        body = self.stats("/aircraft/utilisation", order_by="registration").json()
        regs = [i["registration"] for i in body["items"]]
        self.assertEqual(regs, ["A7-APA", "A7-APB", "A7-APC", "A7-BFA"])

    def test_aircraft_utilisation_respects_filters(self):
        body = self.stats("/aircraft/utilisation", operation="cargo").json()
        by_reg = {i["registration"]: i for i in body["items"]}
        self.assertEqual(by_reg["A7-BFA"]["flights"], 1)
        self.assertEqual(by_reg["A7-APA"]["flights"], 0)
        self.assertEqual(body["unmatched"]["flights"], 1)  # only QTR8012
        self.assertAlmostEqual(body["unmatched"]["credited_hours"], 1.2)

    # ------------------------------------------------------------------
    # Paging
    # ------------------------------------------------------------------

    def test_paging(self):
        body = self.stats("/routes/ranking", page=2, page_size=2).json()
        self.assertEqual(body["page"], 2)
        self.assertEqual(body["page_size"], 2)
        self.assertEqual(body["total"], 5)
        self.assertEqual(body["total_pages"], 3)
        self.assertEqual(len(body["items"]), 2)
        self.assertEqual(
            [(i["departure"], i["arrival"]) for i in body["items"]],
            [("EGLL", "OTHH"), ("OTHH", "OTBD")],
        )

    def test_page_size_bounds_are_422(self):
        self.assertEqual(self.stats("/routes/ranking", page_size=0).status_code, 422)
        self.assertEqual(self.stats("/routes/ranking", page_size=101).status_code, 422)
        self.assertEqual(self.stats("/routes/ranking", page=0).status_code, 422)

    # ------------------------------------------------------------------
    # CSV export
    # ------------------------------------------------------------------

    def test_csv_export_streams_all_rows(self):
        resp = self.stats("/routes/ranking", format="csv", page_size=2)
        self.assertEqual(resp.status_code, 200)
        self.assertTrue(resp.headers["content-type"].startswith("text/csv"))
        self.assertIn("attachment", resp.headers.get("content-disposition", ""))
        text = resp.text
        self.assertTrue(text.startswith("﻿"))  # BOM for Excel
        lines = text.lstrip("﻿").strip().splitlines()
        self.assertEqual(lines[0], "departure,arrival,flights,credited_hours,pilots,prev_flights,prev_credited_hours,prev_pilots,scheduled,codeshare")
        # CSV ignores paging: all 5 pairs.
        self.assertEqual(len(lines), 6)
        self.assertIn("OTHH,EGLL,2,4.7,2,0,0.0,0,True,True", lines[1])

    def test_csv_export_for_each_figure(self):
        for path in ("/routes/gaps", "/flights-per-day", "/pilots/leaderboard", "/aircraft/utilisation"):
            with self.subTest(path=path):
                resp = self.stats(path, format="csv")
                self.assertEqual(resp.status_code, 200)
                self.assertTrue(resp.headers["content-type"].startswith("text/csv"))
                self.assertTrue(resp.text.startswith("﻿"))
                self.assertGreaterEqual(len(resp.text.lstrip("﻿").strip().splitlines()), 2)

    # ------------------------------------------------------------------
    # Cache (5-minute TTL, in memory)
    # ------------------------------------------------------------------

    def test_cache_serves_identical_request_then_refreshes_after_clear(self):
        first = self.stats("/flights-per-day").json()
        self.assertEqual(first["total"], 31)
        # Add a new accepted PIREP behind the API's back.
        self._add_rows(
            [
                Pirep(
                    id=99,
                    pilotid=3,
                    flightnum="A7-APA",
                    departure="OTHH",
                    arrival="EGLL",
                    flighttime=3600,
                    date=date(2026, 12, 5),
                    aircraftid=10,
                    fuelused=0,
                    multi="1.5",
                    status=1,
                )
            ]
        )
        stale = self.stats("/flights-per-day").json()
        self.assertEqual(stale["total"], 31)  # every day is always present
        by_date = {i["date"]: i for i in stale["items"]}
        self.assertEqual(by_date["2026-12-05"]["flights"], 0)  # still cached
        clear_statistics_cache()
        fresh = self.stats("/flights-per-day").json()
        by_date = {i["date"]: i for i in fresh["items"]}
        self.assertEqual(by_date["2026-12-05"]["flights"], 1)

    def test_cache_key_separates_filters(self):
        self.stats("/flights-per-day", operation="cargo")
        body = self.stats("/flights-per-day", operation="passenger").json()
        by_date = {i["date"]: i for i in body["items"]}
        # The passenger view must not be served the cached cargo result: the
        # dual flight (pax) is there, the cargo flight is filtered out.
        self.assertEqual(by_date["2026-12-10"]["flights"], 1)
        self.assertEqual(by_date["2026-12-15"]["flights"], 0)

    # ------------------------------------------------------------------
    # Review fixes (PR #198)
    # ------------------------------------------------------------------

    def test_generic_flightnums_never_merge_separate_flights(self):
        # CM (manual EFB) and FLEET (unknown frame) identify no specific
        # flight: rows filed under them on the same route and date are
        # separate flights, never merged into one.
        self._add_rows(
            [
                Pirep(id=101, pilotid=2, flightnum="FLEET", departure="OTHH", arrival="OMDB", flighttime=3000, date=date(2026, 12, 18), aircraftid=11, fuelused=0, multi="1.5", status=1),
                Pirep(id=102, pilotid=4, flightnum="FLEET", departure="OTHH", arrival="OMDB", flighttime=3600, date=date(2026, 12, 18), aircraftid=11, fuelused=0, multi="1.5", status=1),
                Pirep(id=103, pilotid=2, flightnum="CM", departure="OTHH", arrival="OTBD", flighttime=3000, date=date(2026, 12, 19), aircraftid=10, fuelused=0, multi="1.5", status=1),
                Pirep(id=104, pilotid=3, flightnum="CM", departure="OTHH", arrival="OTBD", flighttime=3600, date=date(2026, 12, 19), aircraftid=10, fuelused=0, multi="1.5", status=1),
            ]
        )
        ranking = {(i["departure"], i["arrival"]): i for i in self.stats("/routes/ranking").json()["items"]}
        # p6 plus the two new FLEET rows: three flights on 2026-12-18.
        self.assertEqual(ranking[("OTHH", "OMDB")]["flights"], 3)
        # p7 (QTR8012, a specific cargo callsign) plus the two CM rows.
        self.assertEqual(ranking[("OTHH", "OTBD")]["flights"], 3)
        per_day = {i["date"]: i for i in self.stats("/flights-per-day", page_size=100).json()["items"]}
        self.assertEqual(per_day["2026-12-18"]["flights"], 3)
        self.assertEqual(per_day["2026-12-19"]["flights"], 2)
        # Generic rows match no live registration, so unmatched grows too.
        utilisation = self.stats("/aircraft/utilisation").json()
        self.assertEqual(utilisation["unmatched"]["flights"], 6)

    def test_repeat_filings_count_two_pilot_filings_merge(self):
        # A specific flight number filed twice by the same pilot on the same
        # route and date is two flights; a two-pilot filing of one specific
        # flight is still one flight.
        self._add_rows(
            [
                Pirep(id=105, pilotid=2, flightnum="A7-APA", departure="OTHH", arrival="EGLL", flighttime=3000, date=date(2026, 12, 26), aircraftid=10, fuelused=0, multi="1.5", status=1),
                Pirep(id=106, pilotid=2, flightnum="A7-APA", departure="OTHH", arrival="EGLL", flighttime=3600, date=date(2026, 12, 26), aircraftid=10, fuelused=0, multi="1.5", status=1),
                Pirep(id=107, pilotid=3, flightnum="QC009 A7-BFA", departure="OTHH", arrival="EBLG", flighttime=4000, date=date(2026, 12, 16), aircraftid=11, fuelused=0, multi="1.5", status=1),
                Pirep(id=108, pilotid=4, flightnum="QC009 A7-BFA", departure="OTHH", arrival="EBLG", flighttime=4000, date=date(2026, 12, 16), aircraftid=11, fuelused=0, multi="1.5", status=1),
            ]
        )
        ranking = {(i["departure"], i["arrival"]): i for i in self.stats("/routes/ranking").json()["items"]}
        # Base 2 plus the same pilot's double filing, which counts twice.
        self.assertEqual(ranking[("OTHH", "EGLL")]["flights"], 4)
        # p5 (QC002) plus the dual-pilot QC009 filing: two flights, not three.
        self.assertEqual(ranking[("OTHH", "EBLG")]["flights"], 2)
        utilisation = {i["registration"]: i for i in self.stats("/aircraft/utilisation").json()["items"]}
        self.assertEqual(utilisation["A7-APA"]["flights"], 5)
        self.assertEqual(utilisation["A7-BFA"]["flights"], 2)
        # Each filed row is one pilot flight, so pilot 2 flew four times.
        pilots = {i["pilot_id"]: i for i in self.stats("/pilots/leaderboard").json()["items"]}
        self.assertEqual(pilots[2]["flights"], 4)
        self.assertAlmostEqual(pilots[2]["credited_hours"], 5.3)

    def test_custom_range_year_one_is_400_not_500(self):
        resp = self.stats("/flights-per-day", **{"from": "0001-01-01", "to": "0001-12-31"})
        self.assertEqual(resp.status_code, 400)

    def test_custom_range_before_first_year_is_400(self):
        resp = self.stats("/routes/ranking", **{"from": "1000-01-01", "to": "1000-12-31"})
        self.assertEqual(resp.status_code, 400)

    def test_custom_range_over_two_years_is_400(self):
        # 2024-01-01..2026-12-31 is 1096 days: too long for per-day figures.
        resp = self.stats("/flights-per-day", **{"from": "2024-01-01", "to": "2026-12-31"})
        self.assertEqual(resp.status_code, 400)

    def test_custom_range_two_leap_years_allowed(self):
        # 2024-01-01..2025-12-31 is 731 days (leap-inclusive) and stays allowed.
        resp = self.stats("/routes/ranking", **{"from": "2024-01-01", "to": "2025-12-31"})
        self.assertEqual(resp.status_code, 200)

    def test_route_gaps_airport_filter_limits_route_rows(self):
        # With an airport filter, only routes touching that airport are listed.
        body = self.stats("/routes/gaps", airport="EGLL").json()
        self.assertEqual(body["total"], 3)
        self.assertEqual({i["route_id"] for i in body["items"]}, {101, 102, 105})

    def test_csv_export_prefixes_formula_cells(self):
        self._add_rows(
            [
                Route(id=106, fltnum="=QR100", dep="OMAA", arr="OTHH", codeshare=0),
                Route(id=107, fltnum="\tQR200", dep="OMAA", arr="EGLL", codeshare=0),
                Pilot(id=6, callsign="QRV906", name="+Risky Name"),
                Pirep(id=110, pilotid=6, flightnum="=QR100", departure="OMAA", arrival="OTHH", flighttime=3600, date=date(2026, 12, 27), aircraftid=10, fuelused=0, multi="1.5", status=1),
            ]
        )
        # Every string cell that could start a spreadsheet formula is prefixed
        # with an apostrophe, in every export.
        gaps = self.stats("/routes/gaps", format="csv").text.lstrip("﻿").strip().splitlines()
        route_106 = next(line for line in gaps if line.startswith("106,"))
        self.assertIn("'=QR100", route_106)
        self.assertNotIn(",=QR100", route_106)
        route_107 = next(line for line in gaps if line.startswith("107,"))
        self.assertIn("'\tQR200", route_107)
        leaderboard = self.stats("/pilots/leaderboard", format="csv").text.lstrip("﻿").strip().splitlines()
        pilot_row = next(line for line in leaderboard if line.startswith("6,"))
        self.assertIn("'+Risky Name", pilot_row)
        # Normal cells stay untouched.
        self.assertIn("OMAA,OTHH", route_106.replace("'=QR100", ""))

    # ------------------------------------------------------------------
    # Counting rules locked end-to-end
    # ------------------------------------------------------------------

    def test_rejected_and_pending_never_counted_anywhere(self):
        ranking = {(i["departure"], i["arrival"]): i for i in self.stats("/routes/ranking").json()["items"]}
        # OTHH-OTBD has exactly the one accepted cargo row.
        self.assertEqual(ranking[("OTHH", "OTBD")]["flights"], 1)
        pilots = {i["pilot_id"]: i for i in self.stats("/pilots/leaderboard").json()["items"]}
        # Pilot 2's pending (3000s) and rejected (3000s) rows never appear.
        self.assertAlmostEqual(pilots[2]["credited_hours"], 3.5)

    def test_two_pilot_flight_once_for_route_once_per_pilot(self):
        # The dual-pilot flight of 2026-12-10: once in route figures ...
        ranking = {(i["departure"], i["arrival"]): i for i in self.stats("/routes/ranking").json()["items"]}
        pair = ranking[("OTHH", "EGLL")]
        self.assertEqual(pair["flights"], 2)  # ... once for the dual + once solo
        self.assertEqual(pair["pilots"], 2)
        per_day = {i["date"]: i for i in self.stats("/flights-per-day").json()["items"]}
        self.assertEqual(per_day["2026-12-10"]["flights"], 1)
        # ... and once for each pilot in the leaderboard.
        pilots = {i["pilot_id"]: i for i in self.stats("/pilots/leaderboard").json()["items"]}
        self.assertEqual(pilots[2]["flights"], 2)
        self.assertEqual(pilots[3]["flights"], 3)

    def test_no_if_columns_are_queried(self):
        # Guard for #189: the PIREP model must not gain if_aircraft_id /
        # if_flight_id in this part.
        self.assertFalse(hasattr(Pirep, "if_aircraft_id"))
        self.assertFalse(hasattr(Pirep, "if_flight_id"))


if __name__ == "__main__":
    unittest.main()
