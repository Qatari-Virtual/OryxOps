-- =============================================================================
-- Qatar Airways Cargo VA — Stage 1 Schema (cargo_v2_*)
-- Target DB: Sandbox (CA_DATABASE_URL -> u848011415_qatari_sandbox)
-- Spec: docs/cargo-db-schema.md & docs/cargo-system-plan.md
-- Isolated from legacy cargo tables via the cargo_v2_ prefix.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. cargo_v2_airports
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS cargo_v2_airports (
    icao            CHAR(4)                         NOT NULL,
    tier            ENUM('HUB', 'MAJOR', 'SPOKE')   NOT NULL DEFAULT 'SPOKE',
    pallet_capacity SMALLINT UNSIGNED               NOT NULL DEFAULT 30,
    is_active       TINYINT(1)                      NOT NULL DEFAULT 1,
    created_at      DATETIME                        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME                        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (icao),
    INDEX idx_airports_active_tier (is_active, tier)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 2. cargo_v2_aircraft_profiles
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS cargo_v2_aircraft_profiles (
    type_icao        VARCHAR(8)         NOT NULL,
    display_name     VARCHAR(64)        NOT NULL,
    main_deck_slots  SMALLINT UNSIGNED  NOT NULL,
    lower_deck_slots SMALLINT UNSIGNED  NOT NULL,
    max_payload_kg   INT UNSIGNED       NOT NULL,
    max_range_nm     SMALLINT UNSIGNED  NOT NULL,
    is_active        TINYINT(1)         NOT NULL DEFAULT 1,
    created_at       DATETIME           NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at       DATETIME           NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (type_icao)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 3. cargo_v2_fleet
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS cargo_v2_fleet (
    id                    INT UNSIGNED                                      NOT NULL AUTO_INCREMENT,
    registration          VARCHAR(12)                                       NOT NULL,
    type_icao             VARCHAR(8)                                        NOT NULL,
    mode                  ENUM('LIVE', 'VIRTUAL', 'RETIRED')                NOT NULL DEFAULT 'VIRTUAL',
    live_aircraft_id      VARCHAR(36)                                       NULL DEFAULT NULL,
    current_icao          CHAR(4)                                           NOT NULL DEFAULT 'OTHH',
    status                ENUM('READY', 'CLAIMED', 'IN_FLIGHT', 'MAINTENANCE') NOT NULL DEFAULT 'READY',
    claimed_by_pilot_id   INT UNSIGNED                                      NULL DEFAULT NULL,
    claimed_by_copilot_id INT UNSIGNED                                      NULL DEFAULT NULL,
    claimed_at            DATETIME                                          NULL DEFAULT NULL,
    claim_expires_at      DATETIME                                          NULL DEFAULT NULL,
    created_at            DATETIME                                          NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at            DATETIME                                          NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_fleet_registration (registration),
    UNIQUE KEY uq_fleet_live_aircraft (live_aircraft_id),
    INDEX idx_fleet_ready (mode, status, current_icao),
    INDEX idx_fleet_claim_expiry (status, claim_expires_at),
    INDEX idx_fleet_claimed_pilot (claimed_by_pilot_id),
    INDEX idx_fleet_claimed_copilot (claimed_by_copilot_id),
    CONSTRAINT fk_fleet_profile
        FOREIGN KEY (type_icao) REFERENCES cargo_v2_aircraft_profiles (type_icao)
        ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 4. cargo_v2_product_tiers
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS cargo_v2_product_tiers (
    id              SMALLINT UNSIGNED          NOT NULL AUTO_INCREMENT,
    id_prefix       VARCHAR(24)                NOT NULL,
    name            VARCHAR(64)                NOT NULL,
    next_seq        INT UNSIGNED               NOT NULL DEFAULT 1000001,
    asset_key       VARCHAR(64)                NOT NULL,
    deck_rule       ENUM('ANY', 'MAIN_ONLY')   NOT NULL DEFAULT 'ANY',
    slots_required  TINYINT UNSIGNED           NOT NULL DEFAULT 1,
    min_weight_kg   SMALLINT UNSIGNED          NOT NULL,
    max_weight_kg   SMALLINT UNSIGNED          NOT NULL,
    export_icaos    JSON                       NULL DEFAULT NULL,
    expiry_days     SMALLINT UNSIGNED          NULL DEFAULT NULL,
    max_landing_fpm SMALLINT UNSIGNED          NULL DEFAULT NULL,
    notoc_code      VARCHAR(16)                NULL DEFAULT NULL,
    spawn_weight    SMALLINT UNSIGNED          NOT NULL DEFAULT 10,
    is_active       TINYINT(1)                 NOT NULL DEFAULT 1,
    created_at      DATETIME                   NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME                   NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_products_prefix (id_prefix)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 4b. cargo_v2_pallet_templates
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS cargo_v2_pallet_templates (
    id             INT UNSIGNED               NOT NULL AUTO_INCREMENT,
    product_id     SMALLINT UNSIGNED          NOT NULL,
    display_name   VARCHAR(100)               NOT NULL,
    image_id       VARCHAR(64)                NOT NULL,
    deck_rule      ENUM('ANY', 'MAIN_ONLY')   NULL DEFAULT NULL,
    slots_required TINYINT UNSIGNED           NULL DEFAULT NULL,
    min_weight_kg  SMALLINT UNSIGNED          NULL DEFAULT NULL,
    max_weight_kg  SMALLINT UNSIGNED          NULL DEFAULT NULL,
    export_icaos   JSON                       NULL DEFAULT NULL,
    is_active      TINYINT(1)                 NOT NULL DEFAULT 1,
    created_at     DATETIME                   NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at     DATETIME                   NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    INDEX idx_templates_product_active (product_id, is_active),
    CONSTRAINT fk_templates_product
        FOREIGN KEY (product_id) REFERENCES cargo_v2_product_tiers (id)
        ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 5. cargo_v2_manifests
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS cargo_v2_manifests (
    id                 INT UNSIGNED                                                                 NOT NULL AUTO_INCREMENT,
    schedule_id        VARCHAR(64)                                                                  NOT NULL,
    fleet_id           INT UNSIGNED                                                                 NOT NULL,
    mode               ENUM('LIVE', 'VIRTUAL')                                                      NOT NULL DEFAULT 'VIRTUAL',
    departure_pilot_id INT UNSIGNED                                                                 NOT NULL,
    arrival_pilot_id   INT UNSIGNED                                                                 NOT NULL,
    origin_icao        CHAR(4)                                                                      NOT NULL,
    destination_icao   CHAR(4)                                                                      NOT NULL,
    status             ENUM('LOADING', 'IN_FLIGHT', 'AWAITING_PIREP', 'COMPLETED', 'CANCELLED')     NOT NULL DEFAULT 'LOADING',
    total_pallets      SMALLINT UNSIGNED                                                            NOT NULL DEFAULT 0,
    total_weight_kg    INT UNSIGNED                                                                 NOT NULL DEFAULT 0,
    has_notoc          TINYINT(1)                                                                   NOT NULL DEFAULT 0,
    landing_fpm        SMALLINT UNSIGNED                                                            NULL DEFAULT NULL COMMENT 'Always store abs(landing_fpm); pilot-submitted from PIREP',
    departure_pirep_id INT UNSIGNED                                                                 NULL DEFAULT NULL,
    arrival_pirep_id   INT UNSIGNED                                                                 NULL DEFAULT NULL,
    departed_at        DATETIME                                                                     NULL DEFAULT NULL,
    arrived_at         DATETIME                                                                     NULL DEFAULT NULL,
    created_at         DATETIME                                                                     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at         DATETIME                                                                     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_manifests_schedule (schedule_id),
    INDEX idx_manifests_fleet_status (fleet_id, status),
    INDEX idx_manifests_pilots (departure_pilot_id, arrival_pilot_id),
    INDEX idx_manifests_origin_dest (origin_icao, destination_icao),
    INDEX idx_manifests_pireps (departure_pirep_id, arrival_pirep_id),
    CONSTRAINT fk_manifests_fleet
        FOREIGN KEY (fleet_id) REFERENCES cargo_v2_fleet (id)
        ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 6. cargo_v2_pallets
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS cargo_v2_pallets (
    pallet_id            VARCHAR(32)                                                    NOT NULL,
    product_id           SMALLINT UNSIGNED                                              NOT NULL,
    template_id          INT UNSIGNED                                                   NULL DEFAULT NULL,
    image_id             VARCHAR(64)                                                    NOT NULL,
    origin_icao          CHAR(4)                                                        NOT NULL,
    current_icao         CHAR(4)                                                        NULL DEFAULT NULL,
    current_fleet_id     INT UNSIGNED                                                   NULL DEFAULT NULL,
    current_slot_code    VARCHAR(16)                                                    NULL DEFAULT NULL COMMENT 'Standardized MD-01..MD-27 / LD-01..LD-10',
    destination_icao     CHAR(4)                                                        NOT NULL,
    weight_kg            SMALLINT UNSIGNED                                              NOT NULL,
    slots_required       TINYINT UNSIGNED                                               NOT NULL DEFAULT 1,
    is_q_prime           TINYINT(1)                                                     NOT NULL DEFAULT 0,
    is_dangerous_goods   TINYINT(1)                                                     NOT NULL DEFAULT 0,
    status               ENUM('OPEN', 'RESERVED', 'IN_PLANE', 'DELIVERED', 'EXPIRED')   NOT NULL DEFAULT 'OPEN',
    reserved_by_pilot_id INT UNSIGNED                                                   NULL DEFAULT NULL,
    reserved_expires_at  DATETIME                                                       NULL DEFAULT NULL,
    current_manifest_id  INT UNSIGNED                                                   NULL DEFAULT NULL,
    expires_at           DATETIME                                                       NULL DEFAULT NULL,
    delivered_at         DATETIME                                                       NULL DEFAULT NULL,
    created_at           DATETIME                                                       NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at           DATETIME                                                       NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (pallet_id),
    UNIQUE KEY uq_pallets_fleet_slot (current_fleet_id, current_slot_code),
    INDEX idx_pallets_warehouse (current_icao, status, destination_icao),
    INDEX idx_pallets_reserved (reserved_by_pilot_id, status, reserved_expires_at),
    INDEX idx_pallets_origin (origin_icao),
    INDEX idx_pallets_manifest (current_manifest_id),
    INDEX idx_pallets_expiry (status, expires_at),
    INDEX idx_pallets_cleanup (status, delivered_at, updated_at),
    INDEX idx_pallets_template (template_id),
    CONSTRAINT fk_pallets_product
        FOREIGN KEY (product_id) REFERENCES cargo_v2_product_tiers (id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT fk_pallets_template
        FOREIGN KEY (template_id) REFERENCES cargo_v2_pallet_templates (id)
        ON UPDATE CASCADE ON DELETE SET NULL,
    CONSTRAINT fk_pallets_fleet
        FOREIGN KEY (current_fleet_id) REFERENCES cargo_v2_fleet (id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT fk_pallets_manifest
        FOREIGN KEY (current_manifest_id) REFERENCES cargo_v2_manifests (id)
        ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 7. cargo_v2_manifest_items
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS cargo_v2_manifest_items (
    id              INT UNSIGNED                                                NOT NULL AUTO_INCREMENT,
    manifest_id     INT UNSIGNED                                                NOT NULL,
    pallet_id       VARCHAR(32)                                                 NOT NULL,
    slot_code       VARCHAR(16)                                                 NOT NULL,
    slots_required  TINYINT UNSIGNED                                            NOT NULL DEFAULT 1,
    unloaded_action ENUM('ONBOARD', 'DELIVERED', 'DROPPED_OPEN', 'CARRIED_OVER') NOT NULL DEFAULT 'ONBOARD',
    landing_check   ENUM('PENDING', 'PASS', 'FAIL', 'NOT_SET')                  NOT NULL DEFAULT 'NOT_SET',
    created_at      DATETIME                                                    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_manifest_pallet (manifest_id, pallet_id),
    UNIQUE KEY uq_manifest_slot (manifest_id, slot_code),
    INDEX idx_manifest_items_pallet (pallet_id),
    CONSTRAINT fk_manifest_items_manifest
        FOREIGN KEY (manifest_id) REFERENCES cargo_v2_manifests (id)
        ON UPDATE CASCADE ON DELETE CASCADE,
    CONSTRAINT fk_manifest_items_pallet
        FOREIGN KEY (pallet_id) REFERENCES cargo_v2_pallets (pallet_id)
        ON UPDATE CASCADE ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 8. cargo_v2_pallet_events
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS cargo_v2_pallet_events (
    id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    pallet_id      VARCHAR(32)     NOT NULL,
    event_type     ENUM(
                       'GENERATED',
                       'RESERVED',
                       'RESERVATION_RELEASED',
                       'LOADED',
                       'MOVED_SLOT',
                       'UNLOADED_OPEN',
                       'DEPARTED',
                       'DELIVERED',
                       'EXPIRED'
                   )               NOT NULL,
    actor_pilot_id INT UNSIGNED    NULL DEFAULT NULL,
    manifest_id    INT UNSIGNED    NULL DEFAULT NULL,
    from_location  VARCHAR(24)     NULL DEFAULT NULL,
    to_location    VARCHAR(24)     NULL DEFAULT NULL,
    note           VARCHAR(255)    NULL DEFAULT NULL,
    created_at     DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    INDEX idx_events_pallet (pallet_id, created_at),
    INDEX idx_events_type_time (event_type, created_at),
    INDEX idx_events_actor (actor_pilot_id),
    INDEX idx_events_manifest (manifest_id),
    CONSTRAINT fk_events_pallet
        FOREIGN KEY (pallet_id) REFERENCES cargo_v2_pallets (pallet_id)
        ON UPDATE CASCADE ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 9. cargo_v2_settings
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS cargo_v2_settings (
    setting_key         VARCHAR(64)  NOT NULL,
    setting_value       VARCHAR(255) NOT NULL,
    description         VARCHAR(255) NULL DEFAULT NULL,
    updated_by_pilot_id INT UNSIGNED NULL DEFAULT NULL,
    updated_at          DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (setting_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- =============================================================================
-- Seed Data (Idempotent)
-- =============================================================================

-- Aircraft Profile: Boeing 777F (Stage 1)
INSERT IGNORE INTO cargo_v2_aircraft_profiles
    (type_icao, display_name, main_deck_slots, lower_deck_slots, max_payload_kg, max_range_nm, is_active)
VALUES
    ('B77F', 'Boeing 777F', 27, 10, 102000, 4970, 1);

-- 12 Qatar Airways Cargo Product Tiers
INSERT IGNORE INTO cargo_v2_product_tiers
    (id_prefix, name, next_seq, asset_key, deck_rule, slots_required, min_weight_kg, max_weight_kg, expiry_days, max_landing_fpm, notoc_code, spawn_weight, is_active)
VALUES
    ('Qrgeneral',     'QR General',     1000001, 'qr_general',     'ANY',       1, 1500, 3500, NULL, NULL, NULL,  30, 1),
    ('Qrfresh',       'QR Fresh',       1000001, 'qr_fresh',       'ANY',       1, 1200, 2800, 7,    NULL, 'PER', 20, 1),
    ('Qrpharma',      'QR Pharma',      1000001, 'qr_pharma',      'ANY',       1, 1000, 2500, NULL, NULL, 'PIL', 12, 1),
    ('Qrcourier',     'QR Courier',     1000001, 'qr_courier',     'ANY',       1, 1200, 2600, NULL, NULL, NULL,  18, 1),
    ('Qrmail',        'QR Mail',        1000001, 'qr_mail',        'ANY',       1, 800,  2000, NULL, NULL, NULL,  15, 1),
    ('Qrtechlift',    'QR TechLift',    1000001, 'qr_techlift',    'ANY',       1, 1400, 3000, NULL, NULL, NULL,  10, 1),
    ('Qrsecurelift',  'QR SecureLift',  1000001, 'qr_securelift',  'ANY',       1, 800,  1800, NULL, NULL, 'VAL', 6,  1),
    ('Qrmasterpiece', 'QR Masterpiece', 1000001, 'qr_masterpiece', 'ANY',       1, 1000, 2200, NULL, NULL, NULL,  5,  1),
    ('Qrlive',        'QR Live',        1000001, 'qr_live',        'MAIN_ONLY', 1, 1200, 2600, NULL, NULL, 'AVI', 10, 1),
    ('Qraerospace',   'QR Aerospace',   1000001, 'qr_aerospace',   'MAIN_ONLY', 1, 2000, 4500, NULL, NULL, NULL,  8,  1),
    ('Qrenergylift',  'QR EnergyLift',  1000001, 'qr_energylift',  'MAIN_ONLY', 1, 2500, 4800, NULL, NULL, NULL,  6,  1),
    ('Qrdrive',       'QR Drive',       1000001, 'qr_drive',       'MAIN_ONLY', 1, 1800, 3200, NULL, NULL, NULL,  8,  1);

-- Default Staff-Managed Settings
INSERT IGNORE INTO cargo_v2_settings (setting_key, setting_value, description)
VALUES
    ('generation_enabled',             '1',    'Global pause (0) / resume (1) for automatic pallet generation'),
    ('generation_interval_minutes',    '60',   'How often the generator runs (minutes)'),
    ('batch_size_min',                 '5',    'Minimum individual pallets spawned per batch'),
    ('batch_size_max',                 '10',   'Maximum individual pallets spawned per batch'),
    ('max_batches_per_run',            '3',    'Hard cap on batches created per generator run'),
    ('global_active_pallet_cap',       '1000', 'Global cap on active (OPEN + RESERVED + IN_PLANE) pallets'),
    ('hub_destination_weight',         '0.45', 'Probability bias (0.0-1.0) toward routing spawned pallets to OTHH'),
    ('min_route_distance_nm',          '500',  'Minimum allowed generated route distance (NM)'),
    ('max_route_distance_nm',          '4800', 'Maximum allowed generated route distance (NM)'),
    ('max_reserved_pallets_per_pilot', '60',   'Maximum pallets a pilot can reserve simultaneously'),
    ('reservation_ttl_days',           '7',    'Maximum reservation hold duration (days)'),
    ('claim_timeout_othh_hours',       '6',    'Auto-release timer when aircraft is claimed at OTHH (hours)'),
    ('claim_timeout_outstation_hours', '12',   'Auto-release timer when aircraft is claimed outside OTHH (hours)'),
    ('retention_months',               '3',    'Months after COALESCE(delivered_at, updated_at) before DELIVERED/EXPIRED pallets are deleted'),
    ('q_prime_spawn_chance',           '0.10', 'Probability (0.0-1.0) a generated pallet gets Q-Prime (VIC) rush tag'),
    ('dg_spawn_chance',                '0.05', 'Probability (0.0-1.0) a generated pallet gets Dangerous Goods (CAO) tag');
