# OryxOps Phase 2: Minimal Pilot Operations Portal (MVP)

> **Parallel Execution Plan for 5+ Developers**
> Following Sprint 4 (Aviation Domain Mock Widgets), Phase 2 skips Sprint 5 (Showcase Cutover) and drops legacy high-learning-curve modules (the 6-tab EFB, Shop, Calendar, Handbook, Transfers). Instead, Phase 2 delivers a **minimal, zero-learning-curve Pilot Operations Portal** focused strictly on what pilots use every flight.

---

## 1. Core MVP Scope & Operational Rules

1. **Available Aircraft (Unclaimed Next Routes):** Pilots see aircraft whose **next scheduled routes are not claimed by any other pilot**, and can book them immediately.
2. **AP+ / TOD Stopped-Flight Takeover (via OryxGate):** Pilots using Autopilot+ (AP+) who do not return by Top of Descent (TOD) are explicitly flagged as `stopped` by **OryxGate**. This triggers Discord alerts and allows the aircraft to be released/taken over by other pilots.
3. **2-Leg Booking Takeoff Enforcement (`X` Hours Rule):** If a pilot books **2 consecutive legs**, they must **take off in the aircraft within `X` hours** (configurable grace window). Failure to depart within `X` hours automatically releases the reservation back to the pool.
4. **Minimal 4-View Pilot Experience:**
   - **My Flight (`/`)**: Active 1-leg or 2-leg booking, takeoff deadline countdown, guard warning banner, and (when airborne) live Flight/TOD HUD + ACARS console.
   - **Available Fleet (`/fleet`, `/fleet/:id`)**: Categorized available aircraft (`Widebody`, `Narrowbody`, `Cargo`) where next routes are unclaimed, plus stopped/released aircraft ready for takeover.
   - **Routes & Book (`/bookings`)**: Route table to claim an available aircraft and book 1 or 2 legs, with clear takeoff-deadline display.
   - **Live Ops & Guards (`/operations`, `/admin/track`)**: Real-time OryxGate flight list highlighting `STOPPED AT TOD` aircraft, Discord reminder triggers, and force-release controls.

---

## 2. Standard GitHub Issue Format

All tasks in Phase 2 **must** be uploaded to GitHub Issues using the standard OryxOps issue template (also documented in [AGENTS.md](../AGENTS.md)):

```markdown
TASK-X.Y: <Concise Task Title>

## Overview & Operational Context
<Problem statement, IF Live / operational gap addressed, and high-level goal.>

## Specifications & Requirements
- **<Category / Feature Area>:**
  - <Concrete UI, API, or behavioral requirements, design tokens, and typography.>
- **Brand & Theme:**
  - <Al-Annabi burgundy tokens, light/dark surface compliance.>
  - <Zero Unicode emojis; list exact `@remixicon/react` icon names.>

## Dependencies
- <Prerequisite tasks, primitives, or API endpoints.>

## Files Affected
- `<path/to/implementation>`
- `<path/to/test>`

## Acceptance Criteria (AC)
- [ ] <Testable, measurable assertion 1>
- [ ] <Testable, measurable assertion 2>
- [ ] `npm test` and `npx tsc --noEmit` pass with zero errors.
```

---

## 3. Parallel Workstream Architecture (5 Concurrent Developers)

Every sprint in Phase 2 is partitioned into **5 independent vertical tracks** so 5+ developers can work concurrently without blocking each other:

```mermaid
flowchart TD
    subgraph S6 ["Sprint 6: Backend Contracts, OryxGate Bridge & Minimal Shell (5 Tracks)"]
        T6_A["Track A (Dev 1):<br/>6.1 OryxGate Live & Stopped Client<br/>6.2 Live Telemetry & ACARS API"]
        T6_B["Track B (Dev 2):<br/>6.3 Unclaimed Next-Route Availability API<br/>6.4 Atomic Claim & Release API"]
        T6_C["Track C (Dev 3):<br/>6.5 1-Leg & 2-Leg Booking API<br/>6.6 Route Search & Briefing API"]
        T6_D["Track D (Dev 4):<br/>6.7 2-Leg Takeoff (X Hours) & TOD Stopped Worker<br/>6.8 Guard Alerts & Discord Remind API"]
        T6_E["Track E (Dev 5):<br/>6.9 Minimal Nav Shell (Drop EFB/Bloat)<br/>6.10 Shared Ops Types & Mock Fixtures"]
    end

    subgraph S7 ["Sprint 7: Minimal Pilot Portal Pages (5 Tracks)"]
        T7_A["Track A (Dev 1):<br/>7.1 My Flight Dashboard (/)<br/>7.2 Takeoff Countdown & Hold-to-Release"]
        T7_B["Track B (Dev 2):<br/>7.3 In-Flight HUD & ACARS Panel (on /)<br/>7.4 TOD & Step-Climb Live Alerts"]
        T7_C["Track C (Dev 3):<br/>7.5 Available Fleet Roster (/fleet)<br/>7.6 Aircraft Detail & Next-Route View (/fleet/:id)"]
        T7_D["Track D (Dev 4):<br/>7.7 Route Table & 1/2-Leg Picker (/bookings)<br/>7.8 Dispatch Briefing Sheet"]
        T7_E["Track E (Dev 5):<br/>7.9 Live Ops & Stopped Flights (/operations)<br/>7.10 Staff Guard & Takeover Console (/admin/track)"]
    end

    subgraph S8 ["Sprint 8: Real-Time Sync, Hardening & Cutover (5 Tracks)"]
        T8_1["Dev 1: 8.1 Live OryxGate Polling & Optimistic State"]
        T8_2["Dev 2: 8.2 Oryxie Discord Bot Alert & Takeover Bridge"]
        T8_3["Dev 3: 8.3 RBAC, 2-Leg Rule & Concurrency Audit"]
        T8_4["Dev 4: 8.4 Responsive (375px-1920px) & Contrast Audit"]
        T8_5["Dev 5: 8.5 Legacy Route Pruning, E2E Suite & Docs Sync"]
    end

    T6_A & T6_E --> T7_B & T7_E
    T6_B & T6_E --> T7_A & T7_C
    T6_C & T6_E --> T7_A & T7_D
    T6_D & T6_E --> T7_A & T7_E

    T7_A --> T8_1 & T8_4
    T7_B --> T8_1 & T8_5
    T7_C --> T8_3 & T8_4
    T7_D --> T8_3 & T8_5
    T7_E --> T8_2 & T8_3
```

---

## 4. Sprint 6: Backend Contracts, OryxGate Bridge & Minimal Shell

**Goal:** Establish the unified OryxGate proxy client (per [oryxgate-api-contract.md](./oryxgate-api-contract.md)), unclaimed next-route availability queries, 1-leg/2-leg booking with takeoff-deadline enforcement, and the stripped-down Al-Annabi navigation shell.

> **Boundary Rule:** Always call **OryxGate** for all IF v2/v3, telemetry, `stopped` TOD flags, ACARS events, fleet claim/release, pilot lookup/flights, and Crew Center PIREPs. Call **DB directly** only for local OryxOps tables (schedules, bookings, `takeoff_deadline_at`, guard alerts, audit logs).

### Track A (Dev 1): OryxGate Unified Proxy Client & Telemetry

#### `TASK-6.1`: Unified OryxGate Proxy Client (`oryxgate.py`)
- **Overview & Operational Context:** Implement the single `httpx` proxy client (`backend/app/services/oryxgate.py`) consuming the frozen [OryxGate API Contract](./oryxgate-api-contract.md) (`GET /api/v1/fleet/live`, `GET /api/v1/fleet/stopped`, `GET /api/v1/fleet/events`, `POST /api/v1/fleet/aircraft/{id}/claim` & `/release`, `GET /api/v1/pilots/{id}`, `GET /api/v1/pilots/{if_user_id}/flights`, `POST /api/v1/pireps`). Replaces all direct IF v2/v3 client calls.
- **Files Affected:** `backend/app/services/oryxgate.py`, `backend/app/schemas/telemetry.py`, `backend/tests/test_oryxgate.py`
- **Acceptance Criteria (AC):**
  - [ ] Authenticates with `Authorization: Bearer <GATEWAY_API_TOKEN>` and parses the standard OryxGate `data` / `error` envelope.
  - [ ] Exposes typed methods for live/stopped fleet, fleet events, claim/release, pilot flights (`?since=`), and PIREP submission.
  - [ ] Calculates TOD distance/ETA and step-climb advisory; filters Null Island (`0.0, 0.0`); unit tests cover timeout fallback.

