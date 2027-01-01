# Qatar Airways Cargo VA — Database Schema Spec (`cargo_v2_*`)

> **Target DB:** Sandbox (`CA_DATABASE_URL` → `u848011415_qatari_sandbox`)  
> **Status:** Finalized (all 10 tables locked) — implemented in `backend/migrations/002_cargo_v2.sql`.  
> **Retention Rule:** Single `cargo_v2_pallets` table (no separate archive table). A cleanup command deletes `DELIVERED` or `EXPIRED` pallets older than **3 months from `COALESCE(delivered_at, updated_at)`**.  
> **Isolation:** All tables use the `cargo_v2_` prefix so legacy cargo tables are untouched.

---

## Tables Checklist
1. `cargo_v2_airports` — **LOCKED**
2. `cargo_v2_aircraft_profiles` — **LOCKED**
3. `cargo_v2_fleet` — **LOCKED** *(seeded with 31 real Qatar Airways Cargo B777Fs: `1 LIVE` `A7-BFA` + `30 VIRTUAL` `A7-BFB`–`A7-BFZ`, `A7-BTA`–`A7-BTD`, `A7-BTL`)*
4. `cargo_v2_product_tiers` — **LOCKED**
5. `cargo_v2_pallets` — **LOCKED**
6. `cargo_v2_manifests` — **LOCKED**
7. `cargo_v2_manifest_items` — **LOCKED**
8. `cargo_v2_pallet_events` — **LOCKED**
9. `cargo_v2_settings` — **LOCKED**
10. `cargo_v2_pallet_templates` — **LOCKED**

---

## Table 1: `cargo_v2_airports`

Minimal airport table. Coordinates, names, and country info come from the existing Python library (`backend/app/assets/airports.csv`).

| Column | Type | Null | Default | Key / Constraint | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `icao` | `CHAR(4)` | NO | — | **PRIMARY KEY** | 4-letter uppercase ICAO code (e.g., `OTHH`, `EGLL`, `KJFK`). |
| `tier` | `ENUM('HUB', 'MAJOR', 'SPOKE')` | NO | `'SPOKE'` | INDEX | Tier used for route gravity (`SPOKE ↔ SPOKE` blocked) and `OTHH` weighting. |
| `pallet_capacity` | `SMALLINT UNSIGNED` | NO | `30` | — | Hard cap on active (`OPEN` + `RESERVED`) pallets this airport warehouse can hold. |
| `is_active` | `TINYINT(1)` | NO | `1` | INDEX | `1` = eligible for cargo generation & routes, `0` = temporarily disabled. |
| `created_at` | `DATETIME` | NO | `CURRENT_TIMESTAMP` | — | When the airport was added. |
| `updated_at` | `DATETIME` | NO | `CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP` | — | Last update timestamp. |

### Indexes
- `PRIMARY KEY (icao)`
- `INDEX idx_airports_active_tier (is_active, tier)`

### Notes
- `OTHH` is the only `HUB` initially.
- Exact `pallet_capacity` per tier can be tuned later without schema changes.

---

## Table 2: `cargo_v2_aircraft_profiles`

Defines deck slot layouts and weight limits per freighter model. Stage 1 seeds **B77F** only (`27` Main Deck + `10` Lower Deck = `37` slots). Adding future aircraft types only requires inserting a new row here.

