# Qatar Airways Cargo VA — Copy-Paste GitHub Issues

> **Older layout advice.** For how screens are laid out and which components to use, follow [ui-patterns.md](ui-patterns.md); this document does not override it. `BentoGrid` and `GlowCard` mentioned below are no longer used.

> Every issue follows the `AGENTS.md` template. **`TASK-C1` and `TASK-C2` (backend) are already complete.**  
> **Start with `TASK-C0`**, then assign **`C3.1–C3.7`** (Admin UI) and **`C4.1–C4.7`** (Pilot UI) completely in parallel.

---

## `TASK-C0`: Cargo Shared Types & RTK Query API Hooks

```markdown
TASK-C0: Cargo Shared Types & RTK Query API Hooks

## Overview & Operational Context
Create the shared TypeScript interfaces and RTK Query API slices for Cargo v2 so all Admin UI (`C3.1–C3.7`) and Pilot UI (`C4.1–C4.7`) tasks can build in parallel without merge conflicts.

## Specifications & Requirements
- **Types (`frontend/src/types/cargo.ts`):** Mirror all Pydantic schemas from `backend/app/schemas/cargo.py`.
- **Pilot API (`frontend/src/store/api/cargoApi.ts`):** Inject into `frontend/src/store/api/oryxOpsApi.ts` with cache tags `CargoFleet`, `CargoWarehouse`, `CargoDeck`, `CargoManifest`.
- **Admin API (`frontend/src/store/api/cargoAdminApi.ts`):** Inject into `oryxOpsApi.ts` with tag `CargoAdmin`.
- **State Rule:** RTK Query only (`injectEndpoints`); zero `createAsyncThunk`.

## Dependencies
- Backend complete (`backend/app/api/endpoints/cargo.py` & `backend/app/schemas/cargo.py`).

## Files Affected
- `frontend/src/types/cargo.ts`
- `frontend/src/store/api/cargoApi.ts`
- `frontend/src/store/api/cargoAdminApi.ts`

## Acceptance Criteria (AC)
- [ ] All endpoints in `backend/app/api/endpoints/cargo.py` have matching typed RTK Query hooks.
- [ ] Cache tags invalidate cleanly after mutations (reserve, claim, load, depart, complete, admin CRUD).
- [ ] `npm test` and `npx tsc --noEmit` pass with zero errors.
```

---

## Part A — Admin DB Management UI (`C3.1–C3.7`, Replaces phpMyAdmin)

### `TASK-C3.1`: Cargo Admin Shell & Route (`/cargo/admin`)
```markdown
TASK-C3.1: Cargo Admin Shell & Route (`/cargo/admin`)

## Overview & Operational Context
Create the staff-only tabbed shell at `/cargo/admin` that hosts all Cargo v2 database management tabs (replacing phpMyAdmin safely).

## Specifications & Requirements
- Mount 7 tabs using existing `Tabs` primitive: Overview, Settings, Airports, Tiers & Templates, Fleet, Pallets & Events, Manifests.
- Render placeholder cards for tabs not yet merged so the shell compiles independently.
- Register `/cargo/admin` under `AdminRoute` in `App.tsx` and add a nav link in `Layout.tsx`.
- **Brand & Theme:** Al-Annabi burgundy tokens, light/dark surface compliance. Zero Unicode emojis; use `@remixicon/react` (`RiBox3Line`, `RiSettings3Line`, `RiFlightTakeoffLine`, `RiPlaneLine`, `RiStackLine`, `RiFileList3Line`).

## Dependencies
- `TASK-C0`

## Files Affected
- `frontend/src/pages/cargo/CargoAdmin.tsx`
- `frontend/src/pages/cargo/__tests__/CargoAdmin.test.tsx`
- `frontend/src/App.tsx` (1 route)
- `frontend/src/components/layout/Layout.tsx` (1 nav link)

## Acceptance Criteria (AC)
- [ ] Non-staff users are blocked by `AdminRoute`.
- [ ] Keyboard arrow navigation switches between all 7 tabs.
- [ ] `npm test` and `npx tsc --noEmit` pass with zero errors.
```

### `TASK-C3.2`: Admin Overview & Generator Controls Tab
```markdown
TASK-C3.2: Admin Overview & Generator Controls Tab

## Overview & Operational Context
Give staff a single glance at Cargo v2 health and 1-click triggers to run the pallet generator or 3-month cleanup job.

## Specifications & Requirements
- KPI tiles via `BentoGrid` (`active_pallets` vs `global_active_pallet_cap` with `Progress`, fleet counts, airport/tier/template counts).
- Pause/resume banner via `GlowCard` when `generation_enabled` is false.
- Actions: `Run Batch Now` (optional `origin_icao` & `batches` inputs) and `Run Cleanup Now` (`HoldToConfirmButton`).
- **Brand & Theme:** Al-Annabi burgundy tokens, light/dark compliance, `font-mono` metrics. Zero emojis; `@remixicon/react` only.

## Dependencies
- `TASK-C0`, `TASK-C3.1`

## Files Affected
- `frontend/src/components/cargo/admin/AdminOverviewTab.tsx`
- `frontend/src/components/cargo/admin/__tests__/AdminOverviewTab.test.tsx`

## Acceptance Criteria (AC)
- [ ] Displays live stats from `GET /api/cargo/admin/overview`.
- [ ] Shows created pallet count or `skipped_reason` after generator run.
- [ ] Cleanup requires 1.5s hold via `HoldToConfirmButton`.
- [ ] `npm test` and `npx tsc --noEmit` pass with zero errors.
```

