from __future__ import annotations

import json
import unittest
from datetime import datetime, timezone

import httpx

from app.schemas.monitors import MonitorAck
from app.services.oryxgate import (
    EARTH_RADIUS_NM,
    OryxGateAuthenticationError,
    OryxGateClient,
    OryxGateConflictError,
    OryxGateConnectionError,
    OryxGateNotFoundError,
    OryxGatePermissionError,
    OryxGateResponseError,
    OryxGateServerError,
    OryxGateTimeoutError,
    OryxGateValidationError,
    calculate_great_circle_progress,
    calculate_step_climb_advisory,
    calculate_tod_advisory,
    filter_null_island,
    great_circle_distance_nm,
)

BASE_URL = "https://oryxgate.test/api/v1"
TOKEN = "unit-test-token"


class OryxGateClientTests(unittest.IsolatedAsyncioTestCase):

    def make_client(self, handler, token=TOKEN):
        transport = httpx.MockTransport(handler)
        http = httpx.AsyncClient(transport=transport)
        client = OryxGateClient(
            base_url=BASE_URL,
            api_token=token,
            http_client=http,
        )
        return client, http

    async def test_reorder_posts_the_ids_and_allows_more_time(self):
        seen = {}

        def handler(request):
            seen["path"] = request.url.path
            seen["body"] = request.read()
            seen["timeout"] = request.extensions["timeout"]["read"]
            return httpx.Response(200, json={"success": True, "data": {"moved": True}})

        http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
        client = OryxGateClient(base_url="http://gate/api/v1", api_token="t", http_client=http)

        await client.reorder_aircraft_schedules("A7-APA", schedule_ids=["a", "b"])

        self.assertTrue(seen["path"].endswith("/fleet/aircraft/A7-APA/schedules/reorder"))
        self.assertIn(b'"a"', seen["body"])
        self.assertEqual(seen["timeout"], 60.0)
        await http.aclose()

    async def test_health_is_unauthenticated(self):
        async def handler(request):
            self.assertEqual(request.url.path, "/api/v1/health")
            self.assertNotIn("Authorization", request.headers)
            return httpx.Response(200, json={
                "success": True,
                "data": {"status": "healthy", "uptime": 100.0},
            })

        client, http = self.make_client(handler)
        try:
            result = await client.health()
            self.assertEqual(result.status, "healthy")
            self.assertEqual(result.uptime, 100.0)
        finally:
            await http.aclose()

    async def test_live_fleet_authentication_and_parsing(self):
        async def handler(request):
            self.assertEqual(request.method, "GET")
            self.assertEqual(request.url.path, "/api/v1/fleet/live")
            self.assertEqual(
                request.headers["Authorization"],
                f"Bearer {TOKEN}",
            )
            return httpx.Response(200, json={
                "success": True,
                "data": {
                    "total_aircraft": 1,
                    "aircraft": [{
                        "registration": "A7-ABC",
                        "state": "AIR",
                    }],
                },
            })

        client, http = self.make_client(handler)
        try:
            result = await client.get_live_fleet()
            self.assertEqual(result.total_aircraft, 1)
            self.assertEqual(result.aircraft[0].registration, "A7-ABC")
        finally:
            await http.aclose()

    async def test_live_fleet_status_query(self):
        async def handler(request):
            self.assertEqual(request.url.params["status"], "AIR")
            return httpx.Response(200, json={
                "success": True,
                "data": {"aircraft": []},
            })

        client, http = self.make_client(handler)
        try:
            await client.get_live_fleet(status="AIR")
        finally:
            await http.aclose()

    async def test_stopped_fleet_parsing(self):
        async def handler(request):
            self.assertEqual(request.url.path, "/api/v1/fleet/stopped")
            return httpx.Response(200, json={
                "success": True,
                "data": {
                    "count": 1,
                    "stopped_aircraft": [{
                        "registration": "A7-ABC",
                        "stopped_at_tod": True,
                    }],
                },
            })

        client, http = self.make_client(handler)
        try:
            result = await client.get_stopped_fleet()
            self.assertEqual(result.count, 1)
            self.assertTrue(result.stopped_aircraft[0].stopped_at_tod)
        finally:
            await http.aclose()






    async def test_missing_token_raises_authentication_error(self):
        called = False

        async def handler(request):
            nonlocal called
            called = True
            return httpx.Response(200, json={
                "success": True,
                "data": {},
            })

        client, http = self.make_client(handler, token=None)
        try:
            with self.assertRaises(OryxGateAuthenticationError):
                await client.get_live_fleet()
            self.assertFalse(called)
        finally:
            await http.aclose()

    async def test_http_error_status_mapping(self):
        cases = [
            (401, OryxGateAuthenticationError),
            (403, OryxGatePermissionError),
            (404, OryxGateNotFoundError),
            (409, OryxGateConflictError),
            (422, OryxGateValidationError),
            (500, OryxGateServerError),
            (503, OryxGateServerError),
        ]

        for status, expected_exception in cases:
            async def handler(request, status=status):
                return httpx.Response(status, json={
                    "success": False,
                    "error": {
                        "code": "TEST_ERROR",
                        "message": "Expected test error",
                    },
                    "meta": {"request_id": "request-123"},
                })

            client, http = self.make_client(handler)
            try:
                with self.assertRaises(expected_exception) as caught:
                    await client.get_live_fleet()

                self.assertEqual(caught.exception.status_code, status)
                self.assertEqual(
                    caught.exception.request_id,
                    "request-123",
                )
            finally:
                await http.aclose()




    async def test_unknown_error_code_maps_to_response_error(self):
        async def handler(request):
            return httpx.Response(400, json={
                "success": False,
                "error": {
                    "code": "UNKNOWN_ERROR",
                    "message": "Unknown error.",
                },
            })

        client, http = self.make_client(handler)
        try:
            with self.assertRaises(OryxGateResponseError):
                await client.get_live_fleet()
        finally:
            await http.aclose()

    async def test_invalid_json_maps_to_response_error(self):
        async def handler(request):
            return httpx.Response(
                200,
                content=b"not-json",
                headers={"Content-Type": "application/json"},
            )

        client, http = self.make_client(handler)
        try:
            with self.assertRaises(OryxGateResponseError):
                await client.get_live_fleet()
        finally:
            await http.aclose()

    async def test_invalid_data_shape_maps_to_response_error(self):
        async def handler(request):
            return httpx.Response(200, json={
                "success": True,
                "data": [],
            })

        client, http = self.make_client(handler)
        try:
            with self.assertRaises(OryxGateResponseError):
                await client.get_live_fleet()
        finally:
            await http.aclose()

    async def test_timeout_maps_to_typed_exception(self):
        async def handler(request):
            raise httpx.ReadTimeout("simulated timeout")

        client, http = self.make_client(handler)
        try:
            with self.assertRaises(OryxGateTimeoutError):
                await client.get_live_fleet()
        finally:
            await http.aclose()

    async def test_connection_failure_maps_to_typed_exception(self):
        async def handler(request):
            raise httpx.ConnectError("simulated connection failure")

        client, http = self.make_client(handler)
        try:
            with self.assertRaises(OryxGateConnectionError):
                await client.get_live_fleet()
        finally:
            await http.aclose()






    async def test_live_fleet_uses_marked_cache_on_timeout(self):
        calls = 0

        async def handler(request):
            nonlocal calls
            calls += 1
            if calls == 1:
                return httpx.Response(200, json={
                    "success": True,
                    "data": {"total_aircraft": 3, "aircraft": []},
                })
            raise httpx.ReadTimeout("gateway timeout", request=request)

        http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
        client = OryxGateClient(
            base_url="https://oryxgate.test/api/v1",
            api_token="test-token",
            http_client=http,
        )
        try:
            fresh = await client.get_live_fleet()
            stale = await client.get_live_fleet()
            self.assertEqual(fresh.total_aircraft, 3)
            self.assertIsNone(fresh.meta)
            self.assertEqual(stale.total_aircraft, 3)
            self.assertTrue(stale.meta.cached)
            self.assertGreaterEqual(stale.meta.cache_age_seconds, 0)
        finally:
            await http.aclose()

    async def test_stopped_fleet_uses_marked_cache_on_connection_failure(self):
        calls = 0

        async def handler(request):
            nonlocal calls
            calls += 1
            if calls == 1:
                return httpx.Response(200, json={
                    "success": True,
                    "data": {"count": 2, "stopped_aircraft": []},
                })
            raise httpx.ConnectError("gateway unavailable", request=request)

        http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
        client = OryxGateClient(
            base_url="https://oryxgate.test/api/v1",
            api_token="test-token",
            http_client=http,
        )
        try:
            await client.get_stopped_fleet()
            stale = await client.get_stopped_fleet()
            self.assertEqual(stale.count, 2)
            self.assertTrue(stale.meta.cached)
        finally:
            await http.aclose()

    async def test_fleet_timeout_without_cache_still_raises(self):
        async def handler(request):
            raise httpx.ReadTimeout("gateway timeout", request=request)

        http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
        client = OryxGateClient(
            base_url="https://oryxgate.test/api/v1",
            api_token="test-token",
            http_client=http,
        )
        try:
            with self.assertRaises(OryxGateTimeoutError):
                await client.get_live_fleet()
        finally:
            await http.aclose()

    async def test_expired_fleet_cache_is_not_returned(self):
        calls = 0

        async def handler(request):
            nonlocal calls
            calls += 1
            if calls == 1:
                return httpx.Response(200, json={
                    "success": True,
                    "data": {"total_aircraft": 1, "aircraft": []},
                })
            raise httpx.ReadTimeout("gateway timeout", request=request)

        http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
        client = OryxGateClient(
            base_url="https://oryxgate.test/api/v1",
            api_token="test-token",
            http_client=http,
            stale_cache_ttl=0,
        )
        try:
            await client.get_live_fleet()
            with self.assertRaises(OryxGateTimeoutError):
                await client.get_live_fleet()
        finally:
            await http.aclose()

    async def test_live_fleet_cache_isolated_by_status_filter(self):
        calls = 0

        async def handler(request):
            nonlocal calls
            calls += 1
            if calls == 1:
                total = 4
            elif calls == 2:
                total = 2
            else:
                raise httpx.ReadTimeout("gateway timeout", request=request)

            return httpx.Response(200, json={
                "success": True,
                "data": {"total_aircraft": total, "aircraft": []},
            })

        http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
        client = OryxGateClient(
            base_url="https://oryxgate.test/api/v1",
            api_token="test-token",
            http_client=http,
        )
        try:
            all_fleet = await client.get_live_fleet()
            active_fleet = await client.get_live_fleet(status="AIR")
            stale_active = await client.get_live_fleet(status="AIR")
            self.assertEqual(all_fleet.total_aircraft, 4)
            self.assertEqual(active_fleet.total_aircraft, 2)
            self.assertEqual(stale_active.total_aircraft, 2)
            self.assertTrue(stale_active.meta.cached)
        finally:
            await http.aclose()

    async def test_successful_fleet_response_replaces_cached_data(self):
        calls = 0

        async def handler(request):
            nonlocal calls
            calls += 1
            if calls == 2:
                raise httpx.ReadTimeout("temporary outage", request=request)
            total = 1 if calls == 1 else 5
            return httpx.Response(200, json={
                "success": True,
                "data": {"total_aircraft": total, "aircraft": []},
            })

        http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
        client = OryxGateClient(
            base_url="https://oryxgate.test/api/v1",
            api_token="test-token",
            http_client=http,
        )
        try:
            first = await client.get_live_fleet()
            stale = await client.get_live_fleet()
            recovered = await client.get_live_fleet()
            self.assertEqual(first.total_aircraft, 1)
            self.assertTrue(stale.meta.cached)
            self.assertEqual(recovered.total_aircraft, 5)
            self.assertIsNone(recovered.meta)
        finally:
            await http.aclose()

    async def test_fresh_fleet_response_preserves_gateway_metadata(self):
        async def handler(request):
            return httpx.Response(200, json={
                "success": True,
                "data": {"total_aircraft": 7, "aircraft": []},
                "meta": {
                    "timestamp": "2026-12-08T15:00:00Z",
                    "request_id": "req_test_123",
                    "cached": True,
                    "cache_age_seconds": 4.2,
                },
            })

        http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
        client = OryxGateClient(
            base_url="https://oryxgate.test/api/v1",
            api_token="test-token",
            http_client=http,
        )
        try:
            result = await client.get_live_fleet()
            self.assertEqual(result.total_aircraft, 7)
            self.assertTrue(result.meta.cached)
            self.assertEqual(result.meta.request_id, "req_test_123")
            self.assertEqual(result.meta.cache_age_seconds, 4.2)
        finally:
            await http.aclose()

    async def test_health_response_preserves_gateway_metadata(self):
        async def handler(request):
            return httpx.Response(200, json={
                "success": True,
                "data": {},
                "meta": {
                    "timestamp": "2026-12-08T15:00:00Z",
                    "request_id": "health_test_123",
                },
            })

        http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
        client = OryxGateClient(
            base_url="https://oryxgate.test/api/v1",
            http_client=http,
        )
        try:
            result = await client.health()
            self.assertEqual(result.meta.request_id, "health_test_123")
        finally:
            await http.aclose()

    async def test_live_fleet_none_and_empty_status_use_separate_cache_keys(self):
        calls = 0

        async def handler(request):
            nonlocal calls
            calls += 1
            if calls == 1:
                return httpx.Response(200, json={
                    "success": True,
                    "data": {"total_aircraft": 8, "aircraft": []},
                })
            raise httpx.ReadTimeout("gateway timeout", request=request)

        http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
        client = OryxGateClient(
            base_url="https://oryxgate.test/api/v1",
            api_token="test-token",
            http_client=http,
        )
        try:
            unfiltered = await client.get_live_fleet()
            self.assertEqual(unfiltered.total_aircraft, 8)

            # An empty status filter must not reuse the unfiltered cache entry.
            with self.assertRaises(OryxGateTimeoutError):
                await client.get_live_fleet(status="")
        finally:
            await http.aclose()


    async def test_verified_endpoint_methods(self):
        async def handler(request):
            path = request.url.path

            if path == "/api/v1/fleet/events":
                self.assertEqual(request.url.params["limit"], "50")
                self.assertEqual(request.url.params["since"], "2026-12-01T00:00:00Z")
                self.assertEqual(request.url.params["event_type"], "TAKEOFF")
                return httpx.Response(200, json={
                    "success": True,
                    "data": {
                        "count": 1,
                        "events": [{
                            "event_id": "evt_1",
                            "event_type": "TAKEOFF",
                            "occurred_at": "2026-12-01T00:05:00Z",
                            "aircraft_id": "aircraft-1",
                            "registration": "A7-ABC",
                            "flight_id": "flight-1",
                            "callsign": "QTR101",
                        }],
                    },
                })

            if path == "/api/v1/fleet/schedules":
                self.assertEqual(request.url.params["unassigned_only"], "true")
                return httpx.Response(200, json={
                    "success": True,
                    "data": {
                        "count": 1,
                        "schedules": [{"id": "schedule-1", "registration": "A7-ABC"}],
                    },
                })

            if path == "/api/v1/fleet/aircraft/A7-ABC":
                return httpx.Response(200, json={
                    "success": True,
                    "data": {"registration": "A7-ABC"},
                })

            if path == "/api/v1/fleet/aircraft/A7-ABC/schedules":
                return httpx.Response(200, json={
                    "success": True,
                    "data": {"count": 0, "schedules": []},
                })

            if path == "/api/v1/fleet/aircraft/A7-ABC/claim":
                self.assertEqual(request.method, "POST")
                self.assertEqual(request.read(), b'{"pilot_if_user_id":"pilot-1"}')
                return httpx.Response(200, json={
                    "success": True,
                    "data": {
                        "aircraft_id": "aircraft-1",
                        "registration": "A7-ABC",
                        "schedule_id": "schedule-1",
                        "assigned_pilot_if_user_id": "pilot-1",
                    },
                })

            if path == "/api/v1/fleet/aircraft/A7-ABC/release":
                self.assertEqual(request.method, "POST")
                return httpx.Response(200, json={
                    "success": True,
                    "data": {
                        "aircraft_id": "aircraft-1",
                        "registration": "A7-ABC",
                        "released_schedule_id": "schedule-1",
                    },
                })

            if path == "/api/v1/flights/flight-1/route":
                self.assertEqual(request.url.params["session_id"], "session-1")
                return httpx.Response(200, json={
                    "success": True,
                    "data": {
                        "flight_id": "flight-1",
                        "session_id": "session-1",
                        "count": 1,
                        "points": [{"latitude": 25.0, "longitude": 51.0}],
                    },
                })

            if path == "/api/v1/flights/flight-1/flightplan":
                return httpx.Response(200, json={
                    "success": True,
                    "data": {
                        "flight_id": "flight-1",
                        "session_id": "session-1",
                        "waypoints": ["OTBD", "OTHH"],
                    },
                })

            if path == "/api/v1/pireps":
                self.assertEqual(request.method, "POST")
                body = request.read().decode()
                self.assertIn('"pilot_id":1', body)
                self.assertNotIn('"multiplier":null', body)
                return httpx.Response(200, json={
                    "success": True,
                    "data": {"status": 200, "message": "Accepted"},
                })

            if path == "/api/v1/aircraft/catalog":
                return httpx.Response(200, json={
                    "success": True,
                    "data": {"B738": 1, "A320": 2},
                })

            if path == "/api/v1/pilots/callsign-1":
                return httpx.Response(200, json={
                    "success": True,
                    "data": {"pilot_id": 1, "callsign": "QRV001"},
                })

            if path == "/api/v1/pilots/pilot-1/flights":
                self.assertEqual(request.url.params["limit"], "5")
                self.assertEqual(request.url.params["since"], "2026-12-01")
                return httpx.Response(200, json={
                    "success": True,
                    "data": {"if_user_id": "pilot-1", "count": 0, "flights": []},
                })

            if path == "/api/v1/pilots/identify":
                self.assertEqual(request.method, "POST")
                self.assertIn("discord_id", request.read().decode())
                return httpx.Response(200, json={
                    "success": True,
                    "data": {
                        "pilot_id": 1,
                        "callsign": "QRV001",
                        "matched_by": "discord_id",
                    },
                })

            raise AssertionError(f"Unexpected OryxGate request: {request.method} {path}")

        client, http = self.make_client(handler)

        try:
            events = await client.get_fleet_events(
                since="2026-12-01T00:00:00Z",
                event_type="TAKEOFF",
                limit=50,
            )
            self.assertEqual(events.count, 1)
            self.assertEqual(events.events[0].event_id, "evt_1")
            self.assertEqual(events.events[0].event_type, "TAKEOFF")

            schedules = await client.get_fleet_schedules(unassigned_only=True)
            self.assertEqual(schedules.schedules[0].id, "schedule-1")

            aircraft = await client.get_aircraft("A7-ABC")
            self.assertEqual(aircraft.registration, "A7-ABC")

            aircraft_schedules = await client.get_aircraft_schedules("A7-ABC")
            self.assertEqual(aircraft_schedules.count, 0)

            claim = await client.claim_aircraft(
                "A7-ABC",
                pilot_if_user_id="pilot-1",
            )
            self.assertEqual(claim.status, "CLAIMED")

            release = await client.release_aircraft("A7-ABC")
            self.assertEqual(release.status, "AVAILABLE")

            route = await client.get_flight_route(
                "flight-1",
                session_id="session-1",
            )
            self.assertEqual(route.points[0].latitude, 25.0)

            flight_plan = await client.get_flight_plan("flight-1")
            self.assertEqual(flight_plan.waypoints, ["OTBD", "OTHH"])

            pirep = await client.submit_pirep(
                pilot_id=1,
                flight_num="QRV001",
                departure="OTBD",
                arrival="OTHH",
                flight_time="01:00",
                date="2026-12-12",
                aircraft_id=1,
                fuel_used=100.0,
            )
            self.assertEqual(pirep.status, 200)

            catalog = await client.get_aircraft_catalog()
            self.assertEqual(catalog["B738"], 1)

            pilot = await client.get_pilot("callsign-1")
            self.assertEqual(pilot.callsign, "QRV001")

            flights = await client.get_pilot_flights(
                "pilot-1",
                since="2026-12-01",
                limit=5,
            )
            self.assertEqual(flights.if_user_id, "pilot-1")

            identified = await client.identify_pilot(discord_id="123456")
            self.assertEqual(identified.matched_by, "discord_id")
        finally:
            await http.aclose()