| Column | Type | Null | Default | Key / Constraint | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `type_icao` | `VARCHAR(8)` | NO | — | **PRIMARY KEY** | ICAO aircraft type code (e.g., `B77L` / `B77F`). |
| `display_name` | `VARCHAR(64)` | NO | — | — | Human-readable model name (e.g., `Boeing 777F`). |
| `main_deck_slots` | `SMALLINT UNSIGNED` | NO | — | — | Number of Main Deck pallet slots (`27` for B77F). |
| `lower_deck_slots` | `SMALLINT UNSIGNED` | NO | — | — | Number of Lower Deck (belly) pallet slots (`10` for B77F). |
| `max_payload_kg` | `INT UNSIGNED` | NO | — | — | Maximum cargo payload in kg (`102000` for B77F). |
| `max_range_nm` | `SMALLINT UNSIGNED` | NO | — | — | Operational max range in nautical miles (e.g., `4970`). |
| `is_active` | `TINYINT(1)` | NO | `1` | — | `1` = enabled, `0` = hidden/disabled. |
| `created_at` | `DATETIME` | NO | `CURRENT_TIMESTAMP` | — | Created timestamp. |
| `updated_at` | `DATETIME` | NO | `CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP` | — | Last updated timestamp. |

### Indexes
- `PRIMARY KEY (type_icao)`

### Notes
- Using `type_icao` as PK keeps joins human-readable (`B77F`).
- Slot IDs (`MD-01`..`MD-27`, `LD-01`..`LD-10`) are generated dynamically from `main_deck_slots` / `lower_deck_slots` (no JSON column needed in DB).

---

## Table 3: `cargo_v2_fleet`

Tracks every Cargo airframe — both **`LIVE`** (~5 max, linked to real IF Live fleet planes via OryxGate) and **`VIRTUAL`** (25–28 predefined virtual B77F frames). All frames start at `OTHH`. Upgrading a `VIRTUAL` frame to `LIVE` is just updating `mode` and attaching `live_aircraft_id`.

| Column | Type | Null | Default | Key / Constraint | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `INT UNSIGNED` | NO | AUTO_INCREMENT | **PRIMARY KEY** | Internal frame ID. |
| `registration` | `VARCHAR(12)` | NO | — | **UNIQUE** | Tail registration (e.g., `A7-BFA`, `A7-VFA`). |
| `type_icao` | `VARCHAR(8)` | NO | — | FK → `cargo_v2_aircraft_profiles(type_icao)` | Aircraft model (`B77F`). |
| `mode` | `ENUM('LIVE', 'VIRTUAL', 'RETIRED')` | NO | `'VIRTUAL'` | INDEX | `LIVE` = 2 pilots/leg allowed; `VIRTUAL` = 1 pilot/leg; `RETIRED` = inactive. |
| `live_aircraft_id` | `VARCHAR(36)` | YES | `NULL` | UNIQUE | Optional link to IF v3 / OryxGate persistent aircraft UUID for `LIVE` frames. |
| `current_icao` | `CHAR(4)` | NO | `'OTHH'` | INDEX | Current parked airport ICAO. |
| `status` | `ENUM('READY', 'CLAIMED', 'IN_FLIGHT', 'MAINTENANCE')` | NO | `'READY'` | INDEX | Current operational status of the frame. |
| `claimed_by_pilot_id` | `INT UNSIGNED` | YES | `NULL` | INDEX | Primary/departure pilot who currently claimed the frame (`NULL` when `READY`). |
| `claimed_by_copilot_id` | `INT UNSIGNED` | YES | `NULL` | INDEX | Optional co-pilot / arrival pilot on the same claim (used in `LIVE` mode). |
| `claimed_at` | `DATETIME` | YES | `NULL` | — | When the frame was claimed. |
| `claim_expires_at` | `DATETIME` | YES | `NULL` | INDEX | Auto-release deadline (`6h` at `OTHH`, `12h` outside `OTHH`). |
| `created_at` | `DATETIME` | NO | `CURRENT_TIMESTAMP` | — | Created timestamp. |
| `updated_at` | `DATETIME` | NO | `CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP` | — | Last updated timestamp. |

### Indexes
- `PRIMARY KEY (id)`
- `UNIQUE KEY uq_fleet_registration (registration)`
- `UNIQUE KEY uq_fleet_live_aircraft (live_aircraft_id)`
- `INDEX idx_fleet_ready (mode, status, current_icao)`
- `INDEX idx_fleet_claim_expiry (status, claim_expires_at)`

