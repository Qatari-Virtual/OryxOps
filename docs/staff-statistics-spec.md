# Staff Statistics API Spec — PIREP Source (`TASK-8.4`, part of #190)

> **Status:** Approved for implementation (PIREP part of #190 / TASK-8.4, tracking #194).
> **Scope:** The PIREP-based figures only: periods, route ranking, never/least flown routes,
> flights per day, pilot leaderboard and aircraft utilisation, with filters, paging and CSV.
> The Infinite Flight flight-log figures (live fleet, `aircraft by day`, `weekday by UTC hour`,
> live-fleet views of routes and pilots) arrive later through
> [Qatari-Virtual/OryxGate#108](https://github.com/Qatari-Virtual/OryxGate/issues/108) (GATE-12)
> and plug into the source abstraction defined here. They are **not** implemented in this part.
>
> **Access control:** every endpoint is staff only via `get_current_staff`
> (`docs/access-control-spec.md`, `staff_roles` SSOT). Routes live under `/api/v1/staff/stats`.

---

## 1. Data sources and honesty rules

### 1.1 Source

| Source key | Label | Available | Notes |
| :--- | :--- | :--- | :--- |
| `pireps` | Accepted PIREPs | now | Aggregated in SQL from OryxOps' own `pireps` table. |
| `if_flight_log` | Infinite Flight flight log | later (OryxGate #108) | Calculated on demand, in-memory cache only, never stored. Returns `501` until it exists. |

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

PIREP rows do not carry a flight id (the `if_flight_id` column of #189 is not in the database
yet). A **flight** is therefore identified as a distinct `(flightnum, departure, arrival, date)`
combination among accepted PIREPs:

- A dual-pilot filing writes two rows with the same flight number (fleet registration or cargo
  callsign), route and date — they merge into **one** flight for route, aircraft and per-day
  figures, and each pilot keeps their own row in the pilot leaderboard.
- Credited hours sum **all rows** of a flight (the two halves of a dual-pilot flight add back to
  the full credited duration).
- Known limitation, accepted: two genuine solo flights of the same frame on the same city pair
  on the same UTC date are indistinguishable and merge. `#189`'s `if_flight_id` removes this
  limitation later.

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
**No `if_aircraft_id` / `if_flight_id` columns are added or queried** — they do not exist yet
(#189 is pending CEO approval for the DDL).

### 1.8 Infinite Flight data rules

This part aggregates only OryxOps' own database, so the Infinite Flight usage and data rules are
not directly in play. The deferred `if_flight_log` source will follow them strictly (calculate
when asked, in-memory cache at most 1 hour, no database/file/log of flight-log data, no
background jobs) — the abstraction in §5 anticipates that. CSV export exists for PIREP figures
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
| `source` | `pireps` \| `if_flight_log` | `pireps` | Data source. `if_flight_log` answers `501` until OryxGate #108 lands; anything else answers `400`. |
| `period` | §2 label | `last_30_days` | Period selection. |
| `from`, `to` | ISO date | — | Required for `period=custom`. |
| `aircraft_type_id` | int | — | PIREP's recorded aircraft type (`pireps.aircraftid`). Cargo and Oryxie fleet PIREPs all record type 11 ("ROTW (or Events)"). |
| `airport` | ICAO | — | Departure **or** arrival equals the airport. |
| `operation` | `all` \| `passenger` \| `cargo` | `all` | §1.5. |
| `codeshare` | `all` \| `own` \| `codeshare` | `all` | §1.6. On route figures it filters the `routes` rows themselves. |
| `format` | `json` \| `csv` | `json` | `csv` streams the full filtered result (all rows, not one page, capped at 10 000 rows) as `text/csv; charset=utf-8` with a BOM for Excel, `Content-Disposition: attachment`. |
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

`fetched_at` is `null` for the PIREP source; the future flight-log source sets it so clients can
expire its derived results (OryxGate #108 rules).

### 3.1 `GET /api/v1/staff/stats/routes/ranking`

Most-flown city pairs. `flights` counts distinct `(flightnum, departure, arrival, date)`
identities (§1.4); `pilots` counts distinct pilots.

Item fields: `departure`, `arrival`, `flights`, `credited_hours` (1 decimal),
`pilots`, `prev_flights`, `prev_credited_hours`, `prev_pilots`,
`scheduled` (any `routes` row for the pair), `codeshare` (any codeshare `routes` row),
`route_ids` (list), `route_numbers` (list of raw `routes.fltnum` strings, which may themselves
be comma-separated callsign lists).

Order: `flights` desc, `credited_hours` desc, `departure` asc, `arrival` asc.
With `codeshare=own`/`codeshare` the pair filter follows §1.6 (unscheduled pairs count as own).
Paged and CSV.

### 3.2 `GET /api/v1/staff/stats/routes/gaps`

Never or least flown routes, taken from the `routes` table (every route row appears, even with
no PIREP at all). `codeshare` filters the route rows themselves; the other filters apply to the
PIREP aggregates.

Item fields: `route_id`, `fltnum`, `departure`, `arrival`, `codeshare` (route row flag),
`flights`, `credited_hours`, `pilots`, `prev_flights`, `prev_credited_hours`,
`ever_flown` (any accepted PIREP ever on the pair, ignoring period and filters — distinguishes
"never flown" from "not flown this period").

Order: `flights` asc, `credited_hours` asc, `departure` asc, `arrival` asc, `route_id` asc —
never-flown routes come out first. Two route rows sharing a city pair each carry the pair's
aggregate (PIREP rows cannot say which of two schedules for the same pair was flown; #189's
`if_flight_id` will fix this). Paged and CSV.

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

### 3.6 Deferred to the flight-log source (OryxGate #108)

`aircraft by day` and `weekday by UTC hour` need per-flight takeoff/landing times, which
`pireps` (a `DATE` column) does not have; they arrive with the `if_flight_log` source, as do the
live-fleet views of routes and pilots. The source interface below is their landing pad.

---

## 4. Performance

- All figures are aggregated in SQL (GROUP BY / COUNT DISTINCT / SUM) — no row loading into
  Python except the small `routes` and `live_aircraft` tables used for labels and joins.
- In-memory cache, 5-minute TTL (issue #190), keyed by figure, format, resolved period and
  previous-period dates, filters, order and page. A new UTC day naturally changes the resolved
  dates and therefore the key. `clear_statistics_cache()` is exposed for tests and operational
  resets. Cache entries are plain JSON-ready dicts; nothing touches disk.
- Proposed indexes (DDL needs CEO approval, per #189/#190 — deliberately **not** included as a
  migration in this PR):
  - `pireps (status, date)` — every figure filters on these;
  - `pireps (departure, arrival, status)` — route figures;
  - `pireps (pilotid, status, date)` — leaderboard;
  - `live_aircraft (registration)` is already unique.

---

## 5. Source abstraction (for OryxGate #108)

`backend/app/services/statistics.py` defines the period resolver, the shared filter model and:

```python
class StatisticsSource(ABC):
    """One statistics data source. Figures are shapes, not SQL."""
    name: str
    label: str

    async def route_ranking(db, period, filters, *, page, page_size) -> FigurePage: ...
    async def route_gaps(db, period, filters, *, page, page_size) -> FigurePage: ...
    async def flights_per_day(db, period, filters, *, page, page_size) -> FigurePage: ...
    async def pilot_leaderboard(db, period, filters, *, page, page_size) -> FigurePage: ...
    async def aircraft_utilisation(db, period, filters, *, page, page_size) -> FigurePage: ...
```

`PirepStatisticsSource` implements it today. A future `FlightLogStatisticsSource` implements the
same five methods from OryxGate's `GET /api/v1/fleet/flights?since=` (#108), obeying the Infinite
Flight data rules (§1.8) and filling `fetched_at` / `complete` / `data_starts_on` from the
gateway's own metadata. The router picks sources by name from a registry and never branches on
source internals.

---

## 6. Files

- `backend/app/services/statistics.py` — periods, filters, source ABC + registry, PIREP source, cache.
- `backend/app/schemas/statistics.py` — response models (envelope + items).
- `backend/app/api/staff_stats.py` — router (one include line in `app/api/router.py`).
- `backend/tests/test_statistics_periods.py` — period boundary tests.
- `backend/tests/test_staff_stats_api.py` — API and counting-rule tests.
- This spec (`docs/staff-statistics-spec.md`); the operations board spec lives in
  `docs/staff-operations-spec.md` (TASK-8.1).

## 7. Acceptance criteria (from #190, PIREP part)

- [x] Period boundaries are tested, including week and month edges.
- [x] Rejected and pending PIREPs are not counted.
- [x] A two-pilot flight counts once for the route and once for each pilot.
- [x] Hours are labelled credited hours (semantics confirmed against `booking_service.py`,
      Oryxie's PIREP model/validation service and `hours_service.py`).
- [x] Filters, paging and CSV export work on every figure.
- [x] `pytest` passes (pre-existing failures on `origin/dev` are reported, not fixed here).
