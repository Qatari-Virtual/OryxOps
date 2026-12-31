# Qatar Amiri Flight & Qatar Executive — Database Schema Spec (`vip_*`)

> **Target DB:** Isolated operations database (`CA_DATABASE_URL`, alongside `cargo_v2_*` tables — never altering legacy `pilots`, `ranks`, `pireps`, or `cargo_v2_*`).  
> **Migration File:** `backend/migrations/007_vip_ops.sql` *(follows `006_cargo_v2_multileg_chains.sql`)*.  
> **Retention Rule:** Completed/cancelled assignments and child leg/feedback rows retain snapshot metrics (`total_legs`, `total_nm`, `smoothness_score`) and purge raw transient logs if configured (`retention_months = 3`).  
> **Reference:** Verified against [`docs/db-schema-reference.txt`](db-schema-reference.txt) for `pilots.id`, `ranks`, `pireps.id`, and `pireps.status`.

---

## Tables Checklist
1. `vip_fbo_airports` — Diplomatic terminals, VIP hubs, Executive FBOs & approved Tech/Fuel Stops
2. `vip_aircraft_profiles` — Operating limits, range, `Heavy` callsign flag, and minimum rank access (`A319`, `A332`, `B748`, `CL35`, `A318`, `B737`)
3. `vip_fleet` — Persistent Amiri & Executive tails (`LIVE`, `VIRTUAL`, `RETIRED`), parked ICAO & live claim locks
4. `vip_contracts` — Pre-generated, AI-enriched, or staff-crafted State Tours, Client Charters & Empty-Leg Repos
5. `vip_assignments` — Pilot's active or historical claimed VIP mission (with convoy pairing & Smoothness totals)
6. `vip_assignment_legs` — Per-leg state machine (including pilot-chosen tech/fuel stops, landing FPM & PIREP sync)
7. `vip_feedback` — In-app post-flight micro-feedback replacing the 20-day Google Form
8. `vip_settings` — Staff-tunable runtime configuration (`vip_settings` matches `cargo_v2_settings` / `live_settings`)

---

## Table 1: `vip_fbo_airports`

Tracks approved VIP terminals, FBOs, diplomatic destinations, and refueling tech-stop airports. Coordinates, city names, and country metadata resolve from `backend/app/assets/airports.csv`.

| Column | Type | Null | Default | Key / Constraint | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `icao` | `CHAR(4)` | NO | — | **PRIMARY KEY** | 4-letter uppercase ICAO (e.g., `OTHH`, `LFPB`, `LSGG`, `LPLA`). |
| `category` | `ENUM('AMIRI_HUB', 'FBO_HUB', 'DIPLOMATIC', 'TECH_STOP')` | NO | `'DIPLOMATIC'` | INDEX | Role in route & fuel-stop generation. |
| `fbo_name` | `VARCHAR(96)` | YES | `NULL` | — | VIP terminal / FBO handler (e.g., `Amiri Terminal West`, `Jetex LFPB`, `Farnborough Tag FBO`). |
| `parking_notes` | `VARCHAR(255)` | YES | `NULL` | — | Specific stand/apron instructions shown on the Trip Dossier (*never main gates*). |
| `region` | `ENUM('ME', 'EU', 'NA', 'SA', 'APAC', 'AF')` | NO | `'ME'` | INDEX | Geographic grouping for regional Executive FBO balance and summit shuttles. |
| `supports_amiri` | `TINYINT(1)` | NO | `1` | — | `1` = valid Amiri destination/stop. |
| `supports_executive` | `TINYINT(1)` | NO | `1` | — | `1` = valid Executive destination/FBO. |
| `is_tech_stop` | `TINYINT(1)` | NO | `0` | INDEX | `1` = offered in the Amiri/Executive Fuel-Stop Picker (`LPLA`, `EINN`, `BIKF`, `CYQX`, `LCLK`, `EGPK`). |
| `is_active` | `TINYINT(1)` | NO | `1` | INDEX | `1` = active for generation & dispatch, `0` = disabled. |
| `created_at` | `DATETIME` | NO | `CURRENT_TIMESTAMP` | — | Created timestamp. |
| `updated_at` | `DATETIME` | NO | `CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP` | — | Last update timestamp. |

