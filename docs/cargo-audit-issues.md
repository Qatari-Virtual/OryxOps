# Cargo v2 Audit — Bugs & Issues Tracker

> **Created:** 2026-12-27  
> **Scope:** Read-only audit of all Cargo v2 docs (`docs/cargo-*.md`), SQL migrations (`002–004`), backend (`cargo*.py`), and frontend (`pages/cargo/*`, `components/cargo/*`, `cargoApi.ts`, `cargoAdminApi.ts`).  
> **Status:** Backlog — ready to tackle tomorrow.

---

## High / Critical

- [ ] **1. Hardcoded Discord webhook URL in source code** *(Deferred by user — will rotate & move to `.env` soon)*
  - **File:** `backend/app/services/cargo_audit.py` (lines 11–15)
  - **Issue:** `CARGO_ADMIN_AUDIT_WEBHOOK_URL` is committed directly in git. Anyone with repo access can spam or spoof messages into the Cargo Admin audit Discord channel.
  - **Fix:** Move to `Settings` / `.env` (`CARGO_ADMIN_AUDIT_WEBHOOK_URL`) and rotate the exposed webhook in Discord.

- [x] **2. `CARRIED_OVER` through-cargo gets stuck `IN_PLANE` across multi-stop legs** *(FIXED in `TASK-C5.2`: re-attached in `_get_or_create_loading_manifest` & `depart_manifest`; release guard scoped to latest completed manifest)*
  - **File:** `backend/app/services/cargo_service.py` (lines 296–305, 700–778, 866–868)
  - **Issue:**
    - `complete_manifest` sets `pallet.current_manifest_id = None` for `CARRIED_OVER` pallets while keeping `status = 'IN_PLANE'` and `current_fleet_id = fleet.id`.
    - When the next leg opens, no `CargoManifestItem` is created for those carried-over pallets on the new manifest. `depart_manifest` counts all `IN_PLANE` pallets in `total_pallets` / `total_weight_kg`, but `complete_manifest` only loops over `CargoManifestItem` rows for `manifest.id` — so carried-over cargo is never delivered, dropped, or landing-checked on leg 2+.
    - `_release_loading_manifest_safely` queries **all historical** `COMPLETED` manifests on `fleet_id` with `unloaded_action == 'CARRIED_OVER'`. A pallet carried over on an earlier leg and later reloaded onto the same tail would never be released on claim cancel.
  - **Fix:** Attach still-onboard `IN_PLANE` pallets to the newly created `LOADING` manifest (creating `CargoManifestItem` rows and setting `current_manifest_id = manifest.id`), and scope the carry-over protection to pallets that arrived on the most recent completed manifest (or track via current manifest item origin).

- [x] **3. Cargo can be moved or unloaded mid-flight (`IN_FLIGHT` / `AWAITING_PIREP`)** *(FIXED in `TASK-C5.2`: `_require_loading_state` + `with_for_update()` on `load_pallets`, `move_pallet_slot`, `unload_to_warehouse`)*
  - **File:** `backend/app/services/cargo_service.py` (lines 429–445, 560–697)
  - **Issue:**
    - `move_pallet_slot` and `unload_to_warehouse` never check `fleet.status == "CLAIMED"` (or active manifest `status == "LOADING"`) and do not lock `CargoFleet` with `with_for_update()`.
    - A pilot can call `/move-slot` or `/unload-to-warehouse` while `IN_FLIGHT`, teleporting cargo off an airborne plane back to the origin airport while leaving the plane `IN_FLIGHT` with 0 pallets.
    - `load_pallets` does not explicitly reject `RETIRED` or `MAINTENANCE` aircraft.
  - **Fix:** Lock `CargoFleet` with `with_for_update()` and require `fleet.mode != "RETIRED"`, `fleet.status == "CLAIMED"`, and active manifest `status == "LOADING"` in `load_pallets`, `move_pallet_slot`, and `unload_to_warehouse`.

- [x] **4. Force-release leaves `IN_FLIGHT` manifests and pallets orphaned** *(FIXED in `TASK-C5.2`: `release_fleet(force=True)` calls `_release_loading_manifest_safely(..., include_in_flight=True)`)*
  - **Files:** `backend/app/services/cargo_service.py` (lines 357–380), `frontend/src/components/cargo/admin/AdminFleetTab.tsx` (lines 383–387)
  - **Issue:** `AdminFleetTab` offers **Force Release** on `IN_FLIGHT` frames. `_release_loading_manifest_safely` ignores manifests not in `LOADING`, yet `release_fleet` still resets `fleet.status = "READY"` and clears the claim. The aircraft becomes `READY` while retaining an `IN_FLIGHT` manifest and `IN_PLANE` pallets, blocking the next pilot with `409 Aircraft has an active manifest in status 'IN_FLIGHT'`.
  - **Fix:** Either cancel the active `IN_FLIGHT`/`AWAITING_PIREP` manifest and return non-carried-over pallets to warehouse on force-release, or block force-release while `IN_FLIGHT` and provide a separate **Abort Flight** admin action.

