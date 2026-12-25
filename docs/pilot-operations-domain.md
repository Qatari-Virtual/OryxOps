# Pilot Operations Domain & Migration Reference 🛫📋

> Comprehensive Reference of Infinite Flight Live Limitations, Automated Operations Guards, and Oryxie Discord Bot Migration into a Central Service.
>
> ⚠️ **NOTICE FOR CONTRIBUTORS & AI AGENTS:**
> This document details the long-term operational domain and upcoming backend/service migration. **Do NOT generate sprint tasks or implementation code for these backend operations in the current UI design system milestone.** This information is recorded here for architectural context and future planning.

---

## 1. The Operational Problem: Infinite Flight Live Gaps

Virtual Airline operations for Qatar Airways Virtual (`qatarivirtual.com`) operate on top of Infinite Flight's multiplayer infrastructure (Live v2 & v3). While Infinite Flight provides multiplayer positioning and raw fleet slots, it has severe operational limitations that make organized airline dispatch difficult:

```mermaid
flowchart TD
    subgraph IFGaps ["Infinite Flight Live Limitations"]
        G1["❌ No Pilot Self-Assignment (Admins Only)"]
        G2["❌ Inability to Cleanly View One's Own Assignment"]
        G3["❌ No Categorized List of Unassigned Airframes"]
        G4["❌ No Automated Reminders for Inactive/Overdue Pilots"]
        G5["❌ No Real-Time Telemetry Tracker (Step-Climb / TOD)"]
        G6["❌ No Automated Aircraft Release (Airborne-Stopped or Idle)"]
        G7["❌ No ACARS Telemetry Feed from Live Flights"]
    end

    subgraph Solutions ["OryxOps & OryxGate Operational Solutions"]
        S1["Pilot Self-Rostering & Schedule Booking"]
        S2["Personalized Pilot Dashboard & Flight Bag"]
        S3["Categorized Fleet Roster (Widebody, Narrowbody, Cargo)"]
        S4["Automated Dispatch Notifications & Reminders"]
        S5["Live Telemetry Fusion with Step-Climb & TOD Predictor"]
        S6["Automated Stopped & Parked Aircraft Guards"]
        S7["Virtual ACARS Event Stream via OryxGate Telemetry"]
    end

    G1 --> S1
    G2 --> S2
    G3 --> S3
    G4 --> S4
    G5 --> S5
    G6 --> S6
    G7 --> S7
```

### Detailed Breakdown of Deficiencies

1. **Self-Assignment Restriction:**
   In native Infinite Flight v3, only organization administrators can assign airframes to pilots. In a high-tempo virtual airline with hundreds of daily flights, this creates an unsustainable administrative bottleneck. Pilots must be able to self-assign authorized airframes based on their rank and booked schedules.
2. **Assignment Visibility:**
   Pilots cannot clearly inspect their currently claimed airframe, booked departure slot, route details, and equipment type in a consolidated view.
3. **Unassigned Aircraft Discovery:**
   Dispatchers and pilots cannot see which aircraft are currently free and available ahead in a categorized, filterable roster (e.g. categorized by A350, B777, A320, B787, Cargo).
4. **Dispatch Reminders:**
   No built-in capability to send pilots automated pre-flight reminders, slot expiration alerts, or descent check notifications.
5. **Real-Time Step-Climb & TOD Tracking:**
   Long-haul oceanic and continental flights require fuel-efficient step climbs (e.g. `FL340` $\rightarrow$ `FL360` $\rightarrow$ `FL380`) and accurate calculations for the Top of Descent (TOD) point. Infinite Flight does not calculate or display this to pilots or dispatchers in real time.
6. **Automated Aircraft Guards:**
   When a pilot lands, parks, or disconnects—or even worse, stops mid-air on Autopilot (AP+ hold at TOD)—the aircraft remains locked indefinitely in Infinite Flight v3 unless manually unassigned by staff.
7. **Virtual ACARS:**
   No event logging for flight milestones (out of gate, takeoff roll, cruise altitude reached, TOD advisory, touchdown, block in).

---

