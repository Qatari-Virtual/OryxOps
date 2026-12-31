# Qatar Amiri Flight & Qatar Executive — System Plan

> **Who this is for:** Leadership, dispatchers, developers, and AI coding agents — written in plain language so everyone understands how Amiri & Executive (VIP) Operations work inside **OryxOps**.  
> **What this is:** An **isolated VIP Operations module (`/vip`)** replacing the legacy Discord-only Beta v1 workflow (`#amiri`, `#executive`, `#flight-request`) with an instant, rank-gated, telemetry-verified web experience.  
> **How it fits OryxOps Phases:**
> - **OryxOps Phase 1:** Runs **without any economy**, matching Cargo v2 (`cargo_v2_*`).
> - **OryxOps Phase 2:** Plugs directly into the Phase 2 economy (VIP charter fees, Royal Smoothness bonuses, and executive prestige).
> - **UI Compliance:** Every `/vip` screen strictly follows [`docs/ui-patterns.md`](ui-patterns.md) (`Page`, `Section`, `Stat`, `Card`, `ui/tabs` `variant="underline"`, `@remixicon/react` only, zero Unicode emojis, `tabular-nums`, Al-Annabi Burgundy + Champagne Gold `#C5A059` accents).

---

## Quick Glossary (Plain English)
- **Division:** Either **`AMIRI`** (Qatar Amiri Flight — `QAF` / `Amiri --- VA`) or **`EXECUTIVE`** (Qatar Executive — `QQE` / `NetJets --- QR`).
- **VIP Flight Number:** Every claimed mission gets an official flight number: **`Q4xxxx`** for Amiri and **`QE4xxx`** for Executive. All legs and fuel stops on that assignment share the same flight number for PIREPs.
- **Persistent Tail / Frame:** A specific VIP tail (for example, `A7-HHJ` B748 or `A7-CGA` CL35) that holds its parked `current_icao`, `status`, and `LIVE` vs `VIRTUAL` mode.
- **Free / Hybrid Mode:** Lets pilots fly **`LIVE`** VA flagships when available and automatically fall back to **`VIRTUAL`** VIP tails (or concurrent per-pilot contract instances) so pilots never wait 24 hours for an available plane.
- **Tech / Fuel Stop:** An intermediate refueling stop (e.g., `LPLA`, `EINN`, `BIKF`, `CYQX`) attached directly inside OryxOps before or during a long-range leg under the same Flight Number.
- **Twin-Ship Convoy:** Optional Amiri mission pairing **2 pilots** (Lead VIP jet `B748` / `A332` + Escort/Entourage jet `A319`) on the same State Visit itinerary.
- **Royal Smoothness Score (`0.00–5.00`):** Telemetry-verified VIP service score combining touchdown rate (`<= 180 fpm` target), zero extended mid-flight pauses, and on-time completion.

---

## 1. What Changes From Legacy Beta v1 (Discord-Only)

| Area | Legacy Beta v1 (Discord-Only) | New OryxOps VIP Suite (`/vip`) |
| :--- | :--- | :--- |
| **Assignment Wait** | Up to **24h** waiting for a dispatcher to manually build and post a PDF | **Zero-wait self-dispatch** on `/vip` + optional Staff **State Events** |
| **Contract Variety** | Both divisions worked identically as static single-assignment PDFs | **Two distinct loops:** Amiri **State Tours & Convoys** vs Executive **Persistent FBO Tails & Empty Legs** |
| **Aircraft Availability** | Strict small pool; pilots blocked if aircraft were taken | **Hybrid Fleet (15+ aircraft):** `LIVE` flagships + `VIRTUAL` overflow + Free Mode contract instances |
| **Fuel Stops & Multi-Leg** | Ad-hoc pilot discretion; pilots had to remember rules manually | Built-in **Fuel-Stop Planner** (`LPLA`, `EINN`, `BIKF`, `CYQX`) locked into the itinerary before takeoff |
| **Briefings & PIREPs** | Static PDF + manual `Q45632` / `QE3498` copying | **Hybrid AI + Deterministic Dossier**, 1-click **SimBrief**, optional PDF download, and 1-click **Auto-PIREP** via OryxGate |
| **Feedback Loop** | Google Form sent after 20 days | Instant **5-second in-app Micro-Feedback** immediately after completing a mission |

