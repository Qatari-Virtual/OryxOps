import asyncio
import random
import unittest
from types import SimpleNamespace

from fastapi import HTTPException

from app.core.dependencies import get_current_cargo_admin, is_cargo_full_admin

from app.services.cargo_generator import (
    choose_destination,
    haversine_nm,
    is_tier_pair_allowed,
    resolve_template_values,
)
from app.services.cargo_packing import (
    PackingValidationError,
    build_occupied_slots,
    effective_deck_rule,
    generate_deck_slots,
    kg_to_lbs,
    pick_auto_pack_slot,
    validate_slot_placement,
    validate_slots_required,
)
from app.services.cargo_service import resolve_cargo_asset_path


class TestCargoPacking(unittest.TestCase):
    def setUp(self):
        self.main_slots, self.lower_slots = generate_deck_slots(27, 10)

    def test_generate_deck_slots_standard_format(self):
        self.assertEqual(len(self.main_slots), 27)
        self.assertEqual(len(self.lower_slots), 10)
        self.assertEqual(self.main_slots[0], "MD-01")
        self.assertEqual(self.main_slots[-1], "MD-27")
        self.assertEqual(self.lower_slots[0], "LD-01")
        self.assertEqual(self.lower_slots[-1], "LD-10")

    def test_effective_deck_rule_dg_forces_main_only(self):
        self.assertEqual(effective_deck_rule("ANY", None, True), "MAIN_ONLY")
        self.assertEqual(effective_deck_rule("ANY", "ANY", True), "MAIN_ONLY")
        self.assertEqual(effective_deck_rule("ANY", "MAIN_ONLY", False), "MAIN_ONLY")
        self.assertEqual(effective_deck_rule("MAIN_ONLY", "ANY", False), "ANY")
        self.assertEqual(effective_deck_rule("ANY", None, False), "ANY")

    def test_main_only_blocked_on_lower_deck(self):
        with self.assertRaises(PackingValidationError):
            validate_slot_placement(
                slot_code="LD-01",
                deck_rule="MAIN_ONLY",
                slots_required=1,
                pallet_weight_kg=2000,
                current_weight_kg=0,
                max_payload_kg=102000,
                main_deck_slots=self.main_slots,
                lower_deck_slots=self.lower_slots,
                occupied_slots=set(),
            )

    def test_payload_limit_enforced(self):
        with self.assertRaises(PackingValidationError):
            validate_slot_placement(
                slot_code="MD-01",
                deck_rule="ANY",
                slots_required=1,
                pallet_weight_kg=3000,
                current_weight_kg=100000,
                max_payload_kg=102000,
                main_deck_slots=self.main_slots,
                lower_deck_slots=self.lower_slots,
                occupied_slots=set(),
            )

    def test_oversized_adjacent_slot_collision_check(self):
        with self.assertRaises(PackingValidationError):
            validate_slot_placement(
                slot_code="MD-01",
                deck_rule="MAIN_ONLY",
                slots_required=2,
                pallet_weight_kg=4000,
                current_weight_kg=0,
                max_payload_kg=102000,
                main_deck_slots=self.main_slots,
                lower_deck_slots=self.lower_slots,
                occupied_slots={"MD-02"},
            )

        footprint = validate_slot_placement(
            slot_code="MD-03",
            deck_rule="MAIN_ONLY",
            slots_required=2,
            pallet_weight_kg=4000,
            current_weight_kg=0,
            max_payload_kg=102000,
            main_deck_slots=self.main_slots,
            lower_deck_slots=self.lower_slots,
            occupied_slots={"MD-02"},
        )
        self.assertEqual(footprint, ["MD-03", "MD-04"])

    def test_auto_pack_prefers_lower_deck_for_any(self):
        self.assertEqual(
            pick_auto_pack_slot(
                deck_rule="ANY",
                slots_required=1,
                main_deck_slots=self.main_slots,
                lower_deck_slots=self.lower_slots,
                occupied_slots=set(),
            ),
            "LD-01",
        )
        self.assertEqual(
            pick_auto_pack_slot(
                deck_rule="MAIN_ONLY",
                slots_required=1,
                main_deck_slots=self.main_slots,
                lower_deck_slots=self.lower_slots,
                occupied_slots=set(),
            ),
            "MD-01",
        )

    def test_kg_to_lbs(self):
        self.assertEqual(kg_to_lbs(1000), 2205)

    def test_even_slots_required_rule(self):
        for valid in (1, 2, 4, 6, 8, 10):
            self.assertEqual(validate_slots_required(valid), valid)
        for invalid in (0, -2, 3, 5, 7, 9):
            with self.assertRaises(ValueError):
                validate_slots_required(invalid)

    def test_build_occupied_slots_expands_oversized_footprint(self):
        onboard = [
            SimpleNamespace(current_slot_code="MD-01", slots_required=2),
            SimpleNamespace(current_slot_code="LD-03", slots_required=2),
        ]
        occupied = build_occupied_slots(onboard, self.main_slots, self.lower_slots)
        self.assertEqual(occupied, {"MD-01", "MD-02", "LD-03", "LD-04"})

    def test_pydantic_rejects_odd_slots_required(self):
        from pydantic import ValidationError
        from app.schemas.cargo import CargoPalletTemplateCreate, CargoProductTierUpdate

        with self.assertRaises(ValidationError):
            CargoProductTierUpdate(slots_required=3)
        with self.assertRaises(ValidationError):
            CargoPalletTemplateCreate(
                product_id=1, display_name="Oversized Test", image_id="qr_drive_01", slots_required=5
            )
        tpl = CargoPalletTemplateCreate(
            product_id=1, display_name="Oversized Test", image_id="qr_drive_01", slots_required=4
        )
        self.assertEqual(tpl.slots_required, 4)