### `TASK-C3.3`: Admin Settings Inline Editor Tab
```markdown
TASK-C3.3: Admin Settings Inline Editor Tab

## Overview & Operational Context
Allow staff to edit all 16 `cargo_v2_settings` keys (batch sizes, `hub_destination_weight`, `q_prime_spawn_chance`, `dg_spawn_chance`, claim timers, retention months) inline.

## Specifications & Requirements
- Reuse `Table` (`variant="burgundy"`, `density="compact"`), `Input`, `Button`, and `Badge`.
- Show `setting_key` (`font-mono`), `description`, editable `setting_value`, `updated_at`, and per-row Save button.
- Show clear inline success/error feedback after `PATCH /api/cargo/admin/settings/{key}`.
- **Brand & Theme:** Al-Annabi burgundy tokens, light/dark compliance. Zero emojis; `@remixicon/react` only.

## Dependencies
- `TASK-C0`, `TASK-C3.1`

## Files Affected
- `frontend/src/components/cargo/admin/AdminSettingsTab.tsx`
- `frontend/src/components/cargo/admin/__tests__/AdminSettingsTab.test.tsx`

## Acceptance Criteria (AC)
- [ ] All 16 settings render and save cleanly.
- [ ] Unsaved rows are clearly indicated; Save disables when unchanged.
- [ ] `npm test` and `npx tsc --noEmit` pass with zero errors.
```

### `TASK-C3.4`: Admin Airports CRUD Tab
```markdown
TASK-C3.4: Admin Airports CRUD Tab

## Overview & Operational Context
Allow staff to browse, search, add, edit, and toggle all 59+ airports in `cargo_v2_airports`.

## Specifications & Requirements
- Search bar using `ShimmerInput`, tier filter (`ALL` / `HUB` / `MAJOR` / `SPOKE`), and `Table` (`variant="burgundy"`, `density="compact"`, `mono` ICAOs).
- `Add Airport` modal using `Dialog` (`icao`, `tier`, `pallet_capacity`, `is_active`).
- Inline edit for `tier`, `pallet_capacity`, and active toggle via `PATCH /api/cargo/admin/airports/{icao}`.
- **Brand & Theme:** Al-Annabi burgundy tokens, light/dark compliance. Zero emojis; `@remixicon/react` only.

## Dependencies
- `TASK-C0`, `TASK-C3.1`

## Files Affected
- `frontend/src/components/cargo/admin/AdminAirportsTab.tsx`
- `frontend/src/components/cargo/admin/__tests__/AdminAirportsTab.test.tsx`

## Acceptance Criteria (AC)
- [ ] Search & tier filter work cleanly across all airports.
- [ ] Create modal validates 4-letter uppercase ICAO and non-negative capacity.
- [ ] `npm test` and `npx tsc --noEmit` pass with zero errors.
```

### `TASK-C3.5`: Admin Product Tiers & Pallet Templates Tab
```markdown
TASK-C3.5: Admin Product Tiers & Pallet Templates Tab

## Overview & Operational Context
Let staff tune the 12 `cargo_v2_product_tiers` and manage the 24+ `cargo_v2_pallet_templates` (including optional per-template weight, deck rule, slots, and export ICAO overrides).

## Specifications & Requirements
- Inner `Tabs` toggle: `Product Tiers (12)` and `Pallet Templates`.
- **Tiers table:** Show `id_prefix`, `name`, `deck_rule`, `min/max_weight_kg`, `expiry_days`, `max_landing_fpm`, `spawn_weight` + live calculated `%` share across active tiers, `is_active` toggle.
- **Templates table:** Filter by tier, show thumbnail from `/api/cargo/assets/{image_id}`, `display_name`, optional overrides (`NULL` shown as `Inherit`), Add/Edit `Dialog`, and delete with confirmation.
- **Brand & Theme:** Al-Annabi burgundy tokens, light/dark compliance. Zero emojis; `@remixicon/react` only.

## Dependencies
- `TASK-C0`, `TASK-C3.1`

## Files Affected
- `frontend/src/components/cargo/admin/AdminTiersAndTemplatesTab.tsx`
- `frontend/src/components/cargo/admin/__tests__/AdminTiersAndTemplatesTab.test.tsx`

## Acceptance Criteria (AC)
- [ ] Live spawn `%` recalculates when `spawn_weight` or `is_active` changes.
- [ ] Blank optional override fields send `null` so templates inherit from parent tier.
- [ ] `npm test` and `npx tsc --noEmit` pass with zero errors.
```

### `TASK-C3.6`: Admin Fleet (`LIVE` & `VIRTUAL`) Tab
```markdown
TASK-C3.6: Admin Fleet (`LIVE` & `VIRTUAL`) Tab

## Overview & Operational Context
Allow staff to add the 25–28 `VIRTUAL` B77F frames at `OTHH`, upgrade a `VIRTUAL` frame to `LIVE` by attaching `live_aircraft_id`, set `MAINTENANCE`/`RETIRED`, and force-release stuck claims.

## Specifications & Requirements
- `Table` (`variant="burgundy"`, `density="compact"`, `mono`) showing `registration`, `type_icao`, `mode`, `current_icao`, `status` (`StatusPill`), `claimed_by_pilot_id`, `claim_expires_at`.
- `Add Aircraft` `Dialog` (`registration`, `type_icao` default `B77F`, `mode`, optional `live_aircraft_id`, `current_icao` default `OTHH`).
- `Force Release` action using `HoldToConfirmButton` (calls `POST /api/cargo/admin/fleet/{id}/force-release`).
- **Brand & Theme:** Al-Annabi burgundy tokens, light/dark compliance. Zero emojis; `@remixicon/react` only.

## Dependencies
- `TASK-C0`, `TASK-C3.1`

## Files Affected
- `frontend/src/components/cargo/admin/AdminFleetTab.tsx`
- `frontend/src/components/cargo/admin/__tests__/AdminFleetTab.test.tsx`

## Acceptance Criteria (AC)
- [ ] Staff can add `VIRTUAL` B77Fs and upgrade to `LIVE` via `Dialog`.
- [ ] `Force Release` requires 1.5s hold and refreshes the table via cache invalidation.
- [ ] `npm test` and `npx tsc --noEmit` pass with zero errors.
```

