# Qatar Airways Cargo VA — Frontend Task Guide (Ready for Parallel Coders)

> **Status:** Backend Foundation (`TASK-C1` & `TASK-C2`) is **COMPLETE** in this repo!  
> **Companion Docs:**  
> - Product Rules & Concepts → [`docs/cargo-system-plan.md`](cargo-system-plan.md)  
> - Exact Table Schema (10 tables) → [`docs/cargo-db-schema.md`](cargo-db-schema.md)  
> - Backend API Source of Truth → [`backend/app/api/endpoints/cargo.py`](../backend/app/api/endpoints/cargo.py)  
> - Repo Rules & SDD → [`AGENTS.md`](../AGENTS.md)

---

## 1. What Is Already Done (Backend — Do NOT Rebuild!)

| Layer | File | Status |
| :--- | :--- | :--- |
| DB Migration (10 tables + B77F + 12 tiers + 16 settings) | `backend/migrations/002_cargo_v2.sql` | Applied on sandbox |
| Seed: 59 Airports (`HUB`=200, `MAJOR`=100, `SPOKE`=50) | `backend/migrations/003_cargo_v2_seed_airports.sql` | Applied on sandbox |
| Seed: `A7-BFA` (`LIVE`) + 24 Templates | `backend/migrations/004_cargo_v2_seed_fleet_and_templates.sql` | Applied on sandbox |
| Assets (`512×512` `.webp`, direct folder scan — no JSON) | `backend/app/assets/cargo/` + `GET /api/cargo/admin/assets` | 7 `.webp` files live |
| Isolated DB Engine (`CA_DATABASE_URL`, `pool_recycle=1800`) | `backend/app/core/cargo_database.py` | Complete |
| SQLAlchemy ORM Models (10 tables) | `backend/app/models/cargo_models.py` | Complete |
| Pydantic Request/Response Schemas (incl. `CargoLiveStatusOut`) | `backend/app/schemas/cargo.py` | Complete |
| Generator (`airports.csv`, `OTHH` bias, overrides, atomic `next_seq`, FK flush order) | `backend/app/services/cargo_generator.py` | Complete |
| Packing Validator (`MD-01..27` / `LD-01..10`, DG, weight, oversized) | `backend/app/services/cargo_packing.py` | Complete |
| Core Service (reservations, claims, `CARRIED_OVER` guard, OryxGate live enrichment, direct asset scan, cleanup) | `backend/app/services/cargo_service.py` | Complete |
| REST API Router (`/api/cargo/*` — Pilot + Admin + Assets) | `backend/app/api/endpoints/cargo.py` (mounted in `router.py`) | Complete |
| Unit Tests | `backend/tests/test_cargo.py` | Complete |
| Shared Frontend Types & RTK Query (`TASK-C0`) | `frontend/src/types/cargo.ts`, `cargoApi.ts`, `cargoAdminApi.ts` | Complete |
| Admin DB Control Panel (`TASK-C3.1–C3.7`, `/cargo/admin`) | `frontend/src/pages/cargo/CargoAdmin.tsx` + `components/cargo/admin/*` | Complete (incl. visual image picker!) |
| Pilot Ready Fleet Board (`TASK-C4.1`, `/cargo`) | `frontend/src/pages/cargo/CargoFleet.tsx` | Complete |
| Global Warehouse List & Map (`TASK-C4.2`, `/cargo/warehouse`) | `frontend/src/pages/cargo/CargoWarehouse.tsx` + `components/cargo/warehouse/*` | Complete |
| **`C4.3–C4.7`** | **Deck Map, Bay Grid, Inspector, Manifest Sheet, Dispatch Page** | `components/cargo/*`, `pages/cargo/CargoDispatch.tsx` | Complete |
| **`C4.8`** | **Batch-Grouped Dispatch Staging, Multi-Page Fetch & Click-to-Place UX** | `lib/cargoBatches.ts`, `WarehouseBatchCard.tsx`, `WarehouseBayGrid.tsx`, `B77FDeckMap.tsx`, `PalletInspector.tsx`, `CargoDispatch.tsx` | Complete |
| **`C5.1–C5.2`** | **Route Options API, Departure Validation, Loading Lock Guards & `CARRIED_OVER` Fix** | `cargo.py`, `cargo_service.py`, `schemas/cargo.py` | Complete |
| **`C5.3–C5.4`** | **Dispatch Center (`/cargo/flights/:manifestId`) & My Active Flights** | `CargoFlightCenter.tsx`, `CargoFleet.tsx`, `AdminManifestsTab.tsx` | Complete (fixes staged locally) |
| **`C6.1–C6.2`** | **Oversized Even-Slot Rule & Merged UI + CSS Token Cleanup** | `005_cargo_v2_even_slots_check.sql`, `cargo_packing.py`, `B77FDeckMap.tsx`, `style.css` | Complete |