class TestCargoGeneratorHelpers(unittest.TestCase):
    def test_tier_gravity_blocks_spoke_to_spoke(self):
        self.assertFalse(is_tier_pair_allowed("SPOKE", "SPOKE"))
        self.assertTrue(is_tier_pair_allowed("HUB", "SPOKE"))
        self.assertTrue(is_tier_pair_allowed("MAJOR", "SPOKE"))
        self.assertTrue(is_tier_pair_allowed("MAJOR", "MAJOR"))

    def test_haversine_distance_othh_egll(self):
        dist = haversine_nm(25.2731, 51.6081, 51.4700, -0.4543)
        self.assertTrue(2700 < dist < 2900)

    def test_choose_destination_respects_hub_weight(self):
        othh = SimpleNamespace(icao="OTHH", tier="HUB")
        egll = SimpleNamespace(icao="EGLL", tier="MAJOR")
        eddf = SimpleNamespace(icao="EDDF", tier="MAJOR")
        coords = {
            "OTHH": (25.2731, 51.6081),
            "EGLL": (51.4700, -0.4543),
            "EDDF": (50.0379, 8.5622),
        }
        chosen = choose_destination(
            egll,
            [othh, egll, eddf],
            coords,
            min_nm=500,
            max_nm=4800,
            hub_weight=1.0,
            rng=random.Random(42),
        )
        self.assertIsNotNone(chosen)
        self.assertEqual(chosen.icao, "OTHH")

    def test_resolve_template_overrides_fallback_to_tier(self):
        tier = SimpleNamespace(
            min_weight_kg=1000,
            max_weight_kg=2000,
            slots_required=1,
            export_icaos=["OTHH"],
            asset_key="qr_live",
        )
        tpl = SimpleNamespace(
            min_weight_kg=3500,
            max_weight_kg=4500,
            slots_required=None,
            export_icaos=None,
            image_id="qr_aerospace_01",
        )
        res = resolve_template_values(tier, tpl)
        self.assertEqual(res["min_weight_kg"], 3500)
        self.assertEqual(res["max_weight_kg"], 4500)
        self.assertEqual(res["slots_required"], 1)
        self.assertEqual(res["export_icaos"], ["OTHH"])
        self.assertEqual(res["image_id"], "qr_aerospace_01")

    def test_cargo_asset_resolution(self):
        p = resolve_cargo_asset_path("qr_live_01")
        self.assertIsNotNone(p)
        self.assertEqual(p.name, "qr_live_01.webp")
        p_direct = resolve_cargo_asset_path("qr_live_01.webp")
        self.assertIsNotNone(p_direct)
        self.assertEqual(p_direct.name, "qr_live_01.webp")
        self.assertIsNone(resolve_cargo_asset_path("qr_nonexistent_99"))
        self.assertIsNone(resolve_cargo_asset_path("../../etc/passwd"))


class TestCargoAdminAccess(unittest.TestCase):
    def _empty_db(self):
        from unittest.mock import AsyncMock, patch

        result = SimpleNamespace(scalar_one_or_none=lambda: None)
        db = AsyncMock()
        db.execute = AsyncMock(return_value=result)
        return db

    def test_full_admin_callsigns_allowed(self):
        for cs in ("QRV001", "QRV002", "QRV003", "QRV004", "QRV005", " qrv005 "):
            pilot = SimpleNamespace(id=1, callsign=cs)
            self.assertTrue(is_cargo_full_admin(pilot))
            result = asyncio.run(get_current_cargo_admin(pilot=pilot, db=self._empty_db()))
            self.assertIs(result, pilot)

    def test_other_staff_denied_full_cargo_admin(self):
        for cs in ("QRV006", "QRV008", "QRV100", "", None):
            pilot = SimpleNamespace(id=99, callsign=cs)
            self.assertFalse(is_cargo_full_admin(pilot))
            with self.assertRaises(HTTPException) as ctx:
                asyncio.run(get_current_cargo_admin(pilot=pilot, db=self._empty_db()))
            self.assertEqual(ctx.exception.status_code, 403)

    def test_executive_and_manager_roles_allowed_full_cargo_admin(self):
        from unittest.mock import AsyncMock, patch

        pilot = SimpleNamespace(id=29, callsign="QRV029")
        result = SimpleNamespace(scalar_one_or_none=lambda: 29)
        db = AsyncMock()
        db.execute = AsyncMock(return_value=result)
        self.assertIs(asyncio.run(get_current_cargo_admin(pilot=pilot, db=db)), pilot)


