"""Statistics from the Infinite Flight flight log (#190), against a mocked gateway.

No live service and no real database: an ``httpx.MockTransport`` answers as
OryxGate (``GET /api/v1/fleet/flights``) and SQLite holds the VA's tables.
"""

from __future__ import annotations

import asyncio
import copy
import logging
import unittest
from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import patch

import httpx
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.api.staff_stats import router as stats_router
from app.core.database import Base, get_db
from app.core.dependencies import get_current_pilot
from app.models.live_models import Aircraft, LiveAircraft, Pilot, Route, StaffRole
from app.services import flight_log_statistics as flight_log
from app.services.oryxgate import OryxGateClient, OryxGateResponseError
from app.services.statistics import clear_statistics_cache, get_statistics_source
from tests.test_staff_stats_api import AsyncSessionAdapter

NOW = datetime(2026, 12, 30, 12, 10, tzinfo=timezone.utc)
FETCHED = "2026-12-30T12:00:05Z"
CAPTAIN, OFFICER, STRANGER = "aaaa-captain", "bbbb-officer", "cccc-stranger"


def leg(flight_id, origin, destination, departed, minutes, times, **extra):
    """One gateway flight; ``times`` is [(user_id, seconds), ...] control periods."""
    arrived = datetime.fromisoformat(departed) + timedelta(minutes=minutes)
    return {
        "flight_id": flight_id,
        "registration": "ignored",
        "callsign": "QTR1",
        "origin_icao": origin,
        "destination_icao": destination,
        "actual_departure_utc": departed + "Z",
        "actual_arrival_utc": arrived.isoformat() + "Z",
        "status": "Completed",
        "flight_time_minutes": minutes,
        "crew": [{"user_id": u, "username": "secret-name"} for u in dict.fromkeys(u for u, _ in times)],
        "pilot_flight_times": [
            {"user_id": u, "username": "secret-name", "flight_time_seconds": s} for u, s in times
        ],
        **extra,
    }


def airframe(registration, flights, fetched_at=FETCHED):
    return {
        "aircraft_id": f"if-{registration}",
        "registration": registration,
        "count": len(flights),
        "fetched_at": fetched_at,
        "flights": flights,
    }


SWEEP = {
    "since": "2026-11-23T00:00:00Z",
    "complete": True,
    "count": 7,
    "oldest_fetched_at": FETCHED,
    "aircraft": [
        airframe(
            "A7-APA",
            [
                # Monday 2026-12-07 08:00; the captain flies, leaves and returns.
                leg("f1", "OTHH", "EGLL", "2026-12-07T08:00:00", 360,
                    [(CAPTAIN, 7200), (OFFICER.upper(), 10800), (CAPTAIN, 3600)]),
                leg("f2", "EGLL", "OTHH", "2026-12-08T23:00:00", 120, [(CAPTAIN, 7200)]),
                leg("f3", "OTHH", "EGLL", "2026-12-09T10:00:00", 60, [(CAPTAIN, 3600)], status="Cancelled"),
                # Previous period.
                leg("f4", "OTHH", "EGLL", "2026-11-30T08:00:00", 300, [(CAPTAIN, 18000)]),
                # Before the previous period.
                leg("f5", "OTHH", "EGLL", "2026-11-23T08:00:00", 300, [(CAPTAIN, 18000)]),
            ],
        ),
        airframe("A7-BFA", [leg("f6", "OTHH", "OMDB", "2026-12-07T08:30:00", 90, [(STRANGER, 5400)],
                                callsign="QC002", actual_arrival_utc=None, status="Active")]),
        airframe("A7-APB", []),
        airframe("A7-XXX", [leg("f7", "OTHH", "OMDB", "2026-12-10T01:00:00", 60, [(OFFICER, 3600)])]),
    ],
    "missing_aircraft": [],
}

# A custom period of 14 days: 2026-12-07..20, previous 2026-11-23..12-06.
PARAMS = {"source": "if_flight_log", "period": "custom", "from": "2026-12-07", "to": "2026-12-20"}