MONITOR = {
    "schedule_id": "sched-1",
    "monitor_type": "stopped",
    "aircraft_id": "ac-1",
    "registration": "A7-APA",
    "lifecycle": "monitoring",
    "timer_started_at": "2026-12-29T08:00:00Z",
    "parked_icao": None,
    "limit_hours": None,
    "warning_sent_at": "2026-12-29T09:00:00Z",
    "warning_attempts": 1,
    "claim_user_id": None,
    "alert_channel_id": "100",
    "alert_message_id": "200",
    "updated_at": "2026-12-29T09:00:00Z",
}


class OryxGateMonitorTests(unittest.IsolatedAsyncioTestCase):
    """Monitor, alert and aircraft flight endpoints (issue 137)."""

    def setUp(self):
        self.requests: list[httpx.Request] = []
        self.status = 200
        self.data: dict = MONITOR
        self.error: dict | None = None
        self.exception: type[httpx.RequestError] | None = None

    async def asyncSetUp(self):
        self.http = httpx.AsyncClient(transport=httpx.MockTransport(self.handle))
        self.addAsyncCleanup(self.http.aclose)
        self.client = OryxGateClient(base_url=BASE_URL, api_token=TOKEN, http_client=self.http)

    def handle(self, request):
        self.requests.append(request)
        if self.exception is not None:
            raise self.exception("failed", request=request)
        if self.error is not None:
            body = {"success": False, "error": self.error, "meta": {"request_id": "req-1"}}
        else:
            body = {"success": True, "data": self.data, "meta": {"request_id": "req-1"}}
        return httpx.Response(self.status, json=body)

    def assert_sent(self, method, path, *, params=None, body=None):
        (request,) = self.requests
        self.assertEqual(request.method, method)
        self.assertEqual(request.url.raw_path.decode().split("?")[0], f"/api/v1{path}")
        self.assertEqual(dict(request.url.params), params or {})
        self.assertEqual(json.loads(request.content) if request.content else None, body)
        self.assertEqual(request.headers["Authorization"], f"Bearer {TOKEN}")

    def calls(self):
        return {
            "get_monitors": lambda: self.client.get_monitors(),
            "get_monitor": lambda: self.client.get_monitor("sched-1"),
            "claim_monitor": lambda: self.client.claim_monitor(
                "sched-1", pilot_if_user_id="if-user-1"
            ),
            "release_monitor": lambda: self.client.release_monitor("sched-1"),
            "ack_monitor": lambda: self.client.ack_monitor("sched-1", MonitorAck(warning_attempts=1)),
            "get_alerts": lambda: self.client.get_alerts(),
            "get_aircraft_flights": lambda: self.client.get_aircraft_flights("A7-APA"),
        }

    async def test_get_monitors(self):
        self.data = {"count": 1, "monitors": [MONITOR]}
        result = await self.client.get_monitors()
        self.assert_sent("GET", "/monitors", params={"limit": "100"})
        self.assertEqual(result.count, 1)
        monitor = result.monitors[0]
        self.assertEqual((monitor.schedule_id, monitor.lifecycle), ("sched-1", "monitoring"))
        self.assertEqual(monitor.warning_sent_at, datetime(2026, 12, 29, 9, tzinfo=timezone.utc))
        self.assertEqual(result.meta.request_id, "req-1")

    async def test_get_monitors_filters(self):
        self.data = {"count": 0, "monitors": []}
        await self.client.get_monitors(monitor_type="takeoff", lifecycle="warned", limit=5)
        self.assert_sent(
            "GET",
            "/monitors",
            params={"monitor_type": "takeoff", "lifecycle": "warned", "limit": "5"},
        )

    async def test_get_monitor_escapes_the_id(self):
        result = await self.client.get_monitor("a/b")
        self.assert_sent("GET", "/monitors/a%2Fb")
        self.assertEqual(result.registration, "A7-APA")

    async def test_claim_monitor(self):
        self.data = {**MONITOR, "lifecycle": "claimed", "claim_user_id": "if-user-1"}
        result = await self.client.claim_monitor("sched-1", pilot_if_user_id="if-user-1")
        self.assert_sent(
            "POST", "/monitors/sched-1/claim", body={"pilot_if_user_id": "if-user-1"}
        )
        self.assertEqual((result.lifecycle, result.claim_user_id), ("claimed", "if-user-1"))

    async def test_release_monitor(self):
        self.data = {**MONITOR, "lifecycle": "unassigned"}
        result = await self.client.release_monitor("sched-1", reason="staff")
        self.assert_sent("POST", "/monitors/sched-1/release", body={"reason": "staff"})
        self.assertEqual(result.lifecycle, "unassigned")

    async def test_release_monitor_without_reason(self):
        await self.client.release_monitor("sched-1")
        self.assert_sent("POST", "/monitors/sched-1/release", body={})

    async def test_ack_monitor_sends_only_the_given_fields(self):
        await self.client.ack_monitor(
            "sched-1",
            MonitorAck(
                warning_sent_at=datetime(2026, 12, 29, 9, tzinfo=timezone.utc), warning_attempts=2
            ),
        )
        self.assert_sent(
            "POST",
            "/monitors/sched-1/ack",
            body={"warning_sent_at": "2026-12-29T09:00:00Z", "warning_attempts": 2},
        )

    async def test_numeric_discord_ids_are_accepted(self):
        self.data = {**MONITOR, "alert_channel_id": 1234567890123456789, "alert_message_id": 5}
        result = await self.client.release_monitor("sched-1")
        self.assertEqual(result.alert_channel_id, "1234567890123456789")

    async def test_get_alerts(self):
        self.data = {
            "count": 1,
            "alerts": [
                {
                    "aircraft_id": "ac-1",
                    "registration": "A7-APA",
                    "status_text": "No routes",
                    "has_active_routes": 0,
                    "route_alert_sent": 1,
                }
            ],
        }
        result = await self.client.get_alerts()
        self.assert_sent("GET", "/alerts")
        self.assertIs(result.alerts[0].has_active_routes, False)
        self.assertIs(result.alerts[0].route_alert_sent, True)

    async def test_get_alerts_filter(self):
        self.data = {"count": 0, "alerts": []}
        await self.client.get_alerts(needs_route_alert=True)
        self.assert_sent("GET", "/alerts", params={"needs_route_alert": "true"})

    async def test_get_aircraft_flights(self):
        self.data = {
            "aircraft_id": "ac-1",
            "registration": "A7-APA",
            "count": 1,
            "flights": [{"id": "fl-1", "originAirport": "OTHH"}],
        }
        result = await self.client.get_aircraft_flights("A7 APA")
        self.assert_sent("GET", "/fleet/aircraft/A7%20APA/flights")
        self.assertEqual(result.flights, [{"id": "fl-1", "originAirport": "OTHH"}])

    async def test_error_envelopes(self):
        cases = (
            (401, "UNAUTHORIZED", OryxGateAuthenticationError),
            (403, "FORBIDDEN", OryxGatePermissionError),
            (404, "NOT_FOUND", OryxGateNotFoundError),
            (409, "CONFLICT", OryxGateConflictError),
            (503, "UNAVAILABLE", OryxGateServerError),
        )
        for name, call in self.calls().items():
            for status, code, expected in cases:
                with self.subTest(method=name, status=status):
                    self.status = status
                    self.error = {"code": code, "message": "refused"}
                    with self.assertRaises(expected) as caught:
                        await call()
                    self.assertEqual(str(caught.exception), "refused")
                    self.assertEqual(caught.exception.status_code, status)
                    self.assertEqual(caught.exception.request_id, "req-1")

    async def test_timeout_and_unreachable_gateway(self):
        cases = (
            (httpx.ReadTimeout, OryxGateTimeoutError),
            (httpx.ConnectError, OryxGateConnectionError),
        )
        for name, call in self.calls().items():
            for raised, expected in cases:
                with self.subTest(method=name, raised=raised.__name__):
                    self.exception = raised
                    with self.assertRaises(expected):
                        await call()

    async def test_claim_and_release_drop_cached_fleet_data(self):
        for name in ("claim_monitor", "release_monitor"):
            with self.subTest(method=name):
                self.exception, self.data = None, {"aircraft": []}
                await self.client.get_live_fleet()
                self.data = MONITOR
                await self.calls()[name]()
                self.exception = httpx.ConnectError
                with self.assertRaises(OryxGateConnectionError):
                    await self.client.get_live_fleet()