class TestCargoRouteAndLifecycleGuards(unittest.TestCase):
    def test_validate_route_selection_blocks_same_origin_inactive_and_out_of_range(self):
        from app.services.cargo_service import _validate_route_selection

        airports = {
            "OTHH": SimpleNamespace(icao="OTHH", tier="HUB"),
            "EGLL": SimpleNamespace(icao="EGLL", tier="MAJOR"),
            "KLAX": SimpleNamespace(icao="KLAX", tier="MAJOR"),
        }
        coords = {
            "OTHH": (25.2731, 51.6081),
            "EGLL": (51.4700, -0.4543),
            "KLAX": (33.9416, -118.4085),
        }

        with self.assertRaises(HTTPException) as same_ctx:
            _validate_route_selection(
                origin_icao="OTHH",
                destination_icao="OTHH",
                max_range_nm=4970,
                active_airports=airports,
                coords=coords,
            )
        self.assertEqual(same_ctx.exception.status_code, 400)

        with self.assertRaises(HTTPException) as inactive_ctx:
            _validate_route_selection(
                origin_icao="OTHH",
                destination_icao="ZZZZ",
                max_range_nm=4970,
                active_airports=airports,
                coords=coords,
            )
        self.assertEqual(inactive_ctx.exception.status_code, 400)

        with self.assertRaises(HTTPException) as range_ctx:
            _validate_route_selection(
                origin_icao="OTHH",
                destination_icao="KLAX",
                max_range_nm=4970,
                active_airports=airports,
                coords=coords,
            )
        self.assertEqual(range_ctx.exception.status_code, 400)

        dist = _validate_route_selection(
            origin_icao="OTHH",
            destination_icao="EGLL",
            max_range_nm=4970,
            active_airports=airports,
            coords=coords,
        )
        self.assertIsNotNone(dist)
        self.assertTrue(2700 < dist < 2900)

    def test_require_loading_state_blocks_in_flight_maintenance_and_retired(self):
        from unittest.mock import AsyncMock, patch, patch
        from app.services.cargo_service import _require_loading_state

        db = AsyncMock()
        for mode, st in (("RETIRED", "READY"), ("VIRTUAL", "IN_FLIGHT"), ("VIRTUAL", "MAINTENANCE"), ("VIRTUAL", "READY")):
            fleet = SimpleNamespace(id=1, mode=mode, status=st)
            with self.assertRaises(HTTPException) as ctx:
                asyncio.run(_require_loading_state(db, fleet))
            self.assertEqual(ctx.exception.status_code, 409)

        claimed = SimpleNamespace(id=1, mode="VIRTUAL", status="CLAIMED")
        with patch("app.services.cargo_service._get_active_manifest_for_fleet", new=AsyncMock(return_value=SimpleNamespace(status="IN_FLIGHT"))):
            with self.assertRaises(HTTPException) as ctx:
                asyncio.run(_require_loading_state(db, claimed))
            self.assertEqual(ctx.exception.status_code, 409)

        with patch("app.services.cargo_service._get_active_manifest_for_fleet", new=AsyncMock(return_value=SimpleNamespace(status="LOADING"))):
            res = asyncio.run(_require_loading_state(db, claimed))
            self.assertEqual(res.status, "LOADING")

    def test_complete_request_bounds_landing_fpm(self):
        from pydantic import ValidationError
        from app.schemas.cargo import CargoCompleteRequest

        with self.assertRaises(ValidationError):
            CargoCompleteRequest(arrival_icao="EGLL", landing_fpm=70000)
        with self.assertRaises(ValidationError):
            CargoCompleteRequest(arrival_icao="EGLL", landing_fpm=-70000)
        ok = CargoCompleteRequest(arrival_icao="EGLL", landing_fpm=-180)
        self.assertEqual(ok.landing_fpm, -180)

    def test_get_manifest_route_options_groups_correctly(self):
        from unittest.mock import AsyncMock, patch, patch
        from app.services.cargo_service import get_manifest_route_options

        manifest = SimpleNamespace(id=10, fleet_id=1, origin_icao="OTHH")
        fleet = SimpleNamespace(id=1, profile=SimpleNamespace(max_range_nm=4970))
        airports = [
            SimpleNamespace(icao="OTHH", tier="HUB"),
            SimpleNamespace(icao="EGLL", tier="MAJOR"),
            SimpleNamespace(icao="EDDF", tier="MAJOR"),
            SimpleNamespace(icao="KLAX", tier="MAJOR"),
        ]
        pallets = [
            SimpleNamespace(destination_icao="EGLL", weight_kg=2000, is_q_prime=True, expires_at=None),
            SimpleNamespace(destination_icao="EGLL", weight_kg=1500, is_q_prime=False, expires_at=None),
            SimpleNamespace(destination_icao="KLAX", weight_kg=3000, is_q_prime=False, expires_at=None),
        ]

        class _Res:
            def __init__(self, items):
                self._items = items
            def scalar_one_or_none(self):
                return self._items[0] if self._items else None
            def scalar_one(self):
                return self._items[0]
            def scalars(self):
                return self
            def all(self):
                return list(self._items)

        db = AsyncMock()
        db.execute = AsyncMock(side_effect=[_Res([manifest]), _Res([fleet]), _Res(airports), _Res(pallets)])
        coords = {
            "OTHH": (25.2731, 51.6081),
            "EGLL": (51.4700, -0.4543),
            "EDDF": (50.0379, 8.5622),
            "KLAX": (33.9416, -118.4085),
        }
        with patch("app.services.cargo_service.load_airport_coords", return_value=coords):
            out = asyncio.run(get_manifest_route_options(db, 10))

        self.assertEqual([r["icao"] for r in out["recommended"]], ["EGLL"])
        self.assertEqual(out["recommended"][0]["pallet_count"], 2)
        self.assertEqual(out["recommended"][0]["total_weight_kg"], 3500)
        self.assertTrue(out["recommended"][0]["has_q_prime"])
        self.assertEqual([h["icao"] for h in out["hub_stops"]], ["EDDF"])
        self.assertEqual([o["icao"] for o in out["out_of_range"]], ["KLAX"])

    def test_enrich_pallets_with_pilots_batches_reserved_and_delivered(self):
        from unittest.mock import AsyncMock, patch
        from app.services.cargo_service import enrich_pallets_with_pilots

        class _Res:
            def __init__(self, items):
                self._items = items
            def all(self):
                return list(self._items)
            def scalars(self):
                return self

        p1 = {"pallet_id": "HELD-1", "status": "RESERVED", "reserved_by_pilot_id": 5, "delivered_by_pilot_id": None}
        p2 = {"pallet_id": "DEL-1", "status": "DELIVERED", "reserved_by_pilot_id": None, "delivered_by_pilot_id": None}
        p3 = {"pallet_id": "OPEN-1", "status": "OPEN", "reserved_by_pilot_id": None, "delivered_by_pilot_id": None}

        cargo_db = AsyncMock()
        # Latest event wins when sorted desc
        cargo_db.execute = AsyncMock(return_value=_Res([("DEL-1", 9), ("DEL-1", 3)]))

        main_db = AsyncMock()
        pilots = [
            SimpleNamespace(id=5, callsign="QRV005", name="Manager Five", ifc="https://community.infiniteflight.com/u/TestUserFive/summary"),
            SimpleNamespace(id=9, callsign="QRV009", name="Captain Nine", ifc=None),
        ]
        main_db.execute = AsyncMock(return_value=_Res(pilots))

        out = asyncio.run(enrich_pallets_with_pilots(cargo_db, main_db, [p1, p2, p3]))
        self.assertEqual(cargo_db.execute.await_count, 1)
        self.assertEqual(main_db.execute.await_count, 1)
        self.assertEqual(out[0]["reserved_by_callsign"], "QRV005")
        self.assertIn("testuserfive", out[0]["reserved_by_avatar"])
        self.assertEqual(out[1]["delivered_by_pilot_id"], 9)
        self.assertEqual(out[1]["delivered_by_callsign"], "QRV009")
        self.assertIn("dicebear.com", out[1]["delivered_by_avatar"])
        self.assertIsNone(out[2].get("reserved_by_callsign"))