class FlightLogBase(unittest.TestCase):
    def setUp(self):
        clear_statistics_cache()
        flight_log.clear_flight_log_cache()
        self.engine = create_engine(
            "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
        )
        Base.metadata.create_all(self.engine)
        with Session(self.engine) as s:
            s.add_all(
                [
                    Pilot(id=1, callsign="QRV900", name="Staff Officer"),
                    Pilot(id=2, callsign="QRV902", name="Captain", ifuserid=CAPTAIN.upper()),
                    Pilot(id=3, callsign="QRV903", name="Officer", ifuserid=OFFICER),
                    StaffRole(id=1, user_id=1, level="Staff", role_name="Route Coordinator"),
                    Aircraft(id=10, name="Airbus A359", icao="A359"),
                    Aircraft(id=12, name="Boeing 777F", icao="B77F"),
                    *[
                        LiveAircraft(id=i, aircraft_type_id=t, registration=r,
                                     current_airport="OTHH", status="parked")
                        for i, t, r in ((1, 10, "A7-APA"), (2, 10, "A7-APB"),
                                        (3, 12, "A7-BFA"), (4, 10, "A7-APC"))
                    ],
                    Route(id=101, fltnum="QR1", dep="OTHH", arr="EGLL", codeshare=0),
                    Route(id=103, fltnum="XX77", dep="OTHH", arr="OMDB", codeshare=1),
                ]
            )
            s.commit()

        self.sweep = copy.deepcopy(SWEEP)
        self.gateway_status = 200
        self.requests: list[httpx.Request] = []
        self.clock = [1000.0]
        source = get_statistics_source("if_flight_log")
        original = source.client_factory
        source.client_factory = self.gateway_client
        self.addCleanup(setattr, source, "client_factory", original)
        for target, value in (("_utc_now", lambda: NOW), ("_monotonic", lambda: self.clock[0])):
            patcher = patch.object(flight_log, target, value)
            patcher.start()
            self.addCleanup(patcher.stop)

        app = FastAPI()
        app.include_router(stats_router, prefix="/api")

        async def override_db():
            yield AsyncSessionAdapter(self.engine)

        app.dependency_overrides[get_db] = override_db
        app.dependency_overrides[get_current_pilot] = lambda: SimpleNamespace(id=1, callsign="QRV900")
        self.client = TestClient(app, raise_server_exceptions=False)

    def tearDown(self):
        flight_log.clear_flight_log_cache()
        self.engine.dispose()

    def gateway_client(self) -> OryxGateClient:
        def handle(request: httpx.Request) -> httpx.Response:
            self.requests.append(request)
            if self.gateway_status != 200:
                return httpx.Response(self.gateway_status, json={"success": False, "error": {}})
            return httpx.Response(200, json={"success": True, "data": self.sweep})

        return OryxGateClient(
            base_url="http://gate.test/api/v1",
            api_token="token",
            http_client=httpx.AsyncClient(transport=httpx.MockTransport(handle)),
        )

    def get(self, path, **params):
        return self.client.get(f"/api/v1/staff/stats{path}", params={**PARAMS, **params})

    def body(self, path, **params):
        response = self.get(path, **params)
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()