---

## 2. Rules Every Frontend Coder / AI Agent Must Follow

1. **One task = one small PR.** Each task below touches **only its own listed files** so coders never conflict.
2. **Reuse existing repo primitives:** `Button`, `Badge`, `Card`, `Table` (`variant="burgundy"`, `density="compact"`, `mono`), `Tabs`, `Dialog`, `Sheet`, `Input`, `Select`, `Progress`, `Skeleton`, `Tooltip`, `StatusPill`, `VerticalTimeline`, `BentoGrid`, `ShimmerInput`, `HoldToConfirmButton`, `GlowCard`.
3. **RTK Query only:** Inject into `frontend/src/store/api/oryxOpsApi.ts` (`injectEndpoints`). Zero `createAsyncThunk`.
4. **Zero Unicode emojis:** Use **`@remixicon/react`** exclusively (`lucide-react` is prohibited).
5. **Theme & Typography:** Al-Annabi CSS tokens (`--brand`, `--card`, `--border`, `--ring`) working in both Light (`#FDF8F9`) and Dark (`#0D0E12`). Use `font-mono` for Pallet IDs, ICAOs, weights, and slot codes (`MD-01`..`MD-27` / `LD-01`..`LD-10`).
6. **Before opening PR:** `npm test` and `npx tsc --noEmit` must pass with zero errors.

---

## 3. Shared Starting Step (Only 1 Small Task — Do First!)

### `C0` — Shared TypeScript Types & RTK Query API Hooks
- **Files:**
  - `frontend/src/types/cargo.ts` *(mirror `backend/app/schemas/cargo.py`)*
  - `frontend/src/store/api/cargoApi.ts` *(pilot endpoints + `CargoFleet`, `CargoWarehouse`, `CargoDeck`, `CargoManifest` tags)*
  - `frontend/src/store/api/cargoAdminApi.ts` *(admin endpoints + `CargoAdmin` tags)*
- **Done when:** All hooks compile cleanly (`npx tsc --noEmit`) and match `/api/cargo/*` paths in `backend/app/api/endpoints/cargo.py`.

---

## 4. Part A — Admin UI Tasks (Replaces phpMyAdmin — `/cargo/admin`)

Every task below is **completely independent** once `C0` is merged!

| Task ID | Small Focused Task | File(s) to Create / Edit | Backend Endpoint(s) | Components to Reuse |
| :--- | :--- | :--- | :--- | :--- |
| **`C3.1`** | **Admin Shell & Route** | `frontend/src/pages/cargo/CargoAdmin.tsx` + 1 route in `App.tsx` (`AdminRoute`) | — | `Tabs`, `Card`, `RiBox3Line` |
| **`C3.2`** | **Overview & Generator Controls Tab** | `frontend/src/components/cargo/admin/AdminOverviewTab.tsx` | `GET /admin/overview`, `POST /admin/generator/run`, `POST /admin/cleanup/run` | `BentoGrid`, `Progress`, `Button`, `HoldToConfirmButton`, `GlowCard` |
| **`C3.3`** | **Settings Inline Editor Tab** | `frontend/src/components/cargo/admin/AdminSettingsTab.tsx` | `GET /admin/settings`, `PATCH /admin/settings/{key}` | `Table`, `Input`, `Button`, `Badge` |
| **`C3.4`** | **Airports CRUD Tab** | `frontend/src/components/cargo/admin/AdminAirportsTab.tsx` | `GET/POST/PATCH /admin/airports` | `Table` (`burgundy`), `ShimmerInput`, `Select`, `Dialog` |
| **`C3.5`** | **Tiers & Templates Tab** | `frontend/src/components/cargo/admin/AdminTiersAndTemplatesTab.tsx` | `GET/PATCH /admin/product-tiers`, `GET/POST/PATCH/DELETE /admin/templates` | `Table`, `Tabs`, `Dialog`, `Select`, `Badge` |
| **`C3.6`** | **Fleet (`LIVE` & `VIRTUAL`) Tab** | `frontend/src/components/cargo/admin/AdminFleetTab.tsx` | `GET/POST/PATCH /admin/fleet`, `POST /admin/fleet/{id}/force-release` | `Table`, `Dialog`, `StatusPill`, `HoldToConfirmButton` |
| **`C3.7`** | **Pallets, Events Timeline & Manifests Tab** | `frontend/src/components/cargo/admin/AdminPalletsTab.tsx`, `AdminManifestsTab.tsx` | `GET/PATCH/DELETE /admin/pallets`, `GET /pallets/{id}/events`, `GET /admin/manifests` | `Table`, `ShimmerInput`, `Sheet`, `VerticalTimeline`, `HoldToConfirmButton` |