class TestUnifiedCargoDispatch(unittest.TestCase):
    def test_dispatch_helpers_generate_callsign_briefing_and_links(self):
        from app.services.cargo_dispatch_links import (
            build_cargo_briefing,
            build_flightaware_url,
            build_simbrief_url,
            default_cargo_callsign,
        )

        self.assertEqual(default_cargo_callsign(12), "QTR8012")
        briefing = build_cargo_briefing(
            manifest_id=12,
            callsign="QTR8012",
            registration="A7-BFA",
            origin_icao="OTHH",
            destination_icao="EBLG",
            mode="LIVE",
            pilot_name="Ayush Anand",
            copilot_name="Hamza",
            pallet_count=14,
            total_weight_kg=29400,
            has_notoc=True,
            deliver_count=8,
            carry_over_count=6,
        )
        self.assertIn("MANIFEST #12", briefing)
        self.assertIn("OTHH -> EBLG", briefing)
        self.assertIn("NOTOC: YES", briefing)
        self.assertIn("Ayush Anand", briefing)
        self.assertIn("Hamza", briefing)

        sb_url = build_simbrief_url("OTHH", "EBLG", "B77F", "QTR8012", 29400)
        self.assertIn("dispatch.simbrief.com/options/custom", sb_url)
        self.assertIn("orig=OTHH", sb_url)
        self.assertIn("dest=EBLG", sb_url)
        self.assertIn("type=B77F", sb_url)
        self.assertIn("fltnum=8012", sb_url)

        fa_url = build_flightaware_url("OTHH", "EBLG")
        self.assertEqual(
            fa_url,
            "https://www.flightaware.com/live/findflight?origin=OTHH&destination=EBLG",
        )

    def test_if_schedule_request_timeless_cargo_body(self):
        from app.services.if_live_client import (
            IFScheduleRequest,
            PersistentFlightType,
            _schedule_request_body,
        )

        req = IFScheduleRequest(
            callsign="QTR8012",
            flight_type=PersistentFlightType.CARGO,
            origin_icao="othh",
            destination_icao="eblg",
            is_timeless=True,
            briefing="Cargo Manifest #12",
        )
        body = _schedule_request_body(req)
        self.assertEqual(body["flightType"], 3)
        self.assertEqual(body["originIcao"], "OTHH")
        self.assertEqual(body["destinationIcao"], "EBLG")
        self.assertTrue(body["isTimeless"])
        self.assertEqual(body["briefing"], "Cargo Manifest #12")
        self.assertNotIn("scheduledDepartureUtc", body)

    def test_find_after_id_below_assigned_block(self):
        from app.services.cargo_service import _find_after_id_below_assigned_block

        # Two crewed schedules at top -> new schedule sits right after s2
        schedules = [
            {"id": "s1", "sequence": 1, "crew": [{"userId": "u1"}]},
            {"id": "s2", "sequence": 2, "crew": [{"userId": "u2"}]},
            {"id": "s3", "sequence": 3, "crew": []},
        ]
        self.assertEqual(_find_after_id_below_assigned_block(schedules, "new-id"), "s2")
        # No crewed schedules -> move right to top (None)
        uncrewed = [{"id": "s3", "sequence": 1, "crew": []}]
        self.assertIsNone(_find_after_id_below_assigned_block(uncrewed, "new-id"))

    def test_depart_manifest_live_creates_cargo_schedule_and_rolls_back_on_db_error(self):
        from unittest.mock import AsyncMock, patch, patch
        from app.services.cargo_service import depart_manifest

        class _ScalarRes:
            def __init__(self, one=None, rows=None):
                self._one = one
                self._rows = rows or []
            def scalar_one_or_none(self):
                return self._one
            def scalar_one(self):
                return self._one
            def scalars(self):
                return self
            def all(self):
                return list(self._rows)

        manifest = SimpleNamespace(
            id=12,
            schedule_id="v-sch-temp",
            fleet_id=1,
            mode="LIVE",
            departure_pilot_id=42,
            arrival_pilot_id=42,
            origin_icao="OTHH",
            destination_icao="OTHH",
            status="LOADING",
            total_pallets=0,
            total_weight_kg=0,
            has_notoc=False,
            departed_at=None,
            created_at="2026-12-27T10:00:00",
            updated_at="2026-12-27T10:00:00",
        )
        fleet = SimpleNamespace(
            id=1,
            registration="A7-BFA",
            mode="LIVE",
            live_aircraft_id="ac-uuid-1",
            status="CLAIMED",
            claimed_by_pilot_id=42,
            claimed_by_copilot_id=None,
            profile=SimpleNamespace(max_range_nm=4970, type_icao="B77F"),
        )
        pallet = SimpleNamespace(
            pallet_id="Qrpharma1000001",
            destination_icao="EBLG",
            weight_kg=2400,
            slots_required=1,
            current_slot_code="MD-01",
            current_manifest_id=12,
            is_dangerous_goods=False,
            product=SimpleNamespace(notoc_code=None, max_landing_fpm=None),
        )
        eblg_ap = SimpleNamespace(icao="EBLG", is_active=True)

        fake_client = AsyncMock()
        fake_client.create_schedule = AsyncMock(return_value=SimpleNamespace(id="if-sched-uuid-99"))
        fake_client.list_aircraft_schedules = AsyncMock(return_value=[])
        fake_client.reorder_schedules = AsyncMock(return_value=True)
        fake_client.assign_crew = AsyncMock(return_value={})
        fake_client.delete_schedule = AsyncMock(return_value=True)
        fake_client.__aenter__ = AsyncMock(return_value=fake_client)
        fake_client.__aexit__ = AsyncMock(return_value=None)

        cargo_db = AsyncMock()
        cargo_db.add = lambda obj: None
        cargo_db.refresh = AsyncMock()
        cargo_db.rollback = AsyncMock()
        cargo_db.execute = AsyncMock(
            side_effect=[
                _ScalarRes(manifest),
                _ScalarRes(fleet),
                _ScalarRes(rows=[pallet]),
                _ScalarRes(rows=[eblg_ap]),
                _ScalarRes(rows=[("Qrpharma1000001",)]),
            ]
        )

        main_db = AsyncMock()
        main_db.execute = AsyncMock(
            return_value=_ScalarRes(
                rows=[
                    SimpleNamespace(id=42, callsign="QRV002", name="Ayush", ifuserid="if-capt-uuid"),
                    SimpleNamespace(id=99, callsign="QRV003", name="Hamza", ifuserid="if-fo-uuid"),
                ]
            )
        )

        coords = {"OTHH": (25.2731, 51.6081), "EBLG": (50.6374, 5.4432)}
        with (
            patch("app.services.cargo_service.load_airport_coords", return_value=coords),
            patch("app.services.cargo_service._get_live_if_client", return_value=fake_client),
        ):
            res = asyncio.run(
                depart_manifest(
                    cargo_db,
                    12,
                    42,
                    "EBLG",
                    callsign="QTR8012",
                    arrival_pilot_id=99,
                    main_db=main_db,
                )
            )

        self.assertEqual(res["schedule_id"], "if-sched-uuid-99")
        self.assertEqual(res["status"], "IN_FLIGHT")
        self.assertIn("simbrief.com", res["simbrief_url"])
        self.assertIn("flightaware.com", res["flightaware_url"])
        self.assertIn("MANIFEST #12", res["briefing"])
        self.assertEqual(fake_client.assign_crew.await_count, 2)
        fake_client.delete_schedule.assert_not_awaited()

        # Verify rollback deletes orphan IF schedule if DB commit fails
        manifest.status = "LOADING"
        manifest.schedule_id = "v-sch-temp"
        cargo_db.commit = AsyncMock(side_effect=RuntimeError("DB down"))
        cargo_db.execute = AsyncMock(
            side_effect=[
                _ScalarRes(manifest),
                _ScalarRes(fleet),
                _ScalarRes(rows=[pallet]),
                _ScalarRes(rows=[eblg_ap]),
                _ScalarRes(rows=[("Qrpharma1000001",)]),
            ]
        )
        main_db.execute = AsyncMock(
            return_value=_ScalarRes(
                rows=[SimpleNamespace(id=42, callsign="QRV002", name="Ayush", ifuserid="if-capt-uuid")]
            )
        )
        with (
            patch("app.services.cargo_service.load_airport_coords", return_value=coords),
            patch("app.services.cargo_service._get_live_if_client", return_value=fake_client),
        ):
            with self.assertRaises(RuntimeError):
                asyncio.run(depart_manifest(cargo_db, 12, 42, "EBLG", main_db=main_db))
        fake_client.delete_schedule.assert_awaited_once_with("if-sched-uuid-99")


