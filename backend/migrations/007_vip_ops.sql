-- =============================================================================
-- Qatar Amiri Flight & Qatar Executive — VIP Operations Schema (vip_*)
-- Target DB: Isolated operations database (CA_DATABASE_URL)
-- Spec: docs/vip-db-schema.md & docs/vip-system-plan.md
-- Migration: 007_vip_ops.sql (follows 006_cargo_v2_multileg_chains.sql)
-- Note: Completely isolated from pilots, ranks, pireps, and cargo_v2_* tables.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. vip_fbo_airports
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS vip_fbo_airports (
    icao               CHAR(4)                                                 NOT NULL,
    category           ENUM('AMIRI_HUB', 'FBO_HUB', 'DIPLOMATIC', 'TECH_STOP') NOT NULL DEFAULT 'DIPLOMATIC',
    fbo_name           VARCHAR(96)                                             NULL DEFAULT NULL,
    parking_notes      VARCHAR(255)                                            NULL DEFAULT NULL,
    region             ENUM('ME', 'EU', 'NA', 'SA', 'APAC', 'AF')              NOT NULL DEFAULT 'ME',
    supports_amiri     TINYINT(1)                                              NOT NULL DEFAULT 1,
    supports_executive TINYINT(1)                                              NOT NULL DEFAULT 1,
    is_tech_stop       TINYINT(1)                                              NOT NULL DEFAULT 0,
    is_active          TINYINT(1)                                              NOT NULL DEFAULT 1,
    created_at         DATETIME                                                NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at         DATETIME                                                NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (icao),
    INDEX idx_vip_airports_active (is_active, category, region),
    INDEX idx_vip_airports_techstop (is_active, is_tech_stop)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 2. vip_aircraft_profiles
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS vip_aircraft_profiles (
    type_icao            VARCHAR(8)                  NOT NULL,
    division             ENUM('AMIRI', 'EXECUTIVE')  NOT NULL,
    display_name         VARCHAR(64)                 NOT NULL,
    if_livery_hint       VARCHAR(96)                 NOT NULL,
    min_rank_name        VARCHAR(32)                 NOT NULL,
    is_heavy             TINYINT(1)                  NOT NULL DEFAULT 0,
    max_range_nm         SMALLINT UNSIGNED           NOT NULL,
    fuel_stop_trigger_nm SMALLINT UNSIGNED           NOT NULL,
    asset_key            VARCHAR(64)                 NOT NULL,
    is_active            TINYINT(1)                  NOT NULL DEFAULT 1,
    created_at           DATETIME                    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at           DATETIME                    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (type_icao),
    INDEX idx_vip_profiles_division (division, is_active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 3. vip_fleet
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS vip_fleet (
    id                  INT UNSIGNED                                       NOT NULL AUTO_INCREMENT,
    registration        VARCHAR(12)                                        NOT NULL,
    callsign_suffix     VARCHAR(16)                                        NULL DEFAULT NULL,
    division            ENUM('AMIRI', 'EXECUTIVE')                         NOT NULL,
    type_icao           VARCHAR(8)                                         NOT NULL,
    mode                ENUM('LIVE', 'VIRTUAL', 'RETIRED')                 NOT NULL DEFAULT 'VIRTUAL',
    live_aircraft_id    VARCHAR(36)                                        NULL DEFAULT NULL,
    current_icao        CHAR(4)                                            NOT NULL DEFAULT 'OTHH',
    status              ENUM('READY', 'CLAIMED', 'IN_FLIGHT', 'MAINTENANCE') NOT NULL DEFAULT 'READY',
    claimed_by_pilot_id INT UNSIGNED                                       NULL DEFAULT NULL,
    claimed_at          DATETIME                                           NULL DEFAULT NULL,
    claim_expires_at    DATETIME                                           NULL DEFAULT NULL,
    created_at          DATETIME                                           NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          DATETIME                                           NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_vip_fleet_reg (registration),
    UNIQUE KEY uq_vip_fleet_live_id (live_aircraft_id),
    INDEX idx_vip_fleet_board (division, mode, status, current_icao),
    INDEX idx_vip_fleet_claim_expiry (status, claim_expires_at),
    INDEX idx_vip_fleet_claimed_pilot (claimed_by_pilot_id),
    CONSTRAINT fk_vip_fleet_profile
        FOREIGN KEY (type_icao) REFERENCES vip_aircraft_profiles (type_icao)
        ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 4. vip_contracts
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS vip_contracts (
    id                   BIGINT UNSIGNED                                                              NOT NULL AUTO_INCREMENT,
    flight_number        VARCHAR(16)                                                                  NOT NULL,
    division             ENUM('AMIRI', 'EXECUTIVE')                                                   NOT NULL,
    mission_type         ENUM('ROUND_TRIP', 'STATE_TOUR', 'CONVOY', 'CHARTER', 'EMPTY_LEG', 'EVENT')  NOT NULL,
    title                VARCHAR(120)                                                                 NOT NULL,
    briefing_text        TEXT                                                                         NOT NULL,
    ai_enriched          TINYINT(1)                                                                   NOT NULL DEFAULT 0,
    required_type_icao   VARCHAR(8)                                                                   NULL DEFAULT NULL,
    min_rank_name        VARCHAR(32)                                                                  NOT NULL DEFAULT 'Ruby',
    preferred_fleet_id   INT UNSIGNED                                                                 NULL DEFAULT NULL,
    origin_icao          CHAR(4)                                                                      NOT NULL,
    destination_icao     CHAR(4)                                                                      NOT NULL,
    route_json           JSON                                                                         NOT NULL,
    suggested_tech_stops JSON                                                                         NULL DEFAULT NULL,
    convoy_group_id      VARCHAR(36)                                                                  NULL DEFAULT NULL,
    convoy_role          ENUM('NONE', 'LEAD', 'ESCORT')                                               NOT NULL DEFAULT 'NONE',
    vip_persona          VARCHAR(64)                                                                  NULL DEFAULT NULL,
    deadline_days        TINYINT UNSIGNED                                                             NOT NULL DEFAULT 6,
    multiplier           DECIMAL(3,2)                                                                 NOT NULL DEFAULT 1.50,
    source               ENUM('GENERATOR', 'EMPTY_LEG_AUTO', 'STAFF_EVENT', 'FREE_MODE')              NOT NULL DEFAULT 'GENERATOR',
    status               ENUM('OPEN', 'CLAIMED', 'EXPIRED', 'ARCHIVED')                               NOT NULL DEFAULT 'OPEN',
    created_by_pilot_id  INT UNSIGNED                                                                 NULL DEFAULT NULL,
    expires_at           DATETIME                                                                     NULL DEFAULT NULL,
    created_at           DATETIME                                                                     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at           DATETIME                                                                     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_vip_contract_fltnum (flight_number),
    INDEX idx_vip_contracts_board (division, status, min_rank_name, origin_icao),
    INDEX idx_vip_contracts_convoy (convoy_group_id),
    INDEX idx_vip_contracts_preferred_fleet (preferred_fleet_id),
    INDEX idx_vip_contracts_expires (status, expires_at),
    CONSTRAINT fk_vip_contract_type
        FOREIGN KEY (required_type_icao) REFERENCES vip_aircraft_profiles (type_icao)
        ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 5. vip_assignments
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS vip_assignments (
    id                           BIGINT UNSIGNED                                                                 NOT NULL AUTO_INCREMENT,
    contract_id                  BIGINT UNSIGNED                                                                 NOT NULL,
    pilot_id                     INT UNSIGNED                                                                    NOT NULL,
    fleet_id                     INT UNSIGNED                                                                    NULL DEFAULT NULL,
    type_icao                    VARCHAR(8)                                                                      NOT NULL,
    mode                         ENUM('LIVE', 'VIRTUAL')                                                         NOT NULL DEFAULT 'VIRTUAL',
    flight_number                VARCHAR(16)                                                                     NOT NULL,
    callsign_used                VARCHAR(48)                                                                     NOT NULL,
    convoy_partner_assignment_id BIGINT UNSIGNED                                                                 NULL DEFAULT NULL,
    status                       ENUM('PLANNED', 'IN_FLIGHT', 'AWAITING_PIREP', 'COMPLETED', 'CANCELLED', 'EXPIRED') NOT NULL DEFAULT 'PLANNED',
    total_legs                   TINYINT UNSIGNED                                                                NOT NULL DEFAULT 1,
    completed_legs               TINYINT UNSIGNED                                                                NOT NULL DEFAULT 0,
    total_nm                     INT UNSIGNED                                                                    NOT NULL DEFAULT 0,
    smoothness_score             DECIMAL(3,2)                                                                    NULL DEFAULT NULL,
    avg_landing_fpm              SMALLINT UNSIGNED                                                               NULL DEFAULT NULL,
    deadline_at                  DATETIME                                                                        NOT NULL,
    claimed_at                   DATETIME                                                                        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at                 DATETIME                                                                        NULL DEFAULT NULL,
    created_at                   DATETIME                                                                        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at                   DATETIME                                                                        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    INDEX idx_vip_assign_pilot_status (pilot_id, status),
    INDEX idx_vip_assign_deadline (status, deadline_at),
    INDEX idx_vip_assign_fltnum (flight_number),
    INDEX idx_vip_assign_convoy_partner (convoy_partner_assignment_id),
    INDEX idx_vip_assign_completed (completed_at),
    CONSTRAINT fk_vip_assign_contract
        FOREIGN KEY (contract_id) REFERENCES vip_contracts (id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT fk_vip_assign_fleet
        FOREIGN KEY (fleet_id) REFERENCES vip_fleet (id)
        ON UPDATE CASCADE ON DELETE SET NULL,
    CONSTRAINT fk_vip_assign_type
        FOREIGN KEY (type_icao) REFERENCES vip_aircraft_profiles (type_icao)
        ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 6. vip_assignment_legs
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS vip_assignment_legs (
    id              BIGINT UNSIGNED                                                   NOT NULL AUTO_INCREMENT,
    assignment_id   BIGINT UNSIGNED                                                   NOT NULL,
    leg_number      TINYINT UNSIGNED                                                  NOT NULL,
    origin_icao     CHAR(4)                                                           NOT NULL,
    destination_icao CHAR(4)                                                          NOT NULL,
    distance_nm     SMALLINT UNSIGNED                                                 NOT NULL DEFAULT 0,
    is_fuel_stop    TINYINT(1)                                                        NOT NULL DEFAULT 0,
    schedule_id     VARCHAR(64)                                                       NULL DEFAULT NULL,
    status          ENUM('PENDING', 'IN_FLIGHT', 'AWAITING_PIREP', 'COMPLETED', 'CANCELLED') NOT NULL DEFAULT 'PENDING',
    landing_fpm     SMALLINT UNSIGNED                                                 NULL DEFAULT NULL,
    fbo_stand_note  VARCHAR(160)                                                      NULL DEFAULT NULL,
    pirep_id        INT UNSIGNED                                                      NULL DEFAULT NULL,
    pirep_status    TINYINT                                                           NULL DEFAULT NULL,
    departed_at     DATETIME                                                          NULL DEFAULT NULL,
    completed_at    DATETIME                                                          NULL DEFAULT NULL,
    created_at      DATETIME                                                          NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME                                                          NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_vip_leg_order (assignment_id, leg_number),
    INDEX idx_vip_legs_pirep (pirep_id, status),
    INDEX idx_vip_legs_schedule (schedule_id),
    CONSTRAINT fk_vip_leg_assignment
        FOREIGN KEY (assignment_id) REFERENCES vip_assignments (id)
        ON UPDATE CASCADE ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 7. vip_feedback
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS vip_feedback (
    id                    BIGINT UNSIGNED            NOT NULL AUTO_INCREMENT,
    assignment_id         BIGINT UNSIGNED            NOT NULL,
    pilot_id              INT UNSIGNED               NOT NULL,
    division              ENUM('AMIRI', 'EXECUTIVE') NOT NULL,
    route_realism         TINYINT UNSIGNED           NOT NULL,
    briefing_accuracy     TINYINT UNSIGNED           NOT NULL,
    fuel_stop_suitability TINYINT UNSIGNED           NULL DEFAULT NULL,
    comment               VARCHAR(500)               NULL DEFAULT NULL,
    created_at            DATETIME                   NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_vip_feedback_assignment (assignment_id),
    INDEX idx_vip_feedback_division (division, created_at),
    INDEX idx_vip_feedback_pilot (pilot_id),
    CONSTRAINT fk_vip_feedback_assignment
        FOREIGN KEY (assignment_id) REFERENCES vip_assignments (id)
        ON UPDATE CASCADE ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 8. vip_settings
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS vip_settings (
    setting_key         VARCHAR(64)   NOT NULL,
    setting_value       VARCHAR(255)  NOT NULL,
    description         VARCHAR(255)  NULL DEFAULT NULL,
    updated_by_pilot_id INT UNSIGNED  NULL DEFAULT NULL,
    updated_at          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (setting_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- =============================================================================
-- Seed Data (Idempotent — safe to re-run)
-- =============================================================================

-- Aircraft Profiles (6 models: 3 AMIRI, 3 EXECUTIVE)
INSERT IGNORE INTO vip_aircraft_profiles
    (type_icao, division, display_name, if_livery_hint, min_rank_name, is_heavy, max_range_nm, fuel_stop_trigger_nm, asset_key, is_active)
VALUES
    ('A319', 'AMIRI',     'Airbus A319 ACJ',            'Qatar Airways (A319/A320 ACJ)', 'Ruby',     0, 3750, 3200, 'vip_a319', 1),
    ('A332', 'AMIRI',     'Airbus A330-200',            'Qatar Airways (IF Redesigned)', 'Sapphire', 1, 7250, 6200, 'vip_a332', 1),
    ('B748', 'AMIRI',     'Boeing 747-8 BBJ',           'Amiri Flight / BBJ Livery',     'Sapphire', 1, 8000, 7000, 'vip_b748', 1),
    ('CL35', 'EXECUTIVE', 'Bombardier Challenger 350',  'NetJets / NetJets Europe',      'Oryx',     0, 3200, 2600, 'vip_cl35', 1),
    ('A318', 'EXECUTIVE', 'Airbus A318 ACJ',            'ACJ Livery 2',                  'Oryx',     0, 3100, 2500, 'vip_a318', 1),
    ('B737', 'EXECUTIVE', 'Boeing 737-700 BBJ',         'BBJ Gold & Red',                'Oryx',     0, 5500, 4600, 'vip_b737', 1);

-- Fleet Roster (18 tails: 10 AMIRI + 8 EXECUTIVE; promote VIRTUAL -> LIVE via /vip/admin)
INSERT IGNORE INTO vip_fleet
    (registration, callsign_suffix, division, type_icao, mode, live_aircraft_id, current_icao, status)
VALUES
    -- Amiri A319 (4)
    ('A7-MHA', 'AMIRI 1',  'AMIRI',     'A319', 'VIRTUAL', NULL, 'OTHH', 'READY'),
    ('A7-HHK', 'AMIRI 2',  'AMIRI',     'A319', 'VIRTUAL', NULL, 'OTHH', 'READY'),
    ('A7-MHB', 'AMIRI 3',  'AMIRI',     'A319', 'VIRTUAL', NULL, 'OTHH', 'READY'),
    ('A7-MHC', 'AMIRI 4',  'AMIRI',     'A319', 'VIRTUAL', NULL, 'OTHH', 'READY'),
    -- Amiri A332 (3)
    ('A7-HHM', 'AMIRI 5',  'AMIRI',     'A332', 'VIRTUAL', NULL, 'OTHH', 'READY'),
    ('A7-HJJ', 'AMIRI 6',  'AMIRI',     'A332', 'VIRTUAL', NULL, 'OTHH', 'READY'),
    ('A7-HHN', 'AMIRI 7',  'AMIRI',     'A332', 'VIRTUAL', NULL, 'OTHH', 'READY'),
    -- Amiri B748 (3)
    ('A7-HBJ', 'AMIRI 8',  'AMIRI',     'B748', 'VIRTUAL', NULL, 'OTHH', 'READY'),
    ('A7-HHE', 'AMIRI 9',  'AMIRI',     'B748', 'VIRTUAL', NULL, 'OTHH', 'READY'),
    ('A7-HHJ', 'AMIRI 10', 'AMIRI',     'B748', 'VIRTUAL', NULL, 'OTHH', 'READY'),
    -- Executive CL35 (4)
    ('A7-CGA', 'QREX 1',   'EXECUTIVE', 'CL35', 'VIRTUAL', NULL, 'OTHH', 'READY'),
    ('A7-CGB', 'QREX 2',   'EXECUTIVE', 'CL35', 'VIRTUAL', NULL, 'LFPB', 'READY'),
    ('A7-CGC', 'QREX 3',   'EXECUTIVE', 'CL35', 'VIRTUAL', NULL, 'LSGG', 'READY'),
    ('A7-CGD', 'QREX 4',   'EXECUTIVE', 'CL35', 'VIRTUAL', NULL, 'KTEB', 'READY'),
    -- Executive A318 (2)
    ('A7-CJA', 'QREX 5',   'EXECUTIVE', 'A318', 'VIRTUAL', NULL, 'EGLF', 'READY'),
    ('A7-CJB', 'QREX 6',   'EXECUTIVE', 'A318', 'VIRTUAL', NULL, 'OMDW', 'READY'),
    -- Executive B737 (2)
    ('A7-BJA', 'QREX 7',   'EXECUTIVE', 'B737', 'VIRTUAL', NULL, 'LFMN', 'READY'),
    ('A7-BJB', 'QREX 8',   'EXECUTIVE', 'B737', 'VIRTUAL', NULL, 'KVNY', 'READY');

-- VIP Terminals, FBO Hubs, Tech/Fuel Stops & Diplomatic Destinations
INSERT IGNORE INTO vip_fbo_airports
    (icao, category, fbo_name, parking_notes, region, supports_amiri, supports_executive, is_tech_stop, is_active)
VALUES
    -- Amiri Home Hub
    ('OTHH', 'AMIRI_HUB',  'Amiri Royal Terminal',           'Park at Amiri Terminal West / Royal Apron — never main passenger gates.', 'ME',   1, 1, 0, 1),
    -- Executive FBO Hubs
    ('OMDW', 'FBO_HUB',    'Jetex VIP Terminal DWC',         'Use VIP / FBO ramp south apron.',                                           'ME',   1, 1, 0, 1),
    ('LFPB', 'FBO_HUB',    'Jetex Le Bourget FBO',           'Park at General Aviation / Jetex apron; never CDG gates.',                  'EU',   1, 1, 0, 1),
    ('EGLF', 'FBO_HUB',    'Farnborough Tag FBO',            'Dedicated private aviation stands on main FBO apron.',                      'EU',   0, 1, 0, 1),
    ('LSGG', 'FBO_HUB',    'Geneva Cointrin VIP Apron',      'Use T3 / Executive Jet Center remote stands.',                              'EU',   1, 1, 0, 1),
    ('LFMN', 'FBO_HUB',    'Nice Cote d''Azur Aviation',     'Use Terminal Aviation Generale ramp.',                                      'EU',   1, 1, 0, 1),
    ('KTEB', 'FBO_HUB',    'Teterboro Signature FBO',        'Park at Signature / Jet Aviation private ramp.',                            'NA',   0, 1, 0, 1),
    ('KVNY', 'FBO_HUB',    'Van Nuys Clay Lacy FBO',         'Use dedicated private jet ramp.',                                           'NA',   0, 1, 0, 1),
    ('LIEO', 'FBO_HUB',    'Olbia Eccelsa Aviation',         'Use Eccelsa general aviation apron.',                                       'EU',   0, 1, 0, 1),
    -- Approved Tech / Fuel Stops
    ('LPLA', 'TECH_STOP',  'Lajes Field Tech Stop',          'Short refueling stop on military/transient apron.',                         'EU',   1, 1, 1, 1),
    ('EINN', 'TECH_STOP',  'Shannon Exec Tech Stop',         'Fuel stop on remote/executive stand.',                                      'EU',   1, 1, 1, 1),
    ('BIKF', 'TECH_STOP',  'Keflavik South Apron FBO',       'Use South/GA refueling ramp.',                                              'EU',   1, 1, 1, 1),
    ('CYQX', 'TECH_STOP',  'Gander Tech Stop Apron',         'Use Irving Aviation / refueling ramp.',                                     'NA',   1, 1, 1, 1),
    ('LCLK', 'TECH_STOP',  'Larnaca GA Tech Stop',           'Use Skylink executive refueling ramp.',                                     'EU',   1, 1, 1, 1),
    ('EGPK', 'TECH_STOP',  'Prestwick FBO Tech Stop',        'Use Prestwick Executive fueling apron.',                                    'EU',   1, 1, 1, 1),
    -- Diplomatic / State Destinations
    ('EGLL', 'DIPLOMATIC', 'Heathrow Windsor Suite',         'Park at Windsor Suite / Royal remote stand.',                               'EU',   1, 0, 0, 1),
    ('LFPG', 'DIPLOMATIC', 'Paris CDG Pavillon Honneur',     'Use diplomatic remote apron.',                                              'EU',   1, 0, 0, 1),
    ('EDDB', 'DIPLOMATIC', 'Berlin BER Gov Terminal',        'Use government apron north.',                                               'EU',   1, 1, 0, 1),
    ('LIRF', 'DIPLOMATIC', 'Rome Fiumicino State Apron',     'Use remote diplomatic stands.',                                             'EU',   1, 1, 0, 1),
    ('LEMD', 'DIPLOMATIC', 'Madrid Barajas State Apron',     'Use Torrejon/Barajas executive remote stands.',                             'EU',   1, 1, 0, 1),
    ('KJFK', 'DIPLOMATIC', 'JFK Diplomatic Hardstand',       'Use UN diplomatic remote stand — never main terminal gates.',               'NA',   1, 0, 0, 1),
    ('KIAD', 'DIPLOMATIC', 'Dulles Signature VIP Ramp',      'Use diplomatic/Signature remote ramp.',                                     'NA',   1, 1, 0, 1),
    ('RJTT', 'DIPLOMATIC', 'Tokyo Haneda VIP Apron',         'Use V1/V2 state guest ramp.',                                               'APAC', 1, 1, 0, 1),
    ('WSSS', 'DIPLOMATIC', 'Singapore JetQuay CIP',          'Use JetQuay / remote executive stand.',                                     'APAC', 1, 1, 0, 1),
    ('YSSY', 'DIPLOMATIC', 'Sydney Jet Base Apron',          'Use GA/diplomatic apron.',                                                  'APAC', 1, 1, 0, 1),
    ('FAOR', 'DIPLOMATIC', 'Johannesburg ExecuJet',          'Use Fireblade / ExecuJet private ramp.',                                    'AF',   1, 1, 0, 1),
    ('OERK', 'DIPLOMATIC', 'Riyadh Royal Terminal',          'Use Royal Terminal apron.',                                                 'ME',   1, 1, 0, 1),
    ('OMAA', 'DIPLOMATIC', 'Abu Dhabi Presidential Apron',   'Use Royal / VIP apron.',                                                    'ME',   1, 1, 0, 1),
    ('LTBA', 'DIPLOMATIC', 'Istanbul Ataturk State Apron',   'Dedicated GA & State guest terminal.',                                      'EU',   1, 1, 0, 1),
    ('ZSPD', 'DIPLOMATIC', 'Shanghai Pudong FBO',            'Use Hawker Pacific / state remote stand.',                                  'APAC', 1, 1, 0, 1),
    ('VIDP', 'DIPLOMATIC', 'New Delhi Palam VIP Apron',      'Use technical / state guest apron.',                                        'APAC', 1, 1, 0, 1),
    ('SBBR', 'DIPLOMATIC', 'Brasilia State Air Base Ramp',   'Use diplomatic / remote apron.',                                            'SA',   1, 1, 0, 1),
    ('KLAX', 'DIPLOMATIC', 'LAX Private Suite / FBO',        'Use Signature / PS private ramp.',                                          'NA',   1, 1, 0, 1),
    ('KSFO', 'DIPLOMATIC', 'SFO Signature Aviation',         'Use private aviation ramp.',                                                'NA',   1, 1, 0, 1);

-- Default Runtime Settings (12 keys)
INSERT IGNORE INTO vip_settings (setting_key, setting_value, description)
VALUES
    ('vip_enabled',                 '1',   'Master kill switch (1 = live on /vip, 0 = maintenance)'),
    ('hybrid_ai_enabled',           '1',   'Enable OpenRouter brief enrichment (0 = deterministic templates only)'),
    ('free_mode_overflow_enabled',  '1',   'Allow virtual contract instances when shared tails are all claimed'),
    ('auto_empty_leg_enabled',      '1',   'Automatically generate 1-leg Executive repos from stranded non-hub FBOs'),
    ('default_multiplier',          '1.5', 'Official PIREP flight-time multiplier for Amiri & Executive'),
    ('amiri_deadline_days',         '7',   'Default Amiri State Tour completion deadline (5-8 days)'),
    ('executive_deadline_days',     '5',   'Default Executive Charter completion deadline'),
    ('claim_timeout_hours',         '12',  'Auto-release shared physical tail if no takeoff occurs after claim'),
    ('smoothness_target_fpm',       '180', 'Max touchdown FPM for full Royal Smoothness Seal (2.50/2.50)'),
    ('max_allowed_fpm',             '400', 'Comfort violation FPM ceiling (> 400 flags hard-landing penalty)'),
    ('open_contracts_per_division', '8',   'Minimum open contracts maintained on the /vip board per division'),
    ('retention_months',            '3',   'Months before stale expired unassigned contracts are purged');
