# Passenger Cabin Blueprint & Seat Map Spec (`A21N`, `A321` + Reusable Template)

> **Status:** Active implementation (Executive Test Lab phase — no live booking/DB mutations yet)  
> **Audience:** Engineers, UI contributors, and Executive testers  
> **Related Docs:** [`pax-aircraft-svg-guide.md`](pax-aircraft-svg-guide.md) (step-by-step SVG extraction guide for coders) · [`unified-pax-belly-load-plan.md`](unified-pax-belly-load-plan.md) · [`ui-patterns.md`](ui-patterns.md) · [`design-system-spec.md`](design-system-spec.md) · [`cargo-system-plan.md`](cargo-system-plan.md)

---

## 1. Goal & Scope

Establish **one repeatable, data-driven template** where:
1. **Airframe cabin blueprints come directly from official Airbus / Boeing ACAP PDFs** (real nose, cockpit windows, fuselage curve, passenger/emergency doors, overwing exits, bulkheads, galleys, and lavatories — **horizontal, nose pointing LEFT**, matching the `B77F` / `A33F` cargo deck maps and lower-deck belly hold).
2. **Airline seat maps (rows, columns, missing exit seats) are arranged strictly inside those real cabin compartments** between doors — zero fake CSS box outlines and zero clutter markings.
3. **Seat types keep their fixed cabin colors** (matching Qatar Airways seat maps) whether empty or occupied, and **seated passengers render in one dedicated high-contrast color** overlaid cleanly on top.

- **Built in this phase (reference implementations):**
  - **Solid, cabin-colored nose-UP seat micro-SVG library** (`frontend/public/airframes/seats/`) covering all 6 seat types + `pax-silhouette.svg`.
  - **Real Airbus ACAP cabin hull layers (3 CSS-mask SVGs per aircraft for light/dark theming):**
    - **`A21N`** (`A321neo-ACF`, `aca32101-jul-2026.pdf` **p. 98**, `2-4-1-991-011-A01`): Door 1, Dual Overwing Exits, Door 3, Door 4, forward/aft galleys & lavatories. Inside sits **QR `236Y` All-Economy** (`rows 1–41`, row `13` skipped, `19–20` at overwing exits, `30–41` aft of Door 3, `41B/41C` beside aft galley).
    - **`A321`** (`A321-200` classic, `aca32101-jul-2026.pdf` **p. 97**, `2-4-1-991-006-A01`): Doors 1, 2, 3, and 4, forward/aft galleys & lavatories. Inside sits **QR `12J / 165Y = 177`** (`12J` rows `1–3` + `8–12` between Doors 1 & 2, `14–25` between Doors 2 & 3, `26–36` between Doors 3 & 4).
  - **Lower Deck Belly Hull (`A21NLowerHull`)**: horizontal nose-LEFT `BF 5 + BA 5` from `aca32101-jul-2026.pdf` p. 74 / p. 109.
  - **Executive-only Test UI** at **`/admin/pax-lab`** (`frontend/src/pages/admin/PaxCabinLab.tsx`).
- **Deferred for team coders:**
  - Remaining passenger airframes: `A320`, `A333`, `A359`, `A35K`, `B788`, `B789`, `B77W`, `B77L`, `A388` (Main + Upper deck). *(Excludes Amiri `A319` / `A332`.)*

---

## 2. Color System: Cabin-Colored Seats + Fixed Passenger Color

All colors route through CSS variables in `frontend/src/style.css` (light and dark mode compliant). **Zero Unicode emojis** anywhere.

| Token | Light | Dark | Purpose |
| :--- | :--- | :--- | :--- |
| `--pax-seat-economy` | `#6A0C2C` | `#A8244E` | Economy seats (Al-Annabi Burgundy, matches QR PDFs) |
| `--pax-seat-business` | `#4B505A` | `#64748B` | Business seats (Executive Slate Charcoal, matches QR PDFs) |
| `--pax-seat-first` | `#B58E43` | `#D4AF37` | First Class suites (OryxOps Champagne Gold) |
| `--pax-figure` | `#38BDF8` | `#38BDF8` | Seated passenger silhouette (consistent across all cabins) |
| `--pax-figure-halo` | `#0F172A` | `#090D16` | Subtle rim halo for high contrast on burgundy, charcoal, and gold |
| `--pax-amenity-bg` | `#E2E8F0` | `#1E2430` | Galley / lavatory fills inside Airbus cabin blueprint |

### Visual States & Minimal Markings Rule
- **`empty`**: Solid sculpted seat SVG in its cabin color (`--pax-seat-*`). No stamped seat letters inside the seat.
- **`occupied`**: Exact same solid sculpted seat SVG in its cabin color (never replaced by a flat burgundy box), with `pax-silhouette.svg` centered on the cushion in `--pax-figure` (`#38BDF8`).
- **`unavailable`**: Same sculpted seat silhouette faded to `opacity: 0.22` (no dashed box borders).
- **No clutter markings**: No seat letters printed over seats, no amber extra-legroom bars, and no dashed horizontal `EXIT ---- EXIT` banners cutting across the cabin. Doors and overwing exits come straight from the Airbus blueprint walls, paired with one quiet centered aisle row number per row (`tabular-nums`).