### Notes
- `claimed_by_pilot_id` and `claimed_by_copilot_id` reference `pilots.id` (no hard FK constraint so we never alter/lock the legacy `pilots` table).
- `live_aircraft_id` is nullable and unique so a real Live plane can never be attached to two cargo frames at once.
- Flight hours & leg counts are computed from PIREPs / `cargo_v2_manifests` instead of duplicated here.

---

## Table 4: `cargo_v2_product_tiers`

The **12 Qatar Airways Cargo product tiers**. Drives Pallet ID generation (`Qrlive1000001`), weight ranges, deck rules, expiry rules, spawn weighting, optional landing limits, and image asset lookup (via `backend/app/assets/cargo/`).

| Column | Type | Null | Default | Key / Constraint | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `SMALLINT UNSIGNED` | NO | AUTO_INCREMENT | **PRIMARY KEY** | Product tier ID. |
| `id_prefix` | `VARCHAR(24)` | NO | — | **UNIQUE** | Unique slug & Pallet ID prefix (e.g., `Qrlive`, `Qrfresh`). |
| `name` | `VARCHAR(64)` | NO | — | — | Display name (e.g., `QR Live`, `QR Fresh`). |
| `next_seq` | `INT UNSIGNED` | NO | `1000001` | — | Next 7-digit counter for pallet IDs (`Qrlive1000001`, `Qrlive1000002`, …). |
| `asset_key` | `VARCHAR(64)` | NO | — | — | Tier default image stem inside `backend/app/assets/cargo/` (direct folder scan — no JSON mapping file). |
| `deck_rule` | `ENUM('ANY', 'MAIN_ONLY')` | NO | `'ANY'` | — | `MAIN_ONLY` for horses, aerospace, energy, cars. |
| `slots_required` | `TINYINT UNSIGNED` | NO | `1` | — | Slots consumed per pallet (default `1`; future-proofs 2–4 slot oversized cargo). |
| `min_weight_kg` | `SMALLINT UNSIGNED` | NO | — | — | Minimum generated pallet weight in kg. |
| `max_weight_kg` | `SMALLINT UNSIGNED` | NO | — | — | Maximum generated pallet weight in kg. |
| `export_icaos` | `JSON` | YES | `NULL` | — | Optional list of preferred export origin ICAOs (`NULL` = any active airport). |
| `expiry_days` | `SMALLINT UNSIGNED` | YES | `NULL` | — | Days until pallet expires (`7` for `QR Fresh`, `NULL` = never expires). |
| `max_landing_fpm` | `SMALLINT UNSIGNED` | YES | `NULL` | — | Per-tier max landing rate (`500` universal law; stricter overrides: `QR TechLift = 250`, `QR EnergyLift = 350`). |
| `notoc_code` | `VARCHAR(16)` | YES | `NULL` | — | Optional special cargo / NOTOC code (e.g., `AVI`, `PIL`, `PER`). |
| `spawn_weight` | `SMALLINT UNSIGNED` | NO | `10` | — | Relative spawn weight (auto-normalized across active tiers; UI can show `%`). |
| `is_active` | `TINYINT(1)` | NO | `1` | — | Staff toggle: `1` = enabled for generation, `0` = paused. |
| `created_at` | `DATETIME` | NO | `CURRENT_TIMESTAMP` | — | Created timestamp. |
| `updated_at` | `DATETIME` | NO | `CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP` | — | Last updated timestamp. |

### Indexes
- `PRIMARY KEY (id)`
- `UNIQUE KEY uq_products_prefix (id_prefix)`

### Notes
- `next_seq` should be incremented atomically (`SELECT ... FOR UPDATE`) when generating a batch so two concurrent runs never collide on the same `pallet_id`.
- `export_icaos` is nullable — if `NULL`, the generator picks from any active airport.

---

## Table 5: `cargo_v2_pallets`

Single shared pool of **all** pallets (both active and recently finished). A cleanup command deletes `DELIVERED` or `EXPIRED` rows **3 months after `COALESCE(delivered_at, updated_at)`** (no separate archive table needed).