## 2. Core Capabilities to Migrate from Oryxie Bot

Many of these business rules and automation heuristics were prototyped inside the organization's Discord bot, **Oryxie**. 

As part of the modernization strategy, this operational logic will be transitioned from the Discord bot into a **central service / webapp operations stack** (with telemetry provided by **OryxGate**):

```mermaid
flowchart LR
    subgraph OryxieBot ["Legacy: Oryxie Discord Bot"]
        OldBot["Discord Commands & Slash Handlers"]
        Heuristics["Inline Guards & Timer Cron Jobs"]
    end

    subgraph CentralService ["Future: Central Operations Stack"]
        Gateway["OryxGate (FastAPI Microservice)"]
        OpsCore["OryxOps Core Services & API"]
        WebUI["OryxOps WebApp (Pilot Portal)"]
        NewBot["Oryxie Bot (Slimmed Chat Consumer)"]
    end

    Heuristics -.->|"Migrate Business Logic"| OpsCore
    Gateway -->|"Shielded Telemetry"| OpsCore
    OpsCore --> WebUI
    OpsCore --> NewBot
```

### The 9 Central Capabilities

| Capability | Current Oryxie Bot Behavior | Target Central Service Specification |
| :--- | :--- | :--- |
| **1. Assignment** | Discord slash command `/assign` claims airframe via direct MySQL update. | Central API endpoint validating pilot rank, type ratings, and locking airframe atomically. |
| **2. Unassignment** | Discord `/unassign` releases airframe back to VA pool. | Central API endpoint releasing airframe lock and updating IF v3 roster via OryxGate. |
| **3. Schedule Booking** | Bids on scheduled routes in MySQL table. | Clean REST schedule booking with auto-dispatch briefing generation. |
| **4. Available Aircraft** | Formats text embeds of available aircraft. | Categorized, filterable fleet catalog endpoint with real-time location and fuel state. |
| **5. Assigned Schedule** | Queries active schedule per pilot Discord ID. | Pilot portal view showing active schedule, OFP (Operational Flight Plan), and flight metrics. |
| **6. Tracking** | Queries live multiplayer positions and formats embed. | Live telemetry stream with Great Circle route projection, ground speed, and bearing. |
| **7. Stopped Aircraft Guard** | Background cron checks for stopped flights at TOD; sends Discord DM escalation warnings. | OryxGate telemetry fusion detects stopped airframe; OpsCore handles escalation timers and automated release. |
| **8. Fleet Logs** | Writes audit entries to Discord channels and database. | Structured event log and ACARS audit trail viewable in web console. |
| **9. Parked Aircraft Guard** | Detects aircraft parked at gate $> X$ hours and auto-releases them. | Central cron enforcing maximum ramp turnaround time and releasing idle aircraft to the roster. |

---

## 3. Automated Guard State Machine

The automated guard lifecycle ensures that no airframe remains locked when inactive:

```mermaid
stateDiagram-v2
    [*] --> Assigned: Pilot Books / Claims Airframe
    Assigned --> Preflight: Pre-flight Window (30 min)
    Preflight --> InactiveWarning: No takeoff detected within 30 min
    InactiveWarning --> Unassigned: 15 min grace expired (Auto-Released)
    InactiveWarning --> Airborne: Takeoff detected
    Preflight --> Airborne: Normal departure
    
    Airborne --> Cruising: Normal en-route
    Cruising --> TODHold: Ground Speed < 50kts while Airborne (AP+ Hold)
    TODHold --> StoppedAlert: 15 min elapsed
    StoppedAlert --> EscalatedUnassign: 30 min elapsed without pilot resume (Auto-Released)
    
    Cruising --> Landed: Touchdown at destination
    Landed --> Parked: Engines shutdown at gate
    Parked --> IdleWarning: Idle at gate > 60 min
    IdleWarning --> Unassigned: Auto-Released to Global Fleet Pool
    Unassigned --> [*]
```