---

## 3. Reusable Seat & Passenger Micro-SVG Library (`frontend/public/airframes/seats/`)

All 6 seat SVGs face **UP** (toward the aircraft nose) and use solid layered alpha fills (`0.38–1.0`) so CSS masks render sculpted 3-tone plush seats in any cabin CSS token:
- `seat-economy.svg` — Standard Economy seat (`--pax-seat-economy`)
- `seat-business-recliner.svg` — Narrowbody Business recliner (`--pax-seat-business`)
- `seat-business-flatbed.svg` — Paired flatbed pod (`--pax-seat-business`)
- `seat-business-herringbone.svg` — Angled `1-2-1` flatbed (`--pax-seat-business`)
- `seat-business-qsuite.svg` — Enclosed `1-2-1` Qsuite (`--pax-seat-business`)
- `seat-first.svg` — First Class suite (`--pax-seat-first`)
- `pax-silhouette.svg` — Top-down seated passenger icon (`--pax-figure`)

---

## 4. Cabin Blueprint SVG Convention (3 CSS-Mask Layers)

For each aircraft `<ICAO>`, strip dummy Airbus/Boeing seats, callout arrows, text labels, and legends from the official ACAP interior plan-view page, rotate **horizontal nose-LEFT** (Starboard top, Port bottom — matching `B77F`, `A33F`, and `A21NLowerHull`), and emit 3 matching-`viewBox` mask layers in `frontend/public/airframes/`:
1. `<ICAO>-cabin-floor.svg` — closed outer fuselage silhouette (rendered in `var(--card)`).
2. `<ICAO>-cabin-amenities.svg` — galleys, lavatories, stowage, jumpseats (rendered in `var(--pax-amenity-bg)`).
3. `<ICAO>-cabin-lines.svg` — fuselage walls, windows, cockpit panes, doors, overwing hatches, bulkheads (rendered in `var(--cargo-hull-stroke)`).

### Implemented Blueprints & Compartment Alignment
| Aircraft | ACAP Source Page | Horizontal `viewBox` | `minWidthPx` | Inner Y Bounds | Seat Sections (left → right %) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`A21N` (`236Y`)** | `aca32101-jul-2026.pdf` p. 98 | `0 0 684.60 67.70` | `2020px` | `9.2%` – `9.2%` | Rows `1–18` (`13.4–44.8%`) · Overwing `19–20` (`45.5–49.5%`) · `21–29` (`50.2–65.2%`) · Aft `30–41` (`69.0–91.2%`) |
| **`A321` (`12J/165Y`)** | `aca32101-jul-2026.pdf` p. 97 | `0 0 674.40 75.60` | `1784px` | `8.8%` – `8.8%` | J `1–3` (`14.9–22.8%`) · Y `8–12` (`24.4–33.4%`) · Y `14–25` (`36.4–61.8%`) · Y `26–36` (`65.4–87.6%`) |

Each `CabinSectionConfig` in `frontend/src/config/cabinLayouts.ts` positions a group of seat rows cleanly between real blueprint doors using `{ zoneIndex, rows, leftPct, rightPct }`. Seats render with `facing="left"` inside the horizontal hull (`-rotate-90`) so every seat and passenger faces the aircraft nose (`←`).

---

## 5. Executive-Only Test UI (`/admin/pax-lab`)

- **Guard:** `ExecutiveRoute` (`isExecutive(user)` — global admins / `QRV001`–`QRV004` only).
- **Features:**
  - All 6 seat micro-SVGs in their cabin colors (**Empty** / **With Pax** / **Capped**).
  - Aircraft switcher tabs: **`A21N · 236Y`** (`p.98` ACF hull) | **`A321 · 12J/165Y`** (`p.97` classic hull).
  - Boarding `+/-` & slider controls, `Fill All` / `Clear All`, live pax/bag weights & `BAG` slot count.
  - **`Empty` / `With Pax` / `Compare Both`** side-by-side layout (`lg:grid-cols-2`).
  - Underline tabs per map: **`Cabin`** (vertical Airbus blueprint + colored seats + cyan pax icons) ↔ **`Lower Deck`** (`BF 5 + BA 5` belly hold auto-locking `BAG` slots).

---

## 6. Adding Remaining Passenger Aircraft

1. Export the official ACAP interior plan-view page to SVG via Inkscape, strip dummy seats/callouts/text, rotate nose-UP, and emit `<ICAO>-cabin-floor.svg`, `<ICAO>-cabin-amenities.svg`, and `<ICAO>-cabin-lines.svg` into `frontend/public/airframes/`.
2. Add the matching `CabinLayoutConfig` entry in `frontend/src/config/cabinLayouts.ts` with `cabinHull` (`aspectRatio`, `floorSvg`, `amenitiesSvg`, `linesSvg`, `innerLeftPct`, `innerRightPct`) and `sections` aligned cleanly between the real doors.
3. Add the aircraft ICAO to `AIRCRAFT_ORDER` in `PaxCabinLab.tsx` and assert exact `totalSeats` + section sums in `PaxCabinMap.test.tsx`.
