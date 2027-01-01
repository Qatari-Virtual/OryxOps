# Cargo Web PIREP System & 3-Leg Route Chain Specification

> **Status:** Active Implementation (SDD Phase 1 -> 2 -> 3)  
> **Scope:** Brings `Oryxie`'s CrewCenter PIREP submission/approval workflow into OryxOps Web and enables global roaming **up to 3-leg route chains** (`LIVE` & `VIRTUAL`).

---

## 1. Web PIREP System (Mirrors `Oryxie` `fleet_pirep_cog.py` + `christmas_service.py`)

### Operational Flow (Updated — PIREP-Gated Arrival, Identical for `LIVE` & `VIRTUAL`)
1. **Auto-Detect Flight Details (`GET /api/cargo/manifests/{manifest_id}/pirep-suggestion`)**
   - Pre-fills `origin_icao`, `destination_icao`, `aircraft_type` (`B77F`), **`flight_num` (`QC<callsign_digits> <registration>`, e.g. `QC002 A7-BFA`)**, `date` (UTC today), and `pilot_id` / optional `copilot_id`.
   - **`LIVE` mode (`fleet.live_aircraft_id`):** calls IF PublicApi v3 **`GET /live/aircraft/{aircraftId}/flights`** (5-min in-memory TTL cache, matching `Oryxie` `fleet_pirep_cog.py`) to populate the ACARS-style **Recent Completed Flights** picker (`originIcao`, `destinationIcao`, `callsign`, `flightTimeMinutes`, UTC date).
   - **`VIRTUAL` mode (or fallback):** calls IF PublicApi v3 **`GET /users/{userId}/flights`** (5-min in-memory TTL cache) returning `totalTime`, `fuelUsedKg`, and recent flights.
   - Exact route matches are sorted first with a `MATCH` badge and auto-selected.
2. **Submit PIREP (`POST /api/cargo/manifests/{manifest_id}/pirep`)**
   - Validates caller is assigned Captain (`departure_pilot_id`) or Co-Pilot (`arrival_pilot_id`).
   - Blocks duplicate submission when `departure_pirep_id` (or `arrival_pirep_id` for Pilot 2) is already linked.
   - Always submits under CrewCenter's **`ROTW (or Events)`** aircraft (`aircraft_id = 11`).
   - If OryxGate returns `pirep_id: null` after saving, `_resolve_pirep_id()` checks only **unclaimed** rows in `pireps` matching `pilotid`, `departure`, `arrival`, `aircraftid = 11`, `date >= min_date`, and the **exact `flightnum`** — never grabbing another manifest's or another aircraft's PIREP on the same route.
   - **`LIVE` mode:** Allows dual-pilot submission with **50/50 duration split** (`split_duration_minutes`) — submitting Pilot 1 -> `departure_pirep_id` and Pilot 2 -> `arrival_pirep_id` via **`OryxGate.submit_pirep()`**.
   - **`VIRTUAL` mode:** Single pilot only (`arrival_pilot_id = departure_pilot_id`); submits via **`OryxGate.submit_pirep()`**.
   - Moves manifest status from `IN_FLIGHT` -> `AWAITING_PIREP`.
3. **Approval Sync, Bay Unlock & Rejected Link Recovery**
   - `GET /api/cargo/manifests/{id}` and `GET /api/cargo/manifests/{id}/chain` call `sync_manifest_pirep_statuses()` on every load/refresh, reading `pireps.status` from the main DB (`0 = PENDING`, `1 = APPROVED`, `2 = REJECTED`). Self-heal matches the fleet's registration in `flightnum`, excludes already-claimed PIREP IDs, and prefers `PENDING` rows.
   - **`status == 1` (APPROVED):** moves the aircraft to `destination_icao` (`status = "CLAIMED"`), marks the manifest `COMPLETED`, evaluates Cargo Reputation (`time_score` + `landing_score`), and **keeps all cargo onboard** so the pilot opens **`Open Load / Unload Bay`** (strictly gated on `APPROVED` PIREP status for both pilots on dual-pilot `LIVE` legs).
   - **`status == 2` (REJECTED):** clears the stored `departure_pirep_id` / `arrival_pirep_id` link automatically so the pilot can fix details and re-file immediately via **Re-file PIREP**.
   - **Flight Result Dialog (`CargoFlightResultDialog.tsx`):** opens automatically only on `Refresh` when **`APPROVED`** (or via the **Flight Result** button on completed manifests) — never on submit or while pending/rejected. **Go to Unload Bay** is strictly gated on `APPROVED` status.
