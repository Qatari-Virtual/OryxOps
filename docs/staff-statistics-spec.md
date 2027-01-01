# Staff Statistics API Spec — PIREP Source (`TASK-8.4`, part of #190)

> **Status:** Approved for implementation (#190 / TASK-8.4, tracking #194). §1–§7 describe the PIREP
> source; §8 the flight-log source.
> **Scope:** Staff statistics from accepted PIREPs (periods, route ranking, never/least flown routes,
> flights per day, pilot leaderboard, aircraft utilisation, filters, paging, CSV) and the live-fleet
> figures from the Infinite Flight flight log
> ([Qatari-Virtual/OryxGate#108](https://github.com/Qatari-Virtual/OryxGate/issues/108), §8).
>
> **Access control:** every endpoint is staff only via `get_current_staff`
> (`docs/access-control-spec.md`, `staff_roles` SSOT). Routes live under `/api/v1/staff/stats`.

---

## 1. Data sources and honesty rules

### 1.1 Source

| Source key | Label | Available | Notes |
| :--- | :--- | :--- | :--- |
| `pireps` | Accepted PIREPs | now | Aggregated in SQL from OryxOps' own `pireps` table. |
| `if_flight_log` | Infinite Flight flight log | now (needs OryxGate #108 deployed) | §8. Calculated on demand, in-memory cache only, never stored. |

Every response names its `source`, the date the data starts (`data_starts_on`: the earliest
accepted PIREP date in the database, `null` when none), and whether it is `complete`.
For the PIREP source `complete` is `false` while any **pending** PIREP (`status = 0`) exists
inside the current or previous period window — those may still be accepted and change the
figures. Rejected PIREPs (`status = 2`) are never counted and do not affect completeness.

### 1.2 Only accepted PIREPs count

All figures use `pireps.status = 1` (accepted) only. Pending (`0`) and rejected (`2`) rows are
excluded everywhere, and `complete = false` warns about pending rows in the window.

### 1.3 Flight hours are credited hours, not block hours

`pireps.flighttime` is stored in **seconds** with the VA multiplier already applied:

- OryxOps writes it multiplied: `booking_service.complete_booking` stores
  `int(minutes * 1.5 * 60)` per pilot, and each pilot of a dual-pilot flight stores half the
  flight (`multi = "1.5"`).
- Crew Center rows (filed by Oryxie and by the cargo web flow through OryxGate) are written by
  the Crew Center PHP backend from an `HH:MM` duration with the multiplier named in
  `pireps.multi` applied (Oryxie resolves 1.5x/2x "lifts" per pilot).
- Both readers agree on seconds: `hours_service.py` divides by 3600, Oryxie's
  `pireps_model`/`pirep_validation_service` treat the column as seconds, and
  `booking_service.approve_booking_pireps` divides by 60 for minutes.

Because the multiplier is baked in at write time, and `multi` is unreliable for undoing it
(a multiplier *name* like `"Event"` for Crew Center rows, `"1.5"` for OryxOps rows) and the
dual-pilot 50/50 split is unmarked, real block hours are **not recoverable** from this table.
Every hour figure is therefore named `credited_hours` and labelled:

```json
"hours_unit": "credited_hour",
"hours_note": "pireps.flighttime is stored in seconds with the VA multiplier already applied (OryxOps writes 1.5x, halved per pilot on dual-pilot flights); these are credited hours, not block hours."
```

### 1.4 A two-pilot flight counts once per route, once per pilot

PIREP rows do not carry a flight id, and no column is added for one. A **flight** is therefore an identity group `(flightnum, departure, arrival, date)` among
accepted PIREPs, counted as follows:

- **Generic flight numbers never merge.** `CM` (the manual EFB placeholder), `FLEET`
  (Oryxie's unknown-frame placeholder) and blank/`NULL` flight numbers identify no specific
  flight: each such row is its own flight, even on the same route and date. Two pilots filing
  `FLEET` on the same day and route flew two flights, not one.
- **Specific identities merge a shared flight, not repeat filings.** An identity group counts
  the **maximum rows filed by a single pilot** in it: a dual-pilot filing (one row per pilot,
  same flight number, route and date) is **one** flight for route, aircraft and per-day
  figures, while a pilot who files the same flight number on the same route and date twice
  flew **two** flights.
- **The pilot leaderboard counts filed rows**: every accepted row a pilot filed is one of
  their flights (one row each for the two pilots of a shared flight, one row per repeat
  filing).
- Credited hours sum **all rows** of a flight (the two halves of a dual-pilot flight add back to
  the full credited duration).
- Two pilots filing the same *specific* flight number for two different actual flights on one
  date cannot be told apart.

### 1.5 Cargo vs passenger

The `pireps` table has no cargo flag. Cargo flights are identified by their documented callsign
conventions (`docs/cargo-pirep-and-multileg-spec.md`, `cargo_dispatch_links.py`):
`flightnum` (trimmed, upper-cased) starts with `QC` (e.g. `QC002 A7-BFA`) or `QTR8`
(the default `QTR8<manifest_id>`, e.g. `QTR8012`). `operation=passenger` is everything else,
including rows with a `NULL` flight number.

### 1.6 Codeshare attribution

`routes.codeshare` (`0` = own, non-zero = codeshare) is the only codeshare flag with trustworthy
semantics (`aircraft.codeshare` defaults to `1` in the schema and is not used by any OryxOps
code; it is out of scope here). A PIREP is **codeshare flying** when any `routes` row with
`codeshare != 0` matches its `(departure, arrival)` city pair. PIREPs on pairs without any
codeshare route row are own flying; PIREPs on pairs with no route row at all are unscheduled
flying and count as own.

### 1.7 Aircraft utilisation matches registrations in `flightnum`

Fleet PIREPs store the airframe in `pireps.flightnum`: booking PIREPs write the live fleet
registration (or `CM`), Oryxie fleet PIREPs write the frame name (or `FLEET`), cargo PIREPs write
`QC<manifest digits> <registration>`. A PIREP belongs to a `live_aircraft` row when the trimmed,
upper-cased `flightnum` equals the registration or ends with `"<space><registration>"`
(matching the cargo callsign form). PIREPs matching no live registration (retired frames, `CM`,
`FLEET`) are reported separately in `unmatched` and never dropped silently.
**No `if_aircraft_id` / `if_flight_id` columns are added or queried.**

### 1.8 Infinite Flight data rules

This part aggregates only OryxOps' own database, so the Infinite Flight usage and data rules are
not directly in play. The `if_flight_log` source follows them strictly (calculate
when asked, in-memory cache at most 1 hour, no database/file/log of flight-log data, no
background jobs) — see §8. CSV export exists for PIREP figures
only.

---

## 2. Periods

All dates are UTC. Weeks start Monday. The API resolves the period from the current UTC date
(`period` parameter); `custom` takes explicit `from`/`to` dates.

| `period` | Start | End |
| :--- | :--- | :--- |
| `this_week` | Monday of the current UTC week | today |
| `last_7_days` | today − 6 days | today |
| `this_month` | first day of the current UTC month | today |
| `last_30_days` | today − 29 days | today |
| `last_90_days` | today − 89 days | today |
| `year` | January 1 of the current UTC year | today |
| `custom` | `from` (required) | `to` (required, `from <= to`) |

Default: `last_30_days`.

**Custom range guard rails** (both answered with `400`): `from` must not be before
`VA_FIRST_YEAR` (2019, the VA's first recorded flying year — one constant in
`backend/app/services/statistics.py` to adjust if the archive goes back further; without this
guard year-1 dates overflow the previous-period arithmetic), and the range must not exceed
`MAX_CUSTOM_RANGE_DAYS` (731 days — two years, leap-inclusive) so per-day figures stay bounded.

**Previous period (comparison):** every response also carries the figures of the previous
period, defined uniformly as **the equal-length window immediately before the current one**:
`length = end − start + 1` days, `prev_start = start − length`, `prev_end = end − length`.
This keeps comparisons like-for-like (week-to-date compares to the same weekdays last week,
month-to-date to the same number of days a month earlier, year-to-date to the same dates last
year) instead of comparing a partial period against a full one.

Period resolution is a pure function (`resolve_period`) so week and month edges are directly
testable, including the Sunday→Monday rollover and the first/last day of a month.

---

## 3. Endpoints

All endpoints: `GET`, staff only (`get_current_staff`), prefix `/api/v1/staff/stats`.
Shared query parameters:

| Parameter | Type | Default | Meaning |
| :--- | :--- | :--- | :--- |
| `source` | `pireps` \| `if_flight_log` | `pireps` | Data source (§8 for the flight log); anything else answers `400`. |
| `period` | §2 label | `last_30_days` | Period selection. |
| `from`, `to` | ISO date | — | Required for `period=custom`. |
| `aircraft_type_id` | int | — | PIREP's recorded aircraft type (`pireps.aircraftid`). Cargo and Oryxie fleet PIREPs all record type 11 ("ROTW (or Events)"). |
| `airport` | ICAO | — | Departure **or** arrival equals the airport. |
| `operation` | `all` \| `passenger` \| `cargo` | `all` | §1.5. |
| `codeshare` | `all` \| `own` \| `codeshare` | `all` | §1.6. On route figures it filters the `routes` rows themselves. |
| `format` | `json` \| `csv` | `json` | `csv` streams the full filtered result (all rows, not one page, capped at 10 000 rows) as `text/csv; charset=utf-8` with a BOM for Excel, `Content-Disposition: attachment`. Any string cell that could start a spreadsheet formula (beginning with `=`, `+`, `-`, `@`, tab or CR) is prefixed with a leading apostrophe so Excel can never execute user data (CSV injection). |
| `page` | int ≥ 1 | `1` | Page number. |
| `page_size` | int 1–100 | `20` | Rows per page. |

Envelope (JSON), identical fields on every figure:

```json
{
  "source": "pireps",
  "source_label": "Accepted PIREPs",
  "data_starts_on": "2019-05-01",
  "complete": false,
  "fetched_at": null,
  "hours_unit": "credited_hour",
  "hours_note": "...",
  "period": { "label": "last_30_days", "start": "2026-12-01", "end": "2026-12-30" },
  "previous_period": { "label": "last_30_days", "start": "2026-11-01", "end": "2026-11-30" },
  "filters": { "aircraft_type_id": null, "airport": null, "operation": "all", "codeshare": "all", "order_by": null },
  "page": 1, "page_size": 20, "total": 3, "total_pages": 1,
  "items": [ ... ]
}
```

`fetched_at` is `null` for the PIREP source; the flight-log source sets it so clients can
expire its derived results (§8).

### 3.1 `GET /api/v1/staff/stats/routes/ranking`

Most-flown city pairs. Both directions of a route are one item: `departure` is OTHH, else the
first code A to Z, and `return_flights` is how many of `flights` went from `arrival` to
`departure`. Route rows of either direction count for `scheduled`, `codeshare`, `route_ids` and
`route_numbers`. `flights` counts distinct `(flightnum, departure, arrival, date)`
identities (§1.4); `pilots` counts distinct pilots.

Item fields: `departure`, `arrival`, `flights`, `return_flights`, `credited_hours` (1 decimal),
`pilots`, `prev_flights`, `prev_credited_hours`, `prev_pilots`,
`scheduled` (any `routes` row for the pair), `codeshare` (any codeshare `routes` row),
`route_ids` (list), `route_numbers` (list of raw `routes.fltnum` strings, which may themselves
be comma-separated callsign lists).

Order: `flights` desc, `credited_hours` desc, `departure` asc, `arrival` asc.
With `codeshare=own`/`codeshare` the pair filter follows §1.6 (unscheduled pairs count as own).
Paged and CSV.

### 3.2 `GET /api/v1/staff/stats/routes/gaps`

Never or least flown QR routes, taken from the `routes` table (every matching route row whose
`fltnum` contains `QR` or `QTR` appears, even with no PIREP at all; other airlines' flight
numbers are left out). `codeshare` filters the route rows themselves; `airport` limits the
**route rows listed** to routes departing or arriving at that airport (not just their PIREP
aggregates); the other filters apply to the PIREP aggregates.

Item fields: `route_id`, `fltnum`, `departure`, `arrival`, `codeshare` (route row flag),
`flights`, `credited_hours`, `pilots`, `prev_flights`, `prev_credited_hours`,
`ever_flown` (any accepted PIREP ever on the pair, ignoring period and filters — distinguishes
"never flown" from "not flown this period").

Order: `flights` asc, `credited_hours` asc, `departure` asc, `arrival` asc, `route_id` asc —
never-flown routes come out first. Two route rows sharing a city pair each carry the pair's
aggregate (PIREP rows cannot say which of two schedules for the same pair was flown).
Paged and CSV.

### 3.3 `GET /api/v1/staff/stats/flights-per-day`

One item per UTC date in the period, zero-flight days included (gap-filled, chart-ready).
`prev_*` figures are the same date shifted back by the period length, so each day compares to
the matching day of the previous period.

Item fields: `date`, `flights`, `credited_hours`, `pilots`, `prev_flights`,
`prev_credited_hours`.

Order: `date` asc. Paged and CSV.

### 3.4 `GET /api/v1/staff/stats/pilots/leaderboard`

Pilots with at least one accepted PIREP in the period.

Item fields: `pilot_id`, `callsign`, `name`, `flights`, `credited_hours`, `routes` (distinct
city pairs), `aircraft_types` (distinct recorded types), `prev_flights`, `prev_credited_hours`,
`newly_active` (`true` when `prev_flights = 0` and `flights > 0`).

`order_by`: `hours` (default) | `flights` | `routes` | `aircraft_types`, descending, tie-break
`pilot_id` asc. Inactive pilots (flew in the previous period, none now) are not listed; staff see
them by querying the previous period, which is why every item carries its `prev_*` figures.
Paged and CSV.

### 3.5 `GET /api/v1/staff/stats/aircraft/utilisation`

Aircraft utilisation by matching a fleet registration in `pireps.flightnum` (§1.7). Every
`live_aircraft` row appears, including aircraft with zero flights (so idle frames are visible),
with `days_idle` over the period.

Item fields: `aircraft_id`, `registration`, `aircraft_type_id`, `aircraft_type_icao`,
`aircraft_type_name`, `flights`, `credited_hours`, `pilots`, `days_flown`, `days_idle`,
`prev_flights`, `prev_credited_hours`.

`order_by`: `hours` (default) | `flights` | `registration` (asc for registration), descending
otherwise, tie-break `aircraft_id` asc. PIREPs matching no live registration are reported at
response level, never silently dropped: `unmatched: { "flights": n, "credited_hours": h }`
(omitted when zero). Paged and CSV.

### 3.6 Flight-log only figures

`aircraft by day` and `weekday by UTC hour` need takeoff and landing times, which `pireps` (a `DATE`
column) does not have. They exist only for `source=if_flight_log` (§8).

---

## 4. Performance

- All figures are aggregated in SQL — one statement per figure over a small window-function
  derived table (`_flight_rows`) that annotates each accepted PIREP with its flight
  contribution (§1.4), so no rows are loaded into Python except the small `routes` and
  `live_aircraft` tables used for labels and joins. Window functions need MySQL 8+ / MariaDB
  10.2+ / SQLite 3.25+.
- In-memory cache, 5-minute TTL (issue #190), keyed by figure, format, resolved period and
  previous-period dates, filters, order and page. A new UTC day naturally changes the resolved
  dates and therefore the key. `clear_statistics_cache()` is exposed for tests and operational
  resets. Cache entries are plain JSON-ready dicts; nothing touches disk.
- Proposed indexes (DDL needs CEO approval, per #190 — deliberately **not** included as a
  migration in this PR):
  - `pireps (status, date)` — every figure filters on these;
  - `pireps (departure, arrival, status)` — route figures;
  - `pireps (pilotid, status, date)` — leaderboard;
  - `live_aircraft (registration)` is already unique.

---

## 5. Source abstraction

`backend/app/services/statistics.py` defines the period resolver, the shared filter model and
`StatisticsSource`. A source declares `figures` (which figure methods it calculates), `csv_export`,
`hours_unit` / `hours_note`, `response_headers` and, where its items differ from the PIREP ones,
`envelope_models`. The router picks sources by name from a registry and never branches on source
names. A figure a source does not calculate, or CSV from a source without it, answers `400`; a
source that cannot be read answers `503`.

---

## 6. Files

- `backend/app/services/statistics.py` — periods, filters, source ABC + registry, PIREP source, cache.
- `backend/app/schemas/statistics.py` — response models (envelope + items).
- `backend/app/services/flight_log_statistics.py` — flight-log source (§8).
- `backend/app/schemas/flight_log.py`, `backend/app/services/oryxgate.py` — gateway flight-log calls.
- `backend/tests/test_flight_log_stats.py` — flight-log figures against a mocked gateway.
- `backend/app/api/staff_stats.py` — router (one include line in `app/api/router.py`).
- `backend/tests/test_statistics_periods.py` — period boundary tests.
- `backend/tests/test_staff_stats_api.py` — API and counting-rule tests.
- This spec (`docs/staff-statistics-spec.md`); the operations board spec lives in
  `docs/staff-operations-spec.md` (TASK-8.1).

## 7. Acceptance criteria (from #190, PIREP part)

- [x] Period boundaries are tested, including week and month edges.
- [x] Rejected and pending PIREPs are not counted.
- [x] A two-pilot flight counts once for the route and once for each pilot; generic flight
      numbers (`CM`, `FLEET`, blank) never merge, and a pilot's repeat filings each count.
- [x] Hours are labelled credited hours (semantics confirmed against `booking_service.py`,
      Oryxie's PIREP model/validation service and `hours_service.py`).
- [x] Filters, paging and CSV export work on every figure; CSV cells cannot start spreadsheet
      formulas; custom ranges are bounded (400 before the VA's first year or beyond two years);
      the airport filter limits the route rows listed in the gaps figure.
- [x] `pytest` passes (pre-existing failures on `origin/dev` are reported, not fixed here).

---

## 8. Flight-log source (`source=if_flight_log`)

Gateway contract: OryxGate `docs/api-spec.md`, `GET /api/v1/fleet/flights?since=` (OryxGate PR #112).
`since` is 00:00 UTC on the first day of the previous period.

### 8.1 Data rules

[Infinite Flight usage and data rules](https://infiniteflight.com/guide/developer-reference/api-rules/usage-and-data-rules):

- Flight-log data and every figure calculated from it are never written to a database, file, export
  or log. No CSV. No background jobs. Flight-log values are never put into SQL, and pilot usernames
  are not read at all.
- The only cache is the parsed sweep, in memory: complete sweeps, and sweeps whose only missing
  reason is `page_limit`, kept for 5 minutes and never past `oldest_fetched_at + 1 hour`. A timer
  removes the entry at that moment. Any other partial sweep is not kept. Data already an hour old
  is refused (`503`).
- Concurrent requests for the same `since` share one fetch in progress: they await it instead of
  each downloading the sweep. The shared fetch is not cancelled when one caller goes away.
- `since` (the start of the previous period) may be at most 180 days before today (UTC). Older
  windows answer `400` pointing to `source=pireps`, before any fetch.
- Responses carry `Cache-Control: no-store`, `fetched_at` and `expires_at` (`fetched_at` + 1 hour);
  clients must drop the figures at `expires_at`.

### 8.2 Figures

| Endpoint | Items |
| :--- | :--- |
| `routes/ranking` | as §3.1 with `block_hours` / `prev_block_hours`; flights without origin or destination are left out. |
| `flights-per-day` | `date`, `flights`, `block_hours`, `pilots`, `aircraft` (distinct fleet airframes), `prev_flights`, `prev_block_hours`. |
| `pilots/leaderboard` | as §3.4 with `block_hours`; time per pilot is the sum of their `pilot_flight_times`, matched by `pilots.ifuserid` (case-insensitive). Crew with no matching pilot are counted in `unmatched: {pilots, flights, block_hours}`. |
| `aircraft/utilisation` | as §3.5 with `block_hours`, plus `data_read`, `partial`. |
| `aircraft/by-day` (new) | one item per fleet aircraft, ordered by registration, paged: `aircraft_id`, `registration`, type fields, `data_read`, `partial`, `days: [{date, flights, block_hours}]` for every date of the period. |
| `weekday-hours` (new) | 168 items, not paged: `weekday` (0 = Monday), `hour` (UTC), `departures`, `arrivals`, `prev_departures`, `prev_arrivals`. |

`routes/gaps` is not available (`400`): whether a route was ever flown cannot be read from a window
of the live fleet's log.

Null figures (response contract, see §8.4): `prev_*` and `newly_active` are `null` when the previous
period is not fully read; `flights`, `block_hours`, `pilots`, `days_flown`, `days_idle` of a partial
aircraft are `null` when its log stopped before the period started; a `days` entry of a partial
aircraft is `null` for dates before the oldest flight its log returned.

### 8.3 Counting

- A leg is one flight (`flight_id`); it counts in the period of its **departure** date (UTC), both
  for departures and arrivals. `Cancelled` (includes crashed) legs are left out; `Active` legs count.
- Hours are block hours (`flight_time_minutes`; per pilot, their control time).
- Fleet aircraft are matched to `live_aircraft` by registration (hyphens ignored). Flights of other
  airframes count in route, day and pilot figures, and are reported as `unmatched` on the aircraft
  figures. A null registration matches no aircraft: its flights are `unmatched`.
- A leg with no `flight_id` or no `actual_departure_utc` never took off and is not a flight; it is
  skipped after the `Cancelled` check. Such legs do not fail the figures.
- Filters as §3, applied to the leg: aircraft type is the matched airframe's type; cargo is a
  callsign starting `QC` or `QTR8` (§1.5); codeshare is the city pair rule (§1.6).

### 8.4 Honesty

- `complete` and `missing_aircraft` (`{aircraft_id, registration, reason}`) are the gateway's.
  `data_starts_on` is the date of `since`.
- An aircraft that was not read has `data_read: false` and `null` figures, never zero.
- A `page_limit` aircraft is in both gateway lists: its flights count once, it is marked
  `partial: true`, its figures are lower bounds and `days_idle` is `null`. When the oldest flight its
  log returned departs after the period start, its current-period figures (`flights`,
  `block_hours`, `pilots`, `days_flown`, `days_idle`) are `null`, not zero; in `aircraft/by-day` its
  days before that oldest flight are `null`.
- History incomplete (any `missing_aircraft` entry, whatever the reason): the previous period is not
  fully known, so every `prev_*` figure and `newly_active` is `null`, never `0` or `true`. Current
  period figures of complete aircraft are unaffected.
- Gateway unreachable or failing: `503`; use `source=pireps`. Long periods are better served by
  PIREPs.
