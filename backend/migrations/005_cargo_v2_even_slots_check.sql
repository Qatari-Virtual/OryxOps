-- =============================================================================
-- Qatar Airways Cargo VA — Enforce Even-Slot Rule for Oversized Cargo
-- Rule: slots_required must be 1 (standard pallet) OR an even integer >= 2
--       (2, 4, 6, 8, 10). Odd numbers > 1 (3, 5, 7, 9) are rejected so
--       oversized pallets always align as clean paired rectangles on the B77F grid.
-- Target DB: Sandbox (CA_DATABASE_URL -> u848011415_qatari_sandbox)
-- Note: MySQL 8.0.16+ / MariaDB 10.2.1+ enforce CHECK constraints.
-- =============================================================================

ALTER TABLE cargo_v2_product_tiers
    ADD CONSTRAINT chk_tier_slots_even
    CHECK (slots_required = 1 OR (slots_required >= 2 AND slots_required % 2 = 0));

ALTER TABLE cargo_v2_pallet_templates
    ADD CONSTRAINT chk_template_slots_even
    CHECK (slots_required IS NULL OR slots_required = 1 OR (slots_required >= 2 AND slots_required % 2 = 0));

ALTER TABLE cargo_v2_pallets
    ADD CONSTRAINT chk_pallet_slots_even
    CHECK (slots_required = 1 OR (slots_required >= 2 AND slots_required % 2 = 0));
