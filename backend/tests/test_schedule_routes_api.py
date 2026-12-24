from __future__ import annotations

import unittest
from types import SimpleNamespace

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.endpoints.schedules import (
    _format_route_duration,
    router,
)
from app.core.database import get_db


class FakeResult:
    def __init__(self, value=None, rows=None):
        self.value = value
        self.rows = rows or []

    def scalar_one(self):
        return self.value

    def scalar_one_or_none(self):
        return self.value

    def all(self):
        return self.rows


class FakeDatabase:
    def __init__(self, results):
        self.results = list(results)
        self.statements = []

    async def execute(self, statement):
        self.statements.append(statement)
        if not self.results:
            raise AssertionError("Unexpected database execution")
        return self.results.pop(0)


def make_app(db):
    app = FastAPI()
    app.include_router(router, prefix="/api/v1")

    async def override_db():
        yield db

    app.dependency_overrides[get_db] = override_db
    return app


def make_route(
    route_id=1,
    dep="OTHH",
    arr="EGLL",
    duration=25200,  # routes.duration is stored in seconds
):
    return SimpleNamespace(
        id=route_id,
        fltnum="QRV101",
        dep=dep,
        arr=arr,
        duration=duration,
        multiplier=1.5,
        featured=1,
    )


class ScheduleRoutesApiTests(unittest.TestCase):

    def test_duration_formatting(self):
        self.assertEqual(_format_route_duration(420), "07:00")
        self.assertEqual(_format_route_duration(90), "01:30")
        self.assertEqual(_format_route_duration(0), "00:00")
        self.assertIsNone(_format_route_duration(None))

    def test_route_without_duration_returns_null(self):
        db = FakeDatabase([
            FakeResult(value=1),
            FakeResult(rows=[(make_route(duration=None), 1)]),
        ])

        response = TestClient(make_app(db)).get("/api/v1/schedules/routes")

        item = response.json()["items"][0]
        self.assertIsNone(item["duration_minutes"])
        self.assertIsNone(item["duration"])

    def test_route_search_returns_paginated_results(self):
        route = make_route()

        db = FakeDatabase([
            FakeResult(value=31),
            FakeResult(rows=[(route, 2)]),
        ])

        client = TestClient(make_app(db))
        response = client.get(
            "/api/v1/schedules/routes?page=2&limit=10"
        )

        self.assertEqual(response.status_code, 200)

        body = response.json()
        self.assertEqual(body["page"], 2)
        self.assertEqual(body["limit"], 10)
        self.assertEqual(body["total"], 31)
        self.assertEqual(body["pages"], 4)
        self.assertEqual(len(body["items"]), 1)

        item = body["items"][0]
        self.assertEqual(item["flight_number"], "QRV101")
        self.assertEqual(item["dep_icao"], "OTHH")
        self.assertEqual(item["arr_icao"], "EGLL")
        self.assertEqual(item["duration_minutes"], 420)
        self.assertEqual(item["duration"], "07:00")
        self.assertEqual(item["available_aircraft_count"], 2)

        self.assertEqual(len(db.statements), 2)

        page_query = db.statements[1]
        self.assertEqual(page_query._offset_clause.value, 10)
        self.assertEqual(page_query._limit_clause.value, 10)

    def test_route_search_applies_icao_aircraft_and_unclaimed_filters(self):
        db = FakeDatabase([
            FakeResult(value=0),
            FakeResult(rows=[]),
        ])

        client = TestClient(make_app(db))
        response = client.get(
            "/api/v1/schedules/routes"
            "?dep_icao=othh"
            "&arr_icao=egll"
            "&aircraft_type=A320"
            "&unclaimed_only=true"
        )

        self.assertEqual(response.status_code, 200)

        sql = str(db.statements[0].compile()).lower()

        self.assertIn("routes.dep", sql)
        self.assertIn("routes.arr", sql)
        self.assertIn("aircraft.icao", sql)
        self.assertIn("not (exists", sql)
        self.assertIn("live_flight_bookings", sql)
        self.assertIn("live_flight_schedule", sql)

        params = db.statements[0].compile().params
        self.assertIn("OTHH", params.values())
        self.assertIn("EGLL", params.values())
        self.assertIn("A320", params.values())

    def test_invalid_icao_filters_return_422(self):
        db = FakeDatabase([])
        client = TestClient(make_app(db))

        invalid_values = [
            "?dep_icao=ABC",
            "?arr_icao=ABCDE",
            "?dep_icao=12AB",
            "?aircraft_type=ABC",
        ]

        for query in invalid_values:
            with self.subTest(query=query):
                response = client.get(
                    "/api/v1/schedules/routes" + query
                )
                self.assertEqual(response.status_code, 422)

        self.assertEqual(len(db.statements), 0)

    def test_next_legs_returns_consecutive_routes(self):
        first_leg = make_route(
            route_id=10,
            dep="OTHH",
            arr="EGLL",
        )
        next_route = make_route(
            route_id=11,
            dep="EGLL",
            arr="LFPG",
            duration=4500,
        )

        db = FakeDatabase([
            FakeResult(value=first_leg),
            FakeResult(rows=[(next_route, 1)]),
        ])

        client = TestClient(make_app(db))
        response = client.get(
            "/api/v1/schedules/routes/10/next-legs"
        )

        self.assertEqual(response.status_code, 200)

        body = response.json()
        self.assertEqual(body["first_leg_id"], 10)
        self.assertEqual(body["connection_icao"], "EGLL")
        self.assertEqual(body["aircraft_type_matching"], "exact")
        self.assertEqual(body["total"], 1)

        item = body["items"][0]
        self.assertEqual(item["dep_icao"], "EGLL")
        self.assertEqual(item["arr_icao"], "LFPG")
        self.assertEqual(item["duration_minutes"], 75)
        self.assertEqual(item["duration"], "01:15")

        sql = str(db.statements[1].compile()).lower()

        self.assertIn("routes.dep", sql)
        self.assertIn("route_aircraft.aircraftid", sql)
        self.assertIn("live_aircraft.status", sql)
        self.assertIn("live_aircraft.current_airport", sql)
        self.assertIn("not (exists", sql)

    def test_next_legs_returns_404_for_missing_first_route(self):
        db = FakeDatabase([
            FakeResult(value=None),
        ])

        client = TestClient(make_app(db))
        response = client.get(
            "/api/v1/schedules/routes/99999/next-legs"
        )

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json()["detail"], "Route not found")
        self.assertEqual(len(db.statements), 1)


if __name__ == "__main__":
    unittest.main()