### Indexes
- `PRIMARY KEY (icao)`
- `INDEX idx_vip_airports_active (is_active, category, region)`
- `INDEX idx_vip_airports_techstop (is_active, is_tech_stop)`

---

## Table 2: `vip_aircraft_profiles`

Defines operational capabilities, Infinite Flight livery mapping, Heavy callsign suffix, and minimum VA rank per VIP aircraft model.

| Column | Type | Null | Default | Key / Constraint | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `type_icao` | `VARCHAR(8)` | NO | — | **PRIMARY KEY** | Aircraft type (`A319`, `A332`, `B748`, `CL35`, `A318`, `B737`). |
| `division` | `ENUM('AMIRI', 'EXECUTIVE')` | NO | — | INDEX | Owning VIP division. |
| `display_name` | `VARCHAR(64)` | NO | — | — | e.g., `Boeing 747-8 BBJ`, `Airbus A330-200`, `Bombardier Challenger 350`. |
| `if_livery_hint` | `VARCHAR(96)` | NO | — | — | Required Infinite Flight livery displayed on Trip Dossier (e.g., `Qatar Airways` / `BBJ` / `NetJets Europe`). |
| `min_rank_name` | `VARCHAR(32)` | NO | — | — | Minimum rank required (`Ruby`, `Sapphire`, `Oryx`), checked dynamically against `ranks`. |
| `is_heavy` | `TINYINT(1)` | NO | `0` | — | `1` appends **`Heavy`** to the callsign (`A332`, `B748`). |
| `max_range_nm` | `SMALLINT UNSIGNED` | NO | — | — | Operational stage range in NM (triggers Fuel-Stop recommendation if route > `fuel_stop_trigger_nm`). |
| `fuel_stop_trigger_nm` | `SMALLINT UNSIGNED` | NO | — | — | Distance threshold in NM above which Fuel-Stop Picker is highlighted (`4200` for `A319`, `3200` for `CL35`, etc.). |
| `asset_key` | `VARCHAR(64)` | NO | — | — | Aircraft artwork key for `/vip` cards. |
| `is_active` | `TINYINT(1)` | NO | `1` | — | `1` = enabled, `0` = hidden. |
| `created_at` | `DATETIME` | NO | `CURRENT_TIMESTAMP` | — | Created timestamp. |
| `updated_at` | `DATETIME` | NO | `CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP` | — | Last update timestamp. |

### Indexes
- `PRIMARY KEY (type_icao)`
- `INDEX idx_vip_profiles_division (division, is_active)`

---

## Table 3: `vip_fleet`

Tracks every persistent Amiri and Executive airframe (`15+` frames across `LIVE` and `VIRTUAL`), using the exact same unified `LIVE` / `VIRTUAL` claim architecture as `cargo_v2_fleet`.

| Column | Type | Null | Default | Key / Constraint | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `INT UNSIGNED` | NO | AUTO_INCREMENT | **PRIMARY KEY** | Internal VIP frame ID. |
| `registration` | `VARCHAR(12)` | NO | — | **UNIQUE** | Tail registration (e.g., `A7-HHJ`, `A7-HBJ`, `A7-CGA`). |
| `callsign_suffix` | `VARCHAR(16)` | YES | `NULL` | — | Optional flagship callsign label (e.g., `AMIRI 1`, `QREX 1`). |
| `division` | `ENUM('AMIRI', 'EXECUTIVE')` | NO | — | INDEX | `AMIRI` or `EXECUTIVE`. |
| `type_icao` | `VARCHAR(8)` | NO | — | FK → `vip_aircraft_profiles(type_icao)` | Aircraft model (`A319`, `A332`, `B748`, `CL35`, `A318`, `B737`). |
| `mode` | `ENUM('LIVE', 'VIRTUAL', 'RETIRED')` | NO | `'VIRTUAL'` | INDEX | `LIVE` = tied to IF org aircraft UUID; `VIRTUAL` = normal/free mode tail; `RETIRED` = archived. |
| `live_aircraft_id` | `VARCHAR(36)` | YES | `NULL` | **UNIQUE** | Optional IF v3 / OryxGate persistent aircraft UUID (`LIVE` frames). |
| `current_icao` | `CHAR(4)` | NO | `'OTHH'` | INDEX | Current parked airport/FBO ICAO (`OTHH` for Amiri return; persistent destination for Executive). |
| `status` | `ENUM('READY', 'CLAIMED', 'IN_FLIGHT', 'MAINTENANCE')` | NO | `'READY'` | INDEX | Operational state of the airframe. |
| `claimed_by_pilot_id` | `INT UNSIGNED` | YES | `NULL` | INDEX | References `pilots.id` (`NULL` when `READY`). |
| `claimed_at` | `DATETIME` | YES | `NULL` | — | When the frame was claimed. |
| `claim_expires_at` | `DATETIME` | YES | `NULL` | INDEX | Auto-release deadline (`claim_timeout_hours`, e.g., `12h`) if pilot never takes off. |
| `created_at` | `DATETIME` | NO | `CURRENT_TIMESTAMP` | — | Created timestamp. |
| `updated_at` | `DATETIME` | NO | `CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP` | — | Last update timestamp. |