### `TASK-C3.7`: Admin Pallets, Event Timeline & Manifests Tabs
```markdown
TASK-C3.7: Admin Pallets, Event Timeline & Manifests Tabs

## Overview & Operational Context
Provide full visibility and safe admin control over individual pallets, their event timelines, and historical/active manifests.

## Specifications & Requirements
- **`AdminPalletsTab.tsx`:** Filter by `status`, `current_icao`, `search` (`ShimmerInput`), paginated `Table`, click row to open right-side `Sheet` showing `VerticalTimeline` from `GET /api/cargo/pallets/{id}/events`. Admin actions: edit status/ICAO, delete test row (`HoldToConfirmButton`).
- **`AdminManifestsTab.tsx`:** Filter by `status`/`fleet_id`, show `schedule_id`, `mode`, pilots, frozen `total_pallets` / `total_weight_kg` / `has_notoc`, `landing_fpm`, PIREP IDs; click row to inspect items in a `Sheet`.
- **Brand & Theme:** Al-Annabi burgundy tokens, light/dark compliance, `font-mono`. Zero emojis; `@remixicon/react` only.

## Dependencies
- `TASK-C0`, `TASK-C3.1`

## Files Affected
- `frontend/src/components/cargo/admin/AdminPalletsTab.tsx`
- `frontend/src/components/cargo/admin/AdminManifestsTab.tsx`
- `frontend/src/components/cargo/admin/__tests__/AdminPalletsTab.test.tsx`

## Acceptance Criteria (AC)
- [ ] Clicking a pallet opens its full `VerticalTimeline` event history.
- [ ] Clicking a manifest shows its `cargo_v2_manifest_items` and NOTOC items.
- [ ] `npm test` and `npx tsc --noEmit` pass with zero errors.
```

---

## Part B — Pilot Cargo Frontend (`C4.1–C4.7`)

### `TASK-C4.1`: Cargo Ready Fleet Board (`/cargo`)
```markdown
TASK-C4.1: Cargo Ready Fleet Board (`/cargo`)

## Overview & Operational Context
Show pilots all active `LIVE` and `VIRTUAL` B77F freighters, where each is parked, its claim status, and let them claim an aircraft to open `/cargo/dispatch/:fleetId`.

## Specifications & Requirements
- KPI strip via `BentoGrid` (Ready, Claimed, In-Flight, Open Pallets).
- Filter `Tabs`: `All`, `LIVE`, `VIRTUAL`, `Ready Only`.
- Airframe cards via `Card` (`variant="fleet"`, watermark `B77F`), `StatusPill`, registration (`font-mono`), `current_icao`, claim countdown if claimed, and `Claim & Load` / `Open Deck` CTA.
- **Brand & Theme:** Al-Annabi burgundy tokens, light/dark compliance. Zero emojis; `@remixicon/react` only.

## Dependencies
- `TASK-C0`

## Files Affected
- `frontend/src/pages/cargo/CargoFleet.tsx`
- `frontend/src/pages/cargo/__tests__/CargoFleet.test.tsx`
- `frontend/src/App.tsx` (1 route)

## Acceptance Criteria (AC)
- [ ] Claiming a `READY` frame navigates directly to `/cargo/dispatch/:fleetId`.
- [ ] `LIVE` vs `VIRTUAL` badge is clearly displayed on every card.
- [ ] `npm test` and `npx tsc --noEmit` pass with zero errors.
```

### `TASK-C4.2`: Global Cargo Warehouse Page (`/cargo/warehouse`)
```markdown
TASK-C4.2: Global Cargo Warehouse Page (`/cargo/warehouse`)

## Overview & Operational Context
Let pilots browse open pallets across all 59 airports, filter by route/tier/modifiers, and reserve up to 60 pallets for up to 7 days.

## Specifications & Requirements
- Filters: `origin_icao`, `current_icao`, `destination_icao`, `product_id`, `deck_rule`, `is_q_prime`, `is_dangerous_goods`, `reserved_by_me`, and `ShimmerInput` search.
- Paginated `Table` (`variant="burgundy"`, `density="compact"`, `mono` IDs/ICAOs/weights) with Reserve / Unreserve button.
- Show clear reservation counter (`X / 60 reserved`).
- **Brand & Theme:** Al-Annabi burgundy tokens, light/dark compliance. Zero emojis; `@remixicon/react` only.

## Dependencies
- `TASK-C0`

## Files Affected
- `frontend/src/pages/cargo/CargoWarehouse.tsx`
- `frontend/src/pages/cargo/__tests__/CargoWarehouse.test.tsx`
- `frontend/src/App.tsx` (1 route)

## Acceptance Criteria (AC)
- [ ] Filters call `GET /api/cargo/warehouse` with matching query params.
- [ ] Reserve & Unreserve update UI immediately via RTK Query cache invalidation.
- [ ] `npm test` and `npx tsc --noEmit` pass with zero errors.
```

### `TASK-C4.3`: B77F Top-Down Deck Map Component
```markdown
TASK-C4.3: B77F Top-Down Deck Map Component

## Overview & Operational Context
Build the interactive top-down B77F loading grid (`27` Main Deck `MD-01..MD-27` + `10` Lower Deck `LD-01..LD-10`) showing payload utilization and visually enforcing `MAIN_ONLY` / DG placement rules.

## Specifications & Requirements
- Payload utilization `Progress` bar (`total_weight_kg / max_payload_kg`, `font-mono` + lbs).
- Drop-target slots for all `MD-01..MD-27` and `LD-01..LD-10`; highlight valid vs blocked (`MAIN_ONLY` / DG over `LD-*`) slots while dragging.
- Clicking a loaded slot selects that pallet for the `PalletInspector`; supports dragging a loaded pallet to another slot (`onMoveSlot`).
- **Brand & Theme:** Al-Annabi burgundy tokens, light/dark compliance. Zero emojis; `@remixicon/react` only.

## Dependencies
- `TASK-C0`

## Files Affected
- `frontend/src/components/cargo/B77FDeckMap.tsx`
- `frontend/src/components/cargo/__tests__/B77FDeckMap.test.tsx`

## Acceptance Criteria (AC)
- [ ] Renders 27 Main Deck + 10 Lower Deck slots cleanly on desktop and tablet.
- [ ] Visually blocks dropping `MAIN_ONLY` / DG pallets into `LD-*` slots.
- [ ] `npm test` and `npx tsc --noEmit` pass with zero errors.
```