> **First thing to do once `C3.6` works:** Add your **25–28 `VIRTUAL` B77F frames** at `OTHH` right from `/cargo/admin` — no SQL needed!

---

## 5. Part B — Pilot Cargo UI Tasks (`/cargo/*`)

Every task below is **completely independent** once `C0` is merged!

| Task ID | Small Focused Task | File(s) to Create / Edit | Backend Endpoint(s) | Components to Reuse |
| :--- | :--- | :--- | :--- | :--- |
| **`C4.1`** | **Ready Fleet Board (`/cargo`)** | `frontend/src/pages/cargo/CargoFleet.tsx` + route in `App.tsx` | `GET /fleet`, `POST /fleet/{id}/claim`, `POST /fleet/{id}/release` | `BentoGrid`, `Card` (`variant="fleet"`), `StatusPill`, `Tabs`, `Button` |
| **`C4.2`** | **Global Warehouse Page (`/cargo/warehouse`)** | `frontend/src/pages/cargo/CargoWarehouse.tsx` + route in `App.tsx` | `GET /warehouse`, `POST /pallets/{id}/reserve`, `POST /pallets/{id}/unreserve` | `ShimmerInput`, `Select`, `Table`, `Badge`, `Button` |
| **`C4.3`** | **B77F Top-Down Deck Map Component** | `frontend/src/components/cargo/B77FDeckMap.tsx` | Uses deck data (`MD-01..27`, `LD-01..10`) | `Progress`, `Badge`, `Tooltip` (`MAIN_ONLY` / DG visual guard) |
| **`C4.4`** | **Warehouse Bay Grid & Auto-Pack Component** | `frontend/src/components/cargo/WarehouseBayGrid.tsx` | Calls `/fleet/{id}/load` (`auto_pack`) | `Card`, `Badge`, `Button` (multi-select checkboxes + **Auto-Pack Selected**) |
| **`C4.5`** | **Pallet Inspector & Event Timeline Card** | `frontend/src/components/cargo/PalletInspector.tsx` | `GET /pallets/{id}/events`, `GET /assets/{image_id}` | `Card`, `Badge`, `VerticalTimeline`, `Skeleton` |
| **`C4.6`** | **Manifest / NOTOC Slide-Over Sheet** | `frontend/src/components/cargo/ManifestNotocSheet.tsx` | `POST /manifests/{id}/depart`, `GET /manifests/{id}` | `Sheet`, `GlowCard`, `Table`, `Button` (**Copy Payload for SimBrief**) |
| **`C4.7`** | **Assemble Dispatch Page (`/cargo/dispatch/:fleetId`)** | `frontend/src/pages/cargo/CargoDispatch.tsx` + route in `App.tsx` | `GET /fleet/{id}/deck`, `POST /load`, `/move-slot`, `/unload-to-warehouse` | Combines `C4.3` + `C4.4` + `C4.5` + `C4.6` (depart/complete live in `/cargo/flights/:manifestId`) |
| **`C4.8`** | **Batch-Grouped Dispatch Staging & Loading UX Polish** | `lib/cargoBatches.ts`, `WarehouseBatchCard.tsx`, `WarehouseBayGrid.tsx`, `B77FDeckMap.tsx`, `PalletInspector.tsx`, `CargoDispatch.tsx` | Multi-page `GET /warehouse` (`page_size=100` until `total`), `POST /fleet/{id}/load` | Shared `groupPalletsIntoBatches`, `My Reserved` / `All Available` tabs, destination filter chips, `ShimmerInput` search, deck-rule pills, sort, batch `- [qty] +` stepper + `Load All` + `Place Next` + `Pick Single`, click-to-place deck guard, clickable hold destination chips, collapsible sticky/Sheet `PalletInspector`, compact command bar (`Loadsheet`, `Proceed to Dispatch (N)`, separated `Release Claim`) |