### Key Operational Rules (MVP Scope)
1. **Available Aircraft Definition (Unclaimed Next Routes):** An aircraft is shown as available for booking when its **next scheduled route(s) are not claimed by any other pilot**.
2. **AP+ / TOD Stopped-Flight Takeover:** Pilots using Autopilot+ (AP+) often leave the simulator during cruise; if they do not return by Top of Descent (TOD), **OryxGate** explicitly flags the flight as `stopped`. Flagged aircraft trigger Discord alerts and become eligible for release/takeover so other pilots are not blocked.
3. **2-Leg Booking Takeoff Enforcement (`X` Hours Rule):** When a pilot books **2 consecutive legs**, they must **take off in the aircraft within `X` hours** (configurable deadline). If no takeoff is detected by OryxGate before the deadline expires, the multi-leg reservation is automatically cancelled/released back to the available pool.

### 3.1 Booking Creation Contract (`POST /api/v1/bookings`)

**Request:** `{ "aircraft_id": "A7-APA", "route_ids": [1, 2] }`. `aircraft_id` is a registration, Infinite Flight aircraft ID, or local ID. `route_ids` are `routes.id` values from `GET /schedules/routes`, in flying order.

**Validation (nothing is stored when any check fails):**

| Condition | Status |
| :--- | :--- |
| Zero or more than 2 `route_ids`, or `leg1.arr_icao != leg2.dep_icao` | `400` |
| Pilot has no Infinite Flight user ID, or the aircraft type does not fly a selected route | `400` |
| Aircraft or route does not exist | `404` |
| Pilot already has an active booking, other than the one created by claiming this aircraft | `409` |
| A selected route is already claimed, or the aircraft is claimed by another pilot, not parked, or not at the departure airport | `409` |
| OryxGate rejects the claim / fails / times out | `404` or `409` / `502` / `504` |

**Effects (one transaction, committed only after OryxGate accepts the claim):**
1. The airframe is locked to the pilot and claimed in OryxGate for the first leg.
2. Each leg gets one `live_flight_bookings` row. The aircraft's approved, unflown schedule for that route is reused; if there is none, an approved schedule is created.
3. A 2-leg booking stores its deadline in `if_ground_takeoff_monitor_state` (`assigned_since` = booking time, `takeoff_limit_hours` = X), which is the table the takeoff guard reads. `takeoff_deadline_at = booked_at + X hours`. A 1-leg booking has no deadline.
4. The first leg of a 2-leg booking is never scheduled to depart before the deadline, so the 30-minute no-show rule cannot cancel it early. A 1-leg booking departs at least 60 minutes after booking, so an overdue or imminent schedule is moved forward.

**Booking an aircraft the pilot already claimed (`TASK-7.13`):**
- Claiming an aircraft that has an upcoming schedule also creates a 1-leg booking for the pilot (departure pilot only). A new booking on the same aircraft replaces it: the old one becomes `released`. It is not replaced once dispatched.
- OryxGate accepts one crew per schedule, so the pilot's old schedule is released there right before the new one is claimed. The local lock stays with the pilot the whole time, so no other OryxOps pilot can take the aircraft in between.
- If a later step fails, the local claim and booking are left as they were and the old schedule is claimed again in OryxGate.
- The takeoff deadline counts from the booking, not from the claim.

Releasing the airframe closes its open takeoff monitors, so an old deadline cannot release the next pilot's booking.

**Enforcement:** a background worker started with the backend checks expired deadlines. If no takeoff in the booked aircraft is found in OryxGate, it releases the aircraft and both legs. A takeoff in another fleet aircraft does not count. When OryxGate sends no aircraft ID, or an unknown one, the flight counts only if it departed from the first leg's airport (a flight with neither ID nor departure airport also counts, so an airborne pilot is not released). Monitors without a 2-leg OryxOps booking are ignored, because other services write to the same table. A failed OryxGate call changes nothing and is retried in the next cycle.

**Configuration:** `TAKEOFF_DEADLINE_HOURS` (whole hours, minimum 1, default 6) and `TAKEOFF_GUARD_INTERVAL_SECONDS` (default 60, 0 turns enforcement off). The worker also needs `ORYXGATE_API_TOKEN`.