### `TASK-C4.4`: Warehouse Bay Grid & Auto-Pack Component
```markdown
TASK-C4.4: Warehouse Bay Grid & Auto-Pack Component

## Overview & Operational Context
Render available & reserved pallets at the aircraft's current airport as draggable bay cards (matching the dispatch mockup) with a multi-select `Auto-Pack Selected` shortcut.

## Specifications & Requirements
- Card grid showing `/api/cargo/assets/{image_id}` (with clean Remix Icon fallback if 404), `pallet_id` (`font-mono`), `display_name`, `tier_name`, `weight_kg`, `destination_icao`, and `effective_deck_rule` / `Q-Prime` / `DG` badges.
- Draggable to `B77FDeckMap` slots.
- Multi-select checkboxes + `Auto-Pack Selected` button invoking `onAutoPack(palletIds)`.
- **Brand & Theme:** Al-Annabi burgundy tokens, light/dark compliance. Zero emojis; `@remixicon/react` only.

## Dependencies
- `TASK-C0`

## Files Affected
- `frontend/src/components/cargo/WarehouseBayGrid.tsx`
- `frontend/src/components/cargo/__tests__/WarehouseBayGrid.test.tsx`

## Acceptance Criteria (AC)
- [ ] Clicking a card selects it for `PalletInspector`.
- [ ] Multi-select + `Auto-Pack Selected` passes the exact selected IDs.
- [ ] `npm test` and `npx tsc --noEmit` pass with zero errors.
```

### `TASK-C4.5`: Pallet Inspector & Event Timeline Card
```markdown
TASK-C4.5: Pallet Inspector & Event Timeline Card

## Overview & Operational Context
Build the right-hand Pallet Inspector card showing full details of the selected pallet plus its expandable tracking timeline (`cargo_v2_pallet_events`).

## Specifications & Requirements
- Larger preview image from `/api/cargo/assets/{image_id}` (with graceful Remix Icon fallback).
- Tabular `font-mono` details: `pallet_id`, `display_name`, `tier_name`, `effective_deck_rule`, `weight_kg`, `origin_icao -> destination_icao`, `notoc_code`, `expires_at`.
- Expandable `VerticalTimeline` loading `GET /api/cargo/pallets/{pallet_id}/events`.
- Empty state when no pallet is selected.
- **Brand & Theme:** Al-Annabi burgundy tokens, light/dark compliance. Zero emojis; `@remixicon/react` only.

## Dependencies
- `TASK-C0`

## Files Affected
- `frontend/src/components/cargo/PalletInspector.tsx`
- `frontend/src/components/cargo/__tests__/PalletInspector.test.tsx`

## Acceptance Criteria (AC)
- [ ] Displays all metadata and handles missing image files gracefully.
- [ ] Renders `VerticalTimeline` events in chronological order.
- [ ] `npm test` and `npx tsc --noEmit` pass with zero errors.
```

### `TASK-C4.6`: Manifest / NOTOC Slide-Over Sheet
```markdown
TASK-C4.6: Manifest / NOTOC Slide-Over Sheet

## Overview & Operational Context
Show the written Loadsheet, NOTOC special-cargo warnings, and a 1-click `Copy Payload for SimBrief` button inside a slide-out `Sheet`.

## Specifications & Requirements
- Reuse `Sheet`, `GlowCard` (when `has_notoc` is true), `Table`, `Badge`, and `Button`.
- Show `schedule_id`, `origin_icao -> destination_icao`, `total_pallets`, `total_weight_kg` + `total_weight_lbs`, full slot list, and NOTOC section.
- `Copy Payload for SimBrief` copies exact payload weight to clipboard with confirmation feedback.
- Include `Confirm Load / Depart` form (`destination_icao`, optional `arrival_pilot_id` for `LIVE` mode).
- **Brand & Theme:** Al-Annabi burgundy tokens, light/dark compliance. Zero emojis; `@remixicon/react` only.

## Dependencies
- `TASK-C0`

## Files Affected
- `frontend/src/components/cargo/ManifestNotocSheet.tsx`
- `frontend/src/components/cargo/__tests__/ManifestNotocSheet.test.tsx`

## Acceptance Criteria (AC)
- [ ] Traps focus and closes on `Escape`.
- [ ] Highlights NOTOC items when `has_notoc` is true.
- [ ] Copy button writes exact payload kg/lbs to clipboard.
- [ ] `npm test` and `npx tsc --noEmit` pass with zero errors.
```

### `TASK-C4.7`: Cargo Dispatch Page Assembly (`/cargo/dispatch/:fleetId`)
```markdown
TASK-C4.7: Cargo Dispatch Page Assembly (`/cargo/dispatch/:fleetId`)

## Overview & Operational Context
Assemble `B77FDeckMap`, `WarehouseBayGrid`, `PalletInspector`, and `ManifestNotocSheet` into the full interactive Cargo Loading Dispatch page matching the approved mockup.

## Specifications & Requirements
- Top bar showing aircraft reg + `LIVE`/`VIRTUAL` badge, `current_icao`, claim expiry timer, `Generate Manifest & NOTOC` CTA (`#6A0C2C` burgundy), and `Release Claim` (`HoldToConfirmButton`).
- Wire all mutations: `load`, `move-slot`, `unload-to-warehouse`, `depart`, `complete` (with `landing_fpm` input & `carry_over_pallet_ids` toggles for multi-stop chains).
- Register `/cargo/dispatch/:fleetId` in `App.tsx`.
- **Brand & Theme:** Al-Annabi burgundy tokens, light/dark compliance. Zero emojis; `@remixicon/react` only.

## Dependencies
- `TASK-C0`, `TASK-C4.3`, `TASK-C4.4`, `TASK-C4.5`, `TASK-C4.6`

