# Qatar Amiri Flight & Qatar Executive — Development Plan (SDD Execution Guide)

> **Layout & Component Authority:** Read [`docs/ui-patterns.md`](ui-patterns.md) before writing any UI code (`Page`, `Section`, `Stat`, `Card`, `ui/tabs` `variant="underline"`, `@remixicon/react` only, zero Unicode emojis, no `BentoGrid`/`GlowCard`/`PhaseRail`).  
> **Companion Docs:**  
> - Product Rules & Flows → [`docs/vip-system-plan.md`](vip-system-plan.md)  
> - Database Schema (8 `vip_*` tables) → [`docs/vip-db-schema.md`](vip-db-schema.md)  
> - OryxGate Telemetry & PIREP Contract → [`docs/oryxgate-api-contract.md`](oryxgate-api-contract.md)  
> - Repo SDD Rules → [`AGENTS.md`](../AGENTS.md)

---

## 1. Architecture & Isolation Guardrails

1. **Isolated DB Tables (`vip_*`):** Uses the same `CA_DATABASE_URL` (`CargoBase` / `VipBase` SQLAlchemy base) so VIP tables stay isolated from production `pilots` / `pireps` schema changes and never touch `cargo_v2_*`.
2. **OryxGate Boundary:** All Infinite Flight v3 calls (`LIVE` timeless schedules, flight log lookups for PIREP suggestion, `landingStats[]` touchdown FPM audit, and Crew Center PIREP submission) **must** go through `OryxGateClient` (`backend/app/services/oryxgate.py`). Never introduce direct IF API polling.
3. **Hybrid AI Safety:** `vip_contract_generator.py` builds 100% of route ICAOs, distances, aircraft profiles, flight numbers (`Q4xxxx` / `QE4xxx`), and deadlines deterministically first; `OPENROUTER_API_KEY` is strictly optional for narrative `briefing_text` / `title` enrichment with a short timeout and zero-fail fallback.
4. **RTK Query Only (Frontend):** Inject endpoints into `oryxOpsApi.ts` via `frontend/src/store/api/vipApi.ts` and `vipAdminApi.ts`. Zero `createAsyncThunk` for server data.
5. **SDD Order (`AGENTS.md`):** Specs (`/docs`) → Failing/unit tests (`pytest` / `Vitest`) → Implementation → Verification (`npx tsc --noEmit`, `npm test`, `pytest`).

---

## 2. Phase 1 — Backend Foundation (`V1` & `V2`)

Every backend task stays cleanly scoped to its listed files.

| Task ID | Task | Files to Create / Edit | Scope & Acceptance Criteria |
| :--- | :--- | :--- | :--- |
| **`V1.1`** | **SQL Migration & Seed (`007_vip_ops.sql`)** | `backend/migrations/007_vip_ops.sql` | Creates the 8 `vip_*` tables; seeds 6 aircraft profiles (`A319`, `A332`, `B748`, `CL35`, `A318`, `B737`), 18 fleet tails (`10 AMIRI` + `8 EXECUTIVE`), key VIP terminals & FBO hubs + tech stops (`LPLA`, `EINN`, `BIKF`, `CYQX`), and `vip_settings`. |
| **`V1.2`** | **Models & Pydantic Schemas** | `backend/app/models/vip_models.py`, `backend/app/schemas/vip.py` | SQLAlchemy models mirroring `007_vip_ops.sql` and typed request/response schemas (contracts, fleet, assignments, legs, tech stops, smoothness summary, feedback). |
| **`V1.3`** | **Rank Guard & Hybrid AI Contract Engine** | `backend/app/services/vip_contract_generator.py` | Resolves pilot rank (`Ruby` / `Sapphire` / `Oryx`) from `pilots` + `ranks` + `pireps`, computes haversine route & fuel-stop suggestions (`airports.csv`), generates unique `Q4xxxx` / `QE4xxx` numbers, adds auto Empty-Leg contracts for stranded Executive tails, and enriches briefs via optional OpenRouter AI (`OPENROUTER_API_KEY`). |
| **`V1.4`** | **Core VIP Assignment, Fuel-Stop & Dispatch Service** | `backend/app/services/vip_service.py` | Enforces 1 active VIP assignment per pilot, claim/release locks (`LIVE` / `VIRTUAL` / Free Mode overflow), Twin-Ship Convoy pairing, dynamic insertion/re-ordering of Fuel-Stop legs (`vip_assignment_legs`), SimBrief URL builder, and OryxGate timeless schedule dispatch (`LIVE`) vs `v-vip-*` (`VIRTUAL`). |
| **`V1.5`** | **VIP PIREP, Smoothness Score & Micro-Feedback Service** | `backend/app/services/vip_pirep_service.py` | Pre-fills per-leg PIREP suggestions (`OryxGate`), submits under exact `flight_number` + `1.5x` multiplier, syncs `pireps.status` + auto-clears rejected PIREPs, computes Royal Smoothness (`0.00–5.00`, `<= 180 fpm` target), updates Executive tail `current_icao`, and stores `vip_feedback`. |
| **`V1.6`** | **REST API Router & Backend Tests** | `backend/app/api/endpoints/vip.py`, `backend/app/api/router.py`, `backend/tests/test_vip.py` | Mounts `/api/vip/*` (pilot board, claim, release, fuel-stop edit, depart, pirep-suggestion, pirep submit, feedback, briefing PDF) & `/api/vip/admin/*` (overview, fleet CRUD, settings, airports, staff State Event creator, feedback analytics). Full pytest unit coverage. |

