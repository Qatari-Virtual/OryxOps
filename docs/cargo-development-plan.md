# Qatar Airways Cargo VA — Development Plan (Team Guide)

> **Who this is for:** Coders building the Cargo v2 experiment across DB Admin UI, Backend, and Frontend.  
> **Companion Docs:**  
> - Product Rules & Concepts → [`docs/cargo-system-plan.md`](cargo-system-plan.md)  
> - Exact Table Columns & Indexes → [`docs/cargo-db-schema.md`](cargo-db-schema.md)  
> - OryxGate API Contract → [`docs/oryxgate-api-contract.md`](oryxgate-api-contract.md)  
> - Repo Rules & SDD → [`AGENTS.md`](../AGENTS.md)

---

## 1. How Cargo Works (Simple User-Level Walkthrough)

1. **Pallets Exist in Airports:** Every pallet has its own ID (like `Qrlive1000001`), a tier (12 QR Cargo tiers), a template name & image (like *Racehorse Air Stall*), a weight, a deck rule (`ANY` or `MAIN_ONLY`), and a final `destination_icao`.
2. **Pilots Browse & Reserve (Optional):** On the **Global Warehouse** page, a pilot can filter open pallets across all 59 airports and reserve up to **60 pallets** for up to **7 days**.
3. **Pick a Ready B77F:** On the **Cargo Fleet** board, a pilot picks an unclaimed **`LIVE`** plane (real IF Live plane via OryxGate) or **`VIRTUAL`** plane. Claim auto-expires after **6h at `OTHH`** or **12h outside `OTHH`**.
4. **Load the Deck (Drag & Drop):** On the **Dispatch Dashboard**, the pilot drags individual pallets from the airport warehouse into **B77F slots** (`MD-01`..`MD-27` Main Deck, `LD-01`..`LD-10` Lower Deck) — or uses **Multi-Select / Auto-Pack**. `MAIN_ONLY` and Dangerous Goods (`CAO`) are only allowed on the Main Deck.
5. **Depart & Manifest:** Clicking **Confirm Load / Depart** freezes the leg's snapshot totals (`total_pallets`, `total_weight_kg`, `has_notoc`), creates/links a **`schedule_id`** (IF v3 UUID in `LIVE`, local ID in `VIRTUAL`), and generates the **Manifest / Loadsheet + NOTOC** (with a **Copy Payload for SimBrief** button).
6. **Fly, File PIREP & Unload:**
   - **`LIVE` mode:** Up to **2 pilots** can split one leg (`departure_pilot_id` + `arrival_pilot_id`, separate PIREPs).
   - **`VIRTUAL` mode:** **1 pilot per leg** (consecutive legs can be shared by different pilots).
   - Once PIREP is approved, pilot unloads at the arrival airport:
     - Destination matches → **`DELIVERED`**.
     - Dropped off early → back to **`OPEN`** at the new airport (anyone can pick it up).
     - Multi-stop chain → stays **`IN_PLANE`** (`CARRIED_OVER` on the manifest receipt) for the next leg!
7. **Admin Replaces phpMyAdmin:** Staff manage **all 10 `cargo_v2_*` tables** directly inside **`/cargo/admin`** (no raw SQL or phpMyAdmin needed).

---

## 2. Non-Negotiable Ground Rules (Read First!)

| Rule | What To Do |
| :--- | :--- |
| **Isolated Sandbox DB** | Cargo backend connects via **`CA_DATABASE_URL`** (`u848011415_qatari_sandbox`). **Never** write cargo queries against `DATABASE_URL` (prod). |
| **Reuse Repo Components** | Use existing shadcn/ui, Kokonut UI, and backend auth/OryxGate services listed in Section 3. Do **not** reinvent buttons, tables, modals, or HTTP clients. |
| **Zero Emojis** | Never use Unicode emojis in UI code. Use **`@remixicon/react`** exclusively (`lucide-react` is prohibited). |
| **Al-Annabi Theme** | Use semantic CSS tokens (`--brand`, `--card`, `--border`, `--ring`) supporting both Light (`#FDF8F9`) and Dark (`#0D0E12`) modes. Use `font-mono` for ICAOs, Pallet IDs, weights, and slot codes. |
| **RTK Query for Frontend Data** | Inject endpoints into `frontend/src/store/api/oryxOpsApi.ts` (`injectEndpoints`). Do **not** write new `createAsyncThunk` code. |
| **OryxGate Only for IF Data** | Never call Infinite Flight APIs directly. Always use `backend/app/services/oryxgate.py`. |
| **Standard Slot Format** | Always use **`MD-01`..`MD-27`** and **`LD-01`..`LD-10`**. In `cargo_v2_pallet_events`, format as `<REG>_<SLOT>` (e.g., `A7-BFA_MD-12`). |
| **`landing_fpm` Storage Rule** | Always save **`abs(landing_fpm)`** (positive `SMALLINT UNSIGNED`) from the **pilot-submitted PIREP**. Never persist raw IF API telemetry permanently. |
| **Zero Unrelated Edits** | Only touch Cargo files (`*cargo*`, `pages/cargo/`, `components/cargo/`) plus 1 router mount line in `router.py` and route entries in `App.tsx` / `Layout.tsx`. |