class FigureTests(FlightLogBase):
    def test_envelope_and_gateway_request(self):
        response = self.get("/flights-per-day")
        body = response.json()
        self.assertEqual(response.headers["cache-control"], "no-store")
        self.assertEqual(body["source"], "if_flight_log")
        self.assertEqual(body["hours_unit"], "block_hour")
        self.assertEqual(body["data_starts_on"], "2026-11-23")
        self.assertTrue(body["complete"])
        self.assertEqual(body["fetched_at"], FETCHED)
        self.assertEqual(body["expires_at"], "2026-12-30T13:00:05Z")
        self.assertEqual(body["missing_aircraft"], [])
        self.assertEqual(self.requests[0].url.path, "/api/v1/fleet/flights")
        self.assertEqual(self.requests[0].url.params["since"], "2026-11-23T00:00:00Z")
        self.assertNotIn("secret-name", response.text)

    def test_flights_per_day(self):
        body = self.body("/flights-per-day", page_size=100)
        days = {item["date"]: item for item in body["items"]}
        self.assertEqual(len(days), 14)
        monday = days["2026-12-07"]
        self.assertEqual(
            (monday["flights"], monday["block_hours"], monday["pilots"], monday["aircraft"]),
            (2, 7.5, 3, 2),
        )
        # 2026-11-30 is one period (14 days) before 2026-12-14.
        self.assertEqual(days["2026-12-14"]["prev_flights"], 1)
        self.assertEqual(days["2026-12-09"]["flights"], 0)  # cancelled

    def test_route_ranking(self):
        items = self.body("/routes/ranking")["items"]
        self.assertEqual(
            [(i["departure"], i["arrival"], i["flights"], i["return_flights"]) for i in items],
            [("OTHH", "EGLL", 2, 1), ("OTHH", "OMDB", 2, 0)],
        )
        egll = items[0]
        self.assertEqual((egll["pilots"], egll["prev_flights"], egll["block_hours"]), (2, 2, 8.0))
        self.assertEqual((egll["scheduled"], egll["route_ids"]), (True, [101]))

    def test_leaderboard_sums_control_periods_per_pilot(self):
        body = self.body("/pilots/leaderboard")
        captain, officer = body["items"]
        self.assertEqual(
            (captain["pilot_id"], captain["flights"], captain["block_hours"], captain["prev_flights"]),
            (2, 2, 5.0, 2),
        )
        self.assertEqual(
            (officer["pilot_id"], officer["flights"], officer["block_hours"], officer["newly_active"]),
            (3, 2, 4.0, True),
        )
        self.assertEqual(body["unmatched"], {"pilots": 1, "flights": 1, "block_hours": 1.5})

    def test_utilisation(self):
        body = self.body("/aircraft/utilisation")
        items = {i["registration"]: i for i in body["items"]}
        apa = items["A7-APA"]
        self.assertEqual(
            (apa["flights"], apa["block_hours"], apa["days_flown"], apa["days_idle"], apa["prev_flights"]),
            (2, 8.0, 2, 12, 2),
        )
        self.assertEqual((items["A7-APB"]["data_read"], items["A7-APB"]["flights"]), (True, 0))
        # Not in the gateway's roster: unknown, not zero.
        self.assertEqual((items["A7-APC"]["data_read"], items["A7-APC"]["flights"]), (False, None))
        self.assertEqual(body["items"][-1]["registration"], "A7-APC")
        self.assertEqual(body["unmatched"], {"flights": 1, "block_hours": 1.0})

    def test_page_limit_aircraft_is_partial_and_counted_once(self):
        self.sweep["complete"] = False
        self.sweep["missing_aircraft"] = [
            {"aircraft_id": "if-A7-APA", "registration": "A7-APA", "reason": "page_limit"},
            {"aircraft_id": "if-A7-APC", "registration": "A7-APC", "reason": "rate_limited"},
        ]
        body = self.body("/aircraft/utilisation")
        self.assertFalse(body["complete"])
        self.assertEqual([m["reason"] for m in body["missing_aircraft"]], ["page_limit", "rate_limited"])
        items = {i["registration"]: i for i in body["items"]}
        self.assertEqual(len(body["items"]), 4)
        self.assertEqual(
            (items["A7-APA"]["partial"], items["A7-APA"]["flights"], items["A7-APA"]["days_idle"]),
            (True, 2, None),
        )
        self.assertEqual((items["A7-APC"]["partial"], items["A7-APC"]["data_read"]), (False, False))

    def test_aircraft_by_day(self):
        items = self.body("/aircraft/by-day")["items"]
        self.assertEqual([i["registration"] for i in items], ["A7-APA", "A7-APB", "A7-APC", "A7-BFA"])
        self.assertEqual(len(items[0]["days"]), 14)
        self.assertEqual(items[0]["days"][0], {"date": "2026-12-07", "flights": 1, "block_hours": 6.0})
        self.assertIsNone(items[2]["days"])

    def test_weekday_by_utc_hour(self):
        body = self.body("/weekday-hours")
        self.assertEqual((body["total"], len(body["items"])), (168, 168))
        cells = {(i["weekday"], i["hour"]): i for i in body["items"]}
        self.assertEqual(cells[(0, 8)]["departures"], 2)  # Monday
        self.assertEqual(cells[(0, 14)]["arrivals"], 1)  # the active flight has none
        self.assertEqual(cells[(2, 1)]["arrivals"], 1)  # lands after midnight
        self.assertEqual(cells[(0, 8)]["prev_departures"], 2)

    def test_filters(self):
        def total(**params):
            return sum(i["flights"] for i in self.body("/flights-per-day", page_size=100, **params)["items"])

        self.assertEqual(total(), 4)
        self.assertEqual(total(aircraft_type_id=10), 2)
        self.assertEqual(total(airport="omdb"), 2)
        self.assertEqual(total(operation="cargo"), 1)
        self.assertEqual(total(operation="passenger"), 3)
        self.assertEqual(total(codeshare="codeshare"), 2)
        self.assertEqual(total(codeshare="own"), 2)


