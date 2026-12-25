# Qatar Airways Cargo VA — Database Schema Spec (`cargo_v2_*`)

> **Target DB:** Sandbox (`CA_DATABASE_URL` → `u848011415_qatari_sandbox`)  
> **Status:** Draft — finalizing table by table before writing `backend/migrations/002_cargo_v2.sql`.  
> **Retention Rule:** Single active `cargo_v2_pallets` table (no separate archive table). A cleanup command deletes `DELIVERED` or `EXPIRED` pallets older than **3 months from `created_at`**.  
> **Isolation:** All tables use the `cargo_v2_` prefix so legacy cargo tables are untouched.

---

## Tables Checklist
1. `cargo_v2_airports` — **LOCKED**
2. `cargo_v2_aircraft_profiles` — **LOCKED**
3. `cargo_v2_fleet` — **LOCKED**
4. `cargo_v2_product_tiers` — **LOCKED**
5. `cargo_v2_pallets` — **LOCKED**
6. `cargo_v2_manifests` — *drafted below, awaiting review*
7. `cargo_v2_manifest_items` — *pending*
8. `cargo_v2_pallet_events` — *pending*
9. `cargo_v2_settings` — *last (after all other tables)*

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
| `live_aircraft_id` | `INT UNSIGNED` | YES | `NULL` | UNIQUE | Optional link to existing `live_aircraft` / OryxGate ID for `LIVE` frames. |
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
| `asset_key` | `VARCHAR(64)` | NO | — | — | Key looked up in `backend/app/assets/cargo/` JSON mapping for image(s). |
| `deck_rule` | `ENUM('ANY', 'MAIN_ONLY')` | NO | `'ANY'` | — | `MAIN_ONLY` for horses, aerospace, energy, cars. |
| `slots_required` | `TINYINT UNSIGNED` | NO | `1` | — | Slots consumed per pallet (default `1`; future-proofs 2–4 slot oversized cargo). |
| `min_weight_kg` | `SMALLINT UNSIGNED` | NO | — | — | Minimum generated pallet weight in kg. |
| `max_weight_kg` | `SMALLINT UNSIGNED` | NO | — | — | Maximum generated pallet weight in kg. |
| `export_icaos` | `JSON` | YES | `NULL` | — | Optional list of preferred export origin ICAOs (`NULL` = any active airport). |
| `expiry_days` | `SMALLINT UNSIGNED` | YES | `NULL` | — | Days until pallet expires (`7` for `QR Fresh`, `NULL` = never expires). |
| `max_landing_fpm` | `SMALLINT UNSIGNED` | YES | `NULL` | — | Optional per-pallet max landing rate (e.g., `300`); `NULL` = TBD / no rule yet. |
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

Single shared pool of **all** pallets (both active and recently finished). A cleanup command deletes `DELIVERED` or `EXPIRED` rows **3 months after `created_at`** (no separate archive table needed).

| Column | Type | Null | Default | Key / Constraint | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `pallet_id` | `VARCHAR(32)` | NO | — | **PRIMARY KEY** | Unique ID (`<id_prefix><7 digits>`, e.g., `Qrlive1000001`). |
| `product_id` | `SMALLINT UNSIGNED` | NO | — | FK → `cargo_v2_product_tiers(id)` | Product tier for this pallet. |
| `image_id` | `VARCHAR(64)` | NO | — | — | Image ID mapped via `backend/app/assets/cargo/` JSON (allows specific visuals per pallet inside a tier). |
| `origin_icao` | `CHAR(4)` | NO | — | INDEX | Airport where the pallet originally spawned. |
| `current_location` | `VARCHAR(24)` | NO | — | INDEX | 4-letter airport ICAO (`OTHH`) when at a warehouse, OR `<REG>_<SLOT>` (`A7-BFA_M12`, `A7-BFA_L03`) when loaded on a deck. |
| `destination_icao` | `CHAR(4)` | NO | — | INDEX | Target final delivery airport. |
| `weight_kg` | `SMALLINT UNSIGNED` | NO | — | — | Pallet weight in kg. |
| `slots_required` | `TINYINT UNSIGNED` | NO | `1` | — | Deck slots consumed (default `1`). |
| `is_q_prime` | `TINYINT(1)` | NO | `0` | — | Optional rush priority modifier (`Q-Prime / VIC`). |
| `is_dangerous_goods` | `TINYINT(1)` | NO | `0` | — | Optional DG (`CAO`) modifier — forces `MAIN_ONLY` + NOTOC alert. |
| `status` | `ENUM('OPEN', 'RESERVED', 'IN_PLANE', 'DELIVERED', 'EXPIRED')` | NO | `'OPEN'` | INDEX | `OPEN`/`RESERVED`/`IN_PLANE` = active; `DELIVERED`/`EXPIRED` = retained 3 months then deleted. |
| `reserved_by_pilot_id` | `INT UNSIGNED` | YES | `NULL` | INDEX | Pilot holding reservation (max `60` pallets total per pilot). |
| `reserved_expires_at` | `DATETIME` | YES | `NULL` | INDEX | Reservation expiry (up to `7 days`). |
| `pirep_id` | `INT UNSIGNED` | YES | `NULL` | INDEX | Linked PIREP ID for the active leg (tracks takeoff/approval before unload). |
| `expires_at` | `DATETIME` | YES | `NULL` | INDEX | Optional cargo expiry from tier rule (`NULL` = never expires). |
| `delivered_at` | `DATETIME` | YES | `NULL` | — | Timestamp when delivered to `destination_icao`. |
| `created_at` | `DATETIME` | NO | `CURRENT_TIMESTAMP` | INDEX | Generation timestamp (also drives 3-month cleanup). |
| `updated_at` | `DATETIME` | NO | `CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP` | — | Last updated timestamp. |