### Indexes
- `PRIMARY KEY (id)`
- `UNIQUE KEY uq_vip_fleet_reg (registration)`
- `UNIQUE KEY uq_vip_fleet_live_id (live_aircraft_id)`
- `INDEX idx_vip_fleet_board (division, mode, status, current_icao)`
- `INDEX idx_vip_fleet_claim_expiry (status, claim_expires_at)`

---

## Table 4: `vip_contracts`

Stores mission contracts available on `/vip` — generated by the Hybrid Deterministic + OpenRouter AI generator, auto-generated Empty-Leg repos, or Staff State Event drops.

| Column | Type | Null | Default | Key / Constraint | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `BIGINT UNSIGNED` | NO | AUTO_INCREMENT | **PRIMARY KEY** | Contract ID. |
| `flight_number` | `VARCHAR(16)` | NO | — | **UNIQUE** | Official assigned flight number (`Q4xxxx` for Amiri, `QE4xxx` for Executive). |
| `division` | `ENUM('AMIRI', 'EXECUTIVE')` | NO | — | INDEX | Owning division. |
| `mission_type` | `ENUM('ROUND_TRIP', 'STATE_TOUR', 'CONVOY', 'CHARTER', 'EMPTY_LEG', 'EVENT')` | NO | — | INDEX | Gameplay classification. |
| `title` | `VARCHAR(120)` | NO | — | — | Mission headline (e.g., `Geneva UN Summit Delegation`, `Farnborough to Olbia Executive Charter`). |
| `briefing_text` | `TEXT` | NO | — | — | Full diplomatic/client Trip Dossier brief (deterministic template or OpenRouter AI-enriched). |
| `ai_enriched` | `TINYINT(1)` | NO | `0` | — | `1` if briefing narrative was enriched via OpenRouter AI. |
| `required_type_icao` | `VARCHAR(8)` | YES | `NULL` | FK → `vip_aircraft_profiles(type_icao)` | Optional locked aircraft type (`NULL` = any eligible type for pilot's rank & route). |
| `min_rank_name` | `VARCHAR(32)` | NO | `'Ruby'` | — | Minimum rank required to claim this contract. |
| `preferred_fleet_id` | `INT UNSIGNED` | YES | `NULL` | INDEX | Optional binding to a specific stranded Executive tail (used for `EMPTY_LEG` or FBO charters). |
| `origin_icao` | `CHAR(4)` | NO | — | INDEX | Departure ICAO (`OTHH` for Amiri; tail FBO for Executive). |
| `destination_icao` | `CHAR(4)` | NO | — | — | Primary/final destination ICAO (`OTHH` for Amiri return; arrival FBO for Executive). |
| `route_json` | `JSON` | NO | — | — | Ordered leg sequence `[{"leg":1,"origin":"OTHH","dest":"LSGG","nm":2590}, ...]`. |
| `suggested_tech_stops` | `JSON` | YES | `NULL` | — | Recommended refueling airports if stage exceeds trigger NM (e.g., `["EINN","CYQX"]`). |
| `convoy_group_id` | `VARCHAR(36)` | YES | `NULL` | INDEX | Shared UUID linking Lead + Escort convoy contracts. |
| `convoy_role` | `ENUM('NONE', 'LEAD', 'ESCORT')` | NO | `'NONE'` | — | Convoy position when `convoy_group_id` is set. |
| `vip_persona` | `VARCHAR(64)` | YES | `NULL` | — | Optional client/delegation flavor tag (e.g., `Foreign Ministry`, `Formula 1 Paddock Charter`). |
| `deadline_days` | `TINYINT UNSIGNED` | NO | `6` | — | Completion window after claim (`5–8` days Amiri, `5` days Executive). |
| `multiplier` | `DECIMAL(3,2)` | NO | `1.50` | — | Flight-time PIREP multiplier (`1.50` default). |
| `source` | `ENUM('GENERATOR', 'EMPTY_LEG_AUTO', 'STAFF_EVENT', 'FREE_MODE')` | NO | `'GENERATOR'` | INDEX | Origin of the contract. |
| `status` | `ENUM('OPEN', 'CLAIMED', 'EXPIRED', 'ARCHIVED')` | NO | `'OPEN'` | INDEX | Board visibility (`OPEN` shows on `/vip`). |
| `created_by_pilot_id` | `INT UNSIGNED` | YES | `NULL` | — | Staff `pilots.id` if `STAFF_EVENT`, else `NULL`. |
| `expires_at` | `DATETIME` | YES | `NULL` | INDEX | Unclaimed contract expiration time (keeps board fresh). |
| `created_at` | `DATETIME` | NO | `CURRENT_TIMESTAMP` | — | Created timestamp. |
| `updated_at` | `DATETIME` | NO | `CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP` | — | Last update timestamp. |

### Indexes
- `PRIMARY KEY (id)`
- `UNIQUE KEY uq_vip_contract_fltnum (flight_number)`
- `INDEX idx_vip_contracts_board (division, status, min_rank_name, origin_icao)`
- `INDEX idx_vip_contracts_convoy (convoy_group_id)`

---

## Table 5: `vip_assignments`

Represents an active or completed pilot claim of a VIP mission, tracking the aircraft (`LIVE` or `VIRTUAL` / Free Mode), overall deadline, and Royal Smoothness evaluation.

| Column | Type | Null | Default | Key / Constraint | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `BIGINT UNSIGNED` | NO | AUTO_INCREMENT | **PRIMARY KEY** | Assignment ID. |
| `contract_id` | `BIGINT UNSIGNED` | NO | — | FK → `vip_contracts(id)` | Source contract. |
| `pilot_id` | `INT UNSIGNED` | NO | — | INDEX | Claiming pilot (`pilots.id`). Note: DB guard enforces **max 1 active assignment per pilot**. |
| `fleet_id` | `INT UNSIGNED` | YES | `NULL` | FK → `vip_fleet(id)` | Claimed physical/virtual tail (`NULL` only if pure Free Mode dynamic virtual slot without locking a tail). |
| `type_icao` | `VARCHAR(8)` | NO | — | FK → `vip_aircraft_profiles(type_icao)` | Aircraft type flown (`A319`, `A332`, `B748`, `CL35`, `A318`, `B737`). |
| `mode` | `ENUM('LIVE', 'VIRTUAL')` | NO | `'VIRTUAL'` | INDEX | Execution mode (`LIVE` creates IF v3 schedule via OryxGate; `VIRTUAL` uses `v-vip-*`). |
| `flight_number` | `VARCHAR(16)` | NO | — | INDEX | Frozen `Q4xxxx` / `QE4xxx` Flight Number for all leg PIREPs. |
| `callsign_used` | `VARCHAR(48)` | NO | — | — | Generated callsign string (e.g., `Amiri 002 VA Heavy`, `NetJets 114 QR`). |
| `convoy_partner_assignment_id` | `BIGINT UNSIGNED` | YES | `NULL` | INDEX | Links Lead and Escort pilot assignments when flying a Twin-Ship Convoy. |
| `status` | `ENUM('PLANNED', 'IN_FLIGHT', 'AWAITING_PIREP', 'COMPLETED', 'CANCELLED', 'EXPIRED')` | NO | `'PLANNED'` | INDEX | Overall assignment lifecycle state. |
| `total_legs` | `TINYINT UNSIGNED` | NO | `1` | — | Snapshot leg count (including pilot-inserted tech/fuel stops). |
| `completed_legs` | `TINYINT UNSIGNED` | NO | `0` | — | Number of approved legs finished. |
| `total_nm` | `INT UNSIGNED` | NO | `0` | — | Snapshot total route distance in NM. |
| `smoothness_score` | `DECIMAL(3,2)` | YES | `NULL` | — | Overall `0.00–5.00` Royal Smoothness Score computed on completion. |
| `avg_landing_fpm` | `SMALLINT UNSIGNED` | YES | `NULL` | — | Average landing rate magnitude (`abs(fpm)`) across legs. |
| `deadline_at` | `DATETIME` | NO | — | INDEX | Deadline (`claimed_at + deadline_days`). |
| `claimed_at` | `DATETIME` | NO | `CURRENT_TIMESTAMP` | — | Claim timestamp. |
| `completed_at` | `DATETIME` | YES | `NULL` | INDEX | Final leg completion timestamp. |
| `created_at` | `DATETIME` | NO | `CURRENT_TIMESTAMP` | — | Created timestamp. |
| `updated_at` | `DATETIME` | NO | `CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP` | — | Last update timestamp. |

### Indexes
- `PRIMARY KEY (id)`
- `INDEX idx_vip_assign_pilot_status (pilot_id, status)`
- `INDEX idx_vip_assign_deadline (status, deadline_at)`

---

## Table 6: `vip_assignment_legs`

Stores every individual flight leg within an assignment — including **pilot-inserted fuel/tech stops** — along with its `schedule_id`, landing telemetry, and linked Crew Center `pireps.id`.

| Column | Type | Null | Default | Key / Constraint | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `BIGINT UNSIGNED` | NO | AUTO_INCREMENT | **PRIMARY KEY** | Leg row ID. |
| `assignment_id` | `BIGINT UNSIGNED` | NO | — | FK → `vip_assignments(id)` **ON DELETE CASCADE** | Parent assignment. |
| `leg_number` | `TINYINT UNSIGNED` | NO | — | — | Sequential `1, 2, 3...` order (re-numbered cleanly when a fuel stop is inserted). |
| `origin_icao` | `CHAR(4)` | NO | — | — | Leg departure ICAO. |
| `destination_icao` | `CHAR(4)` | NO | — | — | Leg arrival ICAO. |
| `distance_nm` | `SMALLINT UNSIGNED` | NO | `0` | — | Great-circle stage distance. |
| `is_fuel_stop` | `TINYINT(1)` | NO | `0` | — | `1` if this stop was added as an intermediate tech/refueling leg. |
| `schedule_id` | `VARCHAR(64)` | YES | `NULL` | INDEX | `LIVE` IF v3 Schedule UUID (via OryxGate) or `v-vip-<assignment_id>-<leg>` in `VIRTUAL`. |
| `status` | `ENUM('PENDING', 'IN_FLIGHT', 'AWAITING_PIREP', 'COMPLETED', 'CANCELLED')` | NO | `'PENDING'` | INDEX | Current leg state. |
| `landing_fpm` | `SMALLINT UNSIGNED` | YES | `NULL` | — | Hardest touchdown magnitude (`abs(fpm)`) via OryxGate `landingStats[]`. |
| `fbo_stand_note` | `VARCHAR(160)` | YES | `NULL` | — | Snapshot VIP apron / FBO note for arrival. |
| `pirep_id` | `INT UNSIGNED` | YES | `NULL` | INDEX | Linked Crew Center `pireps.id`. |
| `pirep_status` | `TINYINT` | YES | `NULL` | — | Synced `pireps.status` (`0 = PENDING`, `1 = APPROVED`, `2 = REJECTED`). |
| `departed_at` | `DATETIME` | YES | `NULL` | — | Timestamp of departure / OryxGate takeoff. |
| `completed_at` | `DATETIME` | YES | `NULL` | — | Timestamp when PIREP approved. |
| `created_at` | `DATETIME` | NO | `CURRENT_TIMESTAMP` | — | Created timestamp. |
| `updated_at` | `DATETIME` | NO | `CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP` | — | Last update timestamp. |

### Indexes
- `PRIMARY KEY (id)`
- `UNIQUE KEY uq_vip_leg_order (assignment_id, leg_number)`
- `INDEX idx_vip_legs_pirep (pirep_id, status)`

---

## Table 7: `vip_feedback`

Replaces the manual 20-day Google Form with instant, per-assignment in-app micro-feedback reviewed by VIP dispatch staff in `/vip/admin`.

| Column | Type | Null | Default | Key / Constraint | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `BIGINT UNSIGNED` | NO | AUTO_INCREMENT | **PRIMARY KEY** | Feedback ID. |
| `assignment_id` | `BIGINT UNSIGNED` | NO | — | **UNIQUE** FK → `vip_assignments(id)` **ON DELETE CASCADE** | 1 submission per completed assignment. |
| `pilot_id` | `INT UNSIGNED` | NO | — | INDEX | Submitting pilot (`pilots.id`). |
| `division` | `ENUM('AMIRI', 'EXECUTIVE')` | NO | — | INDEX | Division filter for staff analytics. |
| `route_realism` | `TINYINT UNSIGNED` | NO | — | — | Rating `1–5`. |
| `briefing_accuracy` | `TINYINT UNSIGNED` | NO | — | — | Rating `1–5`. |
| `fuel_stop_suitability` | `TINYINT UNSIGNED` | YES | `NULL` | — | Rating `1–5` (`NULL` if no fuel stop used). |
| `comment` | `VARCHAR(500)` | YES | `NULL` | — | Optional short pilot note. |
| `created_at` | `DATETIME` | NO | `CURRENT_TIMESTAMP` | — | Submission timestamp. |

### Indexes
- `PRIMARY KEY (id)`
- `UNIQUE KEY uq_vip_feedback_assignment (assignment_id)`
- `INDEX idx_vip_feedback_division (division, created_at)`

---

## Table 8: `vip_settings`

Key/value runtime settings table matching `cargo_v2_settings` so staff can tune multipliers, landing limits, AI enrichment, and Free Mode without code deployments.

| Column | Type | Null | Default | Key / Constraint | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `setting_key` | `VARCHAR(64)` | NO | — | **PRIMARY KEY** | Setting key. |
| `setting_value` | `VARCHAR(255)` | NO | — | — | Stored string value parsed by backend (`bool`/`int`/`float`/`str`). |
| `description` | `VARCHAR(255)` | YES | `NULL` | — | Help label shown in `/vip/admin`. |
| `updated_by_pilot_id` | `INT UNSIGNED` | YES | `NULL` | — | Last staff member who modified this key. |
| `updated_at` | `DATETIME` | NO | `CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP` | — | Updated timestamp. |

### Initial Seeded Keys
| `setting_key` | Default | Purpose |
| :--- | :--- | :--- |
| `vip_enabled` | `1` | Master kill switch (`1` = live on `/vip`, `0` = maintenance) |
| `hybrid_ai_enabled` | `1` | Enable OpenRouter brief enrichment (`0` = deterministic templates only) |
| `free_mode_overflow_enabled` | `1` | Allow virtual contract instances when shared tails are all claimed |
| `auto_empty_leg_enabled` | `1` | Automatically generate 1-leg Executive repos from stranded non-hub FBOs |
| `default_multiplier` | `1.5` | Official PIREP flight-time multiplier for Amiri & Executive |
| `amiri_deadline_days` | `7` | Default Amiri State Tour completion deadline (`5–8` days) |
| `executive_deadline_days` | `5` | Default Executive Charter completion deadline |
| `claim_timeout_hours` | `12` | Auto-release shared physical tail if no takeoff occurs after claim |
| `smoothness_target_fpm` | `180` | Max touchdown FPM for full Royal Smoothness Seal (`2.50/2.50`) |
| `max_allowed_fpm` | `400` | Comfort violation FPM ceiling (`> 400` flags hard-landing penalty) |
| `open_contracts_per_division` | `8` | Minimum open contracts maintained on the `/vip` board per division |
| `retention_months` | `3` | Months before stale expired unassigned contracts are purged |