4. **Live Hardest-Landing Check (`GET /api/cargo/manifests/{manifest_id}/landing-check`)**
   - Read-only, non-persisted check derived from IF PublicApi v3 `landingStats[]` (5-min in-memory TTL cache, `429 Retry-After`).
   - Go-arounds produce no `landingStats` entry; multiple landings (bounces/touch-and-go) select the **hardest** (`max |verticalSpeed| × 196.850394` fpm).
   - Compares live against onboard cargo's strictest `max_landing_fpm` (`PASS` / `FAIL` / `OK` / `UNAVAILABLE`).

### UI (`CargoFlight.tsx`, `CargoPirepModal.tsx`, `CargoFlightCenter.tsx`, `CargoFlightResultDialog.tsx`, `PaperManifestSheet.tsx`)
- **`CargoFlight.tsx` (`/cargo/flight/:fleetId`, `TASK-7.21`):** Unified 4-step tabbed page (`1 Load`, `2 Depart`, `3 Fly`, `4 Deliver`) wrapping `CargoDispatch` and embedded `CargoFlightCenter`. Legacy `/cargo/dispatch/:fleetId` redirects here.
- **`CargoMap.tsx` (`/cargo/map`, `TASK-7.20`):** Full-screen Cargo Map replacing `CargoWarehouse.tsx` (`/cargo/warehouse` redirects to `/cargo/map`).
- **`CargoFleet.tsx` (`/cargo`, `TASK-7.19`):** Redesigned onto the single-column `Page` / `Section` / `Ring` layout defined in [`ui-patterns.md`](ui-patterns.md).
- **`CargoFlightCenter.tsx`:** Works standalone (`/cargo/flights/:manifestId`) or embedded inside `CargoFlight.tsx`; gates **Open Load / Unload Bay** strictly on `COMPLETED` + `APPROVED` PIREP status and guards `refetchLandingCheck()` to `IN_FLIGHT` / `AWAITING_PIREP`.
- **`PaperManifestSheet.tsx`:** always-white paper **AIR CARGO MANIFEST** (light & dark mode via `.oryx-paper-sheet`), grouped by **Cargo Type** (no destination column, no raw pallet IDs), compact slot ranges (`MD 1–6`, `LD L1–L10`), NOTOC with strictest governing `max_landing_fpm` from DB, new `QRV_Cargo_Logo.webp`, and isolated `@media print` A4 PDF output.
- **`CargoDispatch.tsx` / `WarehouseBayGrid.tsx`:** centered **`[FLAG] <City> Warehouse <ICAO>`** badge between left counts and right action button.
- Zero Unicode emojis; `@remixicon/react` icons only.

---

## 2. Global Roaming Multi-Leg Route Chains (Max 3 Legs)