---

## 2. How a Pilot Uses `/vip` (Step by Step)

1. **Open VIP Operations (`/vip`):**
   - Built on the single-column `Page` / `Section` layout from [`ui-patterns.md`](ui-patterns.md).
   - Displays two division tabs (`Tabs variant="underline"`): **`Amiri Flight`** and **`Qatar Executive`**, plus **`My Active Mission`** if the pilot has an open assignment.
   - Rank eligibility is checked automatically from `pilots` + `ranks` + approved `pireps` hours (plus VIP milestone/staff overrides).
2. **Browse Contracts or Claim a Tail:**
   - **Amiri (`Amiri Flight` tab):** Pick a generated or staff-crafted **Diplomatic State Tour**, **Summit Shuttle**, or **Twin-Ship Convoy** (`OTHH → Destination(s) → OTHH`), choose an eligible `LIVE` or `VIRTUAL` aircraft (`A319`, `A332`, `B748`), and optionally add **Tech / Fuel Stops**.
   - **Executive (`Qatar Executive` tab):** Pick a persistent parked tail (`CL35`, `A318`, `B737`) at its current FBO (`LFPB`, `EGLF`, `LSGG`, `LFMN`, `KTEB`, `KVNY`, `OMDW`, `LIEO`, `OTHH`) and pair it with an active **Client Charter** or a 1-leg **Empty-Leg Repositioning** flight—or launch a Free Mode virtual charter when `LIVE` tails are claimed.
3. **One Unified Assignment Page (`/vip/assignments/:assignmentId`):**
   - **Trip Dossier & Parking Guide:** Shows the client/diplomatic brief, assigned **Flight Number (`Q4xxxx` / `QE4xxx`)**, formatted **Callsign** (`Amiri --- VA [Heavy]` or `NetJets --- QR`), VIP apron / FBO parking instructions (*never main terminal gates*), and a **Download Briefing PDF** button.
   - **SimBrief & Depart:** 1-click **Open in SimBrief** prefilled with tail, route, callsign, and fuel stop(s); `LIVE` mode creates/updates the timeless IF v3 schedule via **OryxGate**; `VIRTUAL` mode generates `v-vip-*`.
   - **Fly & Track:** Live landing-rate check and stopped-flight awareness through OryxGate.
   - **File PIREP & Finish:** 1-click per-leg PIREP submission (including fuel-stop legs under the same Flight Number) with automatic **`1.5x`** multiplier selection, computing **Royal Smoothness (`0.00–5.00`)** and opening the 5-second **Post-Flight Feedback** prompt.

---

## 3. Divisions, Fleet Roster & Rank Access Rules

### A. Real-World vs Infinite Flight Fleet Mapping (`15+` Frames)
Based on current Infinite Flight redesigned models (including **A332** redesign in place of legacy A340 alongside **B748 BBJ**, **ACJs**, and **Challenger 350**):

| Division | Aircraft Code | IF Model / Livery | Heavy Suffix? | Min Rank Access | Pool Size Target | Mode Support |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **AMIRI** | `A319` *(or `A320` ACJ)* | Airbus A319/A320 (Qatar Livery) | No | **`Ruby+`** (`Ruby`, `Sapphire`, `Emerald`, `OWD`, `Oryx`) | 4 tails (`A7-MHA`, `A7-HHK`, +2 Virtual) | `LIVE` + `VIRTUAL` |
| **AMIRI** | `A332` | Airbus A330-200 (Qatar Livery, IF Redesigned) | **Yes (`Heavy`)** | **`Sapphire+`** | 3 tails (`A7-HHM`, `A7-HJJ`, +1 Virtual) | `LIVE` + `VIRTUAL` |
| **AMIRI** | `B748` | Boeing 747-8 (BBJ / Amiri Livery) | **Yes (`Heavy`)** | **`Sapphire+`** | 3 tails (`A7-HBJ`, `A7-HHE`, +1 Virtual) | `LIVE` + `VIRTUAL` |
| **EXECUTIVE** | `CL35` | Challenger 350 (NetJets / NetJets Europe) | No | **`Oryx`** *(or Executive unlock)* | 4 tails (`A7-CGA`–`A7-CGD`) | `LIVE` + `VIRTUAL` |
| **EXECUTIVE** | `A318` | Airbus A318 (ACJ Livery 2) | No | **`Oryx`** *(or Executive unlock)* | 2 tails (`A7-CJA`, `A7-CJB`) | `LIVE` + `VIRTUAL` |
| **EXECUTIVE** | `B737` | Boeing 737-700 (BBJ Gold & Red) | No | **`Oryx`** *(or Executive unlock)* | 2 tails (`A7-BJA`, `A7-BJB`) | `LIVE` + `VIRTUAL` |