## Files Affected
- `frontend/src/pages/cargo/CargoDispatch.tsx`
- `frontend/src/pages/cargo/__tests__/CargoDispatch.test.tsx`
- `frontend/src/App.tsx` (1 route)

## Acceptance Criteria (AC)
- [ ] Full flow works end-to-end against sandbox API: load -> move -> auto-pack -> depart -> manifest/NOTOC -> complete.
- [ ] Displays clear error banner on invalid slot, weight overflow, or 409 conflict.
- [ ] `npm test` and `npx tsc --noEmit` pass with zero errors.
```

---

## Part C — Dispatch Center, Smart Route Selection & Hardening (`C5.1–C5.4`)

### `TASK-C5.1`: Smart Route Options API & `depart_manifest` Validation
```markdown
TASK-C5.1: Smart Route Options API & `depart_manifest` Validation

## Overview & Operational Context
Currently `_get_or_create_loading_manifest` seeds `destination_icao = origin_icao` (`OTHH -> OTHH`) and `depart_manifest` accepts any ICAO without checking range or active airports. Add a route-options endpoint and enforce proper route/payload validation on departure.

## Specifications & Requirements
- Add `GET /api/cargo/manifests/{id}/route-options` returning:
  - **Recommended destinations:** aggregated from loaded pallets (`destination_icao`, `pallet_count`, `total_weight_kg`, `distance_nm`, `has_q_prime`, `earliest_expiry`).
  - **Connecting / hub stops:** `OTHH` and reachable `MAJOR` airports within `max_range_nm`.
  - **Out-of-range markers:** clearly flagged with reason (`distance_nm > max_range_nm`).
- Harden `depart_manifest`:
  - Reject `destination_icao == origin_icao` (`400`).
  - Reject unknown/inactive destination ICAO (`400`).
  - Reject `distance_nm > max_range_nm` (`400`).
  - Catch duplicate `schedule_id` `IntegrityError` -> `409`.
  - Preserve `fleet.claimed_by_copilot_id` when `arrival_pilot_id` is omitted.
- Harden `complete_manifest`:
  - Bound `landing_fpm` (`ge=-65535, le=65535`).

## Dependencies
- `TASK-C1`, `TASK-C2`

## Files Affected
- `backend/app/services/cargo_service.py`
- `backend/app/api/endpoints/cargo.py`
- `backend/app/schemas/cargo.py`
- `backend/tests/test_cargo.py`

## Acceptance Criteria (AC)
- [ ] `OTHH -> OTHH` departure is rejected with `400`.
- [ ] Out-of-range destinations are rejected with `400`.
- [ ] Route options accurately aggregate onboard pallets and distances.
- [ ] Backend tests pass with zero errors.
```

### `TASK-C5.2`: Loading Lock Guards & `CARRIED_OVER` Multi-Stop Fix (Audit #2, #3, #4, #15)
```markdown
TASK-C5.2: Loading Lock Guards & `CARRIED_OVER` Multi-Stop Fix

## Overview & Operational Context
Prevent mutating cargo mid-flight, keep `CARRIED_OVER` pallets properly attached across multi-stop legs, clean up empty `LOADING` manifests, and prevent `force-release` from orphaning `IN_FLIGHT` manifests.

## Specifications & Requirements
- Lock `CargoFleet` with `with_for_update()` and require `fleet.mode != "RETIRED"`, `fleet.status == "CLAIMED"`, and active manifest `status == "LOADING"` in `load_pallets`, `move_pallet_slot`, and `unload_to_warehouse`.
- When opening a new `LOADING` manifest on a fleet with existing `IN_PLANE` carried-over pallets, create `CargoManifestItem` rows and set `pallet.current_manifest_id = manifest.id`.
- Scope `_release_loading_manifest_safely` carry-over protection to the most recent completed manifest rather than all historical manifests.
- Cancel/delete empty `LOADING` manifests when the last pallet is unloaded back to warehouse.
- On `force-release`, either abort the `IN_FLIGHT`/`AWAITING_PIREP` manifest cleanly or require an explicit `Abort Flight` admin action.

## Dependencies
- `TASK-C5.1`

## Files Affected
- `backend/app/services/cargo_service.py`
- `backend/app/api/endpoints/cargo.py`
- `backend/tests/test_cargo.py`

## Acceptance Criteria (AC)
- [ ] Calling `/move-slot` or `/unload-to-warehouse` while `IN_FLIGHT` returns `409`.
- [ ] Carried-over pallets are properly delivered/dropped on leg 2+.
- [ ] Force-release never leaves a `READY` aircraft with an `IN_FLIGHT` manifest.
```

### `TASK-C5.3`: Cargo Flight Dispatch Center Page (`/cargo/flights/:manifestId`)
```markdown
TASK-C5.3: Cargo Flight Dispatch Center Page (`/cargo/flights/:manifestId`)

## Overview & Operational Context
Replace the cramped depart form inside `ManifestNotocSheet` with a full-width Flight Dispatch Center page showing route selection, map arc, loadsheet/NOTOC, delivery vs through-cargo preview, SimBrief copy, crew assignment, and in-flight arrival/completion controls.

## Specifications & Requirements
- Register `/cargo/flights/:manifestId` under `PilotAccessRoute` in `App.tsx`.
- **When `LOADING`:**
  - Smart Route Selector powered by `GET /api/cargo/manifests/{id}/route-options`
  - Great-circle route map preview (reusing `worldMapPaths.ts`) + distance/range bar
  - Outcome preview: `X deliver`, `Y stay onboard / drop open`
  - Full Loadsheet + NOTOC table + `Copy Payload for SimBrief` (with real clipboard error handling & proper singular/plural)
  - Crew panel (`LIVE` split-leg co-pilot input; hide Depart button from co-pilot)
  - Actions: `Edit Deck` and `Confirm Dispatch & Depart`
- **When `IN_FLIGHT` / `AWAITING_PIREP`:**
  - Live status banner (DB status + separate OryxGate live badge)
  - Complete Leg / Unload card (`arrival_icao`, `landing_fpm`, PIREP ID, carry-over checkboxes)