- [x] **5. Oversized pallet (`slots_required > 1`) collision checks are incomplete** *(FIXED: even-slot rule enforced in SQL `005_cargo_v2_even_slots_check.sql`, Pydantic schemas, `cargo_packing.py`, `cargo_service.py` `build_occupied_slots`, `AdminTiersAndTemplatesTab.tsx`, and merged spanning slots + footprint blocking in `B77FDeckMap.tsx`)*
  - **Files:** `backend/app/services/cargo_service.py` (lines 464, 595), `frontend/src/components/cargo/B77FDeckMap.tsx` (lines 322–334)
  - **Issue:**
    - `load_pallets` and `move_pallet_slot` build `occupied` using only `p.current_slot_code` (anchor slot) instead of expanding each existing pallet's `slots_required` footprint via `expand_slot_footprint`.
    - `B77FDeckMap.getBlockedReason` does not check adjacent slot collisions or bounds when dragging an oversized pallet.
  - **Fix:** Expand every onboard pallet's `slots_required` footprint when building `occupied` on both backend and frontend.

- [ ] **6. Scheduled generator and cleanup loops are not wired up**
  - **Files:** `backend/app/main.py` (lines 34–60), `backend/app/core/cargo_database.py` (lines 48–53)
  - **Issue:** No background `asyncio` task runs `run_generator` or `run_cleanup` (unlike `_takeoff_guard_loop()`). Automatic generation, 7-day reservation expiry, perishable expiry, `6h`/`12h` claim auto-release, and 3-month retention purge only happen when an admin clicks the button manually. Also, `dispose_cargo_engine()` is never called during app shutdown.
  - **Fix:** Add background lifespan loops (gated by env/setting flag so it doesn't run unintentionally in dev/tests) and call `await dispose_cargo_engine()` on shutdown.

- [x] **7. Auth / role mismatch (`QRV005`, `QRV008`, and staff `018` / `131` blocked by "Pilot access required")** *(FIXED in commit `9b4f917`: unified `staff_roles` access control in `backend/app/core/access.py` & `frontend/src/lib/access.ts`; `is_admin` strictly `QRV001`–`QRV004`, Executives/Managers get full Cargo Admin, all staff get automatic pilot access)*
  - **Files:** `backend/app/api/endpoints/auth.py` (lines 21–47), `backend/app/core/dependencies.py` (lines 42–127), `frontend/src/pages/cargo/CargoAdmin.tsx` (lines 88–98), `frontend/src/App.tsx` (lines 123–141)
  - **Issue:** Being addressed via the unified access control system in `docs/access-control-spec.md`.

- [ ] **8. `admin_update_pallet` allows inconsistent `status` / slot / ICAO combinations**
  - **Files:** `backend/app/api/endpoints/cargo.py` (lines 739–760), `frontend/src/components/cargo/admin/AdminPalletsTab.tsx` (lines 169–175)
  - **Issue:**
    - Moving a pallet from `IN_PLANE` to `OPEN`/`DELIVERED` does not clear `current_fleet_id`, `current_slot_code`, or `current_manifest_id` (or remove its `CargoManifestItem`), risking permanently blocking the `uq_pallets_fleet_slot` slot.
    - Clearing the ICAO input in `AdminPalletsTab` sends `current_icao: null`, leaving `OPEN`/`RESERVED` pallets orphaned with no airport.
  - **Fix:** Normalize/validate dependent columns on status transitions in `admin_update_pallet` and require a 4-letter `current_icao` when status is `OPEN`/`RESERVED`.

---

## Medium

- [ ] **9. Generator audit webhook logs wrong key (`spawned_pallets`)**
  - **File:** `backend/app/api/endpoints/cargo.py` (line 718)
  - **Issue:** Reads `result.get("spawned_pallets")`, but `run_generator` returns `"pallets_created"`. The count is always `None` in Discord.
  - **Fix:** Change to `result.get("pallets_created")` (and optionally include `batches_created` and `skipped_reason`).

- [ ] **10. Unhandled DB / input validation errors (500 instead of 400/409)**
  - `CargoCompleteRequest.landing_fpm` (`backend/app/schemas/cargo.py`): add range bound (`ge=-65535, le=65535`) so MySQL `SMALLINT UNSIGNED` doesn't overflow.
  - `depart_manifest` (`cargo_service.py` lines 738–740): catch duplicate `schedule_id` `IntegrityError` -> `409`; preserve `fleet.claimed_by_copilot_id` if `arrival_pilot_id` is omitted.
  - `admin_create_fleet` / `admin_update_fleet` (`cargo.py` lines 622–674): catch duplicate `live_aircraft_id` / invalid `type_icao` FK `IntegrityError`.
  - `admin_create_template` (`cargo.py` lines 551–567): verify `product_id` exists before insert.
  - `admin_update_setting` (`cargo.py` lines 419–440): validate value type/range per known `setting_key` (bools, ints, `0.0–1.0` probabilities).
  - `CargoProductTierUpdate` / `CargoPalletTemplateCreate` / `Update`: validate `min_weight_kg <= max_weight_kg`.

- [ ] **11. In-memory warehouse pagination & `page_size: 100` truncation**
  - **Files:** `backend/app/api/endpoints/cargo.py` (lines 140–158), `frontend/src/pages/cargo/CargoWarehouse.tsx` (lines 143–146), `frontend/src/pages/cargo/CargoDispatch.tsx` (lines 126–132)
  - **Issues:**
    - Backend `list_warehouse_pallets` loads all matching rows into Python memory before filtering `deck_rule` and slicing `[start:end]`. Also `search` doesn't match `origin_icao` or template `display_name`.
    - `CargoWarehouse.tsx` calculates sidebar/map airport counts from `globalSummaryData` (`page_size: 100`), which becomes inaccurate once >100 pallets exist.
    - `CargoDispatch.tsx` fetches only `page_size: 100` at `current_icao`, hiding up to half of `OTHH`'s 200-pallet warehouse.
  - **Status:** Partially fixed (`CargoDispatch.tsx` now auto-fetches pages `2..5` up to 500 pallets; backend SQL pagination and `CargoWarehouse.tsx` global summary endpoint still open).
  - **Fix:** Push `deck_rule` filtering and `OFFSET`/`LIMIT` into SQL and add a lightweight airport-counts summary endpoint.

- [ ] **12. `enrich_fleet_with_oryxgate` overrides status only in memory**
  - **File:** `backend/app/services/cargo_service.py` (lines 1075–1129)
  - **Issue:** SQL filters (`?status=READY`, `?current_icao=...`) run before OryxGate overrides `status`/`current_icao` in memory, so filtered API responses can disagree. `AdminOverviewTab` counts (`ready_fleet`, `in_flight_fleet`) read DB only and can disagree with `/cargo`.
  - **Fix:** Either re-apply query filters after enrichment and note live override clearly in Admin Overview, or persist/sync authoritative status transitions.

- [ ] **13. Airport seed mismatch (`KJFK`)**
  - **Files:** `frontend/src/lib/cargoAirports.ts` (lines 102–109), `backend/migrations/003_cargo_v2_seed_airports.sql`, `frontend/src/pages/cargo/CargoWarehouse.tsx` (line 419)
  - **Issue:** Frontend catalog has **60** airports (includes `KJFK`), SQL seed has **59** (missing `KJFK`), and UI badge hardcodes `"59 AIRPORTS"`.
  - **Fix:** Decide whether `KJFK` belongs in `cargo_v2_airports`, sync SQL & TS, and derive the badge count dynamically.

- [ ] **14. Frontend logic bugs in Warehouse & Dispatch** *(Partially fixed: `isPalletReservedByPilot`, `ManifestNotocSheet` clipboard/plural & read-only Dispatch preview, `B77FDeckMap` click-to-place arming, and `CargoFlightCenter` strict pilot/manifest scoping are fixed; `claimedByMeAtTarget`, `PRODUCT_TIER_OPTIONS`, and bulk reserve endpoint remain open)*
  - ~~`WarehouseBatchCard.tsx`: `isReservedByMe` treats `currentPilotId === undefined` as matching every reserved pallet~~ *(Fixed in `frontend/src/lib/cargoBatches.ts`)*
  - `CargoWarehouse.tsx` (lines 267–275): `claimedByMeAtTarget` only checks `claimed_by_pilot_id`, missing `claimed_by_copilot_id`.
  - `CargoWarehouse.tsx` (lines 67–81): `PRODUCT_TIER_OPTIONS` hardcodes tier IDs `1–12` instead of fetching from API.
  - `CargoWarehouse.tsx` (lines 324–338): `handleReserveAllOpen` sends sequential `POST /reserve` calls, leaving partial state if one fails midway (consider a bulk reserve endpoint).
  - ~~`CargoDispatch.tsx`: `ManifestNotocSheet` enables **Confirm Load / Depart** for any user opening a `LOADING` manifest~~ *(Fixed: removed duplicate depart form; depart lives in `/cargo/flights/:manifestId`)*
  - ~~`ManifestNotocSheet.tsx`: sets `copied = true` even if clipboard fails, and outputs `"1 pallets"`~~ *(Fixed)*
  - ~~`B77FDeckMap.tsx`: HTML5 drag-and-drop lacks a click-to-place flow for touch/mobile devices~~ *(Fixed: `armedPallet` click-to-place with `Escape`/Cancel)*

- [ ] **15. Generator & lifecycle edge cases**
  - `backend/app/services/cargo_generator.py`:
    - Holds `SELECT ... FOR UPDATE` on `cargo_v2_product_tiers` across multiple batches until commit at the end of the run (deadlock/lock-wait risk under concurrency).
    - Passing `origin_icao` with no valid destinations returns `batches_created: 0, skipped_reason: None`.
    - When all `export_icaos` origins are at capacity, silently falls back to any active airport instead of skipping.
  - `backend/app/services/cargo_service.py` (line 996): `run_cleanup` uses `retention_months * 30` days instead of calendar months.
  - Unloading the only pallet on a `LOADING` manifest leaves an empty `LOADING` manifest row behind.

---

## Low / Docs & Code Hygiene

- [x] **16. Documentation drift** *(FIXED: updated `cargo-development-plan.md` to 34 assets + `C4.3–C4.8` / `C5.1–C5.5` / `C6.1–C6.2`, updated `cargo-db-schema.md` `asset_key` & retention note, updated `cargo-system-plan.md`, and logged `C4.9–C4.10` + `C5.5` in `cargo-github-issues.md`)*
  - `docs/cargo-development-plan.md` line 18 says *"7 `.webp` files live"* — there are **24** files in `backend/app/assets/cargo/`. Status table also omits `C4.3–C4.7` (already implemented).
  - `docs/cargo-db-schema.md` line 117 still mentions *"JSON mapping for image(s)"* on `asset_key`, and line 141 still says *"3 months after `created_at`"* (actual logic uses `COALESCE(delivered_at, updated_at)`).
  - `docs/cargo-system-plan.md` §4 has duplicate letter headings (`C. Manifest / Leg Statuses` and `C. Unified schedule_id`).

- [x] **17. Hardcoded hex colors in cargo UI** *(FIXED: moved all cargo hex colors to CSS custom properties in `frontend/src/style.css` and replaced literals in `B77FDeckMap.tsx`, `CargoDispatch.tsx`, and `WarehouseBayGrid.tsx`)*
  - `B77FDeckMap.tsx`, `CargoDispatch.tsx`, and `WarehouseBayGrid.tsx` use direct hex colors (`#6A0C2C`, `#7A133C`, `#520822`, tier colors) instead of CSS custom properties in `style.css` (`AGENTS.md` §4C).

- [ ] **18. SQLAlchemy column unsigned types**
  - `backend/app/models/cargo_models.py` uses signed `SmallInteger`/`Integer`/`BigInteger` instead of MySQL unsigned types (`SMALLINT(unsigned=True)` / `INTEGER(unsigned=True)`). Only affects `Base.metadata.create_all`; actual DDL comes from `002_cargo_v2.sql`.

- [ ] **19. Stale `Forward 1–6 / Aft 7–10` label in `VerticalDeckPreview`** *(Medium — added 2026-12-28)*
  - **File:** `frontend/src/components/cargo/B77FDeckMap.tsx` (line 532)
  - **Issue:** After switching Lower Deck to a **`5 / 5`** split (`BF`: `LD-01`..`LD-05`, `BA`: `LD-06`..`LD-10`), `VerticalDeckPreview` still displays `Lower Deck Belly Hold (10 Slots · Forward 1–6 / Aft 7–10)` and renders all 10 slots in one flat grid without separating `BF` and `BA`.
  - **Fix:** Update label to `Forward 1–5 / Aft 6–10` (or `BF 1–5 / BA 6–10`) and optionally split into Forward/Aft sub-groups.

- [ ] **20. Oversized lower-deck pallets can straddle the `LD-05` → `LD-06` wingbox gap** *(Medium — added 2026-12-28)*
  - **Files:** `backend/app/services/cargo_packing.py` (`expand_slot_footprint`, `pick_auto_pack_slot`), `frontend/src/components/cargo/B77FDeckMap.tsx` (lines 636–637, 1325–1415)
  - **Issue:** Backend treats `LD-01`..`LD-10` as a single contiguous list. A pallet with `slots_required = 2` placed at `LD-05` expands to `["LD-05", "LD-06"]` across the physical wingbox divider. On the frontend, `lowerFwdSlots.filter` / `lowerAftSlots.filter` clamp each bay independently, so the pallet no longer spans visually as a unified block across both holds.
  - **Fix:** Enforce bay-boundary validation on lower deck (`["LD-01".."LD-05"]` and `["LD-06".."LD-10"]` separately) in `cargo_packing.py` and `B77FDeckMap.getBlockedReason` (or restrict oversized pallets to `MAIN_ONLY`).

- [ ] **21. `MAIN DECK` / `LOWER DECK` toggle lacks live occupied counts and auto-switching** *(Medium / UX — added 2026-12-28)*
  - **File:** `frontend/src/components/cargo/B77FDeckMap.tsx` (lines 638, 1063–1090)
  - **Issue:** In `Split` and `Zoom` views, tab pills only display total capacity (`Main Deck (27)`, `Lower Deck (10)`) rather than occupied counts (e.g. `12/27`, `4/10`), and viewing `LOWER DECK` while dragging/arming a `MAIN_ONLY`/DG pallet or running Auto-Pack leaves the pilot on the locked/hidden deck without switching.
  - **Fix:** Show occupied counts on both deck tabs and auto-switch to `MAIN` when arming or dragging a `MAIN_ONLY`/DG pallet (or when selecting a loaded slot on the hidden deck).

- [ ] **22. Duplicate lower-deck door `<rect>` elements in SVG mask & overlay** *(Low / Hygiene — added 2026-12-28)*
  - **Files:** `frontend/public/airframes/B77F-lower-fuselage.svg`, `frontend/src/components/cargo/B77FDeckHull.tsx` (lines 180–213)
  - **Issue:** The two starboard lower-deck cargo doors are drawn both inside the masked `B77F-lower-fuselage.svg` (`fill="currentColor"`) and again as themed SVG `<rect>` overlays in `B77FLowerDeckHull`, doubling the stroke underneath.
  - **Fix:** Remove the two `<rect>` elements from `B77F-lower-fuselage.svg` so the masked file holds strictly the outer fuselage outline and `B77FLowerDeckHull` owns the door styling.

- [ ] **23. Unused legacy raster `b77f-blueprint.png` & stale JSDoc comment** *(Low / Hygiene — added 2026-12-28)*
  - **Files:** `frontend/public/assets/cargo/b77f-blueprint.png` (116 KB), `frontend/src/components/cargo/B77FDeckHull.tsx` (line 65)
  - **Issue:** `b77f-blueprint.png` has zero remaining references in `frontend/src` (superseded by `frontend/public/airframes/B77F*.svg`). `B77FLowerDeckHull`'s JSDoc still says `` `WING BOX` `` even though the center divider text was removed.
  - **Fix:** Remove `b77f-blueprint.png` once confirmed unneeded, and update the JSDoc to "unlabeled hatched wingbox divider".

- [ ] **24. Missing unit tests for deck tab toggle & `5 + 5` lower-deck split** *(Low / Test Coverage — added 2026-12-28)*
  - **File:** `frontend/src/components/cargo/__tests__/B77FDeckMap.test.tsx`
  - **Issue:** Existing tests verify rendering of all 37 slots, but do not click `deck-tab-lower` / `deck-tab-main` to assert visibility toggling or assert that `BF` contains `LD-01`..`LD-05` (5 slots) and `BA` contains `LD-06`..`LD-10` (5 slots).
  - **Fix:** Add targeted tests covering tab switching and the `5 + 5` bay grouping.

---

## Verified Clean
- Zero raw Unicode emojis and zero `lucide-react` imports in cargo UI TSX files.
- All 24 template `image_id`s in `004_cargo_v2_seed_fleet_and_templates.sql` match `.webp` files in `backend/app/assets/cargo/` (**41** `.webp` files live on disk as of 2026-12-28).
- Official Boeing 777F CAD SVGs exist in `frontend/public/airframes/` (`B77F.svg`, `B77F-fuselage.svg`, `B77F-lower-fuselage.svg`). *(Legacy `b77f-blueprint.png` still exists; see #23.)*
- `resolve_cargo_asset_path` properly blocks path traversal.
- `enrich_fleet_with_oryxgate` matches all current `LiveAircraft` schema fields in `backend/app/schemas/telemetry.py`.