#### `TASK-6.2`: Live Telemetry & ACARS Event Stream Endpoints
- **Overview & Operational Context:** Proxy active flight telemetry (`GET /api/v1/fleet/live`) and state-transition ACARS events (`GET /api/v1/fleet/events`) from OryxGate to the frontend via RTK Query.
- **Files Affected:** `backend/app/api/telemetry.py`, `backend/tests/test_telemetry_api.py`, `frontend/src/store/api/telemetryApi.ts`
- **Acceptance Criteria (AC):**
  - [ ] `GET /api/v1/telemetry/live` and `GET /api/v1/telemetry/acars/{callsign}` source 100% of IF/ACARS data from OryxGate (zero direct IF API calls).
  - [ ] RTK Query endpoints (`useGetLiveTelemetryQuery`, `useGetAcarsLogsQuery`) with `Telemetry`/`ACARS` tags and unit tests pass.

---

### Track B (Dev 2): Unclaimed Next-Route Availability & Airframe Locking

#### `TASK-6.3`: Unclaimed Next-Route Availability Query API
- **Overview & Operational Context:** Combine OryxGate live/stopped fleet state (`GET /api/v1/fleet/live`, `GET /api/v1/fleet/stopped`) with local DB schedule claims so pilots see only aircraft whose **next scheduled routes are not claimed by any other pilot** (plus aircraft freed after a `stopped` TOD release).
- **Files Affected:** `backend/app/api/fleet_ops.py`, `backend/app/services/availability.py`, `backend/tests/test_availability.py`
- **Acceptance Criteria (AC):**
  - [ ] Reads live aircraft state from OryxGate and local claim records from DB directly.
  - [ ] `GET /api/v1/fleet/available` excludes aircraft with a claimed next route and supports `category` (`Widebody`, `Narrowbody`, `Cargo`) + search filters.
  - [ ] Marks recently released `stopped` aircraft so pilots know they are available for takeover.

#### `TASK-6.4`: Atomic Airframe Claim & Release Endpoints
- **Overview & Operational Context:** Prevent race conditions when two pilots try to claim the same available aircraft simultaneously, and synchronize the IF v3 crew assignment through OryxGate (`POST /api/v1/fleet/aircraft/{id}/claim` & `/release`).
- **Files Affected:** `backend/app/api/fleet_ops.py`, `backend/app/services/assignment.py`, `frontend/src/store/api/fleetApi.ts`
- **Acceptance Criteria (AC):**
  - [ ] `POST /api/v1/fleet/{id}/claim` acquires local DB lock (`409 Conflict` on race) and calls OryxGate `POST /api/v1/fleet/aircraft/{id}/claim` (rolling back local lock if OryxGate rejects).
  - [ ] `POST /api/v1/fleet/{id}/release` calls OryxGate `POST /api/v1/fleet/aircraft/{id}/release`, clears local lock, and logs audit entry.
  - [ ] RTK Query endpoints (`useGetAvailableFleetQuery`, `useClaimAirframeMutation`, `useReleaseAirframeMutation`) invalidate `AvailableFleet` and `ActiveBooking` tags.

---

### Track C (Dev 3): 1-Leg & 2-Leg Booking & Route Search API

#### `TASK-6.5`: Route Database Search & Next-Leg Pairing API
- **Overview & Operational Context:** Allow pilots to browse available routes and pair consecutive legs (Leg 1 + Leg 2) for a chosen aircraft.
- **Files Affected:** `backend/app/api/schedules.py`, `backend/tests/test_schedules_api.py`, `frontend/src/store/api/bookingsApi.ts`
- **Acceptance Criteria (AC):**
  - [ ] `GET /api/v1/schedules/routes` filters by `dep_icao`, `arr_icao`, `aircraft_type`, and `unclaimed_only`.
  - [ ] Returns valid consecutive leg pairings when booking 2 legs, exposed via RTK Query (`useGetRoutesQuery`, `useGetNextLegOptionsQuery`).

#### `TASK-6.6`: 1-Leg / 2-Leg Booking & Takeoff Deadline Creation API
- **Overview & Operational Context:** When a pilot books 1 or 2 legs, persist the booking and (for 2-leg bookings) compute `takeoff_deadline_at = booked_at + X hours` from backend configuration.
- **Files Affected:** `backend/app/api/bookings.py`, `backend/app/services/dispatch.py`, `frontend/src/store/api/bookingsApi.ts`
- **Acceptance Criteria (AC):**
  - [ ] `POST /api/v1/bookings` accepts 1 or 2 staff schedule IDs (`TASK-7.14`), rejects >2 legs or already-booked schedules.
  - [ ] 2-leg bookings store and return `takeoff_deadline_at` (`X` hours configurable via env/settings).
  - [ ] Returns concise dispatch briefing payload via `useCreateBookingMutation` (invalidating `ActiveBooking` and `AvailableFleet`).

