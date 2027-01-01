# Staff Operations Spec (TASK-8)

> **Status:** TASK-8.1 approved and implementing; the later TASK-8 pages (planner, statistics, analytics) are framed here and specified in their own issues when they start.
> **Tracking issue:** #194. **First page:** #187 TASK-8.1 Operations Board.
> **Read together with:** [ui-patterns.md](ui-patterns.md) (layout and components), [access-control-spec.md](access-control-spec.md) (who may open these pages).

Staff run the Live Fleet, but the day's operation is spread over the pilot pages. The Staff Operations pages give them one place to see what needs attention, one place to schedule routes, and one place to study routes, aircraft and pilots over time.

Decided in #194:

- All staff may publish schedules.
- A chain that never returns to the hub is warned, not blocked.
- Schedules can be timeless or timed.
- Fleet statistics come from the Infinite Flight flight log on request; PIREPs cover everything else. Infinite Flight data is not stored.

## 1. Navigation and access

- A `Staff Operations` sidebar group, after Cargo and before the Guard Console group, shown when `is_staff` is true. Like the Cargo group it has a small label that collapses away with the sidebar.
- First item: `Operations Board` (`/staff/ops`), icon `RiDashboard3Line`. TASK-8.2 (Schedule Planner), 8.5 (Route Analytics) and the other later pages join this group; nothing else about the group changes when they do.
- The page and every Staff Operations endpoint are behind `StaffRoute` / `get_current_staff` (see [access-control-spec.md](access-control-spec.md)).
- No page calls Infinite Flight or touches real databases directly: all live data comes through OryxGate, all lookups through OryxOps' own tables.

## 2. API: `GET /api/v1/staff/operations`

One request returns the whole board: the OryxGate live fleet joined with the OryxGate fleet schedules and the Crew Center aircraft types, plus PIREP dates and one setting. `get_current_staff` guards it; an OryxGate outage is `502 Bad Gateway` (timeout `504`), never an empty fleet.

```jsonc
{
  "summary": {
    "aircraft_total": 48, "available": 31, "flying": 6, "stopped": 2,
    "without_routes": 4, "open_legs": 130, "claimed_legs": 18
  },
  "aircraft": [
    {
      "registration": "A7-ALA", "aircraft_icao": "A359", "aircraft_name": "Airbus A350-900",
      "livery_name": "Qatar Airways", "manufacturer": "Airbus", "category": "Widebody",
      "state": "ground", "position": "hub",
      "airport": { "code": "OTHH", "city": "Doha", "country": "QA" }, "is_hangared": false,
      "open_legs": 5, "claimed_legs": 2,
      "crew": ["QRV007", "QRV009"],
      "next_leg": {
        "schedule_id": "7df1...", "flight_number": "QTR183",
        "departure": "OTHH", "arrival": "EGLL",
        "departure_city": "Doha", "departure_country": "QA",
        "arrival_city": "London", "arrival_country": "GB",
        "crew": ["QRV007"], "scheduled_departure": null
      },
      "flags": ["needs_bookings"],
      "days_since_last_pirep": 3
    }
  ],
  "today_legs": [
    {
      "registration": "A7-ALA", "schedule_id": "7df2...", "flight_number": "QTR201",
      "departure": "OTHH", "arrival": "OMDB", "scheduled_departure": "2026-12-30T14:05:00Z",
      "crew": [], "needs_bookings": true
    }
  ]
}
```

### 2.1 Rows

Every fleet aircraft appears exactly once (registered, not retired), sorted with the most urgent flag first and otherwise by registration. `open_legs` counts the legs still to be flown (`round_trips.open_queue`), `claimed_legs` the ones among them with crew. `crew` lists the callsigns (IFC username when the pilot has no OryxOps row, `Unknown pilot` when neither is known) holding any open leg, in queue order. A crew member the board cannot name still counts as crew: the leg is claimed, not `Unclaimed`. `next_leg` is the first open leg; `scheduled_departure` is set on it only for timed legs. `days_since_last_pirep` is whole days since the newest PIREP on this airframe. A PIREP belongs to an airframe when its `flightnum` matches the registration, compared upper case with hyphens removed (`A7-ALA` and `a7ala` are the same airframe). Only accepted PIREPs count (`status` 1, Approved). It is `null` when no PIREP matches. The aircraft type is not used, so two airframes of one type never share a date.

### 2.2 Flags, most urgent first

