# My Statistics

A pilot's own flying history: most flown routes, aircraft and airports. Route `/statistics`, the last item of the pilot group in the sidebar. Visible to pilots with portal access.

## API

`GET /api/v1/me/statistics?period=all|year|last_90_days|last_30_days` (default `all`).

- Returns figures for the signed-in pilot only. It takes no pilot id. 403 without portal access, 400 for another period.
- Source: the pilot's own accepted PIREPs (`pireps.status = 1`). Every row the pilot filed is one of their flights, as in the staff pilot leaderboard ([staff-statistics-spec.md](staff-statistics-spec.md)).
- Periods are UTC and end today. `year` is the calendar year to date.
- Hours are credited hours: `pireps.flighttime` includes the multiplier. Longest and shortest flight use the same figure; rows without a flight time are left out of both.
- `flights`, `credited_hours`, `average_hours`, `fuel_used`, `airports`, `routes`: totals. `airports` and `routes` are counts of different ones.
- Both directions of a route count as one, as in the staff route ranking: `departure` is OTHH, else the first code A to Z, and `return_flights` is how many of `flights` went from `arrival` to `departure`. `routes` counts such pairs.
- `top_routes`, `top_aircraft`, `top_airports`, `top_registrations`: up to 5 each, most flown first, ties by name. Aircraft are grouped by type name, so liveries of one type count together. A flight counts for its departure and its arrival airport. A registration is a fleet aircraft whose registration is the flight number or ends it.
- `longest`, `shortest`: one flight each, or null.
- `months`: the last 12 months at most, oldest first, from the first flight in the period to the current month, empty months included.

Transferred hours and flights are stored only as totals and are not included.

## Page

`Page` titled "My Statistics" with the period select as its action. Sections: totals, Top routes, Top aircraft, Top airports, Top registrations (hidden when empty), Records, By month. With no accepted PIREPs in the period: "No approved flights in this period." Follows [ui-patterns.md](ui-patterns.md).