class RefusalTests(FlightLogBase):
    def test_no_csv(self):
        self.assertEqual(self.get("/flights-per-day", format="csv").status_code, 400)
        self.assertEqual(self.requests, [])

    def test_route_gaps_and_pirep_only_figures(self):
        self.assertEqual(self.get("/routes/gaps").status_code, 400)
        self.assertEqual(self.get("/weekday-hours", source="pireps").status_code, 400)
        self.assertEqual(self.get("/aircraft/by-day", source="pireps").status_code, 400)

    def test_gateway_failure_is_503(self):
        self.gateway_status = 503
        response = self.get("/flights-per-day")
        self.assertEqual(response.status_code, 503)
        self.assertIn("source=pireps", response.json()["detail"])

    def test_data_older_than_an_hour_is_refused(self):
        self.sweep["oldest_fetched_at"] = "2026-12-30T11:00:00Z"
        self.assertEqual(self.get("/flights-per-day").status_code, 503)
        self.assertEqual(flight_log._cache, {})

    def test_bad_payload_is_not_quoted(self):
        self.sweep["aircraft"][0]["flights"][0]["flight_time_minutes"] = "secret-value"
        with self.assertLogs(level=logging.DEBUG) as logs:
            logging.getLogger("test").debug("marker")
            self.assertEqual(self.get("/flights-per-day").status_code, 503)
        self.assertNotIn("secret-value", "\n".join(logs.output))