| Column | Type | Null | Default | Key / Constraint | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `pallet_id` | `VARCHAR(32)` | NO | — | **PRIMARY KEY** | Unique ID (`<id_prefix><7 digits>`, e.g., `Qrlive1000001`). |
| `product_id` | `SMALLINT UNSIGNED` | NO | — | FK → `cargo_v2_product_tiers(id)` | Product tier for this pallet. |
| `template_id` | `INT UNSIGNED` | YES | `NULL` | FK → `cargo_v2_pallet_templates(id)` | Optional template linking to specific item name & image. |
| `image_id` | `VARCHAR(64)` | NO | — | — | Filename (e.g., `qr_drive_01.webp`) or stem (`qr_drive_01`) inside `backend/app/assets/cargo/`. No JSON map needed. |
| `origin_icao` | `CHAR(4)` | NO | — | INDEX | Airport where the pallet originally spawned. |
| `current_icao` | `CHAR(4)` | YES | `NULL` | INDEX | 4-letter airport ICAO when at a warehouse (`OPEN`/`RESERVED`), or `NULL` when loaded on a deck (`IN_PLANE`). |
| `current_fleet_id` | `INT UNSIGNED` | YES | `NULL` | FK → `cargo_v2_fleet(id)` | Aircraft holding this pallet when `status = 'IN_PLANE'`. |
| `current_slot_code` | `VARCHAR(16)` | YES | `NULL` | UNIQUE with `current_fleet_id` | Standardized deck slot code (`MD-01`..`MD-27`, `LD-01`..`LD-10`) when `status = 'IN_PLANE'`. |
| `destination_icao` | `CHAR(4)` | NO | — | INDEX | Target final delivery airport. |
| `weight_kg` | `SMALLINT UNSIGNED` | NO | — | — | Pallet weight in kg. |
| `slots_required` | `TINYINT UNSIGNED` | NO | `1` | — | Deck slots consumed (default `1`). |
| `is_q_prime` | `TINYINT(1)` | NO | `0` | — | Optional rush priority modifier (`Q-Prime / VIC`). |
| `is_dangerous_goods` | `TINYINT(1)` | NO | `0` | — | Optional DG (`CAO`) modifier — forces `MAIN_ONLY` + NOTOC alert. |
| `status` | `ENUM('OPEN', 'RESERVED', 'IN_PLANE', 'DELIVERED', 'EXPIRED')` | NO | `'OPEN'` | INDEX | `OPEN`/`RESERVED`/`IN_PLANE` = active; `DELIVERED`/`EXPIRED` = retained 3 months then deleted. |
| `reserved_by_pilot_id` | `INT UNSIGNED` | YES | `NULL` | INDEX | Pilot holding reservation (max `60` pallets total per pilot). |
| `reserved_expires_at` | `DATETIME` | YES | `NULL` | INDEX | Reservation expiry (up to `7 days`). |
| `current_manifest_id` | `INT UNSIGNED` | YES | `NULL` | FK → `cargo_v2_manifests(id)` | Active leg manifest when `status = 'IN_PLANE'` (links cleanly to both PIREPs on split `LIVE` legs). |
| `expires_at` | `DATETIME` | YES | `NULL` | INDEX | Optional cargo expiry from tier rule (`NULL` = never expires). |
| `delivered_at` | `DATETIME` | YES | `NULL` | INDEX | Timestamp when delivered to `destination_icao`. |
| `created_at` | `DATETIME` | NO | `CURRENT_TIMESTAMP` | — | Generation timestamp. |
| `updated_at` | `DATETIME` | NO | `CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP` | INDEX | Last updated timestamp (also used with `delivered_at` for 3-month cleanup). |

