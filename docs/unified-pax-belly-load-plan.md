# Unified Passenger, Cargo & Belly Load System

> **Status:** Proposal — **Awaiting Team Approval** (No code or DB changes made yet)  
> **Audience:** Leadership, developers, and ops staff  
> **Related Docs:** [`cargo-system-plan.md`](cargo-system-plan.md) · [`cargo-db-schema.md`](cargo-db-schema.md) · [`ui-patterns.md`](ui-patterns.md) · [`oryxgate-api-contract.md`](oryxgate-api-contract.md)

---

## 1. Overview

This document defines how OryxOps will bring **passenger loading**, **reputation-based timing**, **belly cargo**, and **freighter cargo** together under **one unified loading system** keyed by `schedule_id`.

**Core design principles:**
- **Dynamic Passenger Generation:** Available passenger demand is calculated live from the airline's current **Reputation** and the aircraft's seat capacity whenever a pilot opens the Load screen.
- **Simple, Fair Time Reputation (`0.00 – 2.50`):** Every flight is scored from OryxOps' own timestamps (**Depart** → **PIREP submitted**) compared against planned flight duration (`routes.duration`).
- **Full Cargo Integration (Belly Load):** Passenger aircraft share their lower deck (`BF` / `BA`) between checked baggage and existing **`cargo_v2_pallets`** (`deck_rule = 'ANY'` only). Freighters (`B77F`) keep full Main Deck + Lower Deck access.
- **One Central Loadsheet (`flight_loadsheets`):** One table tied to `schedule_id` tracks every flight's pax, bags, cargo, payload, timestamps, and reputation scores.
- **One Adaptive Loading UI:** Passenger aircraft display **Pax + Belly Load**; cargo freighters (`B77F`) hide the Pax section and show the existing **Main Deck + Lower Deck** flow.

---

## 2. Passenger Generation System (Reputation-Based)

Passenger demand is generated dynamically on the spot when a pilot opens the Load screen for a passenger flight.

### Calculation Formula

```text
Load Factor = (Airline Reputation / 5.0) × Return Factor × Random Variance [0.95 – 1.05]
Available Pax (per cabin) = clamp(round(Cabin Seat Capacity × Load Factor), min_floor, Cabin Seat Capacity)
```

| Direction | Return Factor | Notes |
| :--- | :--- | :--- |
| **Outbound** (`OTHH → Destination`) | `1.00` | Full demand driven by airline reputation |
| **Inbound** (`Destination → OTHH`) | `0.70 – 0.90` | Matches the return load range in `DEVELOPER_GUIDE.md` |

- **Cabin split (`F` / `J` / `Y`):** Applied per cabin using each aircraft profile's seat counts (`first_seats`, `business_seats`, `economy_seats`).
- **Hard cap:** Never exceeds the aircraft's physical seat capacity.
- **Pilot adjustment:** The pilot can board up to the generated available count per cabin (e.g. slider or `+/-` controls).
- **Minimum floor:** Optional configurable floor (e.g. `25%` load factor) so flights stay realistic even if reputation dips.

### Worked Example (`B77W`, `354` seats: `0 F / 42 J / 312 Y`)
Suppose Airline Reputation is **`4.2 / 5.0`** (`84%`):
- **Outbound (`OTHH → EGLL`):** variance `1.02` → Load Factor `0.84 × 1.02 = 85.7%`
  - Business (`J`): `42 × 0.857` = **`36`** available *(max `42`)*
  - Economy (`Y`): `312 × 0.857` = **`267`** available *(max `312`)*
  - Total generated: **`303 pax`**
- **Inbound (`EGLL → OTHH`):** return factor `0.80`, variance `0.98` → Load Factor `0.84 × 0.80 × 0.98 = 65.9%`
  - Business (`J`): **`28`** available
  - Economy (`Y`): **`206`** available
  - Total generated: **`234 pax`**

*(Only the boarded counts chosen by the pilot are saved onto `flight_loadsheets` for that flight.)*

---

## 3. Reputation Scoring System (`0.00 – 5.00`)

