# Qatar Airways Cargo VA — Frontend Task Guide (Ready for Parallel Coders)

> **Older layout advice.** For how screens are laid out and which components to use, follow [ui-patterns.md](ui-patterns.md); this document does not override it. `BentoGrid` and `GlowCard` mentioned below are no longer used.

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
| Assets (trimmed transparent RGBA `.webp`, direct folder scan — no JSON) | `backend/app/assets/cargo/` + `GET /api/cargo/admin/assets` | 41 `.webp` files live |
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
| **`C4.8`** | **Dispatch Header Portal, Split/Zoom/Preview Views, Minimal Cards & Transparent Assets** | `lib/cargoBatches.ts`, `cargoAirports.ts`, `Layout.tsx`, `WarehouseBayGrid.tsx`, `B77FDeckMap.tsx`, `PalletInspector.tsx`, `CargoDispatch.tsx`, `backend/app/assets/cargo/*.webp` | Complete (`6bccb14`) |
| **`C4.9`** | **Bar Re-layout, Big `[flag] City · ICAO` Badge & Flipped `LOAD | UNLOAD` View** | `CargoDispatch.tsx`, `B77FDeckMap.tsx`, `WarehouseBayGrid.tsx` | Complete (`66be490`, `aa38045`) |
| **`C4.10`** | **Pilot Avatar & Callsign Enrichment + `HELD` / `DELIVERED` Ribbons** | `schemas/cargo.py`, `cargo_service.py`, `types/cargo.ts`, `WarehouseBayGrid.tsx` | Complete (`66be490`, `aa38045`) |
| **`C4.11`** | **Boeing ACAP Rev G B777F CAD Hulls, Top-Down Lower Deck (`BF 5 + BA 5`) & Deck Toggle** | `frontend/public/airframes/B77F*.svg`, `B77FDeckHull.tsx`, `B77FDeckMap.tsx` | Complete |
| **`C5.1–C5.2`** | **Route Options API, Departure Validation, Loading Lock Guards & `CARRIED_OVER` Fix** | `cargo.py`, `cargo_service.py`, `schemas/cargo.py` | Complete (`b087c13`) |
| **`C5.3–C5.4`** | **Dispatch Center (`/cargo/flights/:manifestId`) & My Active Flights** | `CargoFlightCenter.tsx`, `CargoFleet.tsx`, `AdminManifestsTab.tsx` | Complete (`1ecf6c7`) |
| **`C5.5`** | **Arrival `UNLOAD` Staging & Delivery Confirmation Flow** | `CargoDispatch.tsx`, `CargoFlightCenter.tsx`, `cargo_service.py` | Planned |
| **`C6.1–C6.2`** | **Oversized Even-Slot Rule & Merged UI + CSS Token Cleanup** | `005_cargo_v2_even_slots_check.sql`, `cargo_packing.py`, `B77FDeckMap.tsx`, `style.css` | Complete (`7d46d5f`) |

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
| **`C4.8`** | **Dispatch Header Portal, Views, Minimal Cards & Transparent Assets** | `lib/cargoBatches.ts`, `cargoAirports.ts`, `Layout.tsx`, `WarehouseBayGrid.tsx`, `B77FDeckMap.tsx`, `PalletInspector.tsx`, `CargoDispatch.tsx`, `backend/app/assets/cargo/*.webp` | Multi-page `GET /warehouse` (`page_size=100` until `total`), `POST /fleet/{id}/load` | Global `#layout-header-slot`, `Split`/`Zoom`/`Preview` modes, `MD 27`/`LD 10` inline fix, `41` trimmed transparent `.webp` assets, `174px` minimal cards (`4×` burgundy badge, `20×14px` flag + ICAO pill, slot-sized drag ghost), Batch Summary `Sheet` |
| **`C4.9`** | **Bar Re-layout & Flipped `LOAD | UNLOAD` View** *(Shipped `66be490`, `aa38045`)* | `CargoDispatch.tsx`, `B77FDeckMap.tsx`, `WarehouseBayGrid.tsx` | `POST /fleet/{id}/unload-to-warehouse` | Top header `LOAD | UNLOAD` toggle; aircraft reg/mode/status moves to deck bar left, kg bar center, `33/37` right; `[flag] City · ICAO` moves into middle toolbar; `UNLOAD` flips layout (slim drop strip + batched delivered cards top, toolbar middle, plane bottom) |
| **`C4.10`** | **Pilot Avatar Ribbons (`HELD` / `DELIVERED`)** *(Shipped `66be490`, `aa38045`)* | `schemas/cargo.py`, `cargo_service.py`, `types/cargo.ts`, `WarehouseBayGrid.tsx` | Batched `pilots` lookup on `CargoPalletOut` | Adds `reserved_by_callsign`, `reserved_by_avatar`, `delivered_by_callsign`, `delivered_by_avatar`; amber `HELD` / emerald `DELIVERED` ribbon with circular avatar; delivered pallets batch by cargo + delivering pilot (`3×` emerald badge) |
| **`C4.11`** | **Boeing ACAP Rev G B777F CAD Hulls & Top-Down Lower Deck Toggle** *(Shipped)* | `frontend/public/airframes/B77F*.svg`, `B77FDeckHull.tsx`, `B77FDeckMap.tsx` | — | Replaces hand-coded hull with official Boeing 777F CAD contour (`viewBox="244 315 352 63"`, CSS-masked light/dark tokens), closed nose tip, removed dorsal fin spine & yellow door box, matching top-down Lower Deck (`BF` `L1–L5` / unlabeled hatched wingbox / `BA` `L6–L10`), `Main Deck (27)` / `Lower Deck (10)` toggle in Split & Zoom, unclipped Zoom container (`min-w-[1260px]`) |
| **`C5.5`** | **Arrival `UNLOAD` Staging & Delivery Flow** *(Planned)* | `CargoDispatch.tsx`, `CargoFlightCenter.tsx`, `cargo_service.py` | `POST /manifests/{id}/complete` | Separates pre-takeoff warehouse return (`unload-to-warehouse`) from post-landing delivery (`complete_manifest`); stages drops/carry-overs locally before `Confirm Delivery` |
| **`C5.6`** | **Unified `LIVE` + `VIRTUAL` Dispatch (Decoupled Claim, Auto IF v3 Cargo Schedule, SimBrief/FlightAware Links)** *(Shipped `6616d0d`)* | `if_live_client.py`, `cargo_dispatch_links.py`, `schemas/cargo.py`, `cargo_service.py`, `cargo.py`, `CargoFlightCenter.tsx` | `POST /manifests/{id}/depart`, `POST /fleet/{id}/release` | Decouples claim (DB lock only) from depart-time IF v3 Cargo schedule creation (`flight_type=3`, `is_timeless=True`, `briefing`, reorder next-in-queue, Captain/FO roles, `delete_schedule` rollback). Temporary Option B via `if_live_client.py` until [Qatari-Virtual/OryxGate#102](https://github.com/Qatari-Virtual/OryxGate/issues/102) merges. Removes manual UUID paste box; adds SimBrief, FlightAware, and Copy Briefing card for both modes. |
| **`C5.7`** | **Web PIREP System (Oryxie Parity)** | `cargo_pirep_service.py`, `CargoPirepModal.tsx`, `CargoFlightCenter.tsx` | `GET /manifests/{id}/pirep-suggestion`, `POST /manifests/{id}/pirep` | Auto-detects flight duration via `OryxGate`, dual-pilot 50/50 split on `LIVE`, submits via `OryxGate.submit_pirep()`, syncs `pireps.status` (`Pending`/`Approved`/`Rejected`), auto-clears rejected PIREP IDs for re-filing |
| **`C5.8`** | **Global Roaming 3-Leg Route Chains & Open Legs Handoff** | `006_cargo_v2_multileg_chains.sql`, `cargo_models.py`, `cargo_service.py`, `CargoFlightCenter.tsx`, `CargoFleet.tsx` | `/manifests/{id}/chain`, `/plan-legs`, `/handoff`, `/claim-leg`, `DELETE /leg`, `GET /open-legs` | Up to 3 legs ahead (no `OTHH` return requirement), eager IF v3 schedule creation & briefing update on `LIVE`, auto-promotion of Leg `N+1`, horizontal Leg Stepper UI, and `/cargo` **Open Legs** tab |
| **`C5.9`** | **Cargo Reputation System (`0.00–5.00` Scale)** *(Backend Complete)* | `cargo_models.py`, `schemas/cargo.py`, `cargo_pirep_service.py`, `api/endpoints/cargo.py` | `GET /api/cargo/reputation`, `POST /manifests/{id}/pirep`, `sync_manifest_pirep_statuses` | Adds `time_score`, `landing_score`, `reputation_score` on `cargo_v2_manifests`, `time_check` on `cargo_v2_manifest_items`, and `reputation_qprime_days` (`3d`) / `reputation_standard_days` (`7d`) settings. Evaluates landing on **all** pallets (`(pass / total) * 2.5`, universal `500 fpm` fallback) and time **only** on destination-matched pallets (`(pass / dest_total) * 2.5`). Airline rating = `AVG(time_score) + AVG(landing_score)`. |

### `C4.8` Shipped Details (`1ecf6c7`, `6bccb14`)
- **Batch Grouping Key (`frontend/src/lib/cargoBatches.ts`):** `current_icao | destination_icao | product_id | template_id | effective_deck_rule | is_q_prime | is_dangerous_goods` (shared between `/cargo/warehouse` and `/cargo/dispatch/:fleetId`).
- **Global Header Portal (`Layout.tsx` + `CargoDispatch.tsx`):** `Layout.tsx` exposes `#layout-header-slot` inside the sticky `h-14` top bar (with `overflow-hidden` left group so metadata never collides with actions).
- **Split / Zoom / Preview (`B77FDeckMap.tsx`):** `Split` and `Zoom` show one deck at a time via **`Main Deck (27)` / `Lower Deck (10)`** toggle pills using the shared Boeing 777F CAD contour (`viewBox="244 315 352 63"`). `Split` fits the full nose-to-tail fuselage (`width: 100%`) above `174px` cards; `Zoom` scrolls `min-w-[1260px]` with no fixed height clipping (showing tier + ICAO + `1.9t` and full `MAIN CARGO DOOR` label); `Preview` shows a vertical nose-up plane-only showcase with transparent cargo thumbnails. `MD 27` and `LD 10` sit cleanly outside the blueprint. *(See `docs/cargo-audit-issues.md` #19 for the stale `Forward 1–6 / Aft 7–10` label in `VerticalDeckPreview`.)*
- **Minimal Cards & Drag Ghost (`WarehouseBayGrid.tsx`):** Ultra-slim `Reserved`/`Available` + `Auto-Pack` bar (no permanent search/dropdown/chip rows); `174px` cards show `94px` transparent trimmed `.webp` image, bold burgundy `4×` badge, tier + `20×14px` flag/`ICAO` pill, single-line pure name (`title` tooltip), `[- qty +] [Load] [All]`, and slot-sized custom drag ghost (`dataTransfer.setDragImage`, scaled by `slots_required`).
- **Batch Summary `Sheet`:** Clicking a batch card shows unclipped artwork, destination flag, count, total/avg kg, deck rule, footprint, handling flags, expiry, and `Load All (N)` (no individual pallet IDs list). Clicking a loaded slot opens `PalletInspector` (`shrink-0`) with `Unload`.
- **Assets & Dark Mode:** All **50** `.webp` assets in `backend/app/assets/cargo/` are auto-trimmed RGBA with transparent outer backgrounds; pure OryxOps obsidian tokens (`--background`, `--card`, `--muted`, `--border`, `--primary`) with zero navy overrides or hazard stripes.
- **Ownership & Multi-Page Fetch:** `isPalletReservedByPilot` strictly requires `currentPilotId !== undefined && pallet.reserved_by_pilot_id === currentPilotId`. Dispatch fetches pages `2..5` (`page_size=100`, up to 500 pallets) automatically when `total > 100`.

---

## 6. How to Hand Off Any Task to a Coder's AI Agent

Give the agent **just 3 things**:
1. The exact row for their task (`C3.x` or `C4.x`) from this file.
2. `frontend/src/types/cargo.ts` + `frontend/src/store/api/cargoApi.ts` (or `cargoAdminApi.ts`).
3. This one-line prompt:
   > *"Build **Task `C3.4`** from `docs/cargo-development-plan.md`. Reuse existing components in `frontend/src/components/ui/` and `kokonut/`. Use `@remixicon/react` only (zero emojis), support light & dark Al-Annabi themes, write a Vitest test file, and verify `npm test` + `npx tsc --noEmit` pass."*

Because every task is tiny and self-contained, AI agents can finish each one cleanly in 1–2 turns with **zero overwhelm and zero merge conflicts**.