class TestCargoPirepAndMultiLeg(unittest.TestCase):
    def test_split_duration_and_format_hhmm(self):
        from app.services.cargo_pirep_service import format_hhmm, split_duration_minutes

        self.assertEqual(format_hhmm(125), "02:05")
        self.assertEqual(split_duration_minutes(120, dual_pilot=False), (120, 0))
        self.assertEqual(split_duration_minutes(125, dual_pilot=True), (63, 62))

    def test_submit_cargo_pirep_live_dual_pilot_splits_and_links(self):
        from unittest.mock import AsyncMock, patch
        from app.services.cargo_pirep_service import submit_cargo_pirep

        class _Res:
            def __init__(self, one=None, rows=None):
                self._one = one
                self._rows = rows or []
            def scalar_one_or_none(self):
                return self._one
            def scalar_one(self):
                return self._one
            def scalars(self):
                return self
            def all(self):
                return list(self._rows)

        manifest = SimpleNamespace(
            id=21,
            schedule_id="if-uuid-21",
            fleet_id=1,
            mode="LIVE",
            departure_pilot_id=42,
            arrival_pilot_id=99,
            origin_icao="OTHH",
            destination_icao="EBLG",
            status="IN_FLIGHT",
            departure_pirep_id=None,
            arrival_pirep_id=None,
        )
        fleet = SimpleNamespace(
            id=1,
            registration="A7-BFA",
            profile=SimpleNamespace(type_icao="B77F"),
        )
        cargo_db = AsyncMock()
        cargo_db.commit = AsyncMock()
        cargo_db.refresh = AsyncMock()
        cargo_db.execute = AsyncMock(side_effect=[_Res(manifest), _Res(fleet)])

        oryxgate = AsyncMock()
        oryxgate.get_aircraft_catalog = AsyncMock(return_value={"B77F": 7})
        oryxgate.submit_pirep = AsyncMock(
            side_effect=[
                SimpleNamespace(pirep_id=9001, message="OK"),
                SimpleNamespace(pirep_id=9002, message="OK"),
            ]
        )

        res = asyncio.run(
            submit_cargo_pirep(
                cargo_db,
                oryxgate,
                manifest_id=21,
                caller_pilot_id=42,
                total_minutes=300,
                flight_date="2026-12-28",
                fuel_used=45000,
            )
        )
        self.assertEqual(res["departure_pirep_id"], 9001)
        self.assertEqual(res["arrival_pirep_id"], 9002)
        self.assertEqual(manifest.status, "AWAITING_PIREP")
        self.assertEqual(oryxgate.submit_pirep.await_count, 2)
        first_call = oryxgate.submit_pirep.await_args_list[0].kwargs
        second_call = oryxgate.submit_pirep.await_args_list[1].kwargs
        self.assertEqual(first_call["flight_time"], "02:30")
        self.assertEqual(second_call["flight_time"], "02:30")
        self.assertEqual(first_call["aircraft_id"], 11)

    def test_sync_manifest_pirep_statuses_clears_rejected_links(self):
        from unittest.mock import AsyncMock, patch
        from app.services.cargo_pirep_service import sync_manifest_pirep_statuses

        class _RowsRes:
            def __init__(self, rows):
                self._rows = rows
            def all(self):
                return list(self._rows)

        manifest = SimpleNamespace(
            id=21,
            departure_pirep_id=9001,
            arrival_pirep_id=9002,
            status="AWAITING_PIREP",
        )
        cargo_db = AsyncMock()
        cargo_db.commit = AsyncMock()
        main_db = AsyncMock()
        main_db.execute = AsyncMock(return_value=_RowsRes([(9001, 2), (9002, 1)]))

        statuses = asyncio.run(sync_manifest_pirep_statuses(cargo_db, main_db, [manifest]))
        # Rejected (2) clears link so pilot can re-file; Approved (1) stays linked
        self.assertIsNone(manifest.departure_pirep_id)
        self.assertEqual(manifest.arrival_pirep_id, 9002)
        self.assertEqual(statuses[21]["departure_pirep_status"], "REJECTED")
        self.assertEqual(statuses[21]["arrival_pirep_status"], "APPROVED")

    def test_plan_future_legs_enforces_max_3_and_allows_global_roaming(self):
        from unittest.mock import AsyncMock, patch, patch
        from app.services.cargo_service import plan_future_legs

        class _Res:
            def __init__(self, one=None, rows=None):
                self._one = one
                self._rows = rows or []
            def scalar_one_or_none(self):
                return self._one
            def scalar_one(self):
                return self._one
            def scalars(self):
                return self
            def all(self):
                return list(self._rows)

        leg1 = SimpleNamespace(
            id=1,
            chain_id=None,
            leg_number=1,
            schedule_id="v-sch-1",
            fleet_id=2,
            mode="VIRTUAL",
            departure_pilot_id=42,
            arrival_pilot_id=42,
            origin_icao="OTHH",
            destination_icao="EBLG",
            status="LOADING",
            open_for_handoff=False,
            total_pallets=0,
            total_weight_kg=0,
            has_notoc=False,
            landing_fpm=None,
            departure_pirep_id=None,
            arrival_pirep_id=None,
            departed_at=None,
            arrived_at=None,
            created_at="2026-12-28T06:00:00",
            updated_at="2026-12-28T06:00:00",
        )
        fleet = SimpleNamespace(
            id=2,
            registration="A7-VFA",
            mode="VIRTUAL",
            live_aircraft_id=None,
            profile=SimpleNamespace(max_range_nm=4970, type_icao="B77F"),
        )
        airports = [
            SimpleNamespace(icao="OTHH", is_active=True),
            SimpleNamespace(icao="EBLG", is_active=True),
            SimpleNamespace(icao="EGLL", is_active=True),
            SimpleNamespace(icao="VABB", is_active=True),
            SimpleNamespace(icao="WSSS", is_active=True),
        ]
        coords = {
            "OTHH": (25.27, 51.61),
            "EBLG": (50.64, 5.44),
            "EGLL": (51.47, -0.45),
            "VABB": (19.09, 72.87),
            "WSSS": (1.36, 103.99),
        }

        # Reject 3 extra legs on top of Leg 1 (= 4 legs > max 3)
        cargo_db = AsyncMock()
        cargo_db.execute = AsyncMock(side_effect=[_Res(leg1), _Res(fleet)])
        with patch("app.services.cargo_service.load_airport_coords", return_value=coords):
            with self.assertRaises(HTTPException) as ctx:
                asyncio.run(
                    plan_future_legs(
                        cargo_db,
                        1,
                        42,
                        [
                            {"destination_icao": "EGLL"},
                            {"destination_icao": "VABB"},
                            {"destination_icao": "WSSS"},
                        ],
                    )
                )
        self.assertEqual(ctx.exception.status_code, 400)

        # Allow global roaming 3-leg chain (OTHH -> EBLG -> EGLL -> VABB — no OTHH return!)
        added = []
        cargo_db2 = AsyncMock()
        cargo_db2.add = lambda obj: added.append(obj)
        cargo_db2.flush = AsyncMock()
        cargo_db2.commit = AsyncMock()
        cargo_db2.refresh = AsyncMock()
        cargo_db2.execute = AsyncMock(
            side_effect=[
                _Res(leg1),
                _Res(fleet),
                _Res(rows=airports),
                _Res(leg1),
                _Res(rows=[leg1]),
            ]
        )
        with patch("app.services.cargo_service.load_airport_coords", return_value=coords):
            chain = asyncio.run(
                plan_future_legs(
                    cargo_db2,
                    1,
                    42,
                    [
                        {"destination_icao": "EGLL", "open_for_handoff": False},
                        {"destination_icao": "VABB", "open_for_handoff": True},
                    ],
                )
            )
        self.assertEqual(len(added), 2)
        self.assertEqual(added[0].origin_icao, "EBLG")
        self.assertEqual(added[0].destination_icao, "EGLL")
        self.assertEqual(added[0].leg_number, 2)
        self.assertEqual(added[0].status, "PLANNED")
        self.assertEqual(added[1].origin_icao, "EGLL")
        self.assertEqual(added[1].destination_icao, "VABB")
        self.assertEqual(added[1].leg_number, 3)
        self.assertTrue(added[1].open_for_handoff)
        self.assertIsNotNone(leg1.chain_id)

    def test_extract_hardest_landing_and_user_flights_cache(self):
        from unittest.mock import AsyncMock, patch
        from app.services.if_live_client import (
            IFLiveClient,
            _USER_FLIGHTS_CACHE,
            _USER_FLIGHTS_RETRY_AFTER,
            extract_hardest_landing,
        )

        # Go-around / no touchdown => None
        self.assertIsNone(extract_hardest_landing({"landingStats": []}))
        self.assertIsNone(extract_hardest_landing({}))

        # Multiple landings (bounce / touch-and-go) => picks HARDEST (max |verticalSpeed|)
        flight = {
            "landingStats": [
                {"verticalSpeed": -0.9, "maxGForce": 1.08, "timestamp": "2026-12-28T10:00:00Z"},
                {"verticalSpeed": -2.5, "maxGForce": 1.42, "timestamp": "2026-12-28T10:04:00Z"},
                {"verticalSpeed": -1.2, "maxGForce": 1.15, "timestamp": "2026-12-28T10:09:00Z"},
            ]
        }
        hardest = extract_hardest_landing(flight)
        self.assertIsNotNone(hardest)
        self.assertEqual(hardest["landing_fpm"], -round(2.5 * 196.850394))
        self.assertEqual(hardest["landing_count"], 3)
        self.assertEqual(hardest["max_g_force"], 1.42)

        # TTL cache prevents duplicate HTTP calls within 5 minutes
        _USER_FLIGHTS_CACHE.clear()
        _USER_FLIGHTS_RETRY_AFTER.clear()

        class _FakeResp:
            status_code = 200
            is_success = True
            headers = {}

            def json(self):
                return {"errorCode": 0, "result": {"data": [{"id": "f1", "landingStats": []}]}}

        async def _run():
            async with IFLiveClient(access_token="tok") as client:
                mock_get = AsyncMock(return_value=_FakeResp())
                with patch.object(client._http, "get", mock_get):
                    first = await client.get_user_flights("if-user-1", page=1)
                    second = await client.get_user_flights("if-user-1", page=1)
                self.assertEqual(len(first), 1)
                self.assertEqual(len(second), 1)
                self.assertEqual(mock_get.await_count, 1)

        asyncio.run(_run())

    def test_unload_to_warehouse_scopes_and_delivery_status(self):
        from unittest.mock import AsyncMock, patch
        from app.services.cargo_service import unload_to_warehouse

        class _Res:
            def __init__(self, one=None, rows=None):
                self._one = one
                self._rows = rows or []
            def scalar_one_or_none(self):
                return self._one
            def scalar_one(self):
                return self._one
            def scalars(self):
                return self
            def all(self):
                return list(self._rows)

        fleet = SimpleNamespace(
            id=5,
            registration="A7-AYU",
            type_icao="B77F",
            mode="VIRTUAL",
            current_icao="OPKC",
            status="CLAIMED",
            claimed_by_pilot_id=42,
            claimed_by_copilot_id=None,
        )
        due_pallet = SimpleNamespace(
            pallet_id="Qrcourier100001",
            destination_icao="OPKC",
            current_icao=None,
            current_fleet_id=5,
            current_slot_code="MD-01",
            current_manifest_id=10,
            status="IN_PLANE",
            reserved_by_pilot_id=42,
            reserved_expires_at=None,
            delivered_at=None,
        )
        thru_pallet = SimpleNamespace(
            pallet_id="Qrpharma100002",
            destination_icao="EDDF",
            current_icao=None,
            current_fleet_id=5,
            current_slot_code="MD-02",
            current_manifest_id=10,
            status="IN_PLANE",
            reserved_by_pilot_id=None,
            reserved_expires_at=None,
            delivered_at=None,
        )
        completed_manifest = SimpleNamespace(id=10, status="COMPLETED")
        due_item = SimpleNamespace(manifest_id=10, pallet_id="Qrcourier100001", unloaded_action="ONBOARD")
        thru_item = SimpleNamespace(manifest_id=10, pallet_id="Qrpharma100002", unloaded_action="ONBOARD")

        # 1) scope="due" only unloads matching destination OPKC and marks it DELIVERED
        events_due = []
        db_due = AsyncMock()
        db_due.add = lambda obj: events_due.append(obj)
        db_due.commit = AsyncMock()
        db_due.execute = AsyncMock(
            side_effect=[
                _Res(fleet),                           # SELECT fleet FOR UPDATE
                _Res(rows=[due_pallet]),               # SELECT due pallets on fleet
                _Res(completed_manifest),              # SELECT manifest status for due_pallet
                _Res(due_item),                        # SELECT manifest item to mark DELIVERED
            ]
        )
        with patch("app.services.cargo_service._require_loading_state", new=AsyncMock()), \
             patch("app.services.cargo_service.get_fleet_deck", new=AsyncMock(return_value={"ok": True})):
            asyncio.run(unload_to_warehouse(db_due, 5, 42, [], scope="due"))

        self.assertEqual(due_pallet.status, "DELIVERED")
        self.assertEqual(due_pallet.current_icao, "OPKC")
        self.assertIsNone(due_pallet.current_fleet_id)
        self.assertIsNotNone(due_pallet.delivered_at)
        self.assertIsNone(due_pallet.reserved_by_pilot_id)
        self.assertEqual(due_item.unloaded_action, "DELIVERED")
        self.assertEqual(events_due[0].event_type, "DELIVERED")
        self.assertEqual(events_due[0].actor_pilot_id, 42)
        # Through-cargo pallet stays untouched onboard
        self.assertEqual(thru_pallet.status, "IN_PLANE")
        self.assertEqual(thru_pallet.current_fleet_id, 5)

        # 2) scope="all" marks matching OPKC -> DELIVERED and non-matching EDDF -> OPEN (after COMPLETED flight)
        due_pallet2 = SimpleNamespace(
            pallet_id="Qrcourier100003",
            destination_icao="OPKC",
            current_icao=None,
            current_fleet_id=5,
            current_slot_code="MD-03",
            current_manifest_id=10,
            status="IN_PLANE",
            reserved_by_pilot_id=None,
            reserved_expires_at=None,
            delivered_at=None,
        )
        events_all = []
        db_all = AsyncMock()
        db_all.add = lambda obj: events_all.append(obj)
        db_all.commit = AsyncMock()
        db_all.execute = AsyncMock(
            side_effect=[
                _Res(fleet),                           # SELECT fleet FOR UPDATE
                _Res(rows=[due_pallet2, thru_pallet]), # SELECT all pallets on fleet
                _Res(completed_manifest),              # manifest for due_pallet2
                _Res(due_item),                        # item for due_pallet2
                _Res(completed_manifest),              # manifest for thru_pallet
                _Res(thru_item),                       # item for thru_pallet
            ]
        )
        with patch("app.services.cargo_service._require_loading_state", new=AsyncMock()), \
             patch("app.services.cargo_service.get_fleet_deck", new=AsyncMock(return_value={"ok": True})):
            asyncio.run(unload_to_warehouse(db_all, 5, 42, [], scope="all"))

        self.assertEqual(due_pallet2.status, "DELIVERED")
        self.assertEqual(thru_pallet.status, "OPEN")
        self.assertEqual(thru_pallet.current_icao, "OPKC")
        self.assertEqual(thru_item.unloaded_action, "DROPPED_OPEN")
        self.assertEqual([e.event_type for e in events_all], ["DELIVERED", "UNLOADED_OPEN"])