| Flag | Key | Meaning |
| :--- | :--- | :--- |
| Stopped | `stopped` | The aircraft is stopped in the air; the row links to the Guard Console. |
| Chain broken | `chain_broken` | The first open leg does not start where a ground aircraft stands, or two queued legs do not connect. A first leg already in progress (`InFlight`, `TaxiingToParking`, `TaxiingToRunway`) that ends where the aircraft now stands has been flown, so only the connections after it are checked. |
| No routes | `no_routes` | The queue has no open leg. Needs scheduling. |
| Needs bookings | `needs_bookings` | There are open legs but no crew on any of them, or an uncrewed timed leg departs within the next 24 hours. The 24 hours are measured from now in UTC, so they run past midnight. |
| Few routes | `few_routes` | Fewer open legs than `ops_few_routes_threshold` (a `live_settings` row, default 2), but at least one. |

A row carries all flags that apply, in this order; rows sort by their most urgent flag. A ground aircraft whose position is unknown is never flagged `chain_broken` for it.

### 2.3 Timed legs (OryxGate #107, not yet released)

OryxGate fleet schedules gain `is_timeless`, `scheduled_departure_utc` and `scheduled_arrival_utc`. OryxOps treats all three as optional on `OrganizationScheduleData` today, so an older gateway simply never sends them. `today_legs` holds the timed legs departing today (UTC) in time order, each with its crew (empty means `Unclaimed`). A timed leg departing within 24 hours with no crew has `needs_bookings: true`, and its aircraft row carries the `needs_bookings` flag (2.2) even when other legs are crewed. A crewed leg with an unresolved member is not `Unclaimed`. Until OryxGate #107 ships the list stays empty and the page hides the section; nothing else on the board waits for it.

### 2.4 Cost and polling

The board reads the same OryxGate cached feeds as the pilot pages and no faster: the page polls once a minute, matching the gateway's cache lifetime. No endpoint forces a refresh.

## 3. Page: Operations Board (`/staff/ops`)

Follows [ui-patterns.md](ui-patterns.md) exactly: `Page`, `Section` and `Stat`, the standard row, colored text with Remix icons instead of badges, skeletons while loading, one sentence and a `Retry` button on failure. The table is dense, so the page passes `Page` a wider `className`. Icons: `RiDashboard3Line` (navigation), `RiAlertLine` (attention flags), `RiCalendarScheduleLine` (scheduling and timed legs). No emojis.

