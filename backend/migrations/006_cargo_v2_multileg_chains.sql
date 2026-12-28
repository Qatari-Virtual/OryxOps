-- 006_cargo_v2_multileg_chains.sql
-- Adds multi-leg chain support (max 3 legs, global roaming, crew handoff) to cargo_v2_manifests.
-- Apply ONLY after verifying target database (run on u848011415_qatari_sandbox first).

ALTER TABLE cargo_v2_manifests
  ADD COLUMN chain_id VARCHAR(36) NULL AFTER id,
  ADD COLUMN leg_number TINYINT UNSIGNED NOT NULL DEFAULT 1 AFTER chain_id,
  ADD COLUMN open_for_handoff TINYINT(1) NOT NULL DEFAULT 0 AFTER has_notoc,
  MODIFY COLUMN status ENUM('PLANNED','LOADING','IN_FLIGHT','AWAITING_PIREP','COMPLETED','CANCELLED') NOT NULL DEFAULT 'LOADING';

CREATE INDEX idx_cargo_manifests_chain_id ON cargo_v2_manifests (chain_id, leg_number);