- **When `COMPLETED`:** Read-only post-flight summary with per-pallet landing checks.
- **Brand & Theme:** Al-Annabi CSS tokens only (zero hardcoded hex), zero Unicode emojis (`@remixicon/react` only).

## Dependencies
- `TASK-C5.1`, `TASK-C5.2`

## Files Affected
- `frontend/src/pages/cargo/CargoFlightCenter.tsx`
- `frontend/src/pages/cargo/__tests__/CargoFlightCenter.test.tsx`
- `frontend/src/pages/cargo/CargoDispatch.tsx` (`Proceed to Dispatch` button)
- `frontend/src/App.tsx` (1 route)

## Acceptance Criteria (AC)
- [ ] Route selector prevents choosing `origin_icao` or out-of-range airports.
- [ ] Full lifecycle works on `/cargo/flights/:manifestId`: `LOADING -> IN_FLIGHT -> COMPLETED`.
- [ ] `npm test` and `npx tsc --noEmit` pass with zero errors.
```

### `TASK-C5.4`: My Active Cargo Flights & Admin Manifest Links
```markdown
TASK-C5.4: My Active Cargo Flights & Admin Manifest Links

## Overview & Operational Context
Give pilots an instant shortcut back to active `LOADING` / `IN_FLIGHT` manifests and link Admin → Manifests rows directly to `/cargo/flights/:manifestId`.

## Specifications & Requirements
- Show a `My Active Cargo Flights` strip on `/cargo` (`CargoFleet.tsx`) with direct links to `/cargo/flights/:manifestId`.
- Add `Open Dispatch Center` link inside `AdminManifestsTab.tsx` row detail sheet.
- Update `LOADING` manifest route display to show `OTHH -> TBD` instead of `OTHH -> OTHH`.

## Dependencies
- `TASK-C5.3`

## Files Affected
- `frontend/src/pages/cargo/CargoFleet.tsx`
- `frontend/src/components/cargo/admin/AdminManifestsTab.tsx`
- `frontend/src/components/cargo/__tests__/AdminManifestsTab.test.tsx`

## Acceptance Criteria (AC)
- [ ] Pilots see and can reopen active cargo flights directly from `/cargo`.
- [ ] `LOADING` manifests show `TBD` destination until dispatched.
```

---

## Part D — Oversized Even-Slot Rule & Design Tokens (`C6.1–C6.2`)

### `TASK-C6.1`: Oversized Pallet Even-Slot Rule & Merged Deck UI (Audit #5)
```markdown
TASK-C6.1: Oversized Pallet Even-Slot Rule & Merged Deck UI

## Overview & Operational Context
Enforce that `slots_required` must be `1` (standard pallet) OR a positive even integer (`2, 4, 6, 8, 10`) so oversized cargo forms clean paired rectangles on the B77F grid. Fix incomplete collision checks and render multi-slot pallets as a single merged visual block.

## Specifications & Requirements
- **DB constraint (`backend/migrations/005_cargo_v2_even_slots_check.sql`):** `CHECK (slots_required = 1 OR (slots_required >= 2 AND slots_required % 2 = 0))` on `cargo_v2_product_tiers`, `cargo_v2_pallet_templates`, and `cargo_v2_pallets`.
- **Backend validation:** Reject odd `slots_required > 1` in Pydantic schemas & `cargo_packing.py` (`validate_slots_required`).
- **Collision fix:** Expand every onboard pallet's full `slots_required` footprint via `build_occupied_slots()` in `load_pallets` and `move_pallet_slot`.
- **Admin UI:** Validate & explain `1 or even (2, 4, 6, 8, 10)` in `AdminTiersAndTemplatesTab.tsx`.
- **Deck UI (`B77FDeckMap.tsx`):** Render oversized pallets as a single merged spanning block across their paired slots and check full footprint collision + bounds in `getBlockedReason`.

## Acceptance Criteria (AC)
- [ ] Odd `slots_required` > 1 (e.g., `3, 5, 7`) is rejected by Admin UI, API, packing validator, and SQL CHECK constraint.
- [ ] Backend blocks placing a pallet onto any occupied secondary slot of an oversized pallet.
- [ ] `B77FDeckMap` renders `slots_required = 2, 4, 6...` as one merged card spanning all its slots.
```

### `TASK-C6.2`: Replace Hardcoded Hex Colors with CSS Tokens (Audit #17)
```markdown
TASK-C6.2: Replace Hardcoded Hex Colors with CSS Tokens

## Overview & Operational Context
Remove direct hex color classes (`#6A0C2C`, `#7A133C`, `#520822`, tier colors) from `B77FDeckMap.tsx`, `CargoDispatch.tsx`, and `WarehouseBayGrid.tsx` and route them through semantic CSS custom properties in `frontend/src/style.css` (`AGENTS.md` §4C).

## Acceptance Criteria (AC)
- [ ] Zero `#...` hex literals remain in `B77FDeckMap.tsx`, `CargoDispatch.tsx`, and `WarehouseBayGrid.tsx`.
- [ ] Light and dark themes render cleanly with Qatar Al-Annabi tokens.
```

---

## Part E — Dispatch Re-Layout, Flipped `LOAD | UNLOAD` & Pilot Ribbons (`C4.9–C4.10`, `C5.5`)

### `TASK-C4.9`: Dispatch Bar Re-Layout, `[flag] City · ICAO` Badge & Flipped `LOAD | UNLOAD` View
```markdown
TASK-C4.9: Dispatch Bar Re-Layout, [flag] City · ICAO Badge & Flipped LOAD | UNLOAD View

## Overview & Operational Context
Free the global top header for a primary `LOAD | UNLOAD` toggle, relocate aircraft identity and payload telemetry cleanly onto the deck bar, highlight the current airport inside the cargo toolbar, and provide a physically intuitive vertically flipped `UNLOAD` view (delivery/drop area top, toolbar middle, plane bottom).