### Indexes
- `PRIMARY KEY (pallet_id)`
- `UNIQUE KEY uq_pallets_fleet_slot (current_fleet_id, current_slot_code)`
- `INDEX idx_pallets_warehouse (current_icao, status, destination_icao)`
- `INDEX idx_pallets_reserved (reserved_by_pilot_id, status, reserved_expires_at)`
- `INDEX idx_pallets_manifest (current_manifest_id)`
- `INDEX idx_pallets_expiry (status, expires_at)`
- `INDEX idx_pallets_cleanup (status, delivered_at, updated_at)`

### Notes
- `status` includes `DELIVERED` and `EXPIRED` so finished rows stay queryable for 3 months in this single table, then get purged using `COALESCE(delivered_at, updated_at)`.
- Dropping a pallet off early (where new airport `!= destination_icao`, after PIREP approval) sets `status = 'OPEN'`, `current_icao = new_icao`, `current_fleet_id = NULL`, `current_slot_code = NULL`, and `current_manifest_id = NULL`.
- Effective `deck_rule` is computed on the fly: `'MAIN_ONLY'` if `is_dangerous_goods = 1`, else `cargo_v2_product_tiers.deck_rule`.

---

## Table 6: `cargo_v2_manifests`

Tracks each cargo flight leg on a frame — route, pilot(s), mode (`LIVE`/`VIRTUAL`), total weight/pallets, `landing_fpm` (from OryxGate), linked PIREP/booking, and leg status.

| Column | Type | Null | Default | Key / Constraint | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `INT UNSIGNED` | NO | AUTO_INCREMENT | **PRIMARY KEY** | Manifest ID. |
| `schedule_id` | `VARCHAR(64)` | NO | — | **UNIQUE** | IF v3 `Schedule.id` (UUID) for `LIVE`, or generated local ID (e.g., `v-sch-00001`) for `VIRTUAL`. |
| `fleet_id` | `INT UNSIGNED` | NO | — | FK → `cargo_v2_fleet(id)` | Aircraft flying this leg. |
| `mode` | `ENUM('LIVE', 'VIRTUAL')` | NO | `'VIRTUAL'` | INDEX | Mode snapshot for this leg (`LIVE` allows 2 pilots; `VIRTUAL` = 1 pilot). |
| `departure_pilot_id` | `INT UNSIGNED` | NO | — | INDEX | Primary / takeoff pilot (`pilots.id`). |
| `arrival_pilot_id` | `INT UNSIGNED` | NO | — | INDEX | Landing pilot (`pilots.id`; same as `departure_pilot_id` in `VIRTUAL`). |
| `origin_icao` | `CHAR(4)` | NO | — | INDEX | Departure airport ICAO. |
| `destination_icao` | `CHAR(4)` | NO | — | INDEX | Arrival airport ICAO. |
| `status` | `ENUM('LOADING', 'IN_FLIGHT', 'AWAITING_PIREP', 'COMPLETED', 'CANCELLED')` | NO | `'LOADING'` | INDEX | Lifecycle of this leg. |
| `total_pallets` | `SMALLINT UNSIGNED` | NO | `0` | — | Frozen snapshot count of pallets on this leg (survives 3-month cleanup). |
| `total_weight_kg` | `INT UNSIGNED` | NO | `0` | — | Frozen snapshot payload in kg (survives 3-month cleanup; feeds SimBrief copy). |
| `has_notoc` | `TINYINT(1)` | NO | `0` | — | Frozen snapshot: `1` if any DG/NOTOC pallet was carried on this leg. |
| `landing_fpm` | `SMALLINT UNSIGNED` | YES | `NULL` | — | Always stored as positive magnitude `abs(landing_fpm)` (e.g. `283`). Pilot-submitted or locked from IF PublicApi v3 on PIREP submit. |
| `time_score` | `DECIMAL(3,2)` | YES | `NULL` | — | Delivery SLA score (`0.00–2.50`) computed on PIREP approval for pallets where `pallet.destination_icao == manifest.destination_icao` (`(pass / dest_total) * 2.5`; `NULL` if 0 due pallets). |
| `landing_score` | `DECIMAL(3,2)` | YES | `NULL` | — | Landing score (`0.00–2.50`) computed for **every** pallet on the manifest (`(pass / total) * 2.5`; `NULL` if `0` pallets or `landing_fpm` is `NULL`). |
| `reputation_score` | `DECIMAL(3,2)` | YES | `NULL` | — | Combined manifest Cargo Reputation rating (`0.00–5.00` = `time_score + landing_score`; `NULL` if either component is `NULL`). |
| `departure_pirep_id` | `INT UNSIGNED` | YES | `NULL` | INDEX | Captain / departure pilot's PIREP ID. |
| `arrival_pirep_id` | `INT UNSIGNED` | YES | `NULL` | INDEX | Optional co-pilot / arrival pilot's PIREP ID (`LIVE` split legs only). |
| `departed_at` | `DATETIME` | YES | `NULL` | — | Set when pilot clicks **Confirm Load / Depart** (or synced from OryxGate event). |
| `arrived_at` | `DATETIME` | YES | `NULL` | — | Landing / completion timestamp. |
| `created_at` | `DATETIME` | NO | `CURRENT_TIMESTAMP` | — | Manifest created timestamp. |
| `updated_at` | `DATETIME` | NO | `CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP` | — | Last updated timestamp. |