**Response (`201`), the dispatch briefing:** `aircraft_id`, `registration`, `aircraft_icao`, `booked_at`, `takeoff_deadline_at` (null for 1 leg), `route` (whole booking, e.g. `OTHH-EGLL-OTHH`) and `legs[]`. The top-level `callsign`, `cruise_flight_level`, `ete_minutes`, `ete` and `block_fuel_kg` describe the first leg, the next flight to dispatch; `legs[]` repeats them for every leg.

Cruise level comes from `aircrafts.json` for the flight direction at 80% load (null for types without a profile). Block fuel is a planning estimate: hourly burn for the type x ETE, plus 5% contingency and a 30-minute reserve, rounded up to 100 kg. It does not replace a SimBrief OFP.

### 3.2 Who Can Add Schedules (`TASK-7.15`)

Staff add schedules and pilots pick them.

- Creating, auto-generating, proposing, editing, approving, rejecting and deleting schedules needs staff access (`get_current_staff`). Pilots get `403`. Pilots can still list and book schedules.
- `GET /api/auth/me` returns `is_staff`, decided by the same rule. The Calendar uses it to show staff controls.
- There is no weekly proposal limit and no proposal token. Past purchases (`extra_proposal_slot` in `live_currency_transactions`) are kept. Deleting or rejecting a flight that used a token still marks the token as unused.
- Staff are told on Discord about flights waiting for approval, 5 minutes after they are proposed. There is no manual reminder button.

---

## 4. Architectural Boundaries: OryxGate vs. OryxOps & Direct DB

To maintain clean separation of concerns, prevent IF rate-limit bans, and eliminate duplicate upstream clients:

1. **OryxGate Microservice (Sole Proxy for All IF & Crew Center Data):**
   - **Always call OryxGate** (see [oryxgate-api-contract.md](./oryxgate-api-contract.md)) for all Infinite Flight v2/v3 data, live fleet telemetry (`GET /api/v1/fleet/live`), stopped-at-TOD flags (`GET /api/v1/fleet/stopped`), ACARS/state-transition events (`GET /api/v1/fleet/events`), fleet claim/release (`POST /api/v1/fleet/aircraft/{id}/claim` & `/release`), pilot lookup & takeoff verification (`GET /api/v1/pilots/{id}`, `GET /api/v1/pilots/{if_user_id}/flights`), and Crew Center PIREP submission (`POST /api/v1/pireps`).
   - **Never call Infinite Flight APIs directly** from OryxOps backend services.
2. **OryxOps Backend & Direct DB Access:**
   - **Call the database directly** only for OryxOps' own local operational tables: route schedules, 1-leg/2-leg bookings, `takeoff_deadline_at`, guard alerts, and audit logs.
3. **OryxOps WebApp (React 19 Frontend):**
   - User-facing minimal operations portal built on the Qatari Virtual Al-Annabi design system (`shadcn/ui` + Kokonut UI).
   - Consumes OryxOps backend endpoints (which proxy IF/telemetry via OryxGate and read local operational state from DB).

### 4.1 Frontend Domain Contract (`frontend/src/types/ops.ts`)

Sprint 7 pages and widgets share one set of domain types (`TASK-6.10`). They are the camelCase form of the Sprint 6 API models. The API sends snake_case, so each endpoint converts its response in one place (RTK Query `transformResponse`), never inside a component.

| Domain type | API model | Endpoint |
| :--- | :--- | :--- |
| `AvailableAircraft` | `AvailableAircraftOut` | `GET /api/v1/fleet/available` |
| `ActiveBooking`, `RouteLeg` | `BookingOut`, one per leg (`bookingsApi`) | `GET /api/bookings?pilot_id=` |
| `LiveFlightTelemetry` | `LiveTelemetryFlight` | `GET /api/v1/telemetry/live` |
| `ACARSEvent` | `AcarsLogEntry` | `GET /api/v1/telemetry/acars/{callsign}` |
| `GuardAlert` | `GuardAlertOut` (`TASK-6.8`) | `GET /api/v1/guards/alerts` |

Fields the frontend must derive, because no endpoint returns them:

- `AvailableAircraft.nextRouteClaimed`: always `false` for `/fleet/available`, which already leaves out claimed aircraft.
- `LiveFlightTelemetry.stoppedMinutes`: `0` unless the flight is stopped. `/telemetry/live` does not report a duration yet.
- `ACARSEvent.level`: chosen from `event_type`.

Conventions:

- Instants are ISO 8601 UTC strings. `ACARSEvent.timestamp` is the exception: it is the UTC clock text shown in the console (`14:10Z`).
- Altitudes are in feet. `FlightTrackerHUD` takes flight levels, so divide by 100.
- Aircraft categories use the API's casing: `Widebody`, `Narrowbody`, `Cargo`, `Other`.
- Tests build data with the factories in `frontend/src/test/fixtures/opsFixtures.ts`, which return fixed timestamps and a new object on every call.

### 4.2 My Flight Dashboard (`/`, `TASK-7.1`)

The home page answers one question: what is the pilot flying next, and does anything need attention? From top to bottom:

1. **Guard banner** (`OperationalGuardBanner`): shown when `/v1/guards/alerts` has a `stopped_at_tod` or `takeoff_deadline_expired` alert for the pilot's assigned aircraft. A stopped flight takes priority. The takeoff alert exists from the moment of booking, so it is hidden once a leg is dispatched. Reminder and force-release buttons are left to the staff console (`TASK-7.10`).
2. **Assignment card** (`SelfAssignmentCard`): callsign, rank, flight hours, the claimed aircraft, and one or two legs with UTC times and a `StatusPill`.
3. **Summary** (`BentoGrid`): pilot flight hours, active VA flights, available aircraft.

| State | Card shows | Action |
| :--- | :--- | :--- |
| Nothing claimed or booked | Empty state | `Find Available Aircraft` to `/fleet` |
| Aircraft claimed, no booking | Aircraft only | `Book Route` to `/bookings`, `Hold to Release Airframe` |
| 1 or 2 legs booked | Aircraft and legs | `View Booking` to `/bookings`, `Hold to Release Airframe` |
| Booking request failed | Error message, never the empty state | `Try Again` |

Data rules:

- Guard alerts and the summary counts refresh every 60 seconds. Bookings refresh every 5 minutes with a single request, because `GET /bookings` also reconciles payouts for the whole airline.
- `GET /bookings` returns one row per leg. Rows for the same aircraft and `booked_at` form one booking. If a pilot has several, a dispatched one wins, then the earliest departure. `no_show` rows are ignored.
- Flight hours are the pilot's completed OryxOps bookings, the same rule as `hours_service.py`. Rank is derived from `grade`: 4 and up is Captain, 2 and up is First Officer, otherwise Pilot.
- A failed summary or guard request shows a dash or no banner. It never blocks the assignment card.

**Takeoff countdown (`TASK-7.2`)**

- `GET /bookings` returns `takeoff_deadline_at` (ISO 8601 UTC) on the first leg of a 2-leg booking while its takeoff monitor is open, otherwise null. The value comes from the monitor row, so it always matches what the takeoff guard enforces.
- The card shows `Takeoff required within 01h 42m`, rounded up to the minute. It is amber above 30 minutes and rose at 30 minutes or less, then reads `Takeoff deadline passed`.
- It is hidden for 1-leg bookings and once a leg is dispatched. The flight tracker dispatches a booking by itself after takeoff.

**Self-release (`TASK-7.2`)**

- `Hold to Release Airframe` needs a 1.5 second hold. Letting go earlier sends nothing.
- It calls `POST /v1/fleet/{registration}/release`, which also releases every booked leg on the aircraft. On success the card goes straight to the empty state, then bookings and fleet data are fetched again.
- On failure the assignment stays and the reason is shown. Data is fetched again here too, because the backend clears a stale local claim even when it answers 404.

---

## 5. Next Steps for Planning

When the UI component design system and showcase page are fully established and verified, a formal specification phase for the **OryxOps Core Backend & Oryxie Migration** will be launched, referencing the domain requirements laid out in this document.