Total initial seeded roster: **`18` tails** (`10 AMIRI` + `8 EXECUTIVE`), easily toggled between `LIVE`, `VIRTUAL`, and `RETIRED` from `/vip/admin` without schema changes.

### B. Callsigns, Parking & Multiplier Rules
- **Amiri Callsign:** `Amiri <number> VA` (append **`Heavy`** for `A332` and `B748`). Always park at **Amiri VIP Terminals**, diplomatic ramps, or remote stands — never main passenger terminal gates.
- **Executive Callsign:** `NetJets <number> QR`. Always park at **FBO aprons**, private jet ramps, or remote stands — never main terminal gates.
- **Concurrency Lock:** **1 active VIP assignment per pilot** across both divisions (`claimed` / `in_progress` blocks claiming another until completed or cancelled).
- **Flight Time Multiplier:** **`1.5x`** automatically attached to all Amiri & Executive PIREPs (`vip_settings.default_multiplier`).
- **Deadlines:** Default **`5–8 days`** for Amiri multi-leg/fuel-stop tours; **`5 days`** for Executive charters (`vip_settings`).

---

## 4. Two Operating Loops & Hybrid Contract Engine

### A. Amiri Operating Loop (Diplomatic State Missions)
1. **Home-Base Round Trips & Multi-Stop Tours:** Every Amiri itinerary begins and ends at **`OTHH`** (e.g., `OTHH → LSGG → OTHH`, or 3–4 leg summit tour `OTHH → EGLL → KJFK → OTHH`).
2. **Built-In Tech / Fuel-Stop Planner:** Before departure (or between legs), pilots can insert an approved tech-stop airport (`LPLA`, `EINN`, `BIKF`, `CYQX`, `LCLK`, `EGPK`) when stage length exceeds aircraft range (`max_range_nm`) or wind/payload requires fuel. Every tech stop generates a real leg under the **same Flight Number**.
3. **Twin-Ship Convoys (Phase 2):** Staff or the generator can flag State Visits as `convoy_enabled = true` (`convoy_group_id`), creating a **Lead Jet** (`B748` / `A332`, `Sapphire+`) slot and an **Escort / Entourage Jet** (`A319`, `Ruby+`) slot so two pilots can fly the diplomatic mission together.

### B. Executive Operating Loop (Persistent FBO Network)
1. **Persistent FBO Positioning:** Unlike Amiri's `OTHH` return rule, Executive aircraft (`CL35`, `A318`, `B737`) are **1-leg point-to-point charters** and remain parked at their arrival airport (`current_icao`), seeded initially across major private aviation hubs (`OTHH`, `OMDW`, `LFPB`, `EGLF`, `LSGG`, `LFMN`, `KTEB`, `KVNY`, `LIEO`).
2. **Client Charters vs Empty-Leg Ferry:**
   - **Client Charter:** High-priority point-to-point VIP movement originating from where an Executive tail is parked (or a Free Mode FBO hub).
   - **Empty-Leg Repositioning:** Automatically generated 1-leg ferry contracts when a tail ends up stranded at a non-hub spoke airport, bringing it back into high-demand FBO zones (`LFPB`, `LSGG`, `EGLF`, `OMDW`, `KTEB`, `OTHH`).

### C. Hybrid Deterministic + AI Contract Engine (`vip_contract_generator.py`)
1. **Deterministic Spine (Always Runs First — Zero AI Dependency):**
   - Selects valid airport pairs, enforces range vs fuel-stop rules (`airports.csv` haversine distance), assigns realistic flight numbers (`Q4xxxx` / `QE4xxx`), guarantees unique IDs, and picks appropriate deadline (`5–8 days` based on total NM / fuel stops).