### Indexes
- `PRIMARY KEY (id)`
- `UNIQUE KEY uq_manifests_schedule (schedule_id)`
- `INDEX idx_manifests_fleet_status (fleet_id, status)`
- `INDEX idx_manifests_pilots (departure_pilot_id, arrival_pilot_id)`
- `INDEX idx_manifests_pireps (departure_pirep_id, arrival_pirep_id)`

### Notes
- `total_pallets`, `total_weight_kg`, and `has_notoc` are frozen when the leg departs/completes so historical manifest stats remain accurate after the 3-month pallet cleanup.
- Lifecycle & multi-stop rules live in `docs/cargo-system-plan.md`.

---

## Table 7: `cargo_v2_manifest_items`

Links individual pallets (`cargo_v2_pallets`) to a flight leg (`cargo_v2_manifests`) with the exact deck slot position and the per-pallet landing rule outcome.

| Column | Type | Null | Default | Key / Constraint | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `INT UNSIGNED` | NO | AUTO_INCREMENT | **PRIMARY KEY** | Row ID. |
| `manifest_id` | `INT UNSIGNED` | NO | — | FK → `cargo_v2_manifests(id)` | Flight leg manifest. |
| `pallet_id` | `VARCHAR(32)` | NO | — | FK → `cargo_v2_pallets(pallet_id)` **ON DELETE CASCADE** | Individual pallet carried on this leg. |
| `slot_code` | `VARCHAR(16)` | NO | — | — | Deck slot on the aircraft (e.g., `MD-01`..`MD-27`, `LD-01`..`LD-10`). |
| `slots_required` | `TINYINT UNSIGNED` | NO | `1` | — | Slots consumed (default `1`; future oversized cargo). |
| `unloaded_action` | `ENUM('ONBOARD', 'DELIVERED', 'DROPPED_OPEN', 'CARRIED_OVER')` | NO | `'ONBOARD'` | — | What happened to this pallet at the end of the leg. |
| `landing_check` | `ENUM('PENDING', 'PASS', 'FAIL', 'NOT_SET')` | NO | `'NOT_SET'` | — | Per-pallet landing rule result evaluated on PIREP submit/approval (`abs(landing_fpm) <= max_landing_fpm`, universal `500 fpm` fallback). |
| `time_check` | `ENUM('PENDING', 'PASS', 'FAIL', 'NOT_SET')` | NO | `'NOT_SET'` | — | Per-pallet delivery SLA result computed on PIREP approval **only** for pallets reaching their destination (`Q-Prime <= 3d`, `Standard <= 7d`, configurable in `cargo_v2_settings`). Transit pallets stay `'NOT_SET'`. |
| `created_at` | `DATETIME` | NO | `CURRENT_TIMESTAMP` | — | When pallet was added to this manifest. |

