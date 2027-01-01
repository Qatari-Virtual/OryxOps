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
| **7. Stopped Aircraft Guard** | Background cron checks for stopped flights at TOD; sends Discord DM escalation warnings. | OryxGate detects and tracks the stopped flight; OryxOps shows it in the Guard Console and lets pilots take it over. |
| **8. Fleet Logs** | Writes audit entries to Discord channels and database. | Structured event log and ACARS audit trail viewable in web console. |
| **9. Parked Aircraft Guard** | Detects aircraft parked at gate $> X$ hours and auto-releases them. | OryxGate releases a claimed aircraft that has not taken off in time. |

---

## 3. Automated Guard State Machine

OryxGate watches every claimed aircraft and is the only service that enforces a time limit (OPS-2). It keeps one monitor per schedule, `takeoff` or `stopped`. OryxOps only reads them (`GET /monitors`) and passes on what staff do in the Guard Console.

The monitors run only while OryxGate has `MONITOR_ENABLED=true`.

```mermaid
stateDiagram-v2
    state "Takeoff monitor" as Takeoff {
        [*] --> monitoring: Aircraft claimed
        monitoring --> warned: Warned near the deadline
        monitoring --> resolved: Took off
        warned --> resolved: Took off
        monitoring --> unassigned: Time is up, or released
        warned --> unassigned: Time is up, or released
    }
    state "Stopped flight monitor" as Stopped {
        state "monitoring" as s1
        state "claimed" as s3
        state "resolved" as s4
        state "unassigned" as s5
        [*] --> s1: Stopped in the air
        s1 --> s3: Taken over
        s1 --> s4: Resumed or landed
        s3 --> s4: Landed
        s1 --> s5: Released
    }
```

- `monitoring` and `warned` are open: they show a countdown or an alert. Only takeoff timers move to `warned`, when a reminder is sent near the deadline; a stopped flight stays `monitoring` after a reminder.
- `unassigned` means that no crew is left.
- A stopped flight is not released after 15 or 30 minutes any more. Another pilot can take it over once it has been stopped for 6 hours.

