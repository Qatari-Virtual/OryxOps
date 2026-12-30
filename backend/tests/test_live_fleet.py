from __future__ import annotations

import unittest
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.services.pilot_utils import ifc_avatar_url
from app.api.fleet_ops import get_oryxgate_client, router as fleet_ops_router
from app.core.database import get_db
from app.core.dependencies import get_current_pilot
from app.schemas.monitors import MonitorData, MonitorsData
from app.schemas.telemetry import (
    ActiveScheduleData,
    FleetSchedulesData,
    FlightPlanData, FlightRouteData, FlightRoutePointData,
    MultiplayerData,
    LiveAircraft,
    LiveFleetData,
    OrganizationScheduleData,
    PilotData,
    RefreshData,
    ScheduleCrewData,
    StoppedAircraft,
    StoppedFleetData,
    TelemetryData,
)
from app.services.oryxgate import OryxGateError

NOW = datetime.now(timezone.utc).replace(tzinfo=None, microsecond=0)
DOHA = TelemetryData(latitude=25.2731, longitude=51.6081)
VIENNA = TelemetryData(latitude=48.1103, longitude=16.5697)
SEA = TelemetryData(latitude=0.5, longitude=-30.0)


class _FakeResult:
    def __init__(self, items):
        self._items = items

    def scalars(self):
        return SimpleNamespace(all=lambda: list(self._items))

    def scalar_one_or_none(self):
        return self._items[0] if self._items else None


class FakeAsyncDB:
    def __init__(self, **tables):
        self.tables = tables

    async def execute(self, statement):
        name = statement.column_descriptions[0]["entity"].__name__
        return _FakeResult(self.tables.get(name, []))


def aircraft(registration, *, on_ground=True, telemetry=DOHA, **extra):
    return LiveAircraft(
        aircraft_id=f"id-{registration}",
        registration=registration,
        livery_content_id="LIV-359",
        is_on_ground=on_ground,
        telemetry=telemetry,
        **extra,
    )


def schedule(schedule_id, registration, origin, destination, sequence, crew=()):
    return OrganizationScheduleData(
        id=schedule_id,
        registration=registration,
        callsign=schedule_id,
        origin_icao=origin,
        destination_icao=destination,
        sequence=sequence,
        crew=[ScheduleCrewData(user_id=u, username=f"if-{u}") for u in crew],
    )


def monitor(schedule_id, registration, started, hours=6):
    return MonitorData(
        schedule_id=schedule_id,
        monitor_type="takeoff",
        lifecycle="monitoring",
        registration=registration,
        timer_started_at=started,
        limit_hours=hours,
    )


def get_live(live, *, schedules=(), stopped=(), monitors=(), db=None):
    async def get_monitors(lifecycle):
        return MonitorsData(monitors=[m for m in monitors if m.lifecycle == lifecycle])

    gate = SimpleNamespace(
        get_monitors=get_monitors,
        get_live_fleet=AsyncMock(return_value=LiveFleetData(aircraft=list(live))),
        get_stopped_fleet=AsyncMock(return_value=StoppedFleetData(stopped_aircraft=list(stopped))),
        get_fleet_schedules=AsyncMock(return_value=FleetSchedulesData(schedules=list(schedules))),
    )
    app = FastAPI()
    app.include_router(fleet_ops_router)
    app.dependency_overrides[get_current_pilot] = lambda: SimpleNamespace(id=1, ifuserid="ME")
    app.dependency_overrides[get_db] = lambda: db or FakeAsyncDB()
    app.dependency_overrides[get_oryxgate_client] = lambda: gate
    return TestClient(app).get("/v1/fleet/live"), gate


def by_registration(response):
    return {item["registration"]: item for item in response.json()["aircraft"]}


def get_paths(live, *, plan, route=None):
    gate = SimpleNamespace(
        get_live_fleet=AsyncMock(return_value=LiveFleetData(aircraft=list(live))),
        get_flight_plan=AsyncMock(side_effect=plan),
        get_flight_route=AsyncMock(side_effect=route or (lambda flight_id, **_: FlightRouteData(flight_id=flight_id, session_id="s"))),
    )
    app = FastAPI()
    app.include_router(fleet_ops_router)
    app.dependency_overrides[get_current_pilot] = lambda: SimpleNamespace(id=1, ifuserid="ME")
    app.dependency_overrides[get_oryxgate_client] = lambda: gate
    return TestClient(app).get("/v1/fleet/paths"), gate