### Indexes
- `PRIMARY KEY (id)`
- `UNIQUE KEY uq_manifest_pallet (manifest_id, pallet_id)`
- `UNIQUE KEY uq_manifest_slot (manifest_id, slot_code)`
- `INDEX idx_manifest_items_pallet (pallet_id)`

### Notes
- `uq_manifest_slot` prevents two pallets from colliding on the same slot on the same leg.
- `ON DELETE CASCADE` on `pallet_id` automatically removes rows when the 3-month cleanup deletes finished pallets.

---

## Table 8: `cargo_v2_pallet_events`

Audit log of pallet lifecycle events (generated, reserved, loaded, moved slot, departed, dropped back to `OPEN`, delivered, expired).

| Column | Type | Null | Default | Key / Constraint | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `BIGINT UNSIGNED` | NO | AUTO_INCREMENT | **PRIMARY KEY** | Event ID. |
| `pallet_id` | `VARCHAR(32)` | NO | — | FK → `cargo_v2_pallets(pallet_id)` **ON DELETE CASCADE** | Pallet affected. |
| `event_type` | `ENUM('GENERATED', 'RESERVED', 'RESERVATION_RELEASED', 'LOADED', 'MOVED_SLOT', 'UNLOADED_OPEN', 'DEPARTED', 'DELIVERED', 'EXPIRED')` | NO | — | INDEX | Event action. |
| `actor_pilot_id` | `INT UNSIGNED` | YES | `NULL` | INDEX | Pilot who triggered the event (`NULL` for system/generator). |
| `manifest_id` | `INT UNSIGNED` | YES | `NULL` | INDEX | Related manifest ID, if any. |
| `from_location` | `VARCHAR(24)` | YES | `NULL` | — | Previous location (`OTHH` or `A7-BFA_MD-05`). |
| `to_location` | `VARCHAR(24)` | YES | `NULL` | — | New location (`OTHH` or `A7-BFA_MD-05`). |
| `note` | `VARCHAR(255)` | YES | `NULL` | — | Optional short note (e.g., reason / auto-expiry). |
| `created_at` | `DATETIME` | NO | `CURRENT_TIMESTAMP` | INDEX | Event timestamp. |

### Indexes
- `PRIMARY KEY (id)`
- `INDEX idx_events_pallet (pallet_id, created_at)`
- `INDEX idx_events_type_time (event_type, created_at)`

### Notes
- `ON DELETE CASCADE` on `pallet_id` automatically cleans up events when the 3-month cleanup deletes finished pallets.

---

## Table 9: `cargo_v2_settings`