class TestCargoVirtualClaimLimitAndNoTimer(unittest.TestCase):
    class _Res:
        def __init__(self, obj=None, rows=None):
            self._obj = obj
            self._rows = rows if rows is not None else []

        def scalar_one_or_none(self):
            return self._obj

        def scalars(self):
            return self

        def all(self):
            return self._rows

    def test_non_executive_blocked_from_second_virtual_claim(self):
        import asyncio
        from types import SimpleNamespace
        from unittest.mock import AsyncMock, patch
        from fastapi import HTTPException
        from app.services.cargo_service import claim_fleet

        target_fleet = SimpleNamespace(
            id=2,
            registration="A7-BFE",
            mode="VIRTUAL",
            status="READY",
            current_icao="OTHH",
            claimed_by_pilot_id=None,
            claimed_by_copilot_id=None,
            claimed_at=None,
            claim_expires_at=None,
        )
        existing_claim = SimpleNamespace(id=1, registration="A7-BFD")
        pilot = SimpleNamespace(id=42, callsign="QRV420")

        cargo_db = AsyncMock()
        cargo_db.execute = AsyncMock(
            side_effect=[self._Res(target_fleet), self._Res(existing_claim)]
        )
        main_db = AsyncMock()
        main_db.execute = AsyncMock(return_value=self._Res(pilot))

        with patch("app.core.dependencies.is_executive_pilot", new=AsyncMock(return_value=False)):
            with self.assertRaises(HTTPException) as ctx:
                asyncio.run(claim_fleet(cargo_db, 2, 42, main_db=main_db))
        self.assertEqual(ctx.exception.status_code, 409)
        self.assertIn("A7-BFD", ctx.exception.detail)

    def test_executive_allowed_second_virtual_claim_with_no_expiry(self):
        import asyncio
        from types import SimpleNamespace
        from unittest.mock import AsyncMock, patch
        from app.services.cargo_service import claim_fleet

        target_fleet = SimpleNamespace(
            id=2,
            registration="A7-BFE",
            mode="VIRTUAL",
            status="READY",
            current_icao="OTHH",
            claimed_by_pilot_id=None,
            claimed_by_copilot_id=None,
            claimed_at=None,
            claim_expires_at=None,
        )
        pilot = SimpleNamespace(id=1, callsign="QRV001")

        cargo_db = AsyncMock()
        cargo_db.execute = AsyncMock(return_value=self._Res(target_fleet))
        cargo_db.commit = AsyncMock()
        cargo_db.refresh = AsyncMock()
        main_db = AsyncMock()
        main_db.execute = AsyncMock(return_value=self._Res(pilot))

        with patch("app.core.dependencies.is_executive_pilot", new=AsyncMock(return_value=True)):
            result = asyncio.run(claim_fleet(cargo_db, 2, 1, main_db=main_db))

        self.assertEqual(result.status, "CLAIMED")
        self.assertEqual(result.claimed_by_pilot_id, 1)
        self.assertIsNone(result.claim_expires_at)

    def test_run_cleanup_never_auto_releases_claims(self):
        import asyncio
        from unittest.mock import AsyncMock, MagicMock, patch
        from app.services.cargo_service import run_cleanup

        del_res = MagicMock()
        del_res.rowcount = 0
        cargo_db = AsyncMock()
        cargo_db.execute = AsyncMock(
            side_effect=[
                self._Res(rows=[]),  # expired reservations
                self._Res(rows=[]),  # expired pallets
                del_res,             # old pallets delete
            ]
        )
        cargo_db.commit = AsyncMock()

        with patch("app.services.cargo_service.load_settings_map", new=AsyncMock(return_value={"retention_months": "6"})):
            summary = asyncio.run(run_cleanup(cargo_db))

        self.assertEqual(summary["claims_auto_released"], 0)


if __name__ == "__main__":
    unittest.main()