- **Summary numbers** (`Stat` row in one `Card`): aircraft total, available (on ground), flying, stopped, without routes, open legs, claimed legs.
- **Filters:** a flag select (All flags plus the five flags), aircraft type and category (Widebody, Narrowbody, Cargo) selects, registration search (`ShimmerInput`). Long lists use `ui/select` (see [ui-patterns.md](ui-patterns.md) section 5), not tabs.
- **One row per aircraft:** registration, type, where it stands (and `Virtual hangar` when hangared), state, open and claimed leg counts, the next open route with its scheduled departure when timed, crew, days since last PIREP, then the flags. Routes (the next route and the Today legs) use `components/ops/Airport.tsx`: departure left, arrival right and mirrored, with the city and flag. The one action per row opens the aircraft on Live Fleet (`/live-fleet?aircraft=<registration>`), which expands and scrolls to it. Available Fleet lists only aircraft with claimable trips, so it cannot show a flying, fully crewed or route-less aircraft. `Plan routes` joins the row when TASK-8.2 exists.
- **Today:** the timed legs list, one line per leg in a `Card` (`divide-y`): departure time, flight, registration, route (`Airport.tsx`), crew or `Unclaimed`, flagged when it needs bookings. The section is left out when the gateway has no times (#107) or nothing departs today.

## 4. Tests

- Backend (`backend/tests/test_staff_ops.py`): staff-only access; one row per aircraft with open and claimed counts; one test per flag; the flag threshold setting; flag urgency ordering; summary numbers; OryxGate outage and timeout mapping; `today_legs` empty without timed fields and filled with ordering and `needs_bookings` with them; days since last PIREP per airframe (registration matching in upper case without hyphens, accepted PIREPs only in the query, no type sharing); an in-progress first leg that landed where the aircraft stands (no chain flag, connections still checked); a crewed leg with an unresolved member (claimed, `Unknown pilot`); the 24-hour `needs_bookings` window across midnight UTC with a frozen clock.
- Frontend (`frontend/src/pages/__tests__/OperationsBoard.test.tsx`): summary numbers and rows render; each flag renders on the right row; the stopped row links to the Guard Console; the Open link goes to Live Fleet; routes show both airports and cities; filters narrow the list; the outage shows an error with `Retry`; the Today section is hidden without timed legs and ordered with `Unclaimed` and `Needs bookings` with them; `Layout.test.tsx` covers the new sidebar group.

## 5. Schedule Planner (TASK-8.2, #188)

Page `/staff/planner` (`?aircraft=<registration>` preselects), sidebar `Schedule Planner` (`RiRouteLine`), behind `StaffRoute`. Every staff member may publish. Cargo aircraft are planned in the cargo flow and answer `409` here.

### 5.1 API (`/api/v1/staff/planner`, `get_current_staff`)

| Endpoint | Purpose |
| :--- | :--- |
| `GET /{registration}` | Aircraft (type, position, hubs), its open queue, and the routes its type may fly |
| `POST /{registration}/legs` | Publish a chain |
| `PUT /{registration}/legs/{schedule_id}` | Change the times of an open leg (both times, or neither for timeless) |
| `POST /{registration}/legs/{schedule_id}/move-up` | Move an open leg one place earlier |
| `DELETE /{registration}/legs/{schedule_id}` | Delete an open leg |

- **Routes** are the `routes` rows linked in `route_aircraft` to the aircraft's Crew Center type row (matched by livery, as on the board). Each carries flight numbers, airports with city and country, `duration` in seconds, `codeshare`, `featured`, and from accepted PIREPs on the same city pair `times_flown` and `last_flown`.
- **Open leg:** no crew and not in progress. Only open legs can be changed, moved or deleted (`409` otherwise). Delete never forces. A move that would pass a claimed leg is `409`.
- **Publish body:** `{ "known_schedule_ids": [...], "legs": [{ "route_id", "callsign", "departure_utc" }] }`, 1 to 12 legs. `departure_utc` null means timeless; a timed leg's arrival is the departure plus the route duration. Every `route_id` must be allowed for the type, otherwise `422` and nothing is published. Timed legs are published in time order; timeless legs keep their places.
- **No duplicates on retry:** `known_schedule_ids` is the queue the planner saw before the first attempt, plus legs reported as added since. A queued leg outside that list with the same callsign, airports and departure is taken to be the requested one and is not created again (`already_there`).
- **Result:** one entry per requested leg, `created`, `already_there` or `failed` (with `detail`; a leg the gateway did not attempt says so), and `warnings`. A chain that does not connect or does not end at a hub is warned, never blocked. `round_trips.py` offers pilots only chains that get back.
- Gateway errors: `404`, `409`, `422` pass through; timeout `504`; anything else `502`.
- Who added, moved, changed or deleted which leg is written to the application log.

### 5.2 Page

Aircraft select; its type, position and hub; the current queue (claimed and flying legs read-only; open legs have `Move up`, times, and hold to delete). Then the route list, starting from where the chain ends (switchable to all departures), filtered by destination, maximum duration, codeshare and featured. The chain: callsign (the route's first flight number, editable), optional UTC departure with arrival filled from the duration, reorder, remove, `Add return` when the reverse route is allowed, and a turnaround setting that times the legs that follow a timed one. Warnings for disconnected legs, not ending at a hub, and overlapping times. `Publish` keeps failed legs in the chain for retry.

## 6. Analytics pages (TASK-8.5 #191, 8.7 #193, 8.6 #192)

`/staff/analytics/routes`, `/pilots` and `/aircraft`, behind `StaffRoute`, in the sidebar group (`RiBarChart2Line`, `RiTrophyLine`, `RiGridLine`). Each has a period switch (with custom dates) and filters for aircraft type, operation, codeshare and airport. Figures and counting rules are [staff-statistics-spec.md](staff-statistics-spec.md).

### 6.1 Added endpoints (`/api/v1/staff/stats`, `get_current_staff`)

| Endpoint | Returns |
| :--- | :--- |
| `GET /aircraft-types` | Types that accepted PIREPs were filed with |
| `GET /routes/airport-weekday` | The 15 busiest departure airports, flights per weekday (Monday first) |
| `GET /routes/detail?departure&arrival` | Flights per day, aircraft types and top pilots of a city pair, both directions |
| `GET /pilots/inactive` | Pilots who flew in the previous period and not in this one |
| `GET /pilots/{id}/detail` | Callsign, name, flights per day, favourite routes (both directions as one) and aircraft types. No other account data |
| `GET /aircraft/pirep-days` | Flights and credited hours per fleet aircraft per date, from PIREPs |
| `GET /aircraft/{registration}/flights` | The last 25 entries of its Infinite Flight flight log, pilots by callsign. `no-store`; failures answer `503` without the gateway's text |

`GET /api/v1/staff/planner/route-aircraft?departure&arrival` lists the aircraft whose type may fly a city pair; `Schedule this route` opens the planner with them.

### 6.2 Pages

- **Route map** (`/staff/route-map`, full screen like the Fleet Tracker: a side panel on desktop, a bottom sheet with foldable filters on phones): city pairs (both directions as one line, OTHH named first, with the split shown and a planner link for each direction) as great-circle lines, thicker and coloured by how often they were flown (green for the least, gold, then burgundy for the busiest of those shown, with a key in the panel), filtered by the page's period and filters. With a UTC departure window (may cross midnight) it reads the flight log (`GET /routes/map?source=if_flight_log&hour_from&hour_to`), 180 days at most; without one it reads PIREPs, which record no time. At most 300 routes; click a line or a row of the list to pick one, which shows its flights, distance and planner links.
- **Routes:** top and least flown (10 each, CSV), flights per day against the previous period (periods up to a year), departures by airport and weekday, route detail.
- **Pilots:** top 100 by flights, hours, routes or aircraft types, newly active, stopped flying, and a pilot's activity by day.
- **Aircraft:** source is the flight log, or PIREPs (needed beyond 180 days). Aircraft by day coloured by hours, departures by weekday and UTC hour (flight log only), leaderboard, comparison by type, recent flights (flight log only). Source, data start, fetch time and missing aircraft are shown. Unknown figures are blank, never zero.
- **Infinite Flight figures** are dropped when the page is left and read again at `expires_at`. No export.
- **Charts:** shadcn `chart` (Recharts) with a table view; heatmaps are tables of focusable cells in one hue that scroll sideways with the row label kept in view.

### 6.3 Review rules (planner)

- One publish per aircraft runs at a time. After a gateway timeout, publishing for that aircraft answers `409` for 90 seconds, because OryxGate may still be creating the legs.
- Past departures are refused. Cargo and untyped aircraft are refused for publish, retime, move and delete.
- Overlaps with timed legs already queued are warned.
- Timed legs show their departure on Live Fleet, Available Fleet and My Scheduled Flights.

### 6.4 Fleet state split and usage insights (TASK-8.8, #211)

Infinite Flight data, and totals calculated from it, are only cached, never stored (staff-statistics-spec.md §1.8). So there is **no history of fleet states**: stopped, waiting and parked time over past periods is not known.

**Aircraft page**

- **Fleet right now** (either source): the live fleet read when the page opens, one bar split into the Fleet Tracker's five states (`--state-*`), each with its icon, name, count and share. Fleet-wide; the page's filters do not apply.
- **Flying and on the ground** (flight log only, PIREP hours are not block hours): from the `aircraft/by-day` figures already on the page. Per day, week (from Monday) or month, the share of fleet time flying and on the ground, hours flown per aircraft per day, and a table. A day is 24 hours per aircraft, today only the hours elapsed (UTC). A flight counts on the day it took off; flying is capped at the time available per aircraft and bar. Unknown aircraft-days are left out of both.
- **Where to improve:** aircraft with no flights in the whole period and, when there are several types, the least used type.
- The aircraft type filter narrows the aircraft counted. With an airport, operation or codeshare filter the last two are replaced by one sentence, because filtered-out flying would read as ground time.

**Pilot page** (from the 100 pilots with most hours, said on the page when there are more)

- **To reward:** three with most hours, three with the biggest increase in flights, and the newly active.
- **To encourage:** pilots with at least two flights the period before who now have half as many or fewer. Those with none stay under `Stopped flying`.
- A line says when pending PIREPs may still change the figures.

## 7. Extension points

Later TASK-8 pages reuse, without changing them: the `Staff Operations` sidebar group, `StaffOpsApi` (`store/api/staffOpsApi.ts`, `injectEndpoints` per domain), the flag vocabulary of 2.2, and this document's API conventions (snake_case, ISO 8601 UTC, `502`/`504` gateway errors). TASK-8.2 adds `Plan routes` to the row; the statistics pages add their own endpoints under `/api/v1/staff/`.