---

## 3. Phase 2 — Shared Frontend Types & API Layer (`V0`)

| Task ID | Task | Files to Create / Edit | Scope & Acceptance Criteria |
| :--- | :--- | :--- | :--- |
| **`V0`** | **Types & RTK Query Hooks** | `frontend/src/types/vip.ts`, `frontend/src/store/api/vipApi.ts`, `frontend/src/store/api/vipAdminApi.ts` | Exact TypeScript mirrors of `schemas/vip.py`; RTK Query tags (`VipBoard`, `VipFleet`, `VipAssignment`, `VipAdmin`) automatically invalidating on claim/release/fuel-stop/depart/PIREP/feedback mutations; compiles cleanly under `npx tsc --noEmit`. |

---

## 4. Phase 3 — Pilot VIP Frontend (`/vip`, `V4.1–V4.5`)

Built strictly with `docs/ui-patterns.md` (`Page`, `Section`, `Stat`, `Card`, `Tabs variant="underline"`, `@remixicon/react`, `tabular-nums`, Champagne Gold `#C5A059` highlights inside existing tokens).

| Task ID | Small Focused Task | File(s) to Create / Edit | Backend Endpoint(s) | UI Primitives (`ui-patterns.md`) |
| :--- | :--- | :--- | :--- | :--- |
| **`V4.1`** | **VIP Operations Board (`/vip`)** | `frontend/src/pages/vip/VipBoard.tsx`, `frontend/src/App.tsx`, sidebar nav link | `GET /api/vip/board`, `POST /api/vip/contracts/{id}/claim` | `Page`, `Section`, `Tabs` (`Amiri` / `Executive`), `Select`, rank lock indicators, `Button` (Claim in `LIVE` / `VIRTUAL` / Free Mode), Active Mission banner |
| **`V4.2`** | **Unified VIP Mission Center (`/vip/assignments/:id`)** | `frontend/src/pages/vip/VipAssignmentCenter.tsx`, `App.tsx` | `GET /api/vip/assignments/{id}`, `POST .../depart`, `POST .../cancel` | `Page`, `Section`, `ui/timeline` (leg progress), `Airport.tsx`, 1-click **Copy Callsign / Flight #**, **Open in SimBrief**, **Download Briefing PDF**, `kokonut/hold-to-confirm` |
| **`V4.3`** | **Fuel-Stop Planner & Convoy Pairing Drawer** | `frontend/src/components/vip/VipFuelStopDialog.tsx`, `VipConvoyBadge.tsx` | `POST /api/vip/assignments/{id}/fuel-stops`, `DELETE .../fuel-stops/{legId}` | `Dialog`, `Select` (approved tech-stop airports `LPLA`, `EINN`, `BIKF`, `CYQX`), distance warning when leg > `fuel_stop_trigger_nm` |
| **`V4.4`** | **VIP PIREP & Smoothness Debrief Modal** | `frontend/src/components/vip/VipPirepDialog.tsx` | `GET .../pirep-suggestion`, `POST .../pirep`, `POST .../sync` | `Dialog`, IF Recent Flight auto-match picker, `1.5x` multiplier lock, Royal Smoothness `Ring` (`0.00–5.00`) + touchdown FPM readout |
| **`V4.5`** | **5-Second In-App Micro-Feedback Card** | `frontend/src/components/vip/VipFeedbackCard.tsx` | `POST /api/vip/assignments/{id}/feedback` | `Card`, 1–5 Remix star buttons (`RiStarFill`/`RiStarLine`), optional short comment, instant submit replacing the 20-day Google Form |