---

## 3. Existing Repo Components & Modules to Reuse

### Backend (Already in `backend/app/`)
| File | Reuse For |
| :--- | :--- |
| `core/config.py` | Already has `settings.ca_database_url` pointing to the sandbox DB. |
| `core/dependencies.py` | Auth dependencies (`get_current_user`, admin/staff role checks) so Cargo reuses OryxOps SSO JWTs. |
| `services/oryxgate.py` | Sole proxy for live fleet state, `LIVE` schedule/crew calls, and cached landing checks. |
| `services/discord_service.py` | Optional webhook notifications (e.g., claim expiry, NOTOC alerts). |
| `assets/airports.csv` | Coordinates/names for all 59 seeded airports (already verified: 59/59 present). |
| `assets/cargo/cargo_assets.json` | Maps every `image_id` (24 total) to its image file in `backend/app/assets/cargo/`. |

### Frontend (Already in `frontend/src/`)
| Component / File | Reuse For |
| :--- | :--- |
| `components/ui/button.tsx`, `badge.tsx`, `card.tsx` | All buttons, tier/status badges, `variant="fleet"` airframe cards, `variant="accent-stripe"` NOTOC callouts. |
| `components/ui/table.tsx` | High-density Al-Annabi burgundy tables (`variant="burgundy"`, `density="compact"`, `mono`) for Admin DB CRUD, Warehouse, and Manifests. |
| `components/ui/tabs.tsx` | `/cargo/admin` table tabs & Warehouse/Deck switches. |
| `components/ui/dialog.tsx`, `sheet.tsx` | Create/Edit modals in `/cargo/admin`, Manifest/NOTOC slide-over drawer. |
| `components/ui/input.tsx`, `select.tsx`, `textarea.tsx`, `progress.tsx`, `skeleton.tsx`, `tooltip.tsx` | Forms, filters, payload weight bar (`0 → 102,000 kg`), loading states, aviation acronyms. |
| `components/ui/status-pill.tsx`, `timeline.tsx` | Quiet status chips (`READY`, `OPEN`, `RESERVED`, `IN_PLANE`, `DELIVERED`) + **Pallet Inspector event timeline**. |
| `components/kokonut/bento-grid.tsx` | Admin overview & Cargo Fleet KPI tiles (active pallets, cap usage, ready B77Fs). |
| `components/kokonut/shimmer-input.tsx` | Fast global search (Pallet ID, ICAO, registration). |
| `components/kokonut/hold-to-confirm.tsx` | High-stakes actions: **Force Release Frame**, **Clear Deck**, **Run Cleanup Now**. |
| `components/kokonut/glow-card.tsx` | NOTOC / Dangerous Goods alert banner and claim expiry warnings. |
| `store/api/oryxOpsApi.ts` | Base RTK Query API (`injectEndpoints` for `cargoApi.ts` and `cargoAdminApi.ts`). |

---

## 4. Parallel Build Order (Zero Blockers)

```mermaid
flowchart LR
    D1["Day 1: Freeze schemas/cargo.py\n& cargo_database.py"] --> P1["Part 1: DB Admin UI\n(/cargo/admin)"]
    D1 --> P2["Part 2: Backend Services\n& /api/cargo/*"]
    D1 --> P3["Part 3: Pilot Cargo UI\n(/cargo/*)"]
    P2 --> QA["Integration, Seed Virtual B77Fs\nvia Admin UI & Verify"]
    P1 --> QA
    P3 --> QA
```

> **Current DB State (Already Done & Verified on Sandbox):**
> - All **10 `cargo_v2_*` tables** created (`002_cargo_v2.sql`).
> - **59 airports** seeded (`HUB`: `OTHH` = 200, `MAJOR`: 30 = 100, `SPOKE`: 28 = 50).
> - **12 product tiers** + **24 pallet templates** seeded.
> - **16 default settings** seeded.
> - **1 `LIVE` B77F** seeded (`A7-BFA`, UUID `3fde48c3-14ee-440a-ade7-224b44c1ec83`). Virtual B77Fs will be added using **Part 1 (`/cargo/admin`)**.