class CacheTests(FlightLogBase):
    def test_complete_sweep_is_reused_for_five_minutes(self):
        self.body("/flights-per-day")
        self.body("/routes/ranking")
        self.assertEqual(len(self.requests), 1)
        self.clock[0] += 301
        self.body("/flights-per-day")
        self.assertEqual(len(self.requests), 2)

    def test_expiry_never_passes_one_hour_after_the_fetch(self):
        self.sweep["oldest_fetched_at"] = "2026-12-30T11:11:00Z"  # 59 minutes old
        self.body("/flights-per-day")
        ((deadline, _, _),) = flight_log._cache.values()
        self.assertEqual(deadline - self.clock[0], 60)

    def test_partial_sweep_is_not_cached(self):
        self.sweep["complete"] = False
        self.sweep["missing_aircraft"] = [
            {"aircraft_id": "if-A7-APC", "registration": "A7-APC", "reason": "rate_limited"}
        ]
        self.body("/flights-per-day")
        self.body("/flights-per-day")
        self.assertEqual(len(self.requests), 2)
        self.assertEqual(flight_log._cache, {})

    def test_expired_entry_is_removed_without_another_request(self):
        async def scenario():
            flight_log._store("x", object(), 0.01)
            self.assertIn("x", flight_log._cache)
            await asyncio.sleep(0.05)
            self.assertNotIn("x", flight_log._cache)

        asyncio.run(scenario())


    def test_page_limit_only_sweep_is_cached_within_one_hour_of_fetch(self):
        self.sweep["complete"] = False
        self.sweep["oldest_fetched_at"] = "2026-12-30T11:11:00Z"  # 59 minutes old
        self.sweep["missing_aircraft"] = [
            {"aircraft_id": "if-A7-APA", "registration": "A7-APA", "reason": "page_limit"}
        ]
        self.body("/flights-per-day")
        self.body("/aircraft/utilisation")
        self.assertEqual(len(self.requests), 1)
        ((deadline, _, _),) = flight_log._cache.values()
        self.assertEqual(deadline - self.clock[0], 60)
        self.clock[0] += 61
        self.body("/flights-per-day")
        self.assertEqual(len(self.requests), 2)

    def test_concurrent_requests_share_one_fetch(self):
        self.sweep["complete"] = False  # not cached: only the in-flight share can stop a second fetch
        self.sweep["missing_aircraft"] = [
            {"aircraft_id": "if-A7-APC", "registration": "A7-APC", "reason": "rate_limited"}
        ]

        async def slow_handle(request: httpx.Request) -> httpx.Response:
            self.requests.append(request)
            await asyncio.sleep(0.01)
            return httpx.Response(200, json={"success": True, "data": self.sweep})

        def factory() -> OryxGateClient:
            return OryxGateClient(
                base_url="http://gate.test/api/v1",
                api_token="token",
                http_client=httpx.AsyncClient(transport=httpx.MockTransport(slow_handle)),
            )

        async def scenario():
            since = "2026-11-23T00:00:00Z"
            return await asyncio.gather(*(flight_log._load_snapshot(factory, since) for _ in range(5)))

        snapshots = asyncio.run(scenario())
        self.assertEqual(len(self.requests), 1)
        self.assertEqual(len({id(snapshot) for snapshot in snapshots}), 1)
        self.assertEqual(flight_log._cache, {})


class RangeTests(FlightLogBase):
    def get_range(self, path, start, end):
        return self.get(path, **{"from": start, "to": end})

    def test_since_older_than_180_days_is_refused_before_any_fetch(self):
        # since = start of the previous period = 2026-07-01: 182 days before NOW.
        response = self.get_range("/flights-per-day", "2026-07-09", "2026-07-15")
        self.assertEqual(response.status_code, 400)
        self.assertIn("source=pireps", response.json()["detail"])
        self.assertEqual(self.requests, [])

    def test_since_exactly_180_days_back_is_accepted(self):
        response = self.get_range("/flights-per-day", "2026-07-10", "2026-07-16")
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(self.requests[0].url.params["since"], "2026-07-03T00:00:00Z")


class NullableGatewayTests(FlightLogBase):
    def test_legs_that_never_took_off_and_null_registrations_do_not_fail_the_figures(self):
        never_took_off = {
            "flight_id": None, "registration": "A7-APA", "callsign": None,
            "origin_icao": "OTHH", "destination_icao": "EGLL",
            "actual_departure_utc": None, "actual_arrival_utc": None, "status": "Active",
            "flight_time_minutes": None, "crew": [], "pilot_flight_times": [],
        }
        no_departure = dict(never_took_off, flight_id="f9")
        self.sweep["aircraft"][0]["flights"] += [never_took_off, no_departure]
        self.sweep["aircraft"].append(
            {
                "aircraft_id": "if-unknown", "registration": None, "count": 1,
                "fetched_at": FETCHED,
                "flights": [leg("f8", "OTHH", "OMDB", "2026-12-10T05:00:00", 60, [(OFFICER, 3600)])],
            }
        )
        response = self.get("/flights-per-day", page_size=100)
        self.assertEqual(response.status_code, 200, response.text)
        days = {item["date"]: item for item in response.json()["items"]}
        self.assertEqual(days["2026-12-07"]["flights"], 2)  # the two legs that took off, unchanged
        body = self.body("/aircraft/utilisation")
        apa = {i["registration"]: i for i in body["items"]}["A7-APA"]
        self.assertEqual((apa["flights"], apa["block_hours"]), (2, 8.0))
        # The null-registration airframe is unmatched, not an error.
        self.assertEqual(body["unmatched"], {"flights": 2, "block_hours": 2.0})


