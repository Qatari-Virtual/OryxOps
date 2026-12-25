-- =============================================================================
-- Qatar Airways Cargo VA — Seed: cargo_v2_airports (59 Airports)
-- Target DB: Sandbox (CA_DATABASE_URL -> u848011415_qatari_sandbox)
-- Source: Distinct real ICAOs from legacy cargo_airports (excluding 'XXXX')
-- Capacities (IRL-proportioned to 37-slot B77F): HUB=200, MAJOR=100, SPOKE=50
-- =============================================================================

INSERT INTO cargo_v2_airports (icao, tier, pallet_capacity, is_active)
VALUES
    -- HUB (1)
    ('OTHH', 'HUB', 200, 1),

    -- MAJOR (30)
    ('CYUL', 'MAJOR', 100, 1),
    ('EBLG', 'MAJOR', 100, 1),
    ('EDDF', 'MAJOR', 100, 1),
    ('EGLL', 'MAJOR', 100, 1),
    ('EGSS', 'MAJOR', 100, 1),
    ('EHAM', 'MAJOR', 100, 1),
    ('ELLX', 'MAJOR', 100, 1),
    ('ENGM', 'MAJOR', 100, 1),
    ('KDFW', 'MAJOR', 100, 1),
    ('KIAH', 'MAJOR', 100, 1),
    ('KLAX', 'MAJOR', 100, 1),
    ('KMIA', 'MAJOR', 100, 1),
    ('KORD', 'MAJOR', 100, 1),
    ('KPAE', 'MAJOR', 100, 1),
    ('LEMD', 'MAJOR', 100, 1),
    ('LFPG', 'MAJOR', 100, 1),
    ('LIMC', 'MAJOR', 100, 1),
    ('MMMX', 'MAJOR', 100, 1),
    ('OMDB', 'MAJOR', 100, 1),
    ('RJAA', 'MAJOR', 100, 1),
    ('RKSI', 'MAJOR', 100, 1),
    ('SBGR', 'MAJOR', 100, 1),
    ('VABB', 'MAJOR', 100, 1),
    ('VHHH', 'MAJOR', 100, 1),
    ('VTBS', 'MAJOR', 100, 1),
    ('WSSS', 'MAJOR', 100, 1),
    ('YMML', 'MAJOR', 100, 1),
    ('YSSY', 'MAJOR', 100, 1),
    ('ZBAA', 'MAJOR', 100, 1),
    ('ZSPD', 'MAJOR', 100, 1),

    -- SPOKE (28)
    ('DNMM', 'SPOKE', 50, 1),
    ('EGBB', 'SPOKE', 50, 1),
    ('EGNX', 'SPOKE', 50, 1),
    ('FAOR', 'SPOKE', 50, 1),
    ('HAAB', 'SPOKE', 50, 1),
    ('HECA', 'SPOKE', 50, 1),
    ('HKJK', 'SPOKE', 50, 1),
    ('KLAS', 'SPOKE', 50, 1),
    ('KSTL', 'SPOKE', 50, 1),
    ('LEBL', 'SPOKE', 50, 1),
    ('LFBO', 'SPOKE', 50, 1),
    ('LFMN', 'SPOKE', 50, 1),
    ('LGAV', 'SPOKE', 50, 1),
    ('LHBP', 'SPOKE', 50, 1),
    ('LIPO', 'SPOKE', 50, 1),
    ('LKPR', 'SPOKE', 50, 1),
    ('LOWW', 'SPOKE', 50, 1),
    ('OEJN', 'SPOKE', 50, 1),
    ('OERK', 'SPOKE', 50, 1),
    ('OKKK', 'SPOKE', 50, 1),
    ('OMAA', 'SPOKE', 50, 1),
    ('OOMS', 'SPOKE', 50, 1),
    ('OPIS', 'SPOKE', 50, 1),
    ('OPKC', 'SPOKE', 50, 1),
    ('RJBB', 'SPOKE', 50, 1),
    ('SCEL', 'SPOKE', 50, 1),
    ('SEQM', 'SPOKE', 50, 1),
    ('UBBB', 'SPOKE', 50, 1)
ON DUPLICATE KEY UPDATE
    tier = VALUES(tier),
    pallet_capacity = VALUES(pallet_capacity),
    is_active = VALUES(is_active);