---

## 5. Part 1 — DB Management Admin UI (`/cargo/admin`)

**Goal:** Give staff full visual control over all `cargo_v2_*` tables from OryxOps — **completely replacing phpMyAdmin** with safe validation and zero access to production.

### Files to Create
- `frontend/src/store/api/cargoAdminApi.ts` (RTK Query injected into `oryxOpsApi`)
- `frontend/src/pages/cargo/CargoAdmin.tsx` (main tabbed shell under `AdminRoute`)
- `frontend/src/components/cargo/admin/` (1 focused tab component per domain):
  - `AdminSettingsTab.tsx`
  - `AdminAirportsTab.tsx`
  - `AdminTiersAndTemplatesTab.tsx`
  - `AdminFleetTab.tsx`
  - `AdminPalletsTab.tsx`
  - `AdminManifestsTab.tsx`

### What Each Tab Does (and Which Repo Components It Reuses)
| Tab | Actions | Reusable Components |
| :--- | :--- | :--- |
| **Overview & Generator** | Show active pallets vs `global_active_pallet_cap`, pause/resume toggle, **Run Generator Batch Now**, **Run 3-Month Cleanup Now**, **Expire Overdue Pallets/Claims**. | `BentoGrid`, `Progress`, `Button`, `HoldToConfirmButton`, `GlowCard` |
| **Settings** | Edit all 16 `cargo_v2_settings` keys inline (batch min/max, `hub_destination_weight`, `q_prime_spawn_chance`, `dg_spawn_chance`, claim timers, retention months). | `Table`, `Input`, `Button`, `Badge` |
| **Airports** | List/search 59 airports, add new ICAO, change tier (`HUB`/`MAJOR`/`SPOKE`), edit `pallet_capacity`, toggle `is_active`. | `Table` (`variant="burgundy"`), `ShimmerInput`, `Select`, `Dialog` |
| **Tiers & Templates** | Edit 12 `cargo_v2_product_tiers` (`spawn_weight` with live `%` preview, `expiry_days`, `max_landing_fpm`, `deck_rule`, `is_active`). Expand/switch to **24 `cargo_v2_pallet_templates`** to add/edit names, `image_id` preview, and optional weight/deck/export overrides. | `Table`, `Tabs`, `Dialog`, `Select`, `Badge` |
| **Fleet (`LIVE` & `VIRTUAL`)** | Add **25–28 `VIRTUAL` B77Fs** right from here! Upgrade `VIRTUAL → LIVE` by attaching `live_aircraft_id` UUID, toggle `MAINTENANCE`/`RETIRED`, **Force Release Claim**. | `Table`, `Dialog`, `StatusPill`, `HoldToConfirmButton` |
| **Pallets & Events** | Filter pallets by `pallet_id`, status, airport, tier. Open right-side **Pallet Timeline Sheet** (`cargo_v2_pallet_events`). Manual actions: release reservation, mark `EXPIRED`, delete test row. | `Table`, `ShimmerInput`, `Sheet`, `VerticalTimeline`, `HoldToConfirmButton` |
| **Manifests** | Browse all legs (`schedule_id`, `mode`, pilots, `departure_pirep_id` / `arrival_pirep_id`, frozen `total_pallets` / `total_weight_kg` / `has_notoc`, `abs(landing_fpm)`). Click row to view `cargo_v2_manifest_items` loadsheet. | `Table`, `Sheet`, `Badge`, `StatusPill` |

---

## 6. Part 2 — Backend Plan (`/api/cargo/*`)

**Goal:** Build one clean, isolated FastAPI module talking **only** to `CA_DATABASE_URL`.

### Files to Create
1. `backend/app/core/cargo_database.py` — Separate `create_async_engine(settings.ca_database_url)` + `get_cargo_db()` session dependency. *(Fails loudly if `ca_database_url` is empty — never falls back to `database_url`!)*
2. `backend/app/models/cargo_models.py` — SQLAlchemy models for all **10 `cargo_v2_*` tables** matching [`docs/cargo-db-schema.md`](cargo-db-schema.md).
3. `backend/app/schemas/cargo.py` — Pydantic request/response schemas (**freeze this Day 1**).
4. `backend/app/services/cargo_generator.py` — Generator engine:
   - Reads `cargo_v2_settings` (`generation_enabled`, `batch_size_min/max`, `global_active_pallet_cap`, `hub_destination_weight`, `q_prime_spawn_chance`, `dg_spawn_chance`, `min/max_route_distance_nm`).
   - Computes great-circle distances using `backend/app/assets/airports.csv`.
   - Enforces tier gravity (`SPOKE ↔ SPOKE` blocked) + `OTHH` destination bias.
   - Resolves template overrides (`template.col ?? tier.col` for `deck_rule`, `slots_required`, `min/max_weight_kg`, `export_icaos`).
   - Increments `cargo_v2_product_tiers.next_seq` atomically (`SELECT ... FOR UPDATE`) to mint `<id_prefix><7 digits>` IDs.
   - Respects per-airport `pallet_capacity`.
   - Writes `GENERATED` event to `cargo_v2_pallet_events`.