2. **Optional AI Brief Enrichment (`OPENROUTER_API_KEY`):**
   - When `vip_settings.hybrid_ai_enabled = 1` and `OPENROUTER_API_KEY` is configured, enriches the contract's `title`, `briefing_text`, diplomatic/client persona context, and realistic FBO/VIP ramp notes in structured JSON.
   - **Strict Guardrail:** AI **never** invents ICAOs, aircraft eligibility, or deadlines outside the deterministic envelope; if the AI call times out or errors, deterministic templates fill the brief instantly with zero failure.

---

## 5. Free Mode & Low-Fleet Fallback Rules

To avoid pilots waiting days when `LIVE` Infinite Flight slots are scarce:
1. **Hybrid Pool (`default`):** `LIVE` tails are clearly marked and claimed exclusively by 1 pilot (`claimed_by_pilot_id`). If all eligible `LIVE` tails are claimed or parked out of position, pilots can immediately pick any **`VIRTUAL`** frame from the same board.
2. **Free Mode Overflow (`free_mode_overflow_enabled = 1`):** If even all shared frames for a tier are busy (especially on multi-day Amiri `B748` assignments), OryxOps spawns a **Virtual Per-Pilot Contract Instance** bound to that pilot's callsign (`mode = 'VIRTUAL'`, `schedule_id = 'v-vip-...'`) using a virtual pool tail template—still enforcing rank eligibility, `1 active assignment`, fuel stops, OryxGate flight verification, and `1.5x` PIREPs.
3. **Auto-Release Claim Timer:** Just like Cargo v2 (`6h` at hub / `12h` outstation), if a pilot claims a shared physical tail and does not start/file within **`claim_timeout_hours`** (`vip_settings`, e.g., `12h`), the frame automatically releases back to `READY` so nobody hogs a `LIVE` aircraft.

---

## 6. Royal Smoothness Score, PIREP Tracking & 3-Month Cleanup

### A. VIP Telemetry & Smoothness (`0.00–5.00`)
- **Landing Smoothness (`0.00–2.50`):** Uses OryxGate `landingStats[]` (5-min TTL cache, hardest landing `max |verticalSpeed| * 196.850394` fpm).
  - Default VIP thresholds (`vip_settings`): **`<= 180 fpm`** = full Royal Smoothness Seal (`2.50`); `181–300 fpm` = pro-rated; `> 400 fpm` (`amiri_max_fpm` / `exec_max_fpm`) = comfort penalty flagged on debrief.
- **Operational Discipline (`0.00–2.50`):** Checks on-time completion (before `deadline_at`), route compliance (`origin_icao -> destination_icao` incl. declared fuel stops), and zero unapproved stopped-flight incidents.

### B. Automated PIREPs via OryxGate (`OryxGateClient`)
- Calls **`GET /live/aircraft/{aircraftId}/flights`** (`LIVE`) or **`GET /users/{userId}/flights`** (`VIRTUAL`) to auto-fill duration, fuel used, and landing stats.
- Submits via **`OryxGate.submit_pirep()`** with the assignment's exact `flight_number` (`Q4xxxx` / `QE4xxx`), `departure`, `arrival`, `duration`, `date`, and `1.5x` multiplier for every leg (including fuel stops).
- Syncs `pireps.status` (`0 = PENDING`, `1 = APPROVED`, `2 = REJECTED`); rejected PIREPs automatically unlock the leg for **Re-file PIREP**.

### C. In-App Micro-Feedback & Discord Notifications
- **In-App Feedback:** Completing an assignment opens a quick 5-second card (`1–5` stars on **Route Realism**, **Briefing Quality**, and **Fuel-Stop / FBO Fit** + optional short note), replacing the manual 20-day Discord form. Staff review live averages in `/vip/admin`.
- **Discord Notifications (Selective, Not Spammy):** Oryxie posts clean embeds to `#amiri` / `#executive` **only** for Staff-created **State Events**, **Twin-Ship Convoy openings**, or **VIP Milestone completions**—leaving regular daily self-dispatch clutter out of Discord.
- **Retention Rule:** Completed/expired `vip_assignments` and child rows older than **3 months** (`vip_settings.retention_months`) keep summary stats or purge stale logs cleanly.