class OryxGateAviationHelperTests(unittest.TestCase):

    def test_null_island_is_filtered(self):
        self.assertIsNone(filter_null_island(0.0, 0.0))

    def test_missing_coordinates_are_filtered(self):
        self.assertIsNone(filter_null_island(None, 10.0))
        self.assertIsNone(filter_null_island(10.0, None))

    def test_invalid_latitude_is_filtered(self):
        self.assertIsNone(filter_null_island(91.0, 10.0))
        self.assertIsNone(filter_null_island(-91.0, 10.0))

    def test_invalid_longitude_is_filtered(self):
        self.assertIsNone(filter_null_island(10.0, 181.0))
        self.assertIsNone(filter_null_island(10.0, -181.0))

    def test_non_finite_coordinates_are_filtered(self):
        self.assertIsNone(filter_null_island(float("nan"), 10.0))
        self.assertIsNone(filter_null_island(10.0, float("inf")))

    def test_valid_coordinates_are_preserved(self):
        self.assertEqual(
            filter_null_island(25.3, 51.5),
            (25.3, 51.5),
        )

    def test_great_circle_same_point_is_zero(self):
        distance = great_circle_distance_nm(
            25.3, 51.5,
            25.3, 51.5,
        )
        self.assertAlmostEqual(distance, 0.0, places=6)

    def test_great_circle_distance_is_symmetric(self):
        forward = great_circle_distance_nm(
            25.3, 51.5,
            51.5, -0.1,
        )
        reverse = great_circle_distance_nm(
            51.5, -0.1,
            25.3, 51.5,
        )
        self.assertAlmostEqual(forward, reverse, places=6)

    def test_great_circle_rejects_null_island(self):
        with self.assertRaises(ValueError):
            great_circle_distance_nm(
                0.0, 0.0,
                25.3, 51.5,
            )

    def test_great_circle_uses_nautical_mile_radius(self):
        distance = great_circle_distance_nm(
            0.0, 1.0,
            0.0, 2.0,
        )
        expected = EARTH_RADIUS_NM * 3.141592653589793 / 180
        self.assertAlmostEqual(distance, expected, places=5)

    def test_progress_at_origin_is_zero(self):
        result = calculate_great_circle_progress(
            25.3, 51.5,
            51.5, -0.1,
            25.3, 51.5,
        )
        self.assertAlmostEqual(result.progress_percent, 0.0)

    def test_progress_at_destination_is_one_hundred(self):
        result = calculate_great_circle_progress(
            25.3, 51.5,
            51.5, -0.1,
            51.5, -0.1,
        )
        self.assertAlmostEqual(result.progress_percent, 100.0)

    def test_progress_is_clamped(self):
        result = calculate_great_circle_progress(
            25.3, 51.5,
            51.5, -0.1,
            60.0, -10.0,
        )
        self.assertLessEqual(result.progress_percent, 100.0)
        self.assertGreaterEqual(result.progress_percent, 0.0)

    def test_tod_three_to_one_calculation(self):
        result = calculate_tod_advisory(
            current_altitude_ft=35000,
            target_altitude_ft=5000,
            ground_speed_knots=420,
        )
        self.assertAlmostEqual(result.distance_to_tod_nm, 90.0)
        self.assertAlmostEqual(
            result.eta_to_tod_minutes,
            90.0 / 420 * 60,
        )

    def test_tod_custom_gradient(self):
        result = calculate_tod_advisory(
            30000,
            10000,
            400,
            descent_gradient=2.5,
        )
        self.assertAlmostEqual(result.distance_to_tod_nm, 50.0)

    def test_tod_rejects_target_above_current_altitude(self):
        with self.assertRaises(ValueError):
            calculate_tod_advisory(5000, 10000, 250)

    def test_tod_rejects_zero_ground_speed(self):
        with self.assertRaises(ValueError):
            calculate_tod_advisory(30000, 5000, 0)

    def test_tod_rejects_negative_gradient(self):
        with self.assertRaises(ValueError):
            calculate_tod_advisory(
                30000, 5000, 300,
                descent_gradient=-1,
            )

    def test_step_climb_recommendation(self):
        result = calculate_step_climb_advisory(33000, 39000)
        self.assertEqual(result.altitude_gain_ft, 6000)
        self.assertTrue(result.should_climb)

    def test_step_climb_below_minimum_gain(self):
        result = calculate_step_climb_advisory(35000, 36000)
        self.assertFalse(result.should_climb)

    def test_step_climb_equal_altitude(self):
        result = calculate_step_climb_advisory(35000, 35000)
        self.assertEqual(result.altitude_gain_ft, 0)
        self.assertFalse(result.should_climb)

    def test_step_climb_rejects_negative_minimum_gain(self):
        with self.assertRaises(ValueError):
            calculate_step_climb_advisory(
                35000,
                39000,
                minimum_gain_ft=-100,
            )


if __name__ == "__main__":
    unittest.main()