---

### Track D (Dev 4): Automated Guards (AP+ Stopped & 2-Leg Takeoff Enforcer)

#### `TASK-6.7`: Stopped-at-TOD & 2-Leg Takeoff-Deadline Enforcement Worker
- **Overview & Operational Context:** Automate two critical operational guards using OryxGate as the sole source of IF flight state: (1) poll `GET /api/v1/fleet/stopped` to flag & escalate AP+ flights stopped at TOD and release via `POST /api/v1/fleet/aircraft/{id}/release`, and (2) check active 2-leg bookings against OryxGate `GET /api/v1/pilots/{if_user_id}/flights?since={booked_at}` (`has_taken_off`) and auto-release if no takeoff occurs within `X` hours.
- **Files Affected:** `backend/app/services/guards.py`, `backend/app/models/guard_alert.py`, `backend/tests/test_guards.py`
- **Acceptance Criteria (AC):**
  - [ ] Consumes OryxGate `GET /api/v1/fleet/stopped` (`stopped_at_tod`); transitions `TODHold -> StoppedAlert -> EscalatedUnassign` and calls OryxGate release endpoint.
  - [ ] Checks 2-leg bookings against `takeoff_deadline_at` using OryxGate `GET /api/v1/pilots/{if_user_id}/flights?since=...`; if `has_taken_off == false` past deadline, releases both legs in DB and calls OryxGate release.
  - [ ] Unit tests verify both state machines and grace windows.

#### `TASK-6.8`: Guard Alerts, Discord Reminder & Takeover API
- **Overview & Operational Context:** Surface active `stopped` and `takeoff_deadline` warnings to the frontend and trigger Discord notifications.
- **Files Affected:** `backend/app/api/guards.py`, `backend/tests/test_guards_api.py`, `frontend/src/store/api/guardsApi.ts`
- **Acceptance Criteria (AC):**
  - [ ] `GET /api/v1/guards/alerts` returns active stopped-flight and takeoff-deadline alerts.
  - [ ] `POST /api/v1/guards/{id}/remind` dispatches Discord webhook alert (with cooldown).
  - [ ] `POST /api/v1/guards/{id}/force-release` releases the airframe immediately; RTK Query mutations invalidate `GuardAlerts`, `AvailableFleet`, and `ActiveBooking`.

---

### Track E (Dev 5): Minimal App Shell & Shared Frontend Contracts

#### `TASK-6.9`: Minimal Navigation Shell (`Layout.tsx` & `App.tsx`)
- **Overview & Operational Context:** Remove navigation clutter and steep learning curve by simplifying the sidebar/topbar down to the core pilot MVP routes (`/`, `/fleet`, `/bookings`, `/operations`, plus `/admin/track` for staff).
- **Files Affected:** `frontend/src/components/layout/Layout.tsx`, `frontend/src/App.tsx`, `frontend/src/components/layout/__tests__/Layout.test.tsx`
- **Acceptance Criteria (AC):**
  - [ ] Primary nav contains only the minimal MVP links with `@remixicon/react` icons (zero Unicode emojis).
  - [ ] `/fleet` and `/fleet/:id` are accessible to all pilots under `PilotAccessRoute`.
  - [ ] Light (`#FDF8F9`) and dark (`#0D0E12`) theme toggle persists cleanly.

#### `TASK-6.10`: Shared Ops Types, RTK Query Base API & Mock Fixtures
- **Overview & Operational Context:** Unblock all 5 Sprint 7 frontend tracks by defining canonical TypeScript interfaces, the base RTK Query `oryxOpsApi` (`createApi` with tag types `AvailableFleet`, `ActiveBooking`, `Telemetry`, `ACARS`, `GuardAlerts`, `Schedules`), and typed test fixture factories.
- **Files Affected:** `frontend/src/types/ops.ts`, `frontend/src/store/api/oryxOpsApi.ts`, `frontend/src/test/fixtures/opsFixtures.ts`
- **Acceptance Criteria (AC):**
  - [ ] `oryxOpsApi.ts` configures `fetchBaseQuery` (with Bearer auth header from `authSlice`), base URL, and canonical cache tag types.
  - [ ] `ops.ts` defines `AvailableAircraft`, `ActiveBooking` (with `legs`, `takeoffDeadlineAt`), `LiveFlightTelemetry` (with `isStoppedAtTod`), `GuardAlert`, and `ACARSEvent`.
  - [ ] `npx tsc --noEmit` and `npm test` pass with zero errors.