Reputation combines **Time Score (`0.00 – 2.50`)** and **Landing Score (`0.00 – 2.50`)**, matching the existing Cargo Reputation `0.00 – 5.00` scale.

### 3.1 Time Score (`0.00 – 2.50`)

**Timing Window (Infinite Flight PublicApi v3 Compliant):**
Infinite Flight PublicApi v3 does not expose a native `stoppedDuration` field, and its Usage Rules prohibit storing API data — or any score/stat derived from API data — in a database beyond a short cache (≤ 1 hour).

Therefore:
- **Live `STOPPED` status** stays strictly **in memory** inside `OryxGate` while a flight is active (never saved to MySQL).
- **Saved `time_score`** is calculated from **OryxOps' own timestamps** compared against `routes.duration`:
  - **Clock starts:** `departed_at` — recorded when the pilot clicks **Confirm Dispatch & Depart**.
  - **Clock stops:** `completed_at` — recorded when the pilot submits **PIREP / Landed**.
  - **Delay:** `delay_minutes = max(0, (completed_at - departed_at) - planned_duration_minutes)`.

| Delay Beyond Planned Flight Duration | Time Score |
| :--- | :---: |
| On time *(within grace buffer, default `30 min`)* | **`2.5 / 2.5`** |
| Over grace, up to **`+3 hr`** late | **`2.0 / 2.5`** |
| Over `+3 hr`, up to **`+6 hr`** late | **`1.5 / 2.5`** |
| Over `+6 hr`, up to **`+12 hr`** late | **`1.0 / 2.5`** |
| More than **`+12 hr`** late | **`0.0 / 2.5`** |

**Worked Examples:**
- `OTHH → OMDB` (planned `1h 10m`), completed in `1h 25m` (`+15m` ≤ `30m` grace) → **`2.5 / 2.5`**
- `OTHH → KJFK` (planned `14h 00m`), completed in `14h 20m` (`+20m` ≤ `30m` grace) → **`2.5 / 2.5`**
- `OTHH → EGLL` (planned `7h 00m`), stopped at TOD for `4h 30m`, completed in `11h 30m` (`+4h 30m`) → **`1.5 / 2.5`**
- `OTHH → EGLL` (planned `7h 00m`), completed in `21h 00m` (`+14h`) → **`0.0 / 2.5`**

Every minute spent stopped in the air naturally pushes `completed_at` later and lowers `time_score` — automatically covering single or multiple stops on any route length.

### 3.2 Landing Score (`0.00 – 2.50`)
- **Passenger flights:** Smoothness scored from landing rate (FPM) on a `0.00 – 2.50` scale (configurable thresholds matching existing reputation rules).
- **Cargo pallets onboard (freighter or passenger belly):** Existing per-pallet landing check stays active (`500 fpm` universal max; stricter tier overrides such as `QR TechLift = 250 fpm`, `QR EnergyLift = 350 fpm`).

### 3.3 Combined Flight & Airline Reputation
- **Per flight:** `reputation_score = round(time_score + landing_score, 2)` (`0.00 – 5.00`).
- **Airline-wide Passenger Reputation:** `AVG(time_score) + AVG(landing_score)` across completed passenger loadsheets.
- **Airline-wide Cargo Reputation:** Keeps its existing `GET /api/cargo/reputation` scoring for pallets delivered (both freighter and belly deliveries count!).

---

## 4. Adding the Cargo System (Belly Load & Freighters)

Every aircraft profile defines which of the **3 physical zones** it has:

```mermaid
flowchart LR
    subgraph PaxPlane ["Passenger Aircraft (A320, A359, B77W, B789)"]
        Z1["CABIN: F / J / Y Seats"]
        Z3P["LOWER DECK (Belly): BAG (locked) + ANY Cargo"]
    end

    subgraph Freighter ["Cargo Freighter (B77F)"]
        Z2["MAIN DECK: MD-01..27 (All Cargo + DG)"]
        Z3F["LOWER DECK: LD-01..10 (ANY Cargo)"]
    end
```