5. `backend/app/services/cargo_packing.py` — Validation & deck layout:
   - Generates dynamic slot IDs from `cargo_v2_aircraft_profiles`: **`MD-01`..`MD-27`**, **`LD-01`..`LD-10`**.
   - Validates effective deck rule (`MAIN_ONLY` if `is_dangerous_goods = 1` else `template.deck_rule ?? tier.deck_rule`).
   - Validates total weight ≤ `max_payload_kg` (`102,000 kg` for B77F).
   - Validates slot uniqueness (and **when `slots_required > 1` is enabled later**, checks adjacent occupied slots too).
6. `backend/app/services/cargo_service.py` — Core workflows:
   - **Reservations:** Max `60` pallets/pilot, `7 days` TTL.
   - **Claim / Auto-Release:** `6h` at `OTHH`, `12h` outside `OTHH`. **Guard rule:** when auto-releasing a `LOADING` manifest, only return newly loaded pallets to `OPEN`/`RESERVED` — **never dump `CARRIED_OVER` through-cargo** from a previous chain leg.
   - **Manifest & Unified `schedule_id`:** `LIVE` creates/links IF v3 `Schedule.id` via `oryxgate.py`; `VIRTUAL` generates `v-sch-<id>`. Enforces 2 pilots allowed in `LIVE`, 1 pilot only in `VIRTUAL`.
   - **Depart:** Freezes `total_pallets`, `total_weight_kg`, `has_notoc` on `cargo_v2_manifests`; sets `status = 'IN_FLIGHT'` and `departed_at = NOW()`.
   - **Complete / Unload (PIREP-gated):** Saves `abs(landing_fpm)` from pilot PIREP, checks per-pallet `max_landing_fpm` (`PASS` / `FAIL` / `NOT_SET`), then marks matching-destination pallets `DELIVERED` (`delivered_at = NOW()`), early drops back to `OPEN` (`current_icao = new_icao`, fleet/slot/manifest cleared), or keeps through-cargo `IN_PLANE` (`CARRIED_OVER`).
   - **Maintenance / Cleanup:** Job/endpoint that releases expired reservations, expires past-`expires_at` pallets, auto-releases expired claims, and deletes `DELIVERED`/`EXPIRED` pallets where `COALESCE(delivered_at, updated_at) < NOW() - INTERVAL retention_months MONTH` (`ON DELETE CASCADE` clears child items & events automatically).
7. `backend/app/api/endpoints/cargo.py` — Mount once in `backend/app/api/router.py` at `/api/cargo`.

### Endpoints Reference
- **Pilot Endpoints (authenticated):**
  - `GET /api/cargo/warehouse` — Global & airport warehouse query (filters: `origin`, `current_icao`, `destination`, `product_id`, `deck_rule`, `q_prime`, `dg`, `status`, `search`, pagination).
  - `POST /api/cargo/pallets/{pallet_id}/reserve` | `POST /api/cargo/pallets/{pallet_id}/unreserve`
  - `GET /api/cargo/pallets/{pallet_id}/events` — Pallet Inspector tracking timeline.
  - `GET /api/cargo/fleet` — Ready & claimed B77F frames (`mode`, `status`, `current_icao`).
  - `POST /api/cargo/fleet/{fleet_id}/claim` | `POST /api/cargo/fleet/{fleet_id}/release`
  - `GET /api/cargo/fleet/{fleet_id}/deck` — Active manifest, loaded slots (`MD-01..27`, `LD-01..10`), weight totals.
  - `POST /api/cargo/fleet/{fleet_id}/load` — Load single or batch pallets (supports Auto-Pack).
  - `POST /api/cargo/fleet/{fleet_id}/move-slot` | `POST /api/cargo/fleet/{fleet_id}/unload-to-warehouse`
  - `POST /api/cargo/manifests/{manifest_id}/depart` — Freeze snapshots, create/link `schedule_id`, return Loadsheet & NOTOC JSON.
  - `POST /api/cargo/manifests/{manifest_id}/complete` — Attach PIREP(s) & `abs(landing_fpm)`, process `DELIVERED` / `DROPPED_OPEN` / `CARRIED_OVER`.
  - `GET /api/cargo/assets/{image_id}` — Serves the cargo image from `backend/app/assets/cargo/` (with placeholder fallback when `file` is `null`).