### Indexes
- `PRIMARY KEY (pallet_id)`
- `INDEX idx_pallets_warehouse (current_location, status, destination_icao)`
- `INDEX idx_pallets_reserved (reserved_by_pilot_id, status, reserved_expires_at)`
- `INDEX idx_pallets_pirep (pirep_id)`
- `INDEX idx_pallets_expiry (status, expires_at)`
- `INDEX idx_pallets_cleanup (status, created_at)`

### Notes
- `status` includes `DELIVERED` and `EXPIRED` so finished rows stay queryable for 3 months in this single table, then get purged by the cleanup job using `idx_pallets_cleanup`.
- Prefix queries like `WHERE current_location LIKE 'A7-BFA_%'` use `idx_pallets_warehouse` natively.
- Dropping a pallet off early (where new airport `!= destination_icao`, after `pirep_id` is approved) sets `status = 'OPEN'`, `current_location = new_icao`, and `pirep_id = NULL`.
- Effective `deck_rule` is computed on the fly: `'MAIN_ONLY'` if `is_dangerous_goods = 1`, else `cargo_v2_product_tiers.deck_rule`.

---

## Table 6: `cargo_v2_manifests`

Tracks each cargo flight leg on a frame — route, pilot(s), mode (`LIVE`/`VIRTUAL`), total weight/pallets, `landing_fpm` (from OryxGate), linked PIREP/booking, and leg status.

| Column | Type | Null | Default | Key / Constraint | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `INT UNSIGNED` | NO | AUTO_INCREMENT | **PRIMARY KEY** | Manifest ID. |
| `fleet_id` | `INT UNSIGNED` | NO | — | FK → `cargo_v2_fleet(id)` | Aircraft flying this leg. |
| `mode` | `ENUM('LIVE', 'VIRTUAL')` | NO | `'VIRTUAL'` | INDEX | Mode snapshot for this leg (`LIVE` allows 2 pilots; `VIRTUAL` = 1 pilot). |
| `departure_pilot_id` | `INT UNSIGNED` | NO | — | INDEX | Primary / takeoff pilot (`pilots.id`). |
| `arrival_pilot_id` | `INT UNSIGNED` | NO | — | INDEX | Landing pilot (`pilots.id`; same as `departure_pilot_id` in `VIRTUAL`). |
| `origin_icao` | `CHAR(4)` | NO | — | INDEX | Departure airport ICAO. |
| `destination_icao` | `CHAR(4)` | NO | — | INDEX | Arrival airport ICAO. |
| `status` | `ENUM('LOADING', 'IN_FLIGHT', 'AWAITING_PIREP', 'COMPLETED', 'CANCELLED')` | NO | `'LOADING'` | INDEX | Lifecycle of this leg. |
| `total_pallets` | `SMALLINT UNSIGNED` | NO | `0` | — | Snapshot count of loaded pallets. |
| `total_weight_kg` | `INT UNSIGNED` | NO | `0` | — | Snapshot total payload in kg (also feeds SimBrief copy). |
| `has_notoc` | `TINYINT(1)` | NO | `0` | — | `1` if any pallet has `is_dangerous_goods = 1` or a NOTOC code. |
| `landing_fpm` | `SMALLINT UNSIGNED` | YES | `NULL` | — | Touchdown rate in fpm retrieved from OryxGate API. |
| `pirep_id` | `INT UNSIGNED` | YES | `NULL` | INDEX | Linked Crew Center PIREP ID (nullable until filed). |
| `departed_at` | `DATETIME` | YES | `NULL` | — | Takeoff timestamp. |
| `arrived_at` | `DATETIME` | YES | `NULL` | — | Landing / completion timestamp. |
| `created_at` | `DATETIME` | NO | `CURRENT_TIMESTAMP` | — | Manifest created timestamp. |
| `updated_at` | `DATETIME` | NO | `CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP` | — | Last updated timestamp. |

### Indexes
- `PRIMARY KEY (id)`
- `INDEX idx_manifests_fleet_status (fleet_id, status)`
- `INDEX idx_manifests_pilots (departure_pilot_id, arrival_pilot_id)`
- `INDEX idx_manifests_pirep (pirep_id)`

### Notes
- `has_notoc` makes it instant to show the NOTOC alert badge on dispatch boards without joining every pallet.
- In `VIRTUAL` mode, the backend enforces `arrival_pilot_id = departure_pilot_id`.