### 4.1 Belly Load Rules on Passenger Flights
1. **Board passengers first** (by `F` / `J` / `Y` counts, up to the generated available count and seat cap).
2. **Checked baggage reserves lower-deck space first:**
   - `baggage_kg = total_pax × bag_weight_per_pax_kg`
   - `baggage_slots_used = ceil(total_pax / bags_per_belly_slot)` *(or based on `baggage_kg` per LD3 slot)*
   - Those slots are automatically marked **`BAG` (locked)** in the lower deck (`BF` Forward Hold / `BA` Aft Hold).
   - Adjusting passenger counts before departure automatically recalculates locked `BAG` slots (blocking any reduction that would leave cargo colliding with bags).
3. **Open belly slots take existing `cargo_v2_pallets`:**
   - Pulled from the **exact same warehouse pool** at the aircraft's `current_icao`.
   - **Allowed:** `deck_rule = 'ANY'` pallets (`QR General`, `QR Fresh`, `QR Pharma`, `QR Courier`, `QR Mail`, `QR TechLift`, `QR SecureLift`, `QR Masterpiece` when non-DG).
   - **Blocked:** `MAIN_ONLY` (`QR Live`, `QR Aerospace`, `QR EnergyLift`, `QR Drive`) and **`CAO` Dangerous Goods** *(see Team Decision #5 for passenger-permitted special codes)*.
   - **Wingbox boundary:** Multi-slot cargo can never bridge across the `BF` / `BA` wingbox divider *(tracks `cargo-audit-issues.md` #20)*.
4. **Payload limit enforcement:** Combined pax + baggage + belly cargo weight cannot exceed `max_payload_kg`.
5. **Belly cargo lifecycle & reputation:** Same exact pallet flow as freighters (`OPEN / RESERVED → IN_PLANE → DELIVERED` at destination, `OPEN` if dropped short, `CARRIED_OVER` if continuing on a multi-stop leg).

### 4.2 Worked Belly Load Example (`B77W`, `OTHH → EGLL`)
*Example numbers — exact per-type limits will be verified when seeding aircraft profiles.*

| Item | Calculation | Count / Slots | Weight (kg) |
| :--- | :--- | :---: | :---: |
| **Passengers (`36 J` + `267 Y`)** | `303 × 80 kg` | `303 pax` | `24,240 kg` |
| **Checked Baggage** | `303 × 20 kg` | `7` belly slots locked (`BAG`) | `6,060 kg` |
| **Belly Cargo (from `cargo_v2_pallets`)** | e.g. `QR Fresh` + `QR Pharma` + `QR Mail` | `5` open belly slots used | `7,500 kg` |
| **Total Payload** | Pax + Bags + Belly Cargo | — | **`37,800 kg`** *(≤ `max_payload_kg`)* |

### 4.3 Passenger Aircraft vs. Cargo Freighter

| Feature | Passenger (`A320`, `A359`, `B77W`, `B789`) | Freighter (`B77F`) |
| :--- | :--- | :--- |
| **Cabin (Pax)** | `F / J / Y` (reputation-generated) | None (`0`) — **hidden in UI** |
| **Main Deck (Cargo)** | None (`0`) — **hidden in UI** | `27` slots (`MD-01..27`) |
| **Lower Deck (Belly)** | Locked `BAG` slots + open `ANY` cargo slots | `10` slots (`LD-01..10`, `BF` 5 + `BA` 5) |
| **`MAIN_ONLY` / `CAO` DG** | Blocked | Allowed on Main Deck |
| **Cargo Warehouse** | Existing `cargo_v2_pallets` | Existing `cargo_v2_pallets` |
| **Freighter Hand-off / Chains** | Compatible with `schedule_id` | Unchanged |

---

## 5. Central Loadsheet Database Design

Only **1 new table** (`flight_loadsheets`) is added, plus optional pax/belly columns on `cargo_v2_aircraft_profiles`. All existing cargo tables stay intact.

```mermaid
erDiagram
    flight_loadsheets ||--o| cargo_v2_manifests : "links when cargo onboard"
    cargo_v2_manifests ||--o{ cargo_v2_manifest_items : "tracks pallets"
    cargo_v2_pallets ||--o{ cargo_v2_manifest_items : "loaded on"
    cargo_v2_aircraft_profiles ||--o{ flight_loadsheets : "defines zones & limits"
```

### 5.1 New Table: `flight_loadsheets` *(1 row per flight)*

| Column | Type | Null | Default | Key / Constraint | Description |
| :--- | :--- | :---: | :---: | :--- | :--- |
| `id` | `INT UNSIGNED` | NO | AUTO_INC | **PRIMARY KEY** | Loadsheet ID |
| `schedule_id` | `VARCHAR(64)` | NO | — | **UNIQUE** | Live (`IF v3 UUID`) or Virtual (`v-sch-*`) schedule ID |
| `flight_kind` | `ENUM('PASSENGER','CARGO')` | NO | — | INDEX | Controls UI zones & scoring mode |
| `aircraft_type_icao` | `VARCHAR(8)` | NO | — | FK → `cargo_v2_aircraft_profiles` | Aircraft type (`B77W`, `A359`, `B77F`, etc.) |
| `origin_icao` | `CHAR(4)` | NO | — | INDEX | Departure airport |
| `destination_icao` | `CHAR(4)` | NO | — | INDEX | Arrival airport |
| `pilot_id` | `INT UNSIGNED` | NO | — | INDEX | Primary pilot (`pilots.id`) |
| `status` | `ENUM('LOADING','IN_FLIGHT','AWAITING_PIREP','COMPLETED','CANCELLED')` | NO | `'LOADING'` | INDEX | Flight loadsheet lifecycle |
| `first_pax` | `SMALLINT UNSIGNED` | NO | `0` | — | Boarded First Class pax (`0` on freighters) |
| `business_pax` | `SMALLINT UNSIGNED` | NO | `0` | — | Boarded Business Class pax (`0` on freighters) |
| `economy_pax` | `SMALLINT UNSIGNED` | NO | `0` | — | Boarded Economy Class pax (`0` on freighters) |
| `total_pax` | `SMALLINT UNSIGNED` | NO | `0` | — | `first_pax + business_pax + economy_pax` |
| `pax_weight_kg` | `INT UNSIGNED` | NO | `0` | — | `total_pax × std_pax_weight_kg` |
| `baggage_kg` | `INT UNSIGNED` | NO | `0` | — | `total_pax × bag_weight_per_pax_kg` |
| `baggage_slots_used` | `SMALLINT UNSIGNED` | NO | `0` | — | Lower-deck slots auto-locked by checked bags |
| `cargo_kg` | `INT UNSIGNED` | NO | `0` | — | Sum of loaded belly + main-deck pallets |
| `total_payload_kg` | `INT UNSIGNED` | NO | `0` | — | `pax_weight_kg + baggage_kg + cargo_kg` |
| `has_notoc` | `TINYINT(1)` | NO | `0` | — | `1` if any special/NOTOC cargo pallet is loaded |
| `cargo_manifest_id` | `INT UNSIGNED` | YES | `NULL` | FK → `cargo_v2_manifests(id)` | Linked manifest when cargo pallets are carried |
| `planned_duration_minutes` | `SMALLINT UNSIGNED` | YES | `NULL` | — | Snapshot from `routes.duration` at dispatch |
| `departed_at` | `DATETIME` | YES | `NULL` | — | OryxOps timestamp set on **Confirm Dispatch & Depart** |
| `completed_at` | `DATETIME` | YES | `NULL` | — | OryxOps timestamp set on **PIREP / Landed** |
| `time_score` | `DECIMAL(3,2)` | YES | `NULL` | — | `0.00 – 2.50` delay score (Section 3.1) |
| `landing_score` | `DECIMAL(3,2)` | YES | `NULL` | — | `0.00 – 2.50` landing score (Section 3.2) |
| `reputation_score` | `DECIMAL(3,2)` | YES | `NULL` | — | `time_score + landing_score` (`0.00 – 5.00`) |
| `created_at` | `DATETIME` | NO | `CURRENT_TIMESTAMP` | — | Created timestamp |
| `updated_at` | `DATETIME` | NO | `CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP` | — | Updated timestamp |

### 5.2 Extended Columns on `cargo_v2_aircraft_profiles`

| Column | Type | Default | Description |
| :--- | :--- | :---: | :--- |
| `first_seats` | `SMALLINT UNSIGNED` | `0` | First Class seat count (`0` on freighters) |
| `business_seats` | `SMALLINT UNSIGNED` | `0` | Business Class seat count (`0` on freighters) |
| `economy_seats` | `SMALLINT UNSIGNED` | `0` | Economy Class seat count (`0` on freighters) |
| `std_pax_weight_kg` | `TINYINT UNSIGNED` | `80` | Standard passenger weight (kg) |
| `bag_weight_per_pax_kg` | `TINYINT UNSIGNED` | `20` | Standard checked bag weight per pax (kg) |
| `bags_per_belly_slot` | `SMALLINT UNSIGNED` | `45` | Approx pax bags that fill 1 belly slot / LD3 |

### 5.3 Single Payload Calculation
```text
total_payload_kg =
    pax_weight_kg
  + baggage_kg
  + sum(LOWER_DECK pallets weight_kg)
  + sum(MAIN_DECK pallets weight_kg)

Constraint: total_payload_kg <= aircraft_profile.max_payload_kg
```

### 5.4 Unchanged Existing Tables
- **`cargo_v2_pallets`** — every pallet keeps its ID, image, weight, DG flag, slot code, and delivery history.
- **`cargo_v2_manifests` / `cargo_v2_manifest_items`** — reused whenever a flight carries cargo pallets (freighter **or** passenger belly).
- **`cargo_v2_product_tiers` / `cargo_v2_pallet_templates` / `cargo_v2_pallet_events`** — unchanged.

---

## 6. Central Loading UI (`/load/:scheduleId`)

One single-column page following [`ui-patterns.md`](ui-patterns.md) (`Page` / `Section` / `Stat`, Al-Annabi burgundy theme, `@remixicon/react` icons only, zero emojis, light & dark modes).

```mermaid
flowchart TD
    Open["Pilot Opens /load/:scheduleId"]
    Type{"flight_kind?"}
    Open --> Type

    Type -->|"PASSENGER"| PaxUI["1. Pax Loader (F / J / Y vs live reputation max)<br/>2. Lower Deck Belly Map (Locked BAG + Open BF/BA Cargo)<br/>3. Combined Payload Bar (Pax + Bags + Cargo kg)"]
    Type -->|"CARGO (B77F)"| CargoUI["Pax Section Hidden<br/>1. Main Deck Map (MD-01..27)<br/>2. Lower Deck Map (LD-01..10)<br/>3. Cargo Payload Bar"]

    PaxUI --> Final["Unified Loadsheet + NOTOC (if needed) + SimBrief Prefill"]
    CargoUI --> Final
```

### Flight Lifecycle & Actions
1. **`LOADING`** — Adjust `F / J / Y` pax (passenger flights), load/move/unload cargo pallets from the warehouse, check combined payload bar, review NOTOC if special cargo is loaded.
2. **Confirm Dispatch & Depart** — Validates `total_payload_kg <= max_payload_kg`, locks loadsheet (`departed_at = NOW()`), snapshots `planned_duration_minutes`, sets status to `IN_FLIGHT`, and outputs unified **SimBrief** prefill (`pax`, `bagwgt`, `cargo`).
3. **`IN_FLIGHT` → `AWAITING_PIREP`** — Pilot submits PIREP; `completed_at` is recorded, `time_score` (`0.00 – 2.50`) and `landing_score` (`0.00 – 2.50`) are calculated.
4. **`COMPLETED`** — Upon PIREP approval, pax are finalized on the loadsheet and any belly/main-deck cargo uses the existing destination-aware unload step (`DELIVERED` / `OPEN` / `CARRIED_OVER`).
5. **`CANCELLED`** — Pre-takeoff cancel resets pax counts to `0` and returns any loaded cargo pallets to the warehouse.

---

## 7. API Endpoints Outline (Draft)

| Method & Path | Purpose |
| :--- | :--- |
| `GET /api/loadsheets/{schedule_id}` | Fetch loadsheet, live reputation-generated available pax (for `PASSENGER`), locked `BAG` slots, and loaded cargo summary |
| `PATCH /api/loadsheets/{schedule_id}/pax` | Update `first_pax` / `business_pax` / `economy_pax`; recalculates `pax_weight_kg`, `baggage_kg`, `baggage_slots_used`, and checks belly collisions |
| `POST /api/loadsheets/{schedule_id}/depart` | Validate payload & limits, set `departed_at`, snapshot `planned_duration_minutes`, transition to `IN_FLIGHT`, return SimBrief prefill |
| `POST /api/loadsheets/{schedule_id}/complete` | Record `completed_at`, compute `time_score`, `landing_score`, `reputation_score`, and finalize status |
| `POST /api/loadsheets/{schedule_id}/cancel` | Cancel pre-departure loadsheet and return any loaded pallets to the warehouse |
| `GET /api/reputation/passenger` | Airline-wide Passenger Reputation (`AVG(time_score) + AVG(landing_score)`) + recent scored flights |

*Belly cargo loading/moving/unloading reuses the existing `/api/cargo/fleet/{fleet_id}/*` endpoints (passing `baggage_slots_used` as locked lower-deck slots).*

---

## 8. Execution Plan (Spec-Driven Development)

| Phase | Scope | Key Deliverables |
| :--- | :--- | :--- |
| **Phase 1: Finalize Spec & Profiles** | Lock team decisions below; finalize seat, weight, and belly specs for launch aircraft types. | Final migration SQL (`flight_loadsheets` + profile columns) & API schema doc. |
| **Phase 2: Backend — Loadsheet, Pax & Scoring** | Build `flight_loadsheets` model/service, live pax generator function, and `time_score` / `landing_score` engine. | `pytest` unit tests passing first, then endpoints. |
| **Phase 3: Backend — Belly Load Bridge** | Connect `flight_loadsheets` to `cargo_v2_pallets`, enforce `BAG` slot locks, `ANY`-only + no-DG belly rules, and `BF` / `BA` wingbox boundary. | `pytest` collision, payload, and cancel-safety tests. |
| **Phase 4: Frontend — Central Loading UI** | Build adaptive `/load/:scheduleId` screen (Pax + Belly for pax planes; existing deck view only for `B77F`), payload bar, and SimBrief prefill. | Vitest tests, phone (`390px`) & desktop verification in light/dark themes. |

*All Infinite Flight live data, claims, and PIREPs continue going strictly through **OryxGate**. No IF API data or IF-derived scores are persisted in MySQL.*

---

## 9. Team Decisions Needed Before Phase 1

1. **Database location:** Start `flight_loadsheets` in the **isolated Cargo sandbox DB** while testing, or in the **main DB**?
2. **Time score cutoffs & grace buffer:** Confirm grace window (`30 min`?) and delay steps (`2.5` on time / `2.0` ≤ `+3h` / `1.5` ≤ `+6h` / `1.0` ≤ `+12h` / `0.0` `> +12h`).
3. **Standard weights & belly ratio:** Confirm `std_pax_weight_kg` (`80` or `85 kg`), `bag_weight_per_pax_kg` (`20` or `23 kg`), and `bags_per_belly_slot` (e.g. `45`).
4. **Launch aircraft types:** Which 1–2 passenger types to launch Belly Load with alongside `B77F` (e.g. `B77W` + `A359`)?
5. **Belly cargo special codes:** Strictly **non-DG `ANY` cargo only**, or allow passenger-permitted special codes (`PER` Fresh, `PIL` Pharma, `VAL` SecureLift) while blocking `CAO` / `MAIN_ONLY`?