---

## 5. Sprint 7: Minimal Pilot Portal Pages (5 Parallel Tracks)

**Goal:** Deliver the 4 clean, low-friction pilot views (plus staff guard console) using Sprint 2–4 components and Sprint 6 APIs.

### Track A (Dev 1): My Flight Dashboard (`/`)

#### `TASK-7.1`: Modernize `Dashboard.tsx` — Assignment, 2-Leg Deadline & Guard Banner
- **Files Affected:** `frontend/src/pages/Dashboard.tsx`, `frontend/src/pages/__tests__/Dashboard.test.tsx`
- **Scope:** Mount `SelfAssignmentCard` (showing Leg 1 & optional Leg 2), `OperationalGuardBanner` (if flagged `stopped` or nearing takeoff deadline), and a clean `BentoGrid` summary.
- **AC:** Displays active 1-leg or 2-leg booking, shows clear empty state with `[Find Available Aircraft]` CTA when unassigned, and passes Vitest render tests.

#### `TASK-7.2`: 2-Leg Takeoff Countdown & Hold-to-Release Flow
- **Files Affected:** `frontend/src/pages/Dashboard.tsx`, `frontend/src/components/ops/SelfAssignmentCard.tsx`
- **Scope:** Display live tabular countdown (`Takeoff required within Xh Ym`) for 2-leg bookings, plus `HoldToConfirmButton` (`[Hold to Release Airframe]`) wired to `useReleaseAirframeMutation` (`fleetApi`).
- **AC:** Countdown turns amber/rose as deadline approaches; 1.5s hold releases booking and invalidates `ActiveBooking` / `AvailableFleet` tags.

---

### Track B (Dev 2): In-Flight HUD & ACARS Panel (Embedded on `/`)

#### `TASK-7.3`: Active Flight Telemetry Panel (`FlightTrackerHUD` + `PhaseRail`)
- **Files Affected:** `frontend/src/components/ops/ActiveFlightPanel.tsx`, `frontend/src/pages/Dashboard.tsx`, `frontend/src/components/ops/__tests__/ActiveFlightPanel.test.tsx`
- **Scope:** When the pilot's claimed aircraft is airborne in OryxGate, render `FlightTrackerHUD` and `PhaseRail` directly on `/` (replacing the need for a separate EFB page).
- **AC:** Shows route progress, current FL, step-climb advisory, TOD distance/ETA, and `GlowCard` highlight within 150 NM of TOD.

#### `TASK-7.4`: Live ACARS Feed Integration on Active Flight Panel
- **Files Affected:** `frontend/src/components/ops/ActiveFlightPanel.tsx`, `frontend/src/components/ops/ACARSConsole.tsx`
- **Scope:** Wire `ACARSConsole` to `useGetAcarsLogsQuery` (`telemetryApi`) so pilots see live out/off/on/in, cruise, and TOD events on the same screen.
- **AC:** Renders timestamped monospace logs, supports autoscroll/copy, and handles empty/disconnected states gracefully.

---

### Track C (Dev 3): Available Aircraft & Next-Route Fleet (`/fleet`, `/fleet/:id`)

#### `TASK-7.5`: Modernize `Fleet.tsx` — Unclaimed Next-Route Aircraft Roster
- **Files Affected:** `frontend/src/pages/Fleet.tsx`, `frontend/src/pages/__tests__/Fleet.test.tsx`
- **Scope:** Mount `UnassignedAircraftList` showing only aircraft whose next routes are unclaimed, with category `Tabs` (`All`, `Widebody`, `Narrowbody`, `Cargo`), `ShimmerInput` search, and `[Claim & Book]` action. Highlight aircraft newly freed from `stopped` TOD escalations.
- **AC:** Filters accurately, handles `409 Conflict` if another pilot claims first, and navigates/updates cleanly.

#### `TASK-7.6`: Modernize `AircraftDetail.tsx` — Specs, Next Available Routes & Claim
- **Files Affected:** `frontend/src/pages/AircraftDetail.tsx`, `frontend/src/pages/__tests__/AircraftDetail.test.tsx`
- **Scope:** Use `Card` (`variant="fleet"`), `StatusPill`, current location/fuel, upcoming unclaimed legs, and `[Claim Airframe]` / `[Release]` actions.
- **AC:** Renders cleanly on mobile (`375px`) and desktop in light and dark modes.

---

### Track D (Dev 4): Route Picker & 1/2-Leg Booking (`/bookings`)