## Specifications & Requirements
- **Top Header (`CargoDispatch.tsx`):** Replace `A7-BFB B77F VIRTUAL CLAIMED OTHH` in `#layout-header-slot` with a `LOAD | UNLOAD` segmented toggle beside `← Fleet` (keeping `Release`, refresh, `Loadsheet`, and `Dispatch (N)` on the right).
- **Deck Telemetry Bar (`B77FDeckMap.tsx`):** Remove the small plane icon; left = `A7-BFB · B77F · VIRTUAL · CLAIMED`, center = `kg` + progress bar + `%`, right = `33/37` + `Split | Zoom | Preview · Clear`.
- **Middle Toolbar (`WarehouseBayGrid.tsx`):** Add a prominent highlighted `[flag] City · ICAO` badge (using `getCargoFlagUrl` + `getCargoAirportMeta(icao).city`) beside `Reserved` / `Available` and `Auto-Pack`.
- **Flipped `UNLOAD` Layout:** Place the airport unloading/delivery area at the top (empty/partial drop slots + delivered pallets), toolbar in the middle (`[flag] City · ICAO`, `Deliver (N)` / `Return (N)`, `Auto-Unload`), and the B77F deck at the bottom so pilots drag cargo upward off the plane.
- **Brand & Theme:** Pure OryxOps obsidian/light tokens (`--background`, `--card`, `--muted`, `--border`, `--primary`). Zero Unicode emojis; `@remixicon/react` only.

## Dependencies
- `TASK-C4.8` (complete, commit `6bccb14`)

## Files Affected
- `frontend/src/pages/cargo/CargoDispatch.tsx`
- `frontend/src/components/cargo/B77FDeckMap.tsx`
- `frontend/src/components/cargo/WarehouseBayGrid.tsx`
- Associated Vitest suites

## Acceptance Criteria (AC)
- [ ] `LOAD | UNLOAD` sits cleanly in the global header without wrapping or overlapping on `1280px+`.
- [ ] `UNLOAD` flips the vertical stack so the plane renders at the bottom and drop area renders at the top.
- [ ] `[flag] City · ICAO` renders cleanly in the middle toolbar with graceful fallback when flag image fails.
- [ ] `npm test` and `npx tsc --noEmit` pass with zero errors.
```

### `TASK-C4.10`: Pilot Callsign & Avatar Enrichment for `HELD` / `DELIVERED` Ribbons
```markdown
TASK-C4.10: Pilot Callsign & Avatar Enrichment for HELD / DELIVERED Ribbons

## Overview & Operational Context
Currently `CargoPalletOut` only returns `reserved_by_pilot_id: int | None` (no callsign, avatar URL, or delivered-by pilot fields). Add a batched lookup so pallet cards can display a compact `HELD` or `DELIVERED` ribbon showing the pilot's avatar (with initials/icon fallback).

## Specifications & Requirements
- **Backend (`schemas/cargo.py`, `cargo_service.py`):** Add optional fields on `CargoPalletOut`:
  - `reserved_by_callsign: str | None = None`
  - `reserved_by_avatar_url: str | None = None`
  - `delivered_by_pilot_id: int | None = None`
  - `delivered_by_callsign: str | None = None`
  - `delivered_by_avatar_url: str | None = None`
- Batch-resolve pilot records in a single query per response (no N+1). Source `delivered_by_pilot_id` from the latest `DELIVERED` event in `cargo_v2_pallet_events`.
- **Frontend (`types/cargo.ts`, `WarehouseBayGrid.tsx`):** Render a subtle compact ribbon/strip on `HELD` and `DELIVERED` cards showing the 20px circular pilot avatar (initials/icon fallback if missing) + callsign without obscuring the crate artwork.
- **Brand & Theme:** Zero Unicode emojis; `@remixicon/react` only.

## Dependencies
- `TASK-C4.8`

## Files Affected
- `backend/app/schemas/cargo.py`
- `backend/app/services/cargo_service.py`
- `frontend/src/types/cargo.ts`
- `frontend/src/components/cargo/WarehouseBayGrid.tsx`

## Acceptance Criteria (AC)
- [ ] Responses include callsign/avatar fields with zero N+1 queries.
- [ ] Cards degrade gracefully to initials/icon when a pilot has no avatar URL.
- [ ] `pytest` + `npm test` + `npx tsc --noEmit` pass with zero errors.
```

### `TASK-C5.5`: Arrival `UNLOAD` Staging & Delivery Confirmation Flow
```markdown
TASK-C5.5: Arrival UNLOAD Staging & Delivery Confirmation Flow

## Overview & Operational Context
In the backend, unloading before takeoff (`POST /fleet/{id}/unload-to-warehouse`) simply returns cargo to the origin warehouse, whereas real delivery (`DELIVERED` / `DROPPED_OPEN` / `CARRIED_OVER` + `landing_fpm` check) happens in `POST /manifests/{id}/complete`. Separate both states clearly in the flipped `UNLOAD` view so pilots can drag cargo off safely and confirm delivery intentionally.

## Specifications & Requirements
- **While `CLAIMED` / `LOADING` (at origin):** `UNLOAD` shows `Return (N)` / `Unload All` calling `unload-to-warehouse` (never labeled `Deliver`).
- **While `IN_FLIGHT` / `AWAITING_PIREP` (on arrival):** Auto-default the header toggle to `UNLOAD`, stage unloaded/dropped pallets and `carry_over_pallet_ids` locally, provide `Auto-Unload` for matching-destination cargo, and commit via a single `Confirm Delivery (N)` action calling `POST /manifests/{id}/complete`.
- **Safety:** Dragging a pallet off before clicking `Confirm Delivery` is reversible and does not trigger premature `DELIVERED` transitions or clear the fleet claim.
- **Brand & Theme:** Pure OryxOps tokens, zero Unicode emojis, `@remixicon/react` only.

## Dependencies
- `TASK-C4.9`, `TASK-C5.2`

## Files Affected
- `frontend/src/pages/cargo/CargoDispatch.tsx`
- `frontend/src/pages/cargo/CargoFlightCenter.tsx`
- `backend/app/services/cargo_service.py` (if exposing staged arrival summary / delivered-by feed)

