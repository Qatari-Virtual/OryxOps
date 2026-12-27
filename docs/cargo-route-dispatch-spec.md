# Cargo Route Generation & Unified Dispatch Specification (`LIVE` & `VIRTUAL`)

> **Status:** Active Implementation (SDD Phase 1 -> 2 -> 3) — **Temporary Option B** using `if_live_client.py` inside `OryxOps` until CEO completes **`Qatari-Virtual/OryxGate#102`**.  
> **Tracking Issue (OryxGate):** [Qatari-Virtual/OryxGate#102](https://github.com/Qatari-Virtual/OryxGate/issues/102)  
> **Repos Analyzed:**
> - `OryxOps` (branch `dev`, commit `aa38045`)
> - `OryxGate` (branch `main`, pulled to `1d3ed87`, PR `#101`)
> - `Oryxie` (`cogs/christmas_operations.py` + `services/christmas_service.py`)

> [!WARNING]
> **Temporary Migration Note (Option B):** Per user direction, `OryxOps` Cargo `LIVE` dispatch temporarily calls the existing `backend/app/services/if_live_client.py` directly (adding `is_timeless`, `assign_crew`, `remove_crew`) so pilots get full automatic IF v3 Cargo schedule creation immediately. Once [Qatari-Virtual/OryxGate#102](https://github.com/Qatari-Virtual/OryxGate/issues/102) is merged and deployed, swap the `_live_if_dispatch_*` adapter inside `cargo_service.py` to call `OryxGate` (`POST /api/v1/fleet/aircraft/{id}/schedules` & `DELETE /api/v1/fleet/schedules/{schedule_id}`) — **zero changes** needed to the Cargo API contract or frontend UI.

---

## 1. Executive Summary

Today, **OryxOps Cargo** has a complete deck-loading workflow (`/cargo/dispatch/:fleetId`) and smart destination recommendations (`/cargo/flights/:manifestId`), **but `LIVE` and `VIRTUAL` route creation are inconsistent and incomplete**:

- **`VIRTUAL` mode** generates a local `v-sch-<12 hex>` ID automatically.
- **`LIVE` mode** hides the `v-sch-*` placeholder in the UI and forces the pilot to **manually paste** an Infinite Flight v3 schedule UUID.
- **`OryxGate`** (even after pulling the latest 19 commits to `1d3ed87`) **already contains** ad-hoc schedule creation inside `POST /api/v1/fleet/aircraft/{id}/claim`, **but** it lacks the parameters required for proper Cargo dispatch (`flight_type=3`, `briefing`, Captain/First Officer crew roles, and `delete_schedule` rollback).
- **`Oryxie`**'s `christmas_service.py` already implements a battle-tested, transactional dispatch pattern (create schedule with briefing + flight type -> reorder to top -> assign Captain/FO -> commit DB or rollback via `delete_schedule` -> return SimBrief & FlightAware links).

This document defines the exact **target architecture** that brings `OryxOps` Cargo `LIVE` and `VIRTUAL` modes onto **one clean, transactional dispatch pipeline** modeled directly on `christmas_operations` — while respecting the OryxOps rule that **all Infinite Flight API calls go strictly through `OryxGate`**.

---

## 2. Current State Audit (Ground Truth)

### 2.1 `OryxOps` Cargo (Current Behavior)

| Stage | Current Code | Behavior |
| :--- | :--- | :--- |
| **Manifest creation (`LOADING`)** | `backend/app/services/cargo_service.py` (`_get_or_create_loading_manifest`, lines 253–280) | Sets `origin_icao = fleet.current_icao`, `destination_icao = fleet.current_icao` (placeholder), and `schedule_id = f"v-sch-{uuid.uuid4().hex[:12]}"` for **both** `LIVE` and `VIRTUAL`. |
| **Smart route options** | `backend/app/services/cargo_service.py` (`get_manifest_route_options`, lines 1055–1165) | Aggregates onboard `IN_PLANE` pallets by `destination_icao`, skips `origin_icao`, computes `haversine_nm`, flags inactive airports or routes `> max_range_nm` (`4,970 nm` for B77F), sorts by `Q-Prime` -> count -> weight -> distance, and suggests hub stopovers. |
| **Confirm Dispatch & Depart** | `backend/app/services/cargo_service.py` (`depart_manifest`, lines 919–1050) | Runs `_validate_route_selection()` (blocks `origin == destination`, inactive airports, out-of-range routes), updates `destination_icao`, freezes `total_pallets` / `total_weight_kg` / `has_notoc`, sets `status = 'IN_FLIGHT'`. **Does not call `OryxGate`.** |
| **Frontend `schedule_id` handling** | `frontend/src/pages/cargo/CargoFlightCenter.tsx` (lines 607–609) | For `LIVE` flights, hides any `v-sch-*` value so the pilot can manually paste a real IF v3 UUID before clicking **Confirm Dispatch & Depart**. |
| **Crew rules** | `depart_manifest` (lines 946–950, 1009–1014) | `VIRTUAL` enforces 1 pilot (`arrival_pilot_id = departure_pilot_id`, `400` otherwise). `LIVE` permits an optional second `arrival_pilot_id`. |
| **OryxOps `OryxGateClient`** | `backend/app/services/oryxgate.py` (`claim_aircraft`, lines 455–481; `reorder_aircraft_schedules`, lines 483–494) | Already sends `callsign`, `origin_icao`, `destination_icao` to `/claim` and already exposes `/schedules/reorder`. |

### 2.2 `OryxGate` (After Pulling `568644f` -> `1d3ed87`)

19 commits were pulled onto local `main` (fast-forward to PR `#101`). Notable new capabilities now available in `OryxGate`:

- `POST /api/v1/fleet/aircraft/{registration_or_id}/schedules/reorder` (GATE-8, PR `#99`)
- `POST /api/v1/fleet/refresh` (PR `#95`)
- `POST /api/v1/fleet/aircraft/{registration_or_id}/takeover` (PR `#92`)
- Ground-time & track-based stopped-time fixes (PRs `#93`, `#94`, `#101`)
- Weekly livery sync (GATE-7, PR `#97`) & public announcements (PR `#81`)

#### What `OryxGate` Already Has for Schedule Creation
- `app/upstream/if_v3_client.py` (lines 496–520): `IFLiveClient.create_aircraft_schedule()` calls `POST /live/aircraft/{aircraft_id}/schedules` with `callsign`, `flightType`, `originIcao`, `destinationIcao`, and `isTimeless`.
- `app/upstream/if_v3_client.py` (lines 521–560): Already has `reorder_aircraft_schedule()`, `assign_schedule_crew(role=0)`, and `remove_schedule_crew()`.
- `app/api/v1/fleet.py` (lines 1069–1142): `POST /api/v1/fleet/aircraft/{registration_or_id}/claim` **already creates an ad-hoc schedule** when `schedule_id` is omitted and `callsign`, `origin_icao`, `destination_icao` are provided.

#### Gaps in `OryxGate` Blocking Full Cargo Dispatch

| Gap | Location in `OryxGate` | Impact on Cargo `LIVE` Mode |
| :--- | :--- | :--- |
| **No `flight_type` on API** | `ClaimAircraftRequest` (`fleet.py:699-709`), `create_schedule` (`fleet.py:919-931`) | `create_aircraft_schedule()` always defaults to `flight_type = 1` (Commercial) instead of **`3` (Cargo)**. |
| **No `briefing` field** | `if_v3_client.py:496-519`, `fleet.py:699-709` | Cannot attach Manifest `#`, pallet count, payload kg, NOTOC alert, or pilot/co-pilot names into the IF schedule briefing. |
| **No crew `role` or second pilot** | `fleet.py:934-937`, `fleet.py:1126` | Cannot assign Captain (`role=0`) + First Officer (`role=1`) on the same Cargo leg. |
| **No `delete_schedule` endpoint / client method** | Missing in `if_v3_client.py` and `fleet.py` | If `OryxOps` fails to commit the DB transaction after creating an IF schedule, there is no rollback call — leaving orphan schedules on the live aircraft. |
| **Schedule creation coupled to `/claim`** | `fleet.py:1069-1142` | `OryxOps` claims the aircraft at deck-load time (before the destination is chosen), so creating the schedule inside `/claim` happens too early for Cargo. Cargo needs to create the schedule **at depart time** (or via a dedicated schedule endpoint). |

### 2.3 `Oryxie` Reference Pattern (`christmas_operations`)

In `C:\Users\anand\Qatari-Virtual\Oryxie\services\christmas_service.py` (lines 1510–1640), `create_dispatch` executes the following sequence (note: it currently calls the IF v3 client directly rather than `OryxGate` so it can access `briefing`, `flight_type`, roles, and `delete_schedule`):

1. **Build formatted briefing text** (dispatch code, leg label, pilot display name, optional co-pilot display name, PAX/payload summary).
2. **Create timeless IF v3 schedule(s)** with `callsign`, `flight_type`, `origin_icao`, `destination_icao`, `is_timeless=True`, and `briefing`.
3. **Track `created_ids`** for rollback safety.
4. **Reorder newly created schedule(s) to the top** of the aircraft's queue (`after_id=None`, chaining `after_id=leg1.id` for multi-leg pairs).
5. **Assign crew with explicit roles:** Captain (`role=0`) and optional First Officer (`role=1`).
6. **Persist to DB** with the real IF `schedule_id`.
7. **Rollback on any exception:** iterate `reversed(created_ids)` and call `delete_schedule(sched_id)` so no orphan schedules remain.
8. **Return dispatch links:** SimBrief (`_build_simbrief_link`, lines 1813–1831) and FlightAware (`_build_flightaware_link`, lines 1833–1837).

---

## 3. Target Architecture: Unified Cargo Dispatch (`LIVE` & `VIRTUAL`)

```mermaid
sequenceDiagram
    participant Pilot as Pilot (Web UI)
    participant API as OryxOps Backend
    participant Gate as OryxGate API
    participant IF as Infinite Flight v3
    participant DB as Cargo DB

    Pilot->>API: POST /api/cargo/manifests/{id}/depart (dest, callsign, optional copilot)
    API->>DB: Lock manifest & fleet, verify LOADING + IN_PLANE pallets > 0
    API->>API: Validate route (origin != dest, active airport, <= max_range_nm)
    API->>API: Build Cargo briefing + callsign + SimBrief & FlightAware URLs

    alt mode == LIVE
        API->>Gate: POST /api/v1/fleet/aircraft/{reg}/schedules (flight_type=3, is_timeless=true, briefing)
        Gate->>IF: POST /live/aircraft/{id}/schedules
        IF-->>Gate: { id: "<if-uuid>" }
        Gate-->>API: schedule_id = "<if-uuid>"

        API->>Gate: POST /api/v1/fleet/aircraft/{reg}/schedules/reorder ([schedule_id])
        Gate->>IF: PUT /live/aircraft/{id}/schedules/reorder (afterId=null)

        API->>Gate: PUT /api/v1/fleet/schedules/{schedule_id}/crew (Captain role=0, optional FO role=1)
        Gate->>IF: PUT /live/schedules/{schedule_id}/crew/{userId}

        API->>DB: Save real schedule_id, freeze totals, status=IN_FLIGHT
        opt DB commit fails
            API->>Gate: DELETE /api/v1/fleet/schedules/{schedule_id}
            Gate->>IF: DELETE /live/schedules/{schedule_id}
        end
    else mode == VIRTUAL
        API->>API: Keep local schedule_id (v-sch-<hex>), enforce 1 pilot only
        API->>DB: Save briefing, freeze totals, status=IN_FLIGHT
    end

    API-->>Pilot: Manifest + briefing + simbrief_url + flightaware_url
```

### Key Design Decisions

1. **Decouple aircraft claiming from schedule creation.**
   - **Claim time** (`/cargo/dispatch/:fleetId`): reserves the airframe locally (`CLAIMED`) and opens a `LOADING` manifest. **No IF schedule is created yet** because the pilot has not loaded cargo or picked a destination.
   - **Depart time** (`/cargo/flights/:manifestId` -> **Confirm Dispatch & Depart**): now both the destination, loaded pallets, NOTOC flag, weight, and crew are known — **this** is when the IF v3 schedule (for `LIVE`) or local manifest dispatch record (for `VIRTUAL`) is finalized.
2. **One dispatch contract for both modes.**
   - Both `LIVE` and `VIRTUAL` generate:
     - Standardized Cargo callsign (e.g., `QTR8xxx` or pilot-supplied valid callsign).
     - Structured plain-text briefing (Manifest `#`, leg `ORIGIN -> DEST`, pilot/co-pilot names, pallet count, total weight kg/lbs, `NOTOC` alert if applicable, delivery vs through-cargo counts).
     - **SimBrief dispatch URL** (pre-filled origin, destination, aircraft `B77L`/`B77F` mapping, callsign, cargo payload).
     - **FlightAware link** (`origin -> destination`).
3. **Never bypass `OryxGate`.**
   - `OryxOps` must never call Infinite Flight v3 APIs directly. All schedule creation, reordering, crew assignment, and rollback deletion go strictly through `OryxGate`.
4. **Atomic rollback guarantee (from `christmas_service.py`).**
   - If crew assignment, reordering, or the `OryxOps` DB commit fails after `OryxGate` created an IF schedule, `OryxOps` immediately calls `DELETE` on that schedule via `OryxGate` and logs any cleanup failure cleanly.
5. **Preserve strict crew separation.**
   - `LIVE`: Captain (`role=0`, `departure_pilot_id`) + optional First Officer (`role=1`, `arrival_pilot_id`).
   - `VIRTUAL`: Single pilot only (`arrival_pilot_id = departure_pilot_id`; rejects any distinct co-pilot with `400`).

---

## 4. Exact Changes Required (By Repository)

### 4.1 `OryxGate` (New & Extended Endpoints)

1. **`app/upstream/if_v3_client.py`**
   - Add optional `briefing: str | None = None` to `create_aircraft_schedule()` (include `"briefing": briefing` in `json_body` when provided).
   - Add `delete_aircraft_schedule(schedule_id: str) -> bool` calling `DELETE /live/schedules/{schedule_id}`.
2. **`app/api/v1/fleet.py`**
   - **Add dedicated `POST /api/v1/fleet/aircraft/{registration_or_id}/schedules`** (write scope):
     - Request body:
       ```json
       {
         "callsign": "QTR8102",
         "origin_icao": "OTHH",
         "destination_icao": "EBLG",
         "flight_type": 3,
         "is_timeless": true,
         "briefing": "QRV CARGO DISPATCH\nMANIFEST #12...",
         "crew": [
           { "pilot_if_user_id": "<captain-uuid>", "role": 0 },
           { "pilot_if_user_id": "<fo-uuid>", "role": 1 }
         ],
         "move_to_top": true
       }
       ```
     - Behavior: creates schedule -> optionally reorders to top (`after_id=None`) -> assigns each crew member with explicit `role` -> invalidates `upstream:v3:schedules` and `LIVE_SNAPSHOT_CACHE_KEY`.
     - If reordering or crew assignment fails after creation, deletes the newly created schedule before raising the HTTP error.
   - **Add `DELETE /api/v1/fleet/schedules/{schedule_id}`** (write scope) so callers (`OryxOps`) can roll back on local DB failure or cancel a pre-takeoff `LOADING`/`DISPATCHED` schedule cleanly.
   - **Optional backward-compatible update on `POST /aircraft/{id}/claim`:** add optional `flight_type: int = 1` and `briefing: str | None = None` so existing callers keep working unchanged.

> [!NOTE]
> Verify Infinite Flight v3's exact enum integer for Cargo (`flightType: 3`) and exact `briefing` field length limit against upstream IF v3 API docs/sandbox before merging `OryxGate`.

### 4.2 `OryxOps` Backend

1. **`backend/app/services/oryxgate.py`**
   - Add client methods:
     - `create_aircraft_schedule(registration_or_id, *, callsign, origin_icao, destination_icao, flight_type=3, is_timeless=True, briefing=None, crew=None, move_to_top=True)`
     - `delete_schedule(schedule_id)`
   - Update `docs/oryxgate-api-contract.md` with the new endpoints and request/response schemas.
2. **Briefing & Link Helper (`backend/app/services/cargo_dispatch_links.py` or inside `cargo_service.py`)**
   - `build_cargo_briefing(manifest, fleet, pallets, pilot_name, copilot_name=None, destination_icao=...) -> str`
   - `build_simbrief_url(origin, destination, aircraft_icao, callsign, total_weight_kg) -> str`
   - `build_flightaware_url(origin, destination) -> str`
3. **`backend/app/services/cargo_service.py` (`depart_manifest`)**
   - Require `destination_icao != origin_icao`, active airport, and `<= max_range_nm`.
   - Accept optional `callsign` (auto-generate `QTR8{manifest.id:03d}` if omitted).
   - For **`LIVE`**:
     - Resolve pilot's (and optional co-pilot's) Infinite Flight user UUID from the `pilots` table (return `400` if missing).
     - Call `oryxgate.create_aircraft_schedule(..., flight_type=3, is_timeless=True, briefing=..., crew=..., move_to_top=True)`.
     - Store the returned IF UUID in `manifest.schedule_id`.
     - Wrap DB commit in `try/except`: on any failure after schedule creation, call `await oryxgate.delete_schedule(created_schedule_id)` before re-raising.
   - For **`VIRTUAL`**:
     - Keep generated `v-sch-<hex>` ID.
     - Enforce single pilot (`arrival_pilot_id = departure_pilot_id`).
     - Store the same briefing snapshot (optional `briefing` column on `cargo_v2_manifests` or return dynamically).
   - Return `CargoManifestOut` extended with `briefing`, `simbrief_url`, and `flightaware_url` (or in a `DepartManifestResponse`).
4. **Pre-Takeoff Cancel / Release (`release_fleet`)**
   - If a `LIVE` manifest has a real IF `schedule_id` (not `v-sch-*`) and is aborted before departure, call `oryxgate.delete_schedule(manifest.schedule_id)` (best-effort with warning log) so no stale schedule lingers on the live aircraft.

### 4.3 `OryxOps` Frontend (`CargoFlightCenter.tsx`)

- **Remove the manual IF v3 `schedule_id` UUID paste box** on `LIVE` flights (replace with read-only display once dispatched, plus optional **Callsign** input pre-filled with `QTR8...`).
- **Keep crew selector** visible only in `LIVE` mode (optional First Officer / Landing Pilot picker).
- **Show unified Dispatch Card after depart** (identical for `LIVE` and `VIRTUAL`):
  - **Open in SimBrief** button
  - **View on FlightAware** button
  - **Copy Briefing** button (manifest summary, pallet count, weight, NOTOC status)
  - Schedule badge: real IF v3 UUID (`LIVE`) vs `VIRTUAL` local ref (`v-sch-...`).
- Use `@remixicon/react` icons exclusively (`RiExternalLinkLine`, `RiFileCopyLine`, `RiFlightTakeoffLine`, `RiShieldCheckLine`) — zero Unicode emojis.

---

## 5. Multi-Stop Chain Flights Compatibility

Both `LIVE` and `VIRTUAL` handle multi-stop chains identically:
- **Leg 1:** `OTHH -> EBLG` (Manifest `#1`, real IF schedule UUID in `LIVE` / `v-sch-1` in `VIRTUAL`).
- On landing at `EBLG`: pallets with `destination_icao == 'EBLG'` become `DELIVERED`; remaining pallets stay `IN_PLANE` (marked `CARRIED_OVER` in Manifest `#1`).
- **Leg 2:** Aircraft is now `READY` at `EBLG`. Claiming opens Manifest `#2` (`LOADING`), auto-attaching the `CARRIED_OVER` pallets. When departing `EBLG -> EGLL`, a **new** schedule is created for Leg 2 (`flight_type=3`, new briefing reflecting both carried-over + newly loaded pallets, reordered to top).

---

## 6. Verification Checklist (Before Merging Each Phase)

### `OryxGate`
- [ ] Unit tests for `create_aircraft_schedule(briefing=..., flight_type=3)` and `delete_aircraft_schedule()`.
- [ ] API tests for `POST /api/v1/fleet/aircraft/{id}/schedules` verifying:
  - `flight_type=3` forwarded to IF v3
  - `briefing` forwarded when non-empty
  - `move_to_top=True` calls reorder with `after_id=None`
  - Captain (`role=0`) and FO (`role=1`) assigned in order
  - Failed crew assignment triggers rollback `DELETE` of the newly created schedule
- [ ] API tests for `DELETE /api/v1/fleet/schedules/{schedule_id}` and cache invalidation.

### `OryxOps`
- [ ] Backend tests (`tests/test_cargo.py`) covering:
  - `LIVE` depart creates schedule via mocked `OryxGate` (`flight_type=3`, `move_to_top=True`), stores returned UUID, returns `simbrief_url` + `flightaware_url` + `briefing`.
  - `LIVE` depart rolls back via `oryxgate.delete_schedule()` if DB commit fails.
  - `LIVE` depart rejects pilot missing `if_user_id` with clear `400`.
  - `VIRTUAL` depart skips `OryxGate`, keeps `v-sch-*`, rejects second pilot with `400`, still returns `simbrief_url` + `flightaware_url` + `briefing`.
- [ ] Frontend tests (`CargoFlightCenter.test.tsx`):
  - Manual UUID input removed on `LIVE` dispatch; optional callsign + co-pilot shown.
  - Post-depart card displays SimBrief link, FlightAware link, and Copy Briefing button for both `LIVE` and `VIRTUAL`.
- [ ] `npm test` and `npx tsc --noEmit` pass with zero errors; zero raw Unicode emojis.

---

## 7. Reference Files

| Repo | File | Relevant Lines |
| :--- | :--- | :--- |
| `OryxOps` | [cargo_service.py](file:///c:/Users/anand/Qatari-Virtual/OryxOps/backend/app/services/cargo_service.py) | `253–315` (manifest creation), `919–1050` (depart), `1055–1165` (route options) |
| `OryxOps` | [oryxgate.py](file:///c:/Users/anand/Qatari-Virtual/OryxOps/backend/app/services/oryxgate.py) | `455–494` (`claim_aircraft`, `reorder_aircraft_schedules`) |
| `OryxOps` | [CargoFlightCenter.tsx](file:///c:/Users/anand/Qatari-Virtual/OryxOps/frontend/src/pages/cargo/CargoFlightCenter.tsx) | `607–609` (`v-sch-*` hiding), `780–810` (`handleConfirmDepart`) |
| `OryxGate` | [if_v3_client.py](file:///C:/Users/anand/Qatari-Virtual/OryxGate/app/upstream/if_v3_client.py) | `496–560` (`create_aircraft_schedule`, `reorder`, `assign/remove crew`) |
| `OryxGate` | [fleet.py](file:///C:/Users/anand/Qatari-Virtual/OryxGate/app/api/v1/fleet.py) | `698–770` (schemas), `919–940` (provider), `1069–1142` (`POST /claim`) |
| `Oryxie` | [christmas_service.py](file:///C:/Users/anand/Qatari-Virtual/Oryxie/services/christmas_service.py) | `1510–1640` (`create_dispatch` + rollback), `1813–1837` (SimBrief/FlightAware helpers) |
