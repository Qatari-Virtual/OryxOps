-- =============================================================================
-- Qatar Airways Cargo VA — Seed: LIVE B77F Fleet + 24 Pallet Templates
-- Target DB: Sandbox (CA_DATABASE_URL -> u848011415_qatari_sandbox)
-- Note: VIRTUAL aircraft will be added via the Cargo Admin UI later.
-- =============================================================================

-- 1. LIVE B77F Frame (from OryxGate /api/v1/fleet/live)
INSERT IGNORE INTO cargo_v2_fleet
    (registration, type_icao, mode, live_aircraft_id, current_icao, status)
VALUES
    ('A7-BFA', 'B77F', 'LIVE', '3fde48c3-14ee-440a-ade7-224b44c1ec83', 'OTHH', 'READY');

-- 2. 24 Pallet Templates (2 per tier x 12 tiers)
INSERT IGNORE INTO cargo_v2_pallet_templates (product_id, display_name, image_id, is_active)
SELECT p.id, t.display_name, t.image_id, 1
FROM (
    SELECT 'Qrgeneral'     AS id_prefix, 'General Freight Pallet'          AS display_name, 'qr_general_01'     AS image_id UNION ALL
    SELECT 'Qrgeneral',                  'Retail Goods Crate',                              'qr_general_02'                 UNION ALL
    SELECT 'Qrfresh',                    'Dutch Cut Flowers',                               'qr_fresh_01'                   UNION ALL
    SELECT 'Qrfresh',                    'Chilled Seafood & Produce',                       'qr_fresh_02'                   UNION ALL
    SELECT 'Qrpharma',                   'Envirotainer Vaccines',                           'qr_pharma_01'                  UNION ALL
    SELECT 'Qrpharma',                   'Temperature-Controlled Medicine',                 'qr_pharma_02'                  UNION ALL
    SELECT 'Qrcourier',                  'Express Parcel Cage',                             'qr_courier_01'                 UNION ALL
    SELECT 'Qrcourier',                  'E-Commerce Air Pallet',                           'qr_courier_02'                 UNION ALL
    SELECT 'Qrmail',                     'International Postal Sacks',                      'qr_mail_01'                    UNION ALL
    SELECT 'Qrmail',                     'Diplomatic Mail Container',                       'qr_mail_02'                    UNION ALL
    SELECT 'Qrtechlift',                 'AI Server Rack',                                  'qr_techlift_01'                UNION ALL
    SELECT 'Qrtechlift',                 'Semiconductor Wafer Crate',                       'qr_techlift_02'                UNION ALL
    SELECT 'Qrsecurelift',               'High-Value Armored Vault',                        'qr_securelift_01'              UNION ALL
    SELECT 'Qrsecurelift',               'Flagship Electronics Lockbox',                    'qr_securelift_02'              UNION ALL
    SELECT 'Qrmasterpiece',              'Fine Art Museum Crate',                           'qr_masterpiece_01'             UNION ALL
    SELECT 'Qrmasterpiece',              'Climate-Sealed Sculpture Crate',                  'qr_masterpiece_02'             UNION ALL
    SELECT 'Qrlive',                     'Racehorse Air Stall',                             'qr_live_01'                    UNION ALL
    SELECT 'Qrlive',                     'Livestock Transport Pen',                         'qr_live_02'                    UNION ALL
    SELECT 'Qraerospace',                'Rolls-Royce Jet Engine',                          'qr_aerospace_01'               UNION ALL
    SELECT 'Qraerospace',                'AOG Avionics Spare Crate',                        'qr_aerospace_02'               UNION ALL
    SELECT 'Qrenergylift',               'Industrial Turbine Skids',                        'qr_energylift_01'              UNION ALL
    SELECT 'Qrenergylift',               'Oil & Gas Transformer Crate',                     'qr_energylift_02'              UNION ALL
    SELECT 'Qrdrive',                    'Supercar Air Deck Rack',                          'qr_drive_01'                   UNION ALL
    SELECT 'Qrdrive',                    'Luxury SUV Transport Frame',                      'qr_drive_02'
) t
JOIN cargo_v2_product_tiers p ON p.id_prefix = t.id_prefix
WHERE NOT EXISTS (
    SELECT 1 FROM cargo_v2_pallet_templates existing
    WHERE existing.image_id = t.image_id
);