---

## 5. Phase 4 — Staff Dispatch Console (`/vip/admin`, `V3.1–V3.4`) & Discord Hook (`V5`)

| Task ID | Small Focused Task | File(s) to Create / Edit | Backend Endpoint(s) | UI Primitives (`ui-patterns.md`) |
| :--- | :--- | :--- | :--- | :--- |
| **`V3.1`** | **VIP Admin Shell & Overview** | `frontend/src/pages/vip/VipAdmin.tsx`, `App.tsx` (`AdminRoute`) | `GET /api/vip/admin/overview`, `POST /api/vip/admin/generator/run` | `Page`, `Tabs`, `Stat`, **Run Generator Now** button, active assignments table |
| **`V3.2`** | **Staff State Event & Charter Creator** | `frontend/src/components/vip/admin/VipEventCreatorTab.tsx` | `POST /api/vip/admin/contracts` | Form for custom State Visits / Summit Shuttles / Twin-Ship Convoys (optional AI draft assist button + manual override) |
| **`V3.3`** | **VIP Fleet, FBO Airports & Settings Tabs** | `frontend/src/components/vip/admin/VipFleetTab.tsx`, `VipSettingsTab.tsx` | `/admin/fleet`, `/admin/fleet/{id}/force-release`, `/admin/airports`, `/admin/settings` | `Table` (`burgundy`, `compact`), `Dialog`, `HoldToConfirmButton`, inline settings editor |
| **`V3.4`** | **Pilot Micro-Feedback & Smoothness Analytics Tab** | `frontend/src/components/vip/admin/VipFeedbackTab.tsx` | `GET /api/vip/admin/feedback` | `Stat` averages (`Route Realism`, `Briefing Accuracy`, `Fuel Stops`), filterable feedback list |
| **`V5`** | **Selective Discord Webhook Alerts (`#amiri` / `#executive`)** | `backend/app/services/vip_discord.py` *(or `Oryxie` bot hook)* | Triggered on `STAFF_EVENT` creation & `CONVOY` open claim | Posts clean Discord embed with direct `https://.../vip` claim link (never spams regular self-dispatch claims) |

---

## 6. Recommended Build & Rollout Order

1. **Sprint 1 (MVP Core):** `V1.1` → `V1.2` → `V1.3` (deterministic first) → `V1.4` → `V1.6` → `V0` → `V4.1` + `V4.2` + `V4.3` *(Pilot can claim Amiri/Executive contracts in Hybrid/Free Mode, add fuel stops, open SimBrief, and depart).*
2. **Sprint 2 (Auto-PIREP, Smoothness & AI):** `V1.5` + `V4.4` + `V4.5` + OpenRouter AI narrative enrichment *(1-click PIREPs, Royal Smoothness `0.00–5.00`, and instant micro-feedback).*
3. **Sprint 3 (Staff Console & Convoys):** `V3.1`–`V3.4` + Twin-Ship Convoys + `V5` Discord hooks *(Admin State Events, persistent Executive FBO oversight, and selective `#amiri`/`#executive` alerts).*

---

## 7. How to Hand Off Any Task to a Coding Agent

Give the agent **3 things**:
1. The exact task row (`V1.x`, `V4.x`, or `V3.x`) from this file.
2. [`docs/ui-patterns.md`](ui-patterns.md), [`docs/vip-system-plan.md`](vip-system-plan.md), and [`docs/vip-db-schema.md`](vip-db-schema.md).
3. This handoff prompt:
   > *"Build **Task `V4.x`** from `docs/vip-development-plan.md`. Strictly follow `docs/ui-patterns.md` (use `Page`, `Section`, `Card`, `ui/tabs`, `@remixicon/react` only, zero Unicode emojis, light & dark Al-Annabi + `#C5A059` gold tokens). Inject RTK Query hooks into `oryxOpsApi.ts`, write unit tests first (`AGENTS.md` SDD workflow), and verify `npm test` + `npx tsc --noEmit` (or `pytest`) pass with zero errors."*
