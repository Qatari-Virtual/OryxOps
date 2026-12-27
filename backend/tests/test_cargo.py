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
        from unittest.mock import AsyncMock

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
        from unittest.mock import AsyncMock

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
        from unittest.mock import AsyncMock, patch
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
        from unittest.mock import AsyncMock, patch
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
        from unittest.mock import AsyncMock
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


if __name__ == "__main__":
    unittest.main()
