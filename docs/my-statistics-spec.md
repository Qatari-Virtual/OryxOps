# My Statistics

A pilot's own Infinite Flight **Live Fleet** flying: most flown routes, aircraft and airports. Route `/statistics`, the last item of the pilot group in the sidebar. Visible to pilots with portal access.

Only Live Fleet flights count. Crew Center PIREPs are not used, because they include regular (non-fleet) flights.

## API

`GET /api/v1/me/statistics?period=last_30_days|last_90_days|last_180_days` (default `last_180_days`).

- Returns figures for the signed-in pilot only. It takes no pilot id. 403 without portal access, 400 for another period, 503 when the flight log cannot be read.
- Source: the fleet flight log, through the same sweep, cache and data rules as [staff-statistics-spec.md](staff-statistics-spec.md) section 8: nothing is stored or logged, and the response carries `Cache-Control: no-store`. Periods end today (UTC) and reach back at most 180 days.
- A flight is the pilot's when `pilots.ifuserid` (case-insensitive) is in its crew or pilot times. Cancelled and crashed flights are not counted; flights still in the air are.
- `linked` is false, with no figures, when the pilot has no `ifuserid`.
- `flights`, `hours` (the pilot's own time in control), `average_hours`, `airports`, `routes`, `aircraft_types`: totals. The last three count different ones.
- `top_routes`, `top_aircraft`, `top_airports`, `top_registrations`: up to 5 each, most flown first, ties by name. Aircraft are grouped by type name. A flight counts for its departure and its arrival airport.
- Both directions of a route count as one, as in the staff route ranking: `departure` is OTHH, else the first code A to Z, and `return_flights` is how many of `flights` went from `arrival` to `departure`.
- `longest`, `shortest`: by the pilot's time in control, among landed flights with any; or null.
- `months`: from the first flight in the period to the current month, empty months included.
- `days`: every date of the period with `flights` and `hours`. `departure_hours`: 24 counts by UTC departure hour. Days and hours are UTC.
- `complete` is false when an aircraft's log was not fully read. `fetched_at`, `expires_at` (`fetched_at` + 1 hour).

## Page

`Page` titled "My Statistics" with the period select as its action. Sections: totals, Activity (a calendar of the period, one square a day, darker with more flights, with active days and the longest streak), Flight hours by month, Top routes, Top aircraft, Top airports, Top registrations, Flights by weekday, Departure times, Records; empty rankings are hidden. Every chart has one series in the primary colour and its values as text or a table. No flights: "No Live Fleet flights in this period." Not linked: says the Infinite Flight account is not linked. Incomplete: says some figures may be low. Figures are read again at `expires_at`. Follows [ui-patterns.md](ui-patterns.md).