#### `TASK-7.7`: Modernize `Bookings.tsx` — Route Table & 1/2-Leg Selector
- **Files Affected:** `frontend/src/pages/Bookings.tsx`, `frontend/src/pages/__tests__/Bookings.test.tsx`
- **Scope:** High-density Al-Annabi `Table` (`#6A0C2C` header, monospace durations/ICAOs) allowing pilots to book 1 leg or pair 2 consecutive legs on an available aircraft, clearly stating the `Takeoff within X hours` rule before confirming.
- **AC:** Prevents selecting >2 legs, shows warning banner for 2-leg takeoff window, and passes keyboard accessibility tests.

#### `TASK-7.8`: Concise Dispatch Briefing `Sheet` Drawer
- **Files Affected:** `frontend/src/components/ops/DispatchBriefingSheet.tsx`, `frontend/src/pages/Bookings.tsx`
- **Scope:** Slide-out `Sheet` showing only essential pre-flight info (route, flight level, ETE, block fuel, and `[Confirm Booking]` CTA).
- **AC:** Traps focus, dismisses on `Escape`, and submits booking via `useCreateBookingMutation` (`bookingsApi`).

---

### Track E (Dev 5): Live Ops & Staff Guard Console (`/operations`, `/admin/track`)

#### `TASK-7.9`: Modernize `Operations.tsx` — Live Flights & `STOPPED AT TOD` Monitor
- **Files Affected:** `frontend/src/pages/Operations.tsx`, `frontend/src/pages/__tests__/Operations.test.tsx`
- **Scope:** Live flight table powered by OryxGate (`useGetLiveTelemetryQuery`), with quiet `StatusPill` indicators and prominent `STOPPED AT TOD` badges (`GlowCard` / `Badge`) so pilots and staff can see stalled AP+ flights immediately.
- **AC:** Filters by `All` / `Airborne` / `Stopped at TOD`; zero pulsing animations on quiet status pills.

#### `TASK-7.10`: Modernize `LiveTracker.tsx` — Staff Guard & Takeover Console (`/admin/track`)
- **Files Affected:** `frontend/src/pages/LiveTracker.tsx`, `frontend/src/pages/__tests__/LiveTracker.test.tsx`
- **Scope:** Staff view listing all `stopped` TOD flights and expired 2-leg bookings with countdowns, `[Send Discord Reminder]`, and `[Force Release Airframe]` (`HoldToConfirmButton`) wired to `guardsApi` mutations.
- **AC:** Throttles duplicate reminders, requires 1.5s hold to force-release, and auto-refreshes via `GuardAlerts` tag invalidation.

---

## 6. Sprint 8: Real-Time Sync, Hardening & Cutover (5 Parallel Tracks)

**Goal:** Connect live OryxGate polling, verify Discord guard alerts, audit permissions/contrast, and remove unused legacy bloat.

| Task ID | Track / Owner | Title | Key Scope & Files |
| :--- | :--- | :--- | :--- |
| **`TASK-8.1`** | Dev 1 (Real-Time) | Live OryxGate Polling & Optimistic Cache Sync | Configure RTK Query `pollingInterval` (15s/30s) + `skipPollingIfUnfocused: true` on `telemetryApi` & `guardsApi`, plus optimistic rollback on `fleetApi` mutations. |
| **`TASK-8.2`** | Dev 2 (Discord) | Oryxie Discord Bot Alert & 2-Leg Expiry Bridge | Wire `guards.py` `stopped` TOD alerts and 2-leg takeoff-expiry notifications to Discord webhooks; verify parity with legacy Oryxie bot. |
| **`TASK-8.3`** | Dev 3 (Security) | RBAC, 2-Leg Rule & Race-Condition Audit | Verify `PilotAccessRoute`, `AdminRoute`, atomic claim locks, and 2-leg takeoff enforcement across backend & frontend. |
| **`TASK-8.4`** | Dev 4 (UI/UX QA) | Responsive (`375px`–`1920px`) & WCAG AA Contrast Audit | Audit all 4 minimal pilot views + `/admin/track` across mobile, tablet, desktop in light (`#FDF8F9`) and dark (`#0D0E12`) modes. |
| **`TASK-8.5`** | Dev 5 (Cutover) | Legacy Route Pruning, E2E Suite & Docs Sync | Archive/remove unused heavy routes (`EFB`, `Shop`, `Calendar`, `Transfers` if retired), run `npm test`, `pytest`, `npx tsc --noEmit`, `npm run build`, and sync `/docs`. |