### Key Operational Rules (MVP Scope)
0. **Staff Add Schedules, Pilots Pick Them:** `POST /api/v1/bookings` only accepts approved schedules added by staff, and never creates one. `POST /api/v1/fleet/{aircraft_id}/claim` does not enforce this yet: it also claims an aircraft without a schedule, and still accepts a route from the pilot.
1. **Available Aircraft Definition:** stopped aircraft, and aircraft on the ground with a route that has no crew (the rules of Oryxie's "See Available Flights").
2. **AP+ / TOD Stopped-Flight Takeover:** Pilots using Autopilot+ (AP+) often leave the simulator during cruise; if they do not return by Top of Descent (TOD), **OryxGate** explicitly flags the flight as `stopped`. Flagged aircraft trigger Discord alerts and become eligible for release/takeover so other pilots are not blocked.
3. **Takeoff Enforcement:** a pilot who books 1 or 2 legs must take off within OryxGate's limit, 6 hours at a hub and 12 elsewhere. Without a takeoff by then, OryxGate takes the crew off and OryxOps releases the whole booking.

4. **At Most 3 Aircraft per Pilot (`TASK-7.22`):** as in Oryxie, see section 3.0.

### 3.0 Limit on Aircraft Held at Once (`TASK-7.22`)

A pilot can hold at most `MAX_BOOKED_AIRCRAFT` aircraft (default 3, keep it the same as Oryxie). It applies to `POST /api/v1/fleet/{aircraft_id}/claim` and `POST /api/v1/bookings`, for staff too. Cargo claims and the takeover of a stopped flight are not limited.

- **What counts:** aircraft, not flights. An aircraft counts once if the pilot is crew of at least one of its flights still to be flown. The crew lists in Infinite Flight are the only record, read from OryxGate `GET /fleet/schedules?include_inactive=true`.
- **What does not count:** flights that are `InFlight`, `Diverted`, `Cancelled`, `Arrived` or `Completed`, and return legs. A return leg flies the leg before it (by `sequence`) the other way round. That leg may already be flown, which is why closed flights are read too.
- **The aircraft being claimed is left out,** so more legs can be added to one the pilot already holds.
- **Over the limit:** `409`, starting with `Booking limit reached` and naming the aircraft held. Nothing is claimed.
- **Schedules cannot be read:** refused with a message to try again (`429`, `502` or `504`). Oryxie lets the claim through when its schedule data is incomplete.
- **Two claims at once:** the pilot's `pilots` row is locked until OryxGate has the new crew. A second claim waits, or gets `503` if it waits too long. A claim made in Discord does not take this lock, and OryxGate can take up to 60 s to show it.
- `GET /api/v1/fleet/booking-limit` returns `{"limit": 3, "held": ["A7-ALA"]}` for the signed-in pilot. Available Fleet shows it.

### 3.1 Booking Creation Contract (`POST /api/v1/bookings`)

**Request:** `{ "schedule_ids": [11, 12] }`. These are `live_flight_schedule.id` values in flying order. The aircraft comes from the schedule.

**Validation (nothing is stored when any check fails):**

| Condition | Status |
| :--- | :--- |
| Zero or more than 2 `schedule_ids`, or the pilot has no Infinite Flight user ID | `400` |
| 2 schedules that are not consecutive: different aircraft, `leg1.arrival != leg2.departure`, leg 2 departs before leg 1 arrives, or the aircraft has another approved schedule in between | `400` |
| Schedule does not exist | `404` |
| A schedule is not approved, has already departed, or its departure time has passed | `409` |
| The first schedule departs more than `X - 1` hours from now (5 by default), for 1 leg as well as 2 | `409` |
| A schedule is already booked | `409` |
| Pilot already has an active booking, other than the one created by claiming this aircraft | `409` |
| The pilot already holds the most aircraft allowed (section 3.0) | `409` |
| The aircraft is claimed by another pilot, not parked, or not at the departure airport | `409` |
| OryxGate rejects the claim / fails / times out | `404` or `409` / `502` / `504` |

**Effects (one transaction, committed only after OryxGate accepts the claim):**
1. The airframe is locked to the pilot and claimed in OryxGate for the first leg.
2. Each schedule gets one `live_flight_bookings` row. Schedule times set by staff are never changed.
3. The claim starts the takeoff timer in OryxGate (OPS-2). OryxOps stores no deadline. The response and every page show the deadline of that timer (`timer_started_at + limit_hours`), for 1 leg as well as 2. Without a timer, `takeoff_deadline_at` is `null` and nothing is shown.

**Booking an aircraft the pilot already claimed (`TASK-7.13`):**
- Claiming an aircraft that has an upcoming schedule also creates a 1-leg booking for the pilot (departure pilot only). A new booking on the same aircraft replaces it: the old one becomes `released`. It is not replaced once dispatched.
- OryxGate accepts one crew per schedule, so the pilot's old schedule is released there right before the new one is claimed. The local lock stays with the pilot the whole time, so no other OryxOps pilot can take the aircraft in between.
- If a later step fails, the local claim and booking are left as they were and the old schedule is claimed again in OryxGate.

**Booking window:** OryxGate's timer starts with the booking, so a flight booked further ahead would be released before it departs. A flight therefore opens for booking `X - 1` hours before its departure; the last hour is for a late takeoff. This also keeps a flight weeks ahead from locking the aircraft for everyone flying it sooner.

**Enforcement:** OryxGate runs the only worker. It checks for a takeoff and releases the crew when the time is up; releasing an airframe closes its timer. OryxOps has no worker and reads or writes no `if_*` table.

**After an automatic release:** OryxGate cannot change our tables, so the local claim and bookings stay until someone needs them. Before bookings are listed or dispatched, and before a claim or booking, OryxOps asks OryxGate which monitors are `unassigned` (`GET /monitors`). Those bookings become `released`, unless their pilot is still crew of the schedule in `GET /fleet/schedules`: the monitor is then an old one and the booking is new. If OryxGate cannot answer, the booking stays and the aircraft counts as claimed.

**Who holds a flight:** guard alerts, reminders and force release go by OryxGate's crew. The local claim only counts when OryxGate cannot name the schedule.

**Configuration:** `TAKEOFF_DEADLINE_HOURS` (whole hours, minimum 2, default 6) only sets the booking window. OryxGate has two limits, 6 hours at a hub and 12 elsewhere; this must equal the shorter one.

**Response (`201`), the dispatch briefing:** `aircraft_id`, `registration`, `aircraft_icao`, `booked_at`, `takeoff_deadline_at` (null without a timer), `route` (whole booking, e.g. `OTHH-EGLL-OTHH`) and `legs[]`. The top-level `callsign`, `cruise_flight_level`, `ete_minutes`, `ete` and `block_fuel_kg` describe the first leg, the next flight to dispatch; `legs[]` repeats them for every leg.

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
   - **Call the database directly** only for OryxOps' own local operational tables: route schedules, 1-leg/2-leg bookings, and audit logs. Takeoff deadlines and guard alerts are not stored; they come from OryxGate's monitors.
3. **OryxOps WebApp (React 19 Frontend):**
   - User-facing minimal operations portal built on the Qatari Virtual Al-Annabi design system (`shadcn/ui` + Kokonut UI).
   - Consumes OryxOps backend endpoints (which proxy IF/telemetry via OryxGate and read local operational state from DB).

### 4.1 Frontend Domain Contract (`frontend/src/types/ops.ts`)

Sprint 7 pages and widgets share one set of domain types (`TASK-6.10`). They are the camelCase form of the Sprint 6 API models. The API sends snake_case, so each endpoint converts its response in one place (RTK Query `transformResponse`), never inside a component.

| Domain type | API model | Endpoint |
| :--- | :--- | :--- |
| `AvailableAircraft` | `AvailableAircraftOut` | `GET /api/v1/fleet/live` (entries with `trips`) |
| `ActiveBooking`, `RouteLeg` | `BookingOut`, one per leg (`bookingsApi`) | `GET /api/bookings?pilot_id=` |
| `LiveFlightTelemetry` | `LiveTelemetryFlight` | `GET /api/v1/telemetry/live` |
| `ACARSEvent` | `AcarsLogEntry` | `GET /api/v1/telemetry/acars/{callsign}` |
| `GuardAlert` | `GuardAlertOut` (`TASK-6.8`) | `GET /api/v1/guards/alerts` |

Fields the frontend must derive, because no endpoint returns them:

- `GET /fleet/live` serves both fleet pages. It fills `trips` following Oryxie and reads OryxGate (`/fleet/live`, `/fleet/stopped`, `/fleet/schedules`); the database only adds aircraft type, livery and route duration. A flight stopped in the air for 6 hours or more that nobody has taken over yet has one trip, its current flight. An aircraft on the ground has `trips`: a chain of connected routes with no crew, up to the first that reaches the hub or returns to where it started (usually 2 legs, cargo can be 4, at most 6). A chain that never gets back is not offered. Unlike Oryxie, cargo rotations are not split into pairs. Flying aircraft have none, and retired registrations (`A7BFC`) are left out.
- `POST /fleet/{registration}/claim` with `schedule_ids` adds the pilot to the crew of every leg of one offered trip, or of none. It writes no local booking. Before claiming, it asks OryxGate to move the trip directly below the assigned flights (`POST /fleet/aircraft/{registration}/schedules/reorder`, up to 60 s), as Oryxie does; if that fails, nothing is claimed. A rate limit of up to 35 s from OryxGate is waited out once; a longer one returns `429`.
- `POST /fleet/{registration}/takeover` checks the 6 hours and calls OryxGate's takeover, which replaces the flight's crew.
- `LiveFlightTelemetry.stoppedMinutes`: `0` unless the flight is stopped. `/telemetry/live` does not report a duration yet.
- `ACARSEvent.level`: chosen from `event_type`.

Conventions:

- Instants are ISO 8601 UTC strings. `ACARSEvent.timestamp` is the exception: it is the UTC clock text shown in the console (`14:10Z`).
- Altitudes are in feet. `FlightTrackerHUD` takes flight levels, so divide by 100.
- Aircraft categories use the API's casing: `Widebody`, `Narrowbody`, `Cargo`, `Other`.
- Tests build data with the factories in `frontend/src/test/fixtures/opsFixtures.ts`, which return fixed timestamps and a new object on every call.

### 4.2 Current Assignment Comes From Infinite Flight

A pilot's current airframe and route come from the live Infinite Flight crew assignment, read through OryxGate. OryxOps bookings are not the source of truth for it.

`GET /api/v1/fleet/my-assignment` (signed-in pilot):

1. Reads the pilot's `ifuserid`. If it is empty, returns `{"linked": false, "assignments": []}`.
2. Calls OryxGate `GET /api/v1/fleet/schedules` (active schedules) and keeps those whose `crew[].user_id` equals that ID.
3. Groups them by airframe, one assignment each, with all of that airframe's schedules as legs; the soonest takeoff deadline comes first. With two legs, the one that departs where the other arrives goes second. For an out-and-back pair this is ambiguous, so OryxGate's order is kept.
4. Adds details OryxGate does not return. Database use is limited to the two Crew Center reference tables:

| Field | Source |
| :--- | :--- |
| `aircraft_icao`, `aircraft_name`, `livery_name` | Crew Center `aircraft` row whose `ifliveryid` is the airframe's `livery_content_id` from OryxGate `GET /fleet/live` |
| `duration_seconds` | Crew Center `routes.duration` for the same `dep` and `arr`, preferring the row whose `fltnum` list holds the flight number |
| `origin_city`, `origin_country` (and `destination_*`) | `backend/app/assets/airports.csv` |

A detail that cannot be found is `null`; it never fails the request. Flight hours are not shown.

**Stopped:** `legs[].stopped` is true for the flight OryxGate `GET /fleet/stopped` lists for that airframe (the first leg if the flight is not named). It does not depend on `stopped_at_tod`, which is false whenever OryxGate could not read the track. A failed lookup never fails the request.

**When it stopped:** `stopped_since` comes from OryxGate, which takes it from the last point of the flight's recorded track, so it is when the aircraft stopped and not when an AP+ pilot left. A flight still cruising on AP+ is reported flying, not stopped. OryxOps does not adjust either.

**Takeoff time:** `legs[].takeoff_at` (ISO 8601 UTC) comes from OryxGate `GET /pilots/{if_user_id}/flights`: the pilot's active flight that has taken off, matched to the leg by origin and destination. It is `null` otherwise, and a failed lookup never fails the request.

**Takeoff deadline (`TASK-7.2`):** `takeoff_deadline_at` (ISO 8601 UTC) is `timer_started_at + limit_hours` of the open takeoff monitor in OryxGate for one of the legs' schedule IDs, the earliest if two have one. It is `null` without such a monitor or when OryxGate cannot answer.

```json
{
  "linked": true,
  "assignments": [
    {
      "aircraft_id": "c1f1076b-...",
      "registration": "A7-APA",
      "aircraft_icao": "A35K",
      "aircraft_name": "Airbus A350-1000",
      "livery_name": "Qatar Airways",
      "takeoff_deadline_at": null,
      "legs": [
        {"schedule_id": "7df...", "callsign": "QTR101",
         "origin_icao": "OTHH", "origin_city": "Doha", "origin_country": "QA",
         "destination_icao": "EGLL", "destination_city": "London", "destination_country": "GB",
         "duration_seconds": 25200}
      ]
    }
  ]
}
```

OryxGate errors return `502`, timeouts `504`. Schedules have no departure or arrival times.

The backend runs no background sync against Infinite Flight: the former 60 s tracking loop is removed. Legacy on-demand endpoints (`/infinite-flight/*`, `/tracking/*`, schedule auto-sync) still call Infinite Flight directly and are due for retirement.

---

**Unassigning (`POST /api/v1/fleet/{registration_or_id}/release`).** OryxGate decides; the local database is not required.

1. Asks OryxGate `GET /fleet/schedules` for the airframe and keeps the schedules whose crew holds the pilot's `ifuserid`.
2. Releases each of them through OryxGate, so both legs go.
3. A pilot who is neither on that crew nor holds the local claim gets `403`. Another pilot's local claim also gets `403`.
4. Local cleanup follows: the claim and bookings, if the aircraft has a `live_aircraft` row. A missing row is not an error. OryxGate closes its own takeoff monitor.

## 5. Next Steps for Planning

When the UI component design system and showcase page are fully established and verified, a formal specification phase for the **OryxOps Core Backend & Oryxie Migration** will be launched, referencing the domain requirements laid out in this document.

## Live Fleet overview (TASK-7.6)

`GET /api/v1/fleet/live` lists every airframe (retired ones left out). Live Fleet shows them all, view only; Available Fleet shows those with `trips`.

- **Live state and schedules** come from OryxGate (`/fleet/live`, `/fleet/stopped`, `/fleet/schedules`). The airport of a parked aircraft is the nearest airport (within 10 km) to its last position. A hangared aircraft (`is_hangared`) may have no position (`telemetry: null`); it is then at OryxGate's `next_departure_icao`, where its next flight leaves from, so waiting aircraft stay on the Fleet Tracker. With neither, pages say `Virtual hangar` and it is not on the map.
- **Position:** on the ground it is `hub` or `away`; in the air `inbound` when the current flight ends at its hub, `outbound` when it starts there, else `enroute`. Hubs are per registration, as in Oryxie.
- **Time on the ground:** OryxGate `on_ground_since`.
- **Claim not yet flown:** OryxGate's open takeoff monitors (`GET /monitors`). The deadline is `timer_started_at + limit_hours`, as OryxGate enforces it. Without a monitor no time is shown.
- **Who booked:** schedule crew from OryxGate, shown as the Crew Center callsign and name matched on the Infinite Flight user id.
- **Departure times:** Infinite Flight schedules have none, so the takeoff deadline is the only "when".

## Fleet Tracker (TASK-7.16)

- `GET /fleet/live` also gives each aircraft `latitude`, `longitude`, `altitude`, `ground_speed`, `heading`, and each flight `departure_position` and `arrival_position` as `[longitude, latitude]`.
- `GET /fleet/paths` gives the `plan` (`[longitude, latitude]` points) of every airborne aircraft, read from OryxGate at most 5 at a time. A flight whose plan cannot be read gets an empty list. `flown` is each one's recorded track since takeoff (OryxGate `GET /flights/{id}/route`), ending at its position; a hole of over 100 NM is bridged only above 10,000 ft; a flight on AP+, which is not in multiplayer, is read by its aircraft id.
- The tracker's views: `mine` has a flight crewed by the signed-in pilot, `all` is every aircraft, `available` has an open trip. The view is in the URL; without one it opens `mine` if the pilot has a flight, else `all`, and polling never changes it or moves the map.
- One state per aircraft, first match: stopped, flying, waiting (on the ground with a crewed next flight), available (open trip), parked.
- Clicking an aircraft on the tracker opens its card there; Live Fleet (`?aircraft=`) opens from the registration on the card. This replaces issue #150's click-through and touch behavior.
- Aircraft with no known position are not drawn and have no list on the tracker; they are on Live Fleet.

## PIREP from My Flights (TASK-7.25)

- A flight completed in the last 72 hours is a card on **My Scheduled Flights** (above the bookings) and under the Fleet Tracker's **My Flights**, those still to file first: registration, departure and arrival, `Completed`, and a **PIREP** button between the two airports. Once the pilot's PIREP is in (pending or accepted) the card says `Filed`.
- The button opens a summary of what will be filed: flight number, date, total time, and per pilot the share and multiplier. There is nothing to select or edit; one action files it.
- A flight started by one pilot and landed by another is on both pilots' lists, and one filing covers both.
- The rules are OryxGate's (#115). `GET /api/v1/fleet/pireps` and `POST /api/v1/fleet/pireps` take the pilot from the session, so a pilot only sees and files their own flights.
- A flight with no route or time in the log has no button; staff add it in Crew Center. A diversion is filed with the airport the log names.

## Hiding completed flights (TASK-7.26)

- A completed flight can be hidden before its 72 hours are up: **swipe** the card sideways on a touch screen, or press the **X** on it with a mouse. The X stays reachable by keyboard and screen reader on touch screens.
- While a card is swiped, a soft red card with a delete icon and `Swipe to hide` slides in after it, a small gap between the two. Let go past the threshold and the card flies off; sooner and both slide back.
- Completed flights sit under their aircraft, with its registration and picture: under the booking while it is held, otherwise in a group of its own above the bookings (on **My Flights**, after what is airborne). On the tracker a folded booking shows only the flights still to file.
- When a group of its own has no flight left, the aircraft **flies out to the left**, the rest fades, and what is below **slides up**. Reduced-motion settings skip the animation.
- **Undo** is offered for eight seconds after. Hiding does not file or delete anything.
- The hidden flight IDs are kept in the browser, per pilot, and apply to both pages. Another device still shows them.
- A hidden flight does not count towards the number on **My Flights**.