## Acceptance Criteria (AC)
- [ ] Pre-takeoff `UNLOAD` returns cargo to origin warehouse without marking pallets `DELIVERED`.
- [ ] Arrival `UNLOAD` stages deliveries, short drops, and carry-overs before calling `complete_manifest`.
- [ ] `pytest` + `npm test` + `npx tsc --noEmit` pass with zero errors.
```

### `TASK-C5.6`: Unified `LIVE` + `VIRTUAL` Dispatch (Decoupled Claim, Auto IF v3 Cargo Schedule & SimBrief Links)
```markdown
TASK-C5.6: Unified LIVE + VIRTUAL Dispatch (Temporary Option B -> OryxGate#102)

## Overview & Operational Context
Decouple aircraft claiming (DB lock only, zero IF schedule) from depart-time schedule finalization. At Confirm Dispatch & Depart, LIVE flights automatically create a timeless IF v3 Cargo schedule (flightType=3, briefing, queue reorder directly below assigned block, Captain/FO roles, delete_schedule rollback), while VIRTUAL flights use a local v-sch-* ID. Both modes return unified SimBrief, FlightAware, and Copy Briefing output.

Temporary adapter uses `backend/app/services/if_live_client.py` directly until Qatari-Virtual/OryxGate#102 is merged and deployed; swap strictly inside the dispatch adapter afterward.

## Specifications & Requirements
- **IF v3 client (`if_live_client.py`):** add `is_timeless: bool = False`, `assign_crew(schedule_id, user_id, role=0)`, `remove_crew(schedule_id, user_id)`, and `get_admin_client()` helper selecting a valid `live_if_oauth_tokens` token.
- **Dispatch links & briefing (`cargo_dispatch_links.py`):** `build_cargo_briefing()`, `build_simbrief_url()`, `build_flightaware_url()`, `default_cargo_callsign(manifest_id)`.
- **`depart_manifest()` (`cargo_service.py`):** accept optional `callsign`; auto-create/reorder/assign IF v3 Cargo schedule on `LIVE` (with `delete_schedule` rollback on DB failure); keep `v-sch-*` + single-pilot enforcement on `VIRTUAL`; return `briefing`, `simbrief_url`, `flightaware_url`.
- **`release_fleet()` (`cargo_service.py`):** best-effort `delete_schedule` cleanup if a real IF schedule is aborted pre-takeoff.
- **UI (`CargoFlightCenter.tsx`):** remove manual UUID paste input on `LIVE`, add optional Callsign + co-pilot inputs, render post-depart SimBrief / FlightAware / Copy Briefing card identically for both modes.
- **Brand & Theme:** pure OryxOps tokens, zero Unicode emojis, `@remixicon/react` only.

## Dependencies
- `docs/cargo-route-dispatch-spec.md`
- Upstream migration tracker: `Qatari-Virtual/OryxGate#102`

## Files Affected
- `backend/app/services/if_live_client.py`
- `backend/app/services/cargo_dispatch_links.py`
- `backend/app/schemas/cargo.py`
- `backend/app/services/cargo_service.py`
- `backend/app/api/endpoints/cargo.py`
- `frontend/src/types/cargo.ts`
- `frontend/src/pages/cargo/CargoFlightCenter.tsx`
- `backend/tests/test_cargo.py`
- `frontend/src/pages/cargo/__tests__/CargoFlightCenter.test.tsx`

## Acceptance Criteria (AC)
- [ ] `LIVE` depart creates timeless IF v3 Cargo schedule (`flightType=3`, briefing, reordered below assigned block, Captain/FO roles) and stores returned UUID.
- [ ] Failed DB commit on `LIVE` depart calls `delete_schedule` rollback cleanly.
- [ ] `VIRTUAL` depart skips IF calls, enforces single pilot, and returns identical SimBrief/FlightAware/briefing payload.
- [ ] Manual IF v3 UUID paste input removed on `LIVE` dispatch; post-depart card displays SimBrief, FlightAware, and Copy Briefing for both modes.
- [ ] Backend + frontend tests and `tsc --noEmit` pass cleanly (excluding pre-existing upstream `maplibre-gl` error).
```

### `TASK-C5.7` / `TASK-C5.8`: Web PIREP System & Global Roaming 3-Leg Route Chains
```markdown
TASK-C5.7 / C5.8: Web PIREP System & 3-Leg Route Chains

## Overview & Operational Context
Bring Oryxie's CrewCenter PIREP submission/approval workflow into OryxOps Web (reusing `OryxGate.submit_pirep()`) and support planning up to 3 consecutive roaming legs ahead (no OTHH return requirement), with eager IF v3 Cargo schedules on LIVE and cross-leg crew handoffs on both LIVE and VIRTUAL.

## Reference Spec
- `docs/cargo-pirep-and-multileg-spec.md`
- Migration: `backend/migrations/006_cargo_v2_multileg_chains.sql`

## Acceptance Criteria (AC)
- [ ] `POST /api/cargo/manifests/{id}/pirep` submits PIREP(s) via `OryxGate.submit_pirep()` with 50/50 split for dual-pilot `LIVE` legs, blocks duplicates, and clears rejected (`status=2`) links for re-filing.
- [ ] `POST /api/cargo/manifests/{id}/plan-legs` supports up to 3 legs total per chain (any active airports in range, no `OTHH` return required).
- [ ] On `LIVE`, `PLANNED` legs create IF v3 timeless Cargo schedules immediately, chained below the assigned block, and `depart_manifest()` updates the existing schedule briefing via `update_schedule()`.
- [ ] Completing Leg `N` promotes Leg `N+1` to `LOADING` (keeping claim if assigned, or `READY` if `open_for_handoff`).
- [ ] `/cargo` shows the **Open Legs** tab; `/cargo/flights/:manifestId` renders the **Leg Stepper**, **Plan Next Legs**, and **File PIREP** modal.
- [ ] Backend + frontend tests and `tsc --noEmit` pass cleanly.
```
