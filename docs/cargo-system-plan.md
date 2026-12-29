# Qatar Airways Cargo VA — System Plan

> **Who this is for:** Leadership, developers, and anyone on the team — written in plain language so everyone understands how the new Cargo experiment works.  
> **What this is:** An **experimental side system** for Cargo.  
> **How it fits OryxOps Phases:**
> - **OryxOps Phase 1:** The whole OryxOps platform runs **without any economy**. Cargo starts here too.
> - **OryxOps Phase 2:** OryxOps introduces the economy. If the Cargo experiment succeeds, Cargo will be upgraded to plug into the Phase 2 economy.

---

## Quick Glossary (Plain English)
- **Pallet ID:** Every individual cargo pallet gets its own unique ID made of the **tier name + 7 digits** — for example, `Qrlive1000001`, `Qrlive1000002`, `Qrlive1000003`.
- **Frame / Airframe:** A specific airplane tail (for example, one B77F sitting at `OTHH`).
- **Live Frame:** A real Infinite Flight Live fleet plane tracked via **OryxGate**.
- **Virtual Frame:** A predefined virtual B77F plane for **Normal Mode** that behaves identically to a Live frame.
- **Loadsheet & NOTOC:** The written cargo summary (*Loadsheet*) and special-cargo notice for the captain (*Notification to Captain*).

---

## 1. How a Pilot Uses the System (Step by Step)

![Qatar Airways Cargo VA — Interactive Loading Dispatch Concept](assets/cargo-loading-dispatch-mockup.png)
*Concept mockup: Dragging an individual pallet (`Qrlive1000001`) from the airport warehouse into a B77F Main Deck slot, with live payload tracking, deck rules, and Pallet Inspector.*

1. **Global Warehouse Preview (Optional Planning Step):**  
   A pilot can open the Global Warehouse page to browse open pallets across **all** airports (with full filters for origin, destination, tier, deck rule, priority, DG, distance, expiry).  
   - Pilots can **reserve** pallets ahead of time: **max 60 pallets per pilot**, held for **up to 7 days**.
2. **Pick a Ready Aircraft:**  
   The pilot opens the Cargo site and sees which B77F frames are **ready to fly and unclaimed** (plus where each plane is parked).
