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
    effective_deck_rule,
    generate_deck_slots,
    kg_to_lbs,
    pick_auto_pack_slot,
    validate_slot_placement,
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


if __name__ == "__main__":
    unittest.main()