class HistoryTests(FlightLogBase):
    def incomplete(self):
        self.sweep["complete"] = False
        self.sweep["missing_aircraft"] = [
            {"aircraft_id": "if-A7-APC", "registration": "A7-APC", "reason": "rate_limited"}
        ]

    def test_incomplete_history_gives_null_prev_and_newly_active(self):
        self.incomplete()
        leaderboard = self.body("/pilots/leaderboard")["items"]
        self.assertTrue(all(i["prev_flights"] is None and i["prev_block_hours"] is None for i in leaderboard))
        self.assertTrue(all(i["newly_active"] is None for i in leaderboard))
        self.assertTrue(all(i["prev_flights"] is None for i in self.body("/routes/ranking")["items"]))
        days = self.body("/flights-per-day", page_size=100)["items"]
        self.assertTrue(all(d["prev_flights"] is None and d["prev_block_hours"] is None for d in days))
        weekday = self.body("/weekday-hours")["items"]
        self.assertTrue(all(c["prev_departures"] is None and c["prev_arrivals"] is None for c in weekday))
        apa = {i["registration"]: i for i in self.body("/aircraft/utilisation")["items"]}["A7-APA"]
        self.assertIsNone(apa["prev_flights"])
        self.assertEqual(apa["flights"], 2)  # the current period is read in full

    def test_complete_history_keeps_zero_and_true(self):
        leaderboard = self.body("/pilots/leaderboard")["items"]
        officer = next(i for i in leaderboard if i["pilot_id"] == 3)
        self.assertIs(officer["newly_active"], True)

    def test_partial_aircraft_not_reaching_the_period_has_null_figures(self):
        # Only the newest flights were read: the oldest returned one departs on 2026-12-08,
        # after the period start (2026-12-07), so the first day is unknown, not zero.
        self.sweep["aircraft"][0]["flights"] = [
            f for f in self.sweep["aircraft"][0]["flights"] if f["flight_id"] in ("f2", "f3")
        ]
        self.sweep["complete"] = False
        self.sweep["missing_aircraft"] = [
            {"aircraft_id": "if-A7-APA", "registration": "A7-APA", "reason": "page_limit"}
        ]
        apa = {i["registration"]: i for i in self.body("/aircraft/utilisation")["items"]}["A7-APA"]
        self.assertTrue(apa["partial"])
        self.assertEqual(
            (apa["flights"], apa["block_hours"], apa["pilots"], apa["days_flown"], apa["days_idle"]),
            (None, None, None, None, None),
        )
        days = {
            i["registration"]: i for i in self.body("/aircraft/by-day")["items"]
        }["A7-APA"]["days"]
        self.assertEqual(days[0], {"date": "2026-12-07", "flights": None, "block_hours": None})
        self.assertEqual(days[1], {"date": "2026-12-08", "flights": 1, "block_hours": 2.0})


class ClientTests(FlightLogBase):
    def test_aircraft_flight_log(self):
        self.sweep = {
            "aircraft_id": "if-1", "registration": "A7-APA", "page": 2, "page_size": 50,
            "total_count": 51, "total_pages": 2, "fetched_at": FETCHED,
            "flights": SWEEP["aircraft"][0]["flights"][:1],
        }

        async def scenario():
            async with self.gateway_client() as client:
                return await client.get_aircraft_flight_log("A7-APA", page=2, page_size=50)

        log = asyncio.run(scenario())
        self.assertEqual(log.flights[0].flight_id, "f1")
        self.assertEqual(self.requests[0].url.path, "/api/v1/fleet/aircraft/A7-APA/flights")
        self.assertEqual(dict(self.requests[0].url.params), {"page": "2", "page_size": "50"})

        self.sweep = {}
        with self.assertRaises(OryxGateResponseError):
            asyncio.run(scenario())


if __name__ == "__main__":
    unittest.main()