3. **Open the Aircraft Dashboard:**  
   Tapping an aircraft claims it and opens its dashboard with:
   - **Warehouse Layout** — individual pallets available at that airport (plus the pilot's reserved pallets there).
   - **Aircraft Deck Layout** — the **B77F** deck slots (`27` Main Deck + `10` Lower Deck).
4. **Drag & Drop Individual Pallets:**  
   Because every pallet has its own ID, a pilot can take **only what they want** (for example, **3 out of 6** `Qrlive` pallets — the other 3 stay `OPEN` in the warehouse!). Pallets can have **different final destinations** on the same plane.
5. **Get the Written Manifest:**  
   Once loaded, the system produces a written **Manifest / Loadsheet** and **NOTOC** (listing special/hazardous loads and their deck slots).
6. **Form the Route:**  
   The pilot goes through route selection and a **new flight route is created** from the plane's current airport to the chosen destination.
7. **Fly, Land & Drop Off:**  
   The pilot flies the leg (takeoff → land). Landing rate (`fpm`) is checked via API (**OryxGate**). On arrival, the pilot drops cargo off and the plane is ready at its new airport for the next leg.
8. **Leg Sharing & Crew Rules:**  
   - **`LIVE` Mode (Single Leg):** **2 pilots CAN be assigned to one leg** — one pilot handles **takeoff** (`departure_pilot_id`) and another handles **landing** (`arrival_pilot_id`), matching how IF Live works.
   - **`VIRTUAL` Mode (Single Leg):** **1 pilot per leg only** (cannot split takeoff & landing on the same flight), **but** pilots can share consecutive legs (e.g., Pilot A flies `OTHH → EGLL`, then Pilot B flies `EGLL → OTHH`).

---

## 2. Product Tiers & Operating Rules

### 12 Qatar Airways Cargo Product Tiers

| Product Tier | ID Prefix | Examples | Deck Rule | Example Expiry |
| :--- | :--- | :--- | :--- | :--- |
| **QR General** | `Qrgeneral` | Clothes, retail goods, auto parts, supplies | `ANY` | Never |
| **QR Fresh** | `Qrfresh` | Cut flowers, seafood, fruit, vegetables, meat | `ANY` | `7 days` |
| **QR Pharma** | `Qrpharma` | Vaccines, insulin, temperature-controlled medicine | `ANY` | TBD |
| **QR Courier** | `Qrcourier` | Express e-commerce parcels | `ANY` | TBD |
| **QR Mail** | `Qrmail` | International postal & diplomatic mail | `ANY` | Never |
| **QR TechLift** | `Qrtechlift` | Chips, semiconductors, AI servers | `ANY` | TBD |
| **QR SecureLift** | `Qrsecurelift` | Gold, jewelry, banknotes, flagship electronics | `ANY` | TBD |
| **QR Masterpiece** | `Qrmasterpiece` | Fine art, museum crates | `ANY` | TBD |
| **QR Live** | `Qrlive` | Racehorses, livestock, pets | `MAIN_ONLY` *(horses/livestock)* | TBD |
| **QR Aerospace** | `Qraerospace` | Jet engines, AOG spares, avionics | `MAIN_ONLY` | TBD |
| **QR EnergyLift** | `Qrenergylift` | Heavy oil & gas machinery, turbines, transformers | `MAIN_ONLY` | TBD |
| **QR Drive** | `Qrdrive` | Supercars, luxury vehicles, race cars | `MAIN_ONLY` | TBD |

**Optional Modifiers:**
- **`Q-Prime (VIC)`** — Rush priority tag.
- **`Dangerous Goods (CAO)`** — Forces `MAIN_ONLY` placement and adds a NOTOC alert.

### Operating, Landing & Cargo Reputation Rules
- **Universal Landing Rate Law:** Max allowed landing rate is **`500 fpm`** across all cargo; stricter product tier overrides apply lower (`QR TechLift = 250 fpm`, `QR EnergyLift = 350 fpm`).
- **Per-Pallet Landing Check (`cargo_v2_manifest_items.landing_check`):** Evaluated on PIREP submit and approval for **every** pallet on the manifest. `landing_score = (landing_pass / total) * 2.5` (`0.00–2.50`).
- **Per-Pallet Delivery Time SLA (`cargo_v2_manifest_items.time_check`):** Evaluated on PIREP approval **only** for pallets where `pallet.destination_icao == manifest.destination_icao`, comparing `arrived_at - pallet.created_at` against `cargo_v2_settings`:
  - **Q-Prime (`is_q_prime = true`):** `reputation_qprime_days = 3` days
  - **Standard (`is_q_prime = false`):** `reputation_standard_days = 7` days
  - `time_score = (time_pass / dest_total) * 2.5` (`0.00–2.50`; `NULL` if 0 due pallets on a transit stop)
- **Manifest & Airline Cargo Reputation (`0.00–5.00` scale, matching Passenger Ops):**
  - Per-manifest: `reputation_score = round(time_score + landing_score, 2)` when both scores exist (`NULL` for empty ferry / transit-only legs).
  - Airline-wide (`GET /api/cargo/reputation`): `AVG(time_score) + AVG(landing_score)` across all `COMPLETED` manifests (so transit legs still contribute to Landing without unfairly skewing Time).
- **Landing Rate Source:** Saved as positive magnitude `abs(landing_fpm)` on `cargo_v2_manifests.landing_fpm` (`SMALLINT UNSIGNED`, locked from IF PublicApi v3 when selected flight matches the route, or manual input). Live/API landing rate checks run through the **OryxGate / IF v3 5-min TTL cache**.

---

## 3. One System for Both Live Mode & Normal Mode

Both modes share the **exact same warehouse pool, tables, loading logic, and workflow**.

Real-world Qatar Airways Cargo operates ~30 B77F freighters. We mirror that:
- **Live Mode:** Max **~5 `LIVE` frames** (real IF Live fleet planes, linked to `live_aircraft`). **Supports 2 pilots on one leg** (takeoff pilot + landing pilot).
- **Normal Mode:** **25–28 `VIRTUAL` frames** (predefined virtual B77F planes). **1 pilot per leg** (consecutive leg sharing allowed).
- **Starting Hub:** **All** frames initially spawn at **`OTHH` (Doha)**.

### Easy Upgrade Path (Virtual → Live)
If the VA acquires a new real Live plane later, we simply **update that virtual frame to `LIVE` in the database** (attach its `live_aircraft_id`) — or retire the virtual frame. No code changes, no lost history.

### Auto-Release Timer (When a Pilot Claims a Plane)
If a pilot claims a plane and doesn't fly it within the time limit, it automatically goes back to `READY`:
- **Parked at `OTHH`:** **`6 hours`**
- **Parked outside `OTHH`:** **`12 hours`**

---

## 4. Cargo Statuses, Flight Lifecycles & Drop-Off Rules

### A. Pallet Statuses (`cargo_v2_pallets`)
| Status | Location Columns | What It Means |
| :--- | :--- | :--- |
| **`OPEN`** | `current_icao = 'OTHH'`, fleet/slot = `NULL` | Sitting in the airport warehouse, available for any pilot. |
| **`RESERVED`** | `current_icao = 'OTHH'`, fleet/slot = `NULL` | Booked/held by a specific pilot (max **60 pallets** total per pilot, **7-day** limit). |
| **`IN_PLANE`** | `current_icao = NULL`, `current_fleet_id`, `current_slot_code` (`MD-01`..`MD-27` / `LD-01`..`LD-10`) | Loaded inside a specific aircraft deck slot (hidden from warehouse views; DB enforces `UNIQUE(current_fleet_id, current_slot_code)`). |
| **`DELIVERED`** | `current_icao = destination_icao`, fleet/slot = `NULL` | Unloaded at its final destination after PIREP approval. |
| **`EXPIRED`** | Last airport ICAO | Past `expires_at` before delivery. |

### B. Standardized Slot Code Format
- **Always use `MD-01`..`MD-27`** (Main Deck) and **`LD-01`..`LD-10`** (Lower Deck) everywhere across `cargo_v2_pallets.current_slot_code`, `cargo_v2_manifest_items.slot_code`, `cargo_packing.py`, and the frontend UI.
- In `cargo_v2_pallet_events` (`from_location` / `to_location`), combine as `<REG>_<SLOT>` (e.g., `A7-BFA_MD-12`, `A7-BFA_LD-03`).

### C. Manifest / Leg Statuses (`cargo_v2_manifests`)
| Status | Meaning | Trigger |
| :--- | :--- | :--- |
| **`LOADING`** | Pilot claimed plane and is loading pallets onto the deck | Auto-created when manifest opens / first pallet is loaded |
| **`IN_FLIGHT`** | Plane has departed with this manifest's cargo | Pilot clicks **Confirm Load / Depart** *(optional `LIVE`: OryxGate `TAKEOFF` event)* |
| **`AWAITING_PIREP`** | Landed; waiting for PIREP approval before unloading | Pilot files PIREP (`departure_pirep_id` / `arrival_pirep_id` saved) *(or OryxGate `LANDING` event)* |
| **`COMPLETED`** | PIREP(s) approved & cargo unloaded (`DELIVERED` / `DROPPED_OPEN` / `CARRIED_OVER`) | Staff approves PIREP & pilot unloads; frame returns to `READY` |
| **`CANCELLED`** | Aborted before departure | Pilot cancels or `6h`/`12h` claim expires; pallets return to `OPEN` / `RESERVED` |

### C. Unified `schedule_id` (`LIVE` & `VIRTUAL`)
- **`LIVE` mode:** Uses the real IF v3 `Schedule.id` (UUID) created via OryxGate (`flightType: 3` Cargo, `isTimeless: true`).
- **`VIRTUAL` mode:** Uses a generated local ID (e.g., `v-sch-00001`) stored in the exact same `schedule_id` column.

### D. Direct, Hub & Multi-Stop Chain Flights
Every flight leg is **1 manifest** with its own `schedule_id`, and every pallet tracks its own `destination_icao`:
- **Direct (`KLAX → LEMD`):** 1 manifest; pallets deliver at `LEMD`.
- **Hub Round-Trip (`OTHH → EGLL → OTHH`):** 2 manifests; outbound delivers to `EGLL`, return loads `OTHH`-bound cargo (supported by `hub_destination_weight`).
- **Multi-Stop Chain (`OTHH → LEMD → KPAE → NZAA → OTHH`):** After PIREP approval at each stop, pallets matching the arrival airport become `DELIVERED`. Through-cargo **stays `IN_PLANE`** (recorded as `CARRIED_OVER` in `cargo_v2_manifest_items` so every leg keeps an accurate historical loadsheet) — or can be unloaded early back to `OPEN`.

### E. Drop-Off, Snapshot & 3-Month Retention Rules
- A pilot **cannot** drop cargo off at an airport if they want to keep it private/locked. Unloading short of `destination_icao` returns the pallet to **`OPEN`** at the new airport (`current_icao = new_icao`, `current_fleet_id = NULL`, `current_slot_code = NULL`, `current_manifest_id = NULL`).
- **Frozen Manifest Snapshots:** `total_pallets`, `total_weight_kg`, and `has_notoc` are frozen on `cargo_v2_manifests` when a leg departs/completes so historical pilot tonnage and leg stats **never zero out** when old pallets are deleted.
- **Single-Table Retention:** Finished (`DELIVERED` or `EXPIRED`) pallets stay in `cargo_v2_pallets` for **3 months from `COALESCE(delivered_at, updated_at)`** (NOT `created_at`, so a non-expiring `QR General` pallet isn't purged days after delivery). `ON DELETE CASCADE` on `cargo_v2_manifest_items.pallet_id` and `cargo_v2_pallet_events.pallet_id` automatically purges matching child rows.
- **Backend Guard Reminders:**
  - **Oversized Even-Slot Rule:** `slots_required` must be `1` (standard pallet) OR a positive **even** number (`2, 4, 6, 8, 10`) — **odd numbers > 1 (e.g., `3, 5, 7`) are rejected** at DB (`CHECK` constraint), Pydantic API, and Admin UI layers so oversized cargo always aligns cleanly as paired rectangles on the B77F grid.
  - Both `load_pallets` and `move_pallet_slot` must expand every onboard pallet's full `slots_required` footprint when checking slot collisions (never anchor-only).
  - Deck mutations (`load`, `move-slot`, `unload-to-warehouse`) require `fleet.mode != 'RETIRED'`, `fleet.status == 'CLAIMED'`, and active manifest `status == 'LOADING'`.
  - When the `6h`/`12h` claim auto-release timer fires on a `LOADING` manifest, only return newly loaded pallets to `OPEN`/`RESERVED` — **do not** dump `CARRIED_OVER` through-cargo from a previous chain leg.

### F. Post-Load Dispatch Center, Web PIREPs & 3-Leg Route Chains
See full specs in `docs/cargo-route-dispatch-spec.md` and `docs/cargo-pirep-and-multileg-spec.md`:
1. **Claim (DB lock only)** — clicking Claim on `/cargo` locks the airframe locally (`CLAIMED`) with **zero** IF v3 schedule created yet (since pallets and destination are not known yet).
2. **Load Deck (`/cargo/dispatch/:fleetId`)** — pilot loads pallets onto `MD-01..27` / `LD-01..10`, clicks **Dispatch (N)**.
3. **Smart Route Selector (`GET /api/cargo/manifests/{id}/route-options`)** — aggregates loaded pallets by `destination_icao` (count, kg, urgency), calculates great-circle distance (`haversine_nm`), flags out-of-range routes (`> max_range_nm`), and blocks `destination_icao == origin_icao`.
4. **Confirm Dispatch & Depart (`/cargo/flights/:manifestId`)** — creates or updates the timeless IF v3 **Cargo** schedule (`flightType: 3`, `isTimeless: true`, formatted `briefing`) on `LIVE` (using temporary `if_live_client.py` until [Qatari-Virtual/OryxGate#102](https://github.com/Qatari-Virtual/OryxGate/issues/102) merges), keeps local `v-sch-*` on `VIRTUAL`, and returns **SimBrief** & **FlightAware** dispatch links plus **Copy Briefing** for both modes.
5. **Global Roaming 3-Leg Chains** — pilots can schedule up to **3 legs ahead** (no requirement to return to `OTHH`; aircraft roam globally). Future `PLANNED` legs create eager IF v3 schedules immediately on `LIVE` (`"CARGO TBD"` briefing, queued in order `leg1 -> leg2 -> leg3`), update their briefing on depart, carry over `CARRIED_OVER` pallets automatically, and support **Open for Handoff** legs shown under **`/cargo` -> Open Legs**.
6. **Web PIREP System** — mirrors `Oryxie` (`fleet_pirep_cog.py` + `christmas_service.py`): auto-fills flight duration via `OryxGate`, supports 50/50 dual-pilot split on `LIVE`, submits directly via `OryxGate.submit_pirep()`, polls `pireps.status` (`0` Pending / `1` Approved / `2` Rejected), and auto-clears rejected PIREP links so pilots can re-file cleanly.
7. **My Active Cargo Flights** shortcut on `/cargo` links directly back to active `LOADING` / `IN_FLIGHT` manifests.

---

## 5. Starting Small: B77F Only

The experiment starts with one fixed aircraft model: **Boeing 777F**.

- **Main Deck:** `27` pallet slots — tall ceiling (`3.0 m`), required for `MAIN_ONLY` cargo (horses, cars, jet engines, heavy machinery, Dangerous Goods).
- **Lower Deck (Belly):** `10` pallet slots — lower ceiling (`1.63 m`), `ANY` cargo only. Displayed top-down (diagram `B`) as **Forward Hold (`BF`: `LD-01`..`LD-05`)** + **unlabeled hatched wingbox divider** + **Aft Hold (`BA`: `LD-06`..`LD-10`)**.
- **Airframe Blueprints:** Official Boeing 777-200LR/-300ER/-F ACAP Rev G (p. 19) CAD vectors in `frontend/public/airframes/` (`B77F.svg`, `B77F-fuselage.svg`, `B77F-lower-fuselage.svg`).
- **Total:** `37` pallet slots | `~100,000–102,000 kg` max payload.

More aircraft types (other freighters or passenger belly cargo) can be added later simply by inserting a new row in the aircraft profiles table.

---

## 6. How Cargo Is Generated (Pallet-by-Pallet + Staff Controls)

### A. Minimal Airport Table (Reuses Existing Python Airport Library)
We already have an airport library / data file in Python (`backend/app/assets/airports.csv`) with coordinates and names. So the Cargo DB **only** needs to store:
- **`icao`** (e.g., `OTHH`, `KJFK`, `HKJK`)
- **`tier`** (`HUB`, `MAJOR`, `SPOKE`)
- **`pallet_capacity`** (max pallets that airport's warehouse can hold — e.g., `OTHH` = `100`, exact numbers TBD after research)

### B. Route Guardrails (No Static Route Database)
1. **Distance (`500 nm` – `4,800 nm`):** Calculated from our existing airport coordinates library. Prevents unrealistic short hops and impossible over-range spawns.
2. **Tier Gravity Rules:**
   - `HUB ↔ Anything` — Allowed
   - `MAJOR ↔ MAJOR` — Allowed
   - `MAJOR ↔ SPOKE` — Allowed
   - `SPOKE ↔ SPOKE` — **Blocked**
3. **Doha (`OTHH`) Hub Destination Weighting:** Configurable bias in `cargo_v2_settings` (e.g., `hub_destination_weight`) so a healthy share of spawned pallets naturally route back toward `OTHH` instead of scattering evenly across all `MAJOR` airports.

### C. Cargo Assets Folder (`backend/app/assets/cargo/`)
All cargo product images live directly in `backend/app/assets/cargo/` (auto-trimmed transparent RGBA `.webp` — **34 assets** currently live; `.png`/`.jpg` also supported). **No JSON mapping file is used:** the backend scans the folder directly (`GET /api/cargo/admin/assets`), and staff manage template rows directly in `/cargo/admin` → **Tiers & Templates**. Coders only need to drop image files into the folder.

### D. Batch Generation of Individual Pallets
Each time the generator runs for an airport, it picks a valid product tier & destination and spawns **5–10 individual pallets** (configurable by staff).

Example — if it spawns **6 `QR Live` pallets**:
```text
Qrlive1000001
Qrlive1000002
Qrlive1000003
Qrlive1000004
Qrlive1000005
Qrlive1000006
```
- If a pilot takes **3 pallets**, those 3 become `IN_PLANE` and the remaining **3 stay `OPEN`** in the warehouse.
- Easy to track, easy to drag-and-drop one pallet at a time, and easy to check on landing.

### E. Tier-Based Expiry (Some Never Expire)
Each product tier defines whether its pallets expire:
- **Perishable / Time-Sensitive** (e.g., `QR Fresh`): expires after e.g. **`7 days`**.
- **Non-Perishable** (e.g., `QR General` clothes, `QR Mail`): **never expires** (`expiry_days = NULL`).
- Special events can optionally set a custom deadline later.

### F. Staff-Managed Generation Rates (No Flooding!)
Staff can control cargo generation straight from the backend/admin panel so the system **never** fills up with thousands of unwanted pallets:
- **Pause / Resume** automatic generation globally
- **Generation interval** (how often the generator runs)
- **Max batches per run** & **pallet count per batch** (default `5–10`)
- **Hard cap per airport** (never spawns past `pallet_capacity`)
- **Per-tier toggle / spawn rate** (so staff can tune how often specific tiers appear)

---

## 7. Database Tables (`cargo_v2_*` — Isolated on Test DB)

Production already has older cargo challenge tables (`cargo_aircraft`, `cargo_airports`, `cargo_challenges`, `cargo_items`, `group_cargo`). All new tables use the **`cargo_v2_`** prefix so they never collide with anything existing.

| Table | Simple Purpose |
| :--- | :--- |
| **`cargo_v2_airports`** | Minimal table: `icao` (PK), `tier` (`HUB`/`MAJOR`/`SPOKE`), `pallet_capacity`, `is_active`. Coordinates/names come from our existing Python airport library. |
| **`cargo_v2_settings`** | Staff-managed generation controls: pause/resume flag, generation interval, batch min/max (`5–10`), max pallets per run, global cap, `hub_destination_weight` (`OTHH` bias), special event overrides. |
| **`cargo_v2_aircraft_profiles`** | Deck capacity & JSON slot map (starting with **B77F**: 27 main + 10 lower slots, max payload kg). |
| **`cargo_v2_fleet`** | All **`LIVE`** (~5 max) and **`VIRTUAL`** (25–28) B77F frames. Tracks registration, mode (`LIVE`/`VIRTUAL`/`RETIRED`), optional `live_aircraft_id`, `current_icao`, claim status, claimed pilot, and `claim_expires_at` (`6h` at `OTHH` / `12h` outside). |
| **`cargo_v2_product_tiers`** | The 12 QR Cargo tiers: ID prefix (e.g. `Qrlive`), next sequence counter, default `asset_key`, weight per pallet range, `slots_required` (default `1`), export ICAOs, deck rule, `expiry_days` (nullable = never expires), spawn rate weight, NOTOC code, and nullable `max_landing_fpm`. |
| **`cargo_v2_pallet_templates`** | Specific item names & images under each tier (24 seeded, 2 per tier). Stores `image_id` (filename or stem in `backend/app/assets/cargo/`) plus optional overrides (`deck_rule`, `slots_required`, `min_weight_kg`, `max_weight_kg`, `export_icaos`). |
| **`cargo_v2_pallets`** | Every individual pallet in the **single shared pool**. Stores `pallet_id` (PK, e.g. `Qrlive1000001`), `template_id`, `image_id`, `origin_icao`, `current_icao`, `current_fleet_id`, `current_slot_code` (`MD-01`..`MD-27` / `LD-01`..`LD-10`), `destination_icao`, weight, `slots_required`, modifiers, `status`, `reserved_by_pilot_id`, `reserved_expires_at` (7-day limit), `current_manifest_id`, and nullable `expires_at`. |
| **`cargo_v2_manifests`** | Each flight leg on a frame: `schedule_id` (IF v3 UUID in `LIVE` or `v-sch-*` in `VIRTUAL`), `departure_pilot_id` and `arrival_pilot_id`, mode (`LIVE`/`VIRTUAL`), route, status, frozen snapshots (`total_pallets`, `total_weight_kg`, `has_notoc`), `abs(landing_fpm)` (pilot-submitted PIREP), `departure_pirep_id`, `arrival_pirep_id`, timestamps. |
| **`cargo_v2_manifest_items`** | Links individual `pallet_id`s to a manifest with exact deck slot positions (e.g., `MD-01`, `LD-03`), `slots_required` (default `1`), and per-pallet landing check result. |
| **`cargo_v2_pallet_events`** | Full audit log (generated, reserved, loaded, moved slot, departed, dropped back to `OPEN`, delivered, expired). |

---

## 8. Backend Structure (Completely Separate Module)

The cargo backend will live in **its own isolated files** inside the OryxOps FastAPI repo — **without modifying existing features or code logic** (only adding one clean router mount when ready):

- `backend/migrations/002_cargo_v2.sql`, `003_cargo_v2_seed_airports.sql`, `004_cargo_v2_seed_fleet_and_templates.sql` — Sandbox DB schema & seed migrations (10 tables, 59 airports, `A7-BFA` LIVE, 24 templates)
- `backend/app/core/cargo_database.py` — Isolated async engine bound strictly to `CA_DATABASE_URL` (`pool_recycle=1800`)
- `backend/app/models/cargo_models.py` — SQLAlchemy models (all 10 `cargo_v2_*` tables)
- `backend/app/schemas/cargo.py` — Request/response schemas (incl. `CargoLiveStatusOut`)
- `backend/app/services/cargo_generator.py` — Uses existing `airports.csv`, tier gravity, `OTHH` bias, `5–10` pallet batches, template overrides, atomic `next_seq`
- `backend/app/services/cargo_packing.py` — B77F `MD-01..27` / `LD-01..10` validation, DG/weight/oversized checks, auto-pack
- `backend/app/services/cargo_service.py` — Reservations (60/7d), claims (`6h`/`12h`, `CARRIED_OVER`-safe), manifests/NOTOC, live OryxGate enrichment, folder-based asset lookup (no JSON), 3-month cleanup
- `backend/app/api/endpoints/cargo.py` — `/api/cargo/*` endpoints (pilot, admin CRUD, `/admin/assets`)

---

## 9. Experiment Roadmap (How Cargo Aligns with OryxOps)

| Stage | OryxOps Phase | Scope |
| :--- | :--- | :--- |
| **Stage 1 — Test DB & Isolated Backend** *(Now)* | Phase 1 *(No Economy)* | Build `cargo_v2_*` tables on test DB, seed airports + 12 products + B77F profile + 25–28 `VIRTUAL` frames at `OTHH`, build staff-controlled pallet generator (`5–10` pallets, tier IDs + expiry), Global Warehouse API (60-pallet / 7-day reservation), claim/auto-release (`6h`/`12h`), slot API, Manifest/NOTOC, route formation, OryxGate `landing_fpm` check, drop-off to `OPEN`, leg sharing (`LIVE`: 2 pilots/leg allowed; `VIRTUAL`: 1 pilot/leg). |
| **Stage 2 — Frontend & Drag-and-Drop** *(Shipped `C4.1–C4.8`, polishing `C4.9–C4.10` / `C5.5`)* | Phase 1 *(No Economy)* | Ready Aircraft board (`/cargo`), Global Warehouse (`/cargo/warehouse`), Dispatch Loader (`/cargo/dispatch/:fleetId`) with global header portal, `Split` / `Zoom` / `Preview` deck views, minimal `174px` cards with burgundy `N×` badge, flag/ICAO pill, slot-sized drag ghost, Batch Summary `Sheet`, 34 transparent trimmed `.webp` assets, and Flight Dispatch Center (`/cargo/flights/:manifestId`). **Next:** Bar re-layout + flipped `LOAD | UNLOAD` view (`C4.9`), pilot avatar ribbons (`C4.10`), and arrival `UNLOAD` staging (`C5.5`). |
| **Stage 3 — Live Experiment & Tuning** | Phase 1 *(No Economy)* | Run the cargo experiment with pilots, finalize per-tier `max_landing_fpm` limits, airport `pallet_capacity` numbers, and landing-rule penalties based on real usage. |
| **Stage 4 — Economy Integration** *(If Successful)* | **Phase 2** *(Economy)* | When OryxOps rolls out its economy in Phase 2, connect Cargo deliveries, `Q-Prime`, and landing rules to the Phase 2 economy/payout system and migrate `cargo_v2_*` to production. |

---

## 10. Still To Be Decided Later (Tracked, Not Blocking Stage 1)
- Exact `pallet_capacity` for each airport (`OTHH`, `MAJOR`, `SPOKE`) *(research)*
- Exact `expiry_days` for each of the 12 tiers (confirmed so far: `QR Fresh` = `7 days`, `QR General` / `QR Mail` = never)
- Exact `max_landing_fpm` numbers & violation penalties per tier *(team research)*
- Staff default generation rate numbers (interval, max batches per run)
- Frontend host & UI design *(decision with CEO)*
- Phase 2 economy/payout rules *(only if experiment succeeds)*