### `C4.8` Specification Details
- **Batch Grouping Key (`frontend/src/lib/cargoBatches.ts`):** `current_icao | destination_icao | product_id | template_id | effective_deck_rule | is_q_prime | is_dangerous_goods` (shared between `/cargo/warehouse` and `/cargo/dispatch/:fleetId`).
- **Global Header Portal (`Layout.tsx` + `CargoDispatch.tsx`):** `Layout.tsx` exposes `#layout-header-slot` inside the sticky `h-14` top bar (between sidebar collapse and currency/theme controls). `CargoDispatch` portals its single-line bar (`← Fleet`, registration, type, mode, status, stand ICAO, countdown, muted `Release`, icon `Refresh`, `Loadsheet`, `Dispatch (N)`) into the header with an inline fallback when `Layout` is not mounted.
- **No Duplicate Text:** Aircraft registration, mode, and current ICAO live once in the header. `B77FDeckMap` (`compact`) shows a single slim telemetry/action strip (`Load Bay`, payload progress, slot count, clickable `In Hold` destination chips, `Clear Deck`). `Auto-Pack` lives once in the cargo staging toolbar. Cards show `→ DEST` (no redundant origin ICAO) and drop decorative `BAY 01`, `Dock Doors`, `Place Next`, `Pick Single`, and stacked card chrome.
- **Split Fixed Layout (Option A):** On `lg+`, `CargoDispatch` locks to `h-[calc(100vh-3.5rem)] overflow-hidden` so the aircraft deck remains pinned at the top while only the cargo card grid scrolls independently underneath — keeping drag-and-drop usable from any row.
- **Minimal Cards & Prebuilt Primitives (`WarehouseBayGrid.tsx`):** Uses repo `Tabs`/`TabsList`/`TabsTrigger`, `Card`, `Badge`, `Button`, `Select`, `ShimmerInput`, and `Sheet`. Each card displays a large cargo image on a crisp rounded light pedestal (`bg-white/95`), title, `→ DEST`, `N × · kg`, optional `Yours`/`Held` pill, and one clean action row (`[- qty +] [Load] [All]`). Clicking any card or loaded deck slot opens a right-side `Sheet` containing `PalletInspector` and, for multi-pallet batches, the individual pallet IDs list.
- **Pure OryxOps Dark & Light Tokens:** Removes custom navy `--cargo-warehouse-*` colors, hazard stripes, and neon blue outlines. Routes all surfaces through `--background`, `--card`, `--muted`, `--border`, and Al-Annabi `--primary`.
- **Ownership & Multi-Page Fetch:** `isPalletReservedByPilot` strictly requires `currentPilotId !== undefined && pallet.reserved_by_pilot_id === currentPilotId`. Dispatch fetches pages `2..5` (`page_size=100`, up to 500 pallets) automatically when `total > 100`.

---

## 6. How to Hand Off Any Task to a Coder's AI Agent

Give the agent **just 3 things**:
1. The exact row for their task (`C3.x` or `C4.x`) from this file.
2. `frontend/src/types/cargo.ts` + `frontend/src/store/api/cargoApi.ts` (or `cargoAdminApi.ts`).
3. This one-line prompt:
   > *"Build **Task `C3.4`** from `docs/cargo-development-plan.md`. Reuse existing components in `frontend/src/components/ui/` and `kokonut/`. Use `@remixicon/react` only (zero emojis), support light & dark Al-Annabi themes, write a Vitest test file, and verify `npm test` + `npx tsc --noEmit` pass."*

Because every task is tiny and self-contained, AI agents can finish each one cleanly in 1–2 turns with **zero overwhelm and zero merge conflicts**.