### Core Rules
- **Max 3 legs per chain** (e.g., `OTHH -> EBLG -> EGLL -> VABB`). **No requirement to return to `OTHH`** — freighters roam freely around the world.
- **Leg 1:** Active loaded leg (`LOADING` -> `IN_FLIGHT` -> `AWAITING_PIREP` -> `COMPLETED`).
- **Legs 2–3 (`PLANNED`):** Reserve consecutive route hops ahead of time (`leg1.dest == leg2.origin`, `leg2.dest == leg3.origin`, each `origin != dest`, active airport, `<= max_range_nm`).
- **Cargo Handling on Future Legs:** Future `PLANNED` legs start with TBD cargo; when Leg `N` completes, any `CARRIED_OVER` pallets automatically re-attach to Leg `N+1` when Leg `N+1` promotes to `LOADING`, and the pilot can load additional pallets at the stop before departing.
- **`LIVE` Mode IF v3 Eager Scheduling:**
  - When future `PLANNED` legs are added on a `LIVE` aircraft, **create their IF v3 timeless Cargo schedules right away** (`flightType: 3`, `isTimeless: true`, `"CARGO TBD — PLANNED LEG"` briefing), queue them in order `leg1 -> leg2 -> leg3` directly below the assigned block (`GATE-8` rule), and assign Captain (`role=0`) + optional FO (`role=1`).
  - When a `PLANNED` leg later departs via `depart_manifest()`, **update its existing IF v3 schedule briefing** via `update_schedule()` instead of creating a duplicate schedule!
  - Cancelling a `PLANNED` leg deletes only that leg's IF v3 schedule.
  - *(Uses temporary Option B `if_live_client.py` adapter inside `cargo_service.py`; migrates to `OryxGate` once [Qatari-Virtual/OryxGate#102](https://github.com/Qatari-Virtual/OryxGate/issues/102) lands.)*
- **`VIRTUAL` Mode:** Creates local `v-sch-*` `PLANNED` manifest rows (zero IF v3 calls). Single pilot per leg; supports cross-leg handoffs!

### Crew Handoff & Open Legs (Both Modes)
- Any `PLANNED` or `LOADING` leg can be marked **`open_for_handoff = true`** (`POST /api/cargo/manifests/{id}/handoff`), releasing its assigned pilot so another pilot can claim it.
- On `LIVE`, marking a leg open removes its IF v3 crew assignment; claiming it assigns the new Captain (`role=0`).
- When Leg `N` completes:
  - If Leg `N+1` exists and is **assigned to a pilot**, promote Leg `N+1` to `LOADING` and keep the aircraft `CLAIMED` by Leg `N+1`'s pilot at `arrival_icao`.
  - If Leg `N+1` exists and is **`open_for_handoff = true`**, promote Leg `N+1` to `LOADING` (open) and set the aircraft `READY` at `arrival_icao` so any pilot can claim it from **`/cargo` -> Open Legs**!
  - If no Leg `N+1` exists, return aircraft to `READY` at `arrival_icao`.

---

## 3. Database Migration (`backend/migrations/006_cargo_v2_multileg_chains.sql`)
- Adds nullable `chain_id VARCHAR(36)` (indexed) to `cargo_v2_manifests`.
- Adds `leg_number TINYINT UNSIGNED NOT NULL DEFAULT 1` to `cargo_v2_manifests`.
- Adds `open_for_handoff TINYINT(1) NOT NULL DEFAULT 0` to `cargo_v2_manifests`.
- Extends `cargo_v2_manifests.status` ENUM with `'PLANNED'`.

---

## 4. API Endpoints
| Endpoint | Purpose |
| :--- | :--- |
| `GET /api/cargo/manifests/{id}/pirep-suggestion` | Pre-fill PIREP details (`LIVE` org aircraft log / `VIRTUAL` user logbook, 5-min TTL cache) |
| `GET /api/cargo/manifests/{id}/landing-check` | Non-persisted hardest-landing check from IF v3 `landingStats[]` (5-min TTL cache) |
| `GET /api/cargo/reputation` | Airline-wide Cargo Reputation (`0.00–5.00` = `AVG(time_score) + AVG(landing_score)` across `COMPLETED` manifests) + pass rates & recent manifests |
| `POST /api/cargo/manifests/{id}/pirep` | Submit Cargo PIREP(s) via `OryxGate.submit_pirep()` (`aircraft_id=11`, dual-pilot 50/50 split on `LIVE`, persists `landing_fpm` and stamps per-pallet `landing_check`) |
| `GET /api/cargo/manifests/{id}/chain` | Return all legs in the manifest's chain + synced CrewCenter PIREP statuses |
| `POST /api/cargo/manifests/{id}/plan-legs` | Plan up to 2 future legs ahead (max 3 total; eager IF v3 schedules on `LIVE`) |
| `POST /api/cargo/manifests/{id}/handoff` | Open/close a `PLANNED`/`LOADING` leg for another pilot to claim |
| `POST /api/cargo/manifests/{id}/claim-leg` | Claim an open handoff leg |
| `DELETE /api/cargo/manifests/{id}/leg` | Cancel a `PLANNED` leg (deletes IF v3 schedule on `LIVE`) |
| `GET /api/cargo/open-legs` | List all legs currently `open_for_handoff = true` for `/cargo` **Open Legs** tab |
| `POST /api/cargo/fleet/{fleet_id}/unload-to-warehouse` | Unload onboard pallets by `scope` (`"selected"` \| `"due"` \| `"all"`). Matching destination -> `DELIVERED`; non-matching -> `OPEN` (or `RESERVED` during `LOADING` if still held) |

---

## 5. Load / Unload Bay — Custom SVG Hulls & Destination-Aware Unloading

### Unload Semantics (`POST /api/cargo/fleet/{fleet_id}/unload-to-warehouse`)
- Request body: `{ "pallet_ids": string[], "scope": "selected" | "due" | "all" }` (defaults to `"selected"` for backward compatibility).
  - **`"due"`:** unloads only onboard pallets where `destination_icao == fleet.current_icao`.
  - **`"all"`:** unloads every onboard pallet at `fleet.current_icao`.
  - **`"selected"`:** unloads only the requested `pallet_ids` currently on `fleet_id`.
- Per-pallet state transition:
  - **`destination_icao == fleet.current_icao`:** marks pallet **`DELIVERED`** (`delivered_at = now`, clears `reserved_by_pilot_id`/`reserved_expires_at`, logs `DELIVERED` event with `actor_pilot_id = pilot_id`, updates `CargoManifestItem.unloaded_action = "DELIVERED"` on non-`LOADING` manifests or removes from `LOADING` manifests). Immediately appears in the green batched `DELIVERED` cards below the drop zone.
  - **`destination_icao != fleet.current_icao`:** returns pallet to `fleet.current_icao` warehouse as **`OPEN`** (preserves `RESERVED` only if unloaded pre-takeoff while still under an active reservation). Logs `UNLOADED_OPEN` event.

### Flight Page Stepper & Unload UI (`CargoFlight.tsx`, `CargoDispatch.tsx`)
- **3-step flow (`CargoFlight.tsx`, TASK-7.27):** Combines `Load` and `Deliver` into one unified **`1 Load & Deliver`** step alongside **`2 Depart`** and **`3 Fly`**. Legacy `?step=deliver` and `?step=unload` links stay supported and open `Load & Deliver` with **Unload** active.
- **Load / Unload toggle (`CargoDispatch.tsx`):** Compact `Load` | `Unload` segmented toggle (`RiUploadLine` / `RiDownloadLine`, `aria-pressed`, shows `Unload (N)` when cargo is due at `current_icao`) right inside the bay action bar. Defaults to **Unload** when pallets are due at the current airport.
- **Unified joined panel:** Drop zone, batched `DELIVERED` cards, and the middle toolbar (`Deliver (N)` · `Onboard (M)` | `[FLAG] <City> Warehouse <ICAO>` | `Unload Due (D)` + `Unload All`) live together in one cohesive card above the deck map with no empty dead gap.
- **2 Auto-Unload Buttons:**
  - **`Unload Due (N)`** — calls `unload-to-warehouse` with `scope: "due"` (disabled when `N === 0`).
  - **`Unload All`** — calls `unload-to-warehouse` with `scope: "all"` (disabled when onboard count is `0`).
- **Destination-Due Highlight (`B77FDeckMap.tsx`):**
  - Onboard pallets where `destination_icao === current_icao` receive high-contrast due-to-unload styling (`--cargo-due-bg`, `--cargo-due-border`, `--cargo-due-fg`, crisp `DUE` indicator dot, `data-due="true"`) across Split, Zoom, and Preview views. In **Unload mode**, non-due through-cargo pallets dim slightly (`opacity-60`) so pallets due at the current station stand out immediately.

### Boeing 777F ACAP CAD Hulls (`B77FDeckHull.tsx` & `frontend/public/airframes/`)
- Replaces the legacy static raster PNG (`b77f-blueprint.png`) and hand-coded hull paths with crisp theme-aware vector blueprints derived from the **official Boeing 777-200LR/-300ER/-F ACAP Manual (Rev G, Section 2.2.3, p. 19)**:
  - `frontend/public/airframes/B77F.svg` — full wingspan reference vector (no grid lines, text, or dimension arrows).
  - `frontend/public/airframes/B77F-fuselage.svg` — cropped Main Deck fuselage (`viewBox="244 315 352 63"`, closed nose radome tip, no dorsal fin spine behind slot 27, no lower-deck dashed door stubs).
  - `frontend/public/airframes/B77F-lower-fuselage.svg` — matching top-down Lower Deck outer fuselage sharing the **exact same closed contour and `viewBox`**, so nose, body, and tail align pixel-for-pixel when toggling decks.
- Rendered via CSS `mask-image` + `--cargo-hull-stroke` (no `dark:invert` hacks) with SVG overlays for `--cargo-door-*` indicators.
- **Main Deck (`MD 27`):** Cockpit windshield panes, nose hatch, wing roots, 6-wheel gear bogies, horizontal stabilizer roots, and aft-port Main Deck cargo door outline with clean `MAIN CARGO DOOR` text label (no yellow overlay box covering slots 22/24).
- **Lower Deck (`LD 10`):** Top-down diagram `B` layout matching Main Deck's outer hull, with `B` nose label, **Forward Hold (`BF`: 5 slots, `L1`–`L5`)**, **unlabeled** hatched center wingbox divider, **Aft Hold (`BA`: 5 slots, `L6`–`L10`, chamfered aft corners)**, and **2 starboard lower cargo doors**.
- **Deck Switcher & Viewport (`B77FDeckMap.tsx`):** `Split` and `Zoom` views provide **`MAIN DECK (27)`** / **`LOWER DECK (10)`** toggle buttons so one deck renders at a time with full width (`Split`: `width: 100%`, no horizontal scroll; `Zoom`: `min-w-[1260px]` without fixed `h-[168px]` vertical clipping). The `ANY_DECK` / `MAIN_ONLY` badge sits bottom-right, clear of the tail tip.