Key/value table for staff-managed cargo generation and operational controls (matches OryxOps' existing `live_settings` pattern so new settings never need a schema migration).

| Column | Type | Null | Default | Key / Constraint | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `setting_key` | `VARCHAR(64)` | NO | — | **PRIMARY KEY** | Setting identifier (e.g., `generation_enabled`, `hub_destination_weight`). |
| `setting_value` | `VARCHAR(255)` | NO | — | — | Stored value (parsed by backend as bool/int/float/string). |
| `description` | `VARCHAR(255)` | YES | `NULL` | — | Plain-English explanation shown in the admin panel. |
| `updated_by_pilot_id` | `INT UNSIGNED` | YES | `NULL` | — | Last staff member who updated this setting. |
| `updated_at` | `DATETIME` | NO | `CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP` | — | Last updated timestamp. |

### Initial Seeded Keys (Draft)
| `setting_key` | Default | Purpose |
| :--- | :--- | :--- |
| `generation_enabled` | `1` | Global pause (`0`) / resume (`1`) for automatic pallet generation |
| `generation_interval_minutes` | `60` | How often the generator runs |
| `batch_size_min` | `5` | Minimum pallets per spawned batch |
| `batch_size_max` | `10` | Maximum pallets per spawned batch |
| `max_batches_per_run` | `3` | Hard cap on batches created per generator run |
| `global_active_pallet_cap` | `1000` | Global cap on active (`OPEN` + `RESERVED` + `IN_PLANE`) pallets |
| `hub_destination_weight` | `0.45` | Probability bias (`0.0`–`1.0`) toward routing spawned pallets to `OTHH` |
| `min_route_distance_nm` | `500` | Minimum allowed generated route distance |
| `max_route_distance_nm` | `4800` | Maximum allowed generated route distance |
| `max_reserved_pallets_per_pilot` | `60` | Max pallets a pilot can reserve at once |
| `reservation_ttl_days` | `7` | Max reservation hold duration in days |
| `claim_timeout_othh_hours` | `6` | Auto-release timer when frame is claimed at `OTHH` |
| `claim_timeout_outstation_hours` | `12` | Auto-release timer when frame is claimed outside `OTHH` |
| `retention_months` | `3` | Months after `COALESCE(delivered_at, updated_at)` before `DELIVERED`/`EXPIRED` pallets are deleted |
| `q_prime_spawn_chance` | `0.10` | Probability (`0.0`–`1.0`) a generated pallet gets the `Q-Prime (VIC)` rush tag |
| `dg_spawn_chance` | `0.05` | Probability (`0.0`–`1.0`) a generated pallet gets the `Dangerous Goods (CAO)` tag |
| `reputation_qprime_days` | `3` | Q-Prime delivery SLA (days from generation) for positive `time_score` |
| `reputation_standard_days` | `7` | Standard (non-Q-Prime) delivery SLA (days from generation) for positive `time_score` |

### Indexes
- `PRIMARY KEY (setting_key)`

---

## Table 10: `cargo_v2_pallet_templates`

Lookup table of individual cargo item names connected to a product tier and image ID, so the generator simply picks an active template when spawning pallets — and staff can add/edit/pause items from `/cargo/admin`.

| Column | Type | Null | Default | Key / Constraint | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `INT UNSIGNED` | NO | AUTO_INCREMENT | **PRIMARY KEY** | Template ID. |
| `product_id` | `SMALLINT UNSIGNED` | NO | — | FK → `cargo_v2_product_tiers(id)` | Parent product tier (e.g., `QR Live`, `QR Aerospace`). |
| `display_name` | `VARCHAR(100)` | NO | — | — | Specific item name (e.g., `Rolls-Royce Trent 7000`, `Dutch Cut Flowers`). |
| `image_id` | `VARCHAR(64)` | NO | — | — | Filename (e.g., `qr_drive_01.webp`) or stem (`qr_drive_01`) picked from `backend/app/assets/cargo/` in Cargo Admin. |
| `deck_rule` | `ENUM('ANY', 'MAIN_ONLY')` | YES | `NULL` | — | Optional override (`NULL` = inherit from `cargo_v2_product_tiers`). |
| `slots_required` | `TINYINT UNSIGNED` | YES | `NULL` | — | Optional override (`NULL` = inherit from tier). |
| `min_weight_kg` | `SMALLINT UNSIGNED` | YES | `NULL` | — | Optional override (`NULL` = inherit from tier). |
| `max_weight_kg` | `SMALLINT UNSIGNED` | YES | `NULL` | — | Optional override (`NULL` = inherit from tier). |
| `export_icaos` | `JSON` | YES | `NULL` | — | Optional override of preferred origin ICAOs (`NULL` = inherit from tier). |
| `is_active` | `TINYINT(1)` | NO | `1` | INDEX | `1` = eligible for spawning, `0` = paused by staff. |
| `created_at` | `DATETIME` | NO | `CURRENT_TIMESTAMP` | — | Created timestamp. |
| `updated_at` | `DATETIME` | NO | `CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP` | — | Last updated timestamp. |

### Indexes
- `PRIMARY KEY (id)`
- `INDEX idx_templates_product_active (product_id, is_active)`