class LiveFleetTests(unittest.TestCase):
    def test_aircraft_and_flights_have_positions_for_the_map(self):
        moving = TelemetryData(latitude=30.0, longitude=40.0, altitude=35000, ground_speed=480, heading=310)
        response, _ = get_live(
            [aircraft("A7-ALA", on_ground=False, telemetry=moving)],
            schedules=[schedule("QR1", "A7-ALA", "OTHH", "LOWW", 1)],
        )

        ac = by_registration(response)["A7-ALA"]
        self.assertEqual(
            (ac["latitude"], ac["longitude"], ac["altitude"], ac["ground_speed"], ac["heading"]),
            (30.0, 40.0, 35000, 480, 310),
        )
        longitude, latitude = ac["flights"][0]["departure_position"]
        self.assertAlmostEqual(longitude, 51.6, places=0)
        self.assertAlmostEqual(latitude, 25.3, places=0)

    def test_flown_trail_is_the_whole_track_since_takeoff(self):
        def point(longitude, speed=450):
            return FlightRoutePointData(latitude=0.0, longitude=longitude, ground_speed=speed)

        tracks = {
            # One degree of the equator is 60 NM.
            "long": [point(x) for x in range(0, 21)],
            # An earlier flight, then taxi, then takeoff.
            "id-A7-ALC": [point(1.0), point(1.2, speed=10), point(1.4), point(2.0)],
        }

        def route(flight_id, **_):
            return FlightRouteData(flight_id=flight_id, session_id="s", points=tracks[flight_id])

        def at(longitude):
            return TelemetryData(latitude=0.0, longitude=longitude)

        long = aircraft("A7-ALA", on_ground=False, telemetry=at(20.0), multiplayer=MultiplayerData(flight_id="long", session_id="s"))
        on_ap = aircraft("A7-ALC", on_ground=False, telemetry=at(2.1))

        response, gate = get_paths([long, on_ap], plan=lambda flight_id: FlightPlanData(flight_id=flight_id, session_id="s"), route=route)

        flown = {item["registration"]: [p[0] for p in item["flown"]] for item in response.json()["paths"]}
        self.assertEqual(flown["A7-ALA"], [float(x) for x in range(0, 21)] + [20.0])
        self.assertEqual(flown["A7-ALC"], [1.4, 2.0, 2.1])
        gate.get_flight_route.assert_any_await("id-A7-ALC", session_id="s")

    def test_flown_trail_bridges_a_hole_only_in_cruise(self):
        def point(longitude, altitude):
            return FlightRoutePointData(latitude=0.0, longitude=longitude, altitude=altitude, ground_speed=450)

        tracks = {
            "cruise": [point(0.0, 35000), point(10.0, 35000)],
            "low": [point(0.0, 3000), point(10.0, 35000)],
        }
        fleet = [
            aircraft(
                registration,
                on_ground=False,
                telemetry=TelemetryData(latitude=0.0, longitude=10.5, altitude=35000),
                multiplayer=MultiplayerData(flight_id=flight_id),
            )
            for registration, flight_id in (("A7-ALA", "cruise"), ("A7-ALB", "low"))
        ]

        response, _ = get_paths(
            fleet,
            plan=lambda flight_id: FlightPlanData(flight_id=flight_id, session_id="s"),
            route=lambda flight_id, **_: FlightRouteData(flight_id=flight_id, session_id="s", points=tracks[flight_id]),
        )

        flown = {item["registration"]: [p[0] for p in item["flown"]] for item in response.json()["paths"]}
        self.assertEqual(flown["A7-ALA"], [0.0, 10.0, 10.5])
        self.assertEqual(flown["A7-ALB"], [10.0, 10.5])

    def test_paths_cover_airborne_aircraft_and_survive_a_failed_flight(self):
        def flying(registration, flight_id):
            return aircraft(registration, on_ground=False, multiplayer=MultiplayerData(flight_id=flight_id))

        def plan(flight_id):
            if flight_id == "bad":
                raise OryxGateError("gone")
            return FlightPlanData(
                flight_id=flight_id,
                session_id="s",
                items=[
                    {"name": "A", "latitude": 3, "longitude": 4},
                    {"name": "SID", "latitude": 0, "longitude": 0, "children": [{"name": "B", "latitude": 5, "longitude": 6}]},
                ],
            )

        response, gate = get_paths(
            [flying("A7-ALA", "good"), flying("A7-ALB", "bad"), aircraft("A7-ALC")], plan=plan
        )

        self.assertEqual(response.status_code, 200)
        paths = {item["registration"]: item for item in response.json()["paths"]}
        self.assertEqual(sorted(paths), ["A7-ALA", "A7-ALB"])
        self.assertEqual(paths["A7-ALA"]["plan"], [[4.0, 3.0], [6.0, 5.0]])
        self.assertEqual(paths["A7-ALB"]["plan"], [])

    def test_parked_aircraft_has_airport_type_and_ground_time(self):
        db = FakeAsyncDB(
            Aircraft=[SimpleNamespace(ifliveryid="liv-359", icao="A359", name="Airbus A350-900", liveryname="Qatar Airways")]
        )
        since = "2026-12-26T08:00:00Z"
        response, _ = get_live(
            [
                aircraft("A7-ALA", on_ground_since=since),
                aircraft("A7-ALB", telemetry=VIENNA),
                aircraft("A7-ALC", telemetry=None),
                aircraft("A7-BFC"),
            ],
            db=db,
        )

        self.assertEqual(response.status_code, 200)
        fleet = by_registration(response)
        self.assertNotIn("A7-BFC", fleet)
        ala = fleet["A7-ALA"]
        self.assertEqual((ala["state"], ala["position"]), ("ground", "hub"))
        self.assertEqual((ala["airport"]["code"], ala["airport"]["country"]), ("OTHH", "QA"))
        self.assertEqual(ala["manufacturer"], "Airbus")
        self.assertEqual(ala["aircraft_name"], "Airbus A350-900")
        self.assertEqual(ala["ground_since"], since)
        self.assertEqual(fleet["A7-ALB"]["position"], "away")
        self.assertEqual(fleet["A7-ALB"]["airport"]["code"], "LOWW")
        self.assertEqual(fleet["A7-ALC"]["position"], "unknown")
        self.assertIsNone(fleet["A7-ALC"]["airport"])

    def test_a_hangared_aircraft_without_a_position_is_at_its_next_departure(self):
        response, _ = get_live(
            [
                aircraft("A7-ALC", telemetry=None, is_hangared=True, next_departure_icao="LOWW"),
                aircraft("A7-ALD", telemetry=None, is_hangared=True),
            ]
        )

        fleet = by_registration(response)
        alc = fleet["A7-ALC"]
        self.assertEqual((alc["airport"]["code"], alc["position"]), ("LOWW", "away"))
        self.assertAlmostEqual(alc["latitude"], VIENNA.latitude, delta=0.2)
        self.assertAlmostEqual(alc["longitude"], VIENNA.longitude, delta=0.2)
        self.assertTrue(alc["is_hangared"])
        self.assertIsNone(fleet["A7-ALD"]["airport"])
        self.assertTrue(fleet["A7-ALD"]["is_hangared"])

    def test_flying_position_follows_the_current_flight(self):
        flights = [
            schedule("QR1", "A7-OUT", "OTHH", "LOWW", 1, crew=["a"]),
            schedule("QR2", "A7-INB", "LOWW", "OTHH", 1, crew=["a"]),
            schedule("QR3", "A7-MID", "OEJN", "OOMS", 1, crew=["a"]),
        ]
        live = [
            aircraft(reg, on_ground=False, telemetry=SEA, active_schedule=ActiveScheduleData(id=leg))
            for reg, leg in (("A7-OUT", "QR1"), ("A7-INB", "QR2"), ("A7-MID", "QR3"))
        ]

        fleet = by_registration(get_live(live, schedules=flights)[0])

        self.assertEqual(
            [fleet[r]["position"] for r in ("A7-OUT", "A7-INB", "A7-MID")],
            ["outbound", "inbound", "enroute"],
        )
        self.assertEqual(fleet["A7-OUT"]["state"], "flying")
        self.assertTrue(fleet["A7-OUT"]["flights"][0]["current"])
        self.assertIsNone(fleet["A7-OUT"]["airport"])

    def test_only_the_flight_in_the_air_has_progress(self):
        flights = [
            schedule("QR1", "A7-OUT", "OTHH", "LOWW", 1, crew=["a"]),
            schedule("QR2", "A7-OUT", "LOWW", "OTHH", 2, crew=["a"]),
            schedule("QR3", "A7-HLD", "OTHH", "LOWW", 1, crew=["a"]),
        ]
        over_turkey = TelemetryData(latitude=38.5, longitude=38.0)
        live = [
            aircraft("A7-OUT", on_ground=False, telemetry=over_turkey, active_schedule=ActiveScheduleData(id="QR1")),
            aircraft("A7-HLD", on_ground=False, telemetry=over_turkey, is_stopped=True, active_schedule=ActiveScheduleData(id="QR3")),
        ]

        fleet = by_registration(get_live(live, schedules=flights)[0])

        out, back = fleet["A7-OUT"]["flights"]
        self.assertTrue(40 < out["progress_percent"] < 80, out["progress_percent"])
        self.assertIsNone(back["progress_percent"])
        self.assertIsNone(fleet["A7-HLD"]["flights"][0]["progress_percent"])

    def test_flights_are_in_order_with_who_booked_them(self):
        db = FakeAsyncDB(
            Pilot=[SimpleNamespace(ifuserid="other", callsign="QRV042", name="Sam", ifc="SamFlies")],
            Route=[SimpleNamespace(dep="OTHH", arr="LOWW", fltnum="QR183", duration=20400)],
        )
        flights = [
            schedule("QR184", "A7-ALA", "LOWW", "OTHH", 2, crew=["me"]),
            schedule("QR183", "A7-ALA", "OTHH", "LOWW", 1, crew=["OTHER"]),
            schedule("QR185", "A7-ALA", "OTHH", "LOWW", 3, crew=["stranger"]),
            schedule("QR186", "A7-ALA", "LOWW", "OTHH", 4),
        ]

        item = by_registration(get_live([aircraft("A7-ALA")], schedules=flights, db=db)[0])["A7-ALA"]

        self.assertEqual([f["flight_number"] for f in item["flights"]], ["QR183", "QR184", "QR185", "QR186"])
        self.assertEqual(item["flights"][0]["duration_seconds"], 20400)
        self.assertEqual(item["flights"][0]["pilots"], [{"callsign": "QRV042", "name": "Sam", "is_you": False, "avatar_url": ifc_avatar_url("SamFlies")}])
        self.assertTrue(item["flights"][1]["pilots"][0]["is_you"])
        self.assertEqual(item["flights"][2]["pilots"], [{"callsign": None, "name": "if-stranger", "is_you": False, "avatar_url": ifc_avatar_url("if-stranger")}])
        self.assertEqual(item["flights"][3]["pilots"], [])

    def test_claim_that_has_not_taken_off_has_its_deadline(self):
        claimed = NOW - timedelta(hours=4)
        parked = NOW - timedelta(hours=2)
        monitors = [monitor("QR183", "A7ALA", claimed)]
        flights = [schedule("QR183", "A7-ALA", "OTHH", "LOWW", 1, crew=["a"])]

        item = by_registration(
            get_live(
                [aircraft("A7-ALA", on_ground_since=f"{parked.isoformat()}Z")],
                schedules=flights,
                monitors=monitors,
            )[0]
        )["A7-ALA"]

        self.assertEqual(item["claimed_since"], f"{claimed.isoformat()}Z")
        # As Oryxie counts it: the window cannot start before the aircraft parked.
        self.assertEqual(item["takeoff_deadline_at"], f"{(parked + timedelta(hours=6)).isoformat()}Z")

    def test_no_claim_time_without_a_crew_or_in_the_air(self):
        monitors = [monitor("QR183", "A7-ALA", NOW), monitor("QR1", "A7-OUT", NOW)]
        flights = [
            schedule("QR183", "A7-ALA", "OTHH", "LOWW", 1),
            schedule("QR1", "A7-OUT", "OTHH", "LOWW", 1, crew=["a"]),
        ]

        fleet = by_registration(
            get_live(
                [aircraft("A7-ALA"), aircraft("A7-OUT", on_ground=False)],
                schedules=flights,
                monitors=monitors,
            )[0]
        )

        for item in fleet.values():
            self.assertIsNone(item["claimed_since"])
            self.assertIsNone(item["takeoff_deadline_at"])

    def test_stopped_aircraft_and_what_can_be_taken(self):
        stopped = [
            StoppedAircraft(
                registration=reg,
                stopped_since="2026-12-25T01:00:00Z",
                stopped_duration_seconds=hours * 3600,
                active_schedule=ActiveScheduleData(id=f"S-{reg}", origin_icao="LOWW", destination_icao="OTHH"),
                last_pilot=PilotData(user_id="a", username="if-a"),
            )
            for reg, hours in (("A7-OLD", 7), ("A7-NEW", 1))
        ]
        flights = [
            schedule("S-A7-OLD", "A7-OLD", "LOWW", "OTHH", 1, crew=["a"]),
            schedule("S-A7-NEW", "A7-NEW", "LOWW", "OTHH", 1, crew=["a"]),
            schedule("QR183", "A7-FREE", "OTHH", "LOWW", 1),
            schedule("QR184", "A7-FREE", "LOWW", "OTHH", 2),
        ]
        live = [
            aircraft("A7-OLD", on_ground=False, is_stopped=True),
            aircraft("A7-NEW", on_ground=False, is_stopped=True),
            aircraft("A7-FREE"),
            aircraft("A7-BUSY"),
        ]

        fleet = by_registration(get_live(live, schedules=flights, stopped=stopped)[0])

        self.assertEqual((fleet["A7-OLD"]["state"], fleet["A7-OLD"]["position"]), ("stopped", "inbound"))
        self.assertEqual(fleet["A7-OLD"]["stopped_since"], "2026-12-25T01:00:00Z")
        self.assertEqual(
            {r: bool(item["trips"]) for r, item in fleet.items()},
            {"A7-OLD": True, "A7-NEW": False, "A7-FREE": True, "A7-BUSY": False},
        )

    def test_tells_staff_how_many_schedules_each_aircraft_needs(self):
        flights = [
            schedule("QR1", "A7-OUT", "OTHH", "LOWW", 1),
            schedule("QR2", "A7-OUT", "LOWW", "OTHH", 2),
            *[schedule(f"QR{n}", "A7-FULL", "OTHH", "LOWW", n) for n in range(10, 17)],
        ]
        live = [
            aircraft("A7-OUT", on_ground=False, active_schedule=ActiveScheduleData(id="QR1")),
            aircraft("A7-FULL"),
            aircraft("A7-NONE"),
        ]

        staff = by_registration(
            get_live(live, schedules=flights, db=FakeAsyncDB(StaffRole=[SimpleNamespace()]))[0]
        )
        pilot = by_registration(get_live(live, schedules=flights)[0])

        self.assertEqual(
            {r: item["schedules_needed"] for r, item in staff.items()},
            # The flight in the air is no longer ahead.
            {"A7-OUT": 5, "A7-FULL": 0, "A7-NONE": 6},
        )
        self.assertEqual({item["schedules_needed"] for item in pilot.values()}, {None})

    def test_builds_the_picture_link_from_the_ifc_username(self):
        base = "https://community.infiniteflight.com/user_avatar/community.infiniteflight.com"

        for ifc in ("Lee_99", "https://community.infiniteflight.com/u/Lee_99/summary"):
            self.assertEqual(ifc_avatar_url(ifc), f"{base}/lee_99/90/1.png")
        for ifc in (None, "", "two words", "https://example.com/lee", "../x"):
            self.assertIsNone(ifc_avatar_url(ifc))

    def test_only_staff_can_ask_for_fresh_data(self):
        gate = SimpleNamespace(
            refresh_fleet=AsyncMock(return_value=RefreshData(refreshed=True, retry_after_seconds=30))
        )

        def post(db):
            app = FastAPI()
            app.include_router(fleet_ops_router)
            app.dependency_overrides[get_current_pilot] = lambda: SimpleNamespace(id=1, callsign="QRV500")
            app.dependency_overrides[get_db] = lambda: db
            app.dependency_overrides[get_oryxgate_client] = lambda: gate
            return TestClient(app).post("/v1/fleet/refresh")

        self.assertEqual(post(FakeAsyncDB()).status_code, 403)
        gate.refresh_fleet.assert_not_awaited()

        response = post(FakeAsyncDB(StaffRole=[SimpleNamespace()]))

        self.assertEqual(response.json(), {"refreshed": True, "retry_after_seconds": 30})
        gate.refresh_fleet.side_effect = OryxGateError("down")
        self.assertEqual(post(FakeAsyncDB(StaffRole=[SimpleNamespace()])).status_code, 502)

    def test_gateway_error_is_a_bad_gateway(self):
        response, gate = get_live([])
        self.assertEqual(response.json(), {"count": 0, "aircraft": []})
        gate.get_live_fleet.side_effect = OryxGateError("down")
        app = FastAPI()
        app.include_router(fleet_ops_router)
        app.dependency_overrides[get_current_pilot] = lambda: SimpleNamespace(id=1, ifuserid=None)
        app.dependency_overrides[get_db] = lambda: FakeAsyncDB()
        app.dependency_overrides[get_oryxgate_client] = lambda: gate

        self.assertEqual(TestClient(app).get("/v1/fleet/live").status_code, 502)


if __name__ == "__main__":
    unittest.main()