- **Admin Endpoints (`admin` / staff role only — powers `/cargo/admin`):**
  - `GET /api/cargo/admin/overview`
  - `POST /api/cargo/admin/generator/run` | `POST /api/cargo/admin/cleanup/run`
  - `GET/PATCH /api/cargo/admin/settings`
  - `GET/POST/PATCH /api/cargo/admin/airports`
  - `GET/POST/PATCH /api/cargo/admin/product-tiers`
  - `GET/POST/PATCH/DELETE /api/cargo/admin/templates`
  - `GET/POST/PATCH /api/cargo/admin/fleet` + `POST /api/cargo/admin/fleet/{id}/force-release`
  - `GET/PATCH/DELETE /api/cargo/admin/pallets`
  - `GET /api/cargo/admin/manifests`

---

## 7. Part 3 — Pilot Cargo Frontend Plan

**Goal:** Match the clean Qatar Airways Cargo mockup using existing OryxOps primitives.

### Files to Create
- `frontend/src/store/api/cargoApi.ts` (RTK Query injected into `oryxOpsApi`, tags: `CargoFleet`, `CargoWarehouse`, `CargoDeck`, `CargoManifest`)
- `frontend/src/pages/cargo/CargoFleet.tsx` (`/cargo` — Ready B77F board + KPI strip)
- `frontend/src/pages/cargo/CargoWarehouse.tsx` (`/cargo/warehouse` — Global Warehouse browser + filters + reserve up to 60/7d)
- `frontend/src/pages/cargo/CargoDispatch.tsx` (`/cargo/dispatch/:fleetId` — Main interactive Loading Dashboard!)
- `frontend/src/components/cargo/`:
  - `B77FDeckMap.tsx` — Top-down **27 Main + 10 Lower** drop-zone grid (`MD-01`..`MD-27`, `LD-01`..`LD-10`), highlights invalid drops (e.g., `MAIN_ONLY` / DG over `LD-*`), shows payload progress bar.
  - `WarehouseBayGrid.tsx` — Airport + reserved pallets shown as bay cards with image, Pallet ID, tier badge, weight, deck rule, and **multi-select checkboxes + Auto-Pack Selected**.
  - `PalletInspector.tsx` — Right-hand card showing larger image preview, Pallet ID, product/template name, deck rule, weight, route, expiry, modifiers, and expandable `VerticalTimeline` of events.
  - `ManifestNotocSheet.tsx` — Slide-out `Sheet` displaying Loadsheet summary, NOTOC DG/AVI alerts (`GlowCard`), and **Copy Payload for SimBrief** button (copies exact `kg` & `lbs`).

---

## 8. Suggested Coder Split (Parallel Teams)

| Track | Scope | Can Start |
| :--- | :--- | :--- |
| **Track 1 — Admin UI** | Part 1 (`/cargo/admin`, `cargoAdminApi.ts`) | Immediately (after Day 1 `schemas/cargo.py`) |
| **Track 2 — Backend** | Part 2 (`cargo_database.py`, models, generator, packing, service, `/api/cargo/*`) | Immediately |
| **Track 3 — Pilot UI** | Part 3 (`CargoFleet`, `CargoWarehouse`, `CargoDispatch`, `B77FDeckMap`, `PalletInspector`, `ManifestNotocSheet`) | Immediately (after Day 1 `schemas/cargo.py`) |
| **Track 4 — Assets** | Resize/convert remaining artwork to `512×512` transparent `.webp` and update `cargo_assets.json` | Anytime |

---

## 9. Definition of Done (Every PR)
- [ ] Only touches Cargo files (+ 1 router/route mount line where needed).
- [ ] Reuses existing `ui/`, `kokonut/`, `core/dependencies.py`, and `services/oryxgate.py`.
- [ ] Zero Unicode emojis — `@remixicon/react` icons only.
- [ ] Light (`#FDF8F9`) & Dark (`#0D0E12`) mode verified.
- [ ] Backend `pytest` tests cover generator guardrails, packing rules (`MAIN_ONLY` / DG / weight / slot collision), reservation limits, claim expiry (preserving `CARRIED_OVER`), and 3-month cleanup.
- [ ] Frontend `npm test` and `npx tsc --noEmit` pass with zero errors.
- [ ] Manual smoke check against `u848011415_qatari_sandbox` (never prod).
