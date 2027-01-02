# Passenger Aircraft Cabin Blueprint & SVG Coder Guide

> **Audience:** Developers adding the remaining passenger aircraft to OryxOps (`/admin/pax-lab` and future live pax operations).  
> **Reference Implementations:** `A21N` (`236Y`, ACAP p. 98) and `A321` (`12J/165Y`, ACAP p. 97) — already built and live on `dev`.  
> **Related Docs:** [`pax-cabin-blueprint-spec.md`](pax-cabin-blueprint-spec.md) · [`unified-pax-belly-load-plan.md`](unified-pax-belly-load-plan.md) · [`ui-patterns.md`](ui-patterns.md)

---

## 1. Prerequisites & Data Needed Per Aircraft

Before creating SVGs for an aircraft, gather **three inputs**:

1. **Official Manufacturer ACAP PDF** (Airbus *Aircraft Characteristics* or Boeing *Airplane Characteristics for Airport Planning*):
   - **Interior plan-view page** (for the real fuselage contour, cockpit windows, cabin windows, passenger/emergency doors, overwing hatches, galleys, lavatories, stowage).
   - **Top-down exterior plan-view page** (for the lower-deck belly hull contour).
   - **Lower-deck cargo hold page** (for `BF` / `BA` / bulk bay counts and dimensions).
2. **Qatar Airways Seat Map** (PDF or verified seat-map reference):
   - Exact **cabin classes** and **seat counts** per cabin (e.g., `12J / 165Y = 177`).
   - Exact **row numbers** (note skipped rows like `13`).
   - **Column letters per aisle block** (e.g., `[["A","B","C"],["D","E","F"]]`, `[["A","C"],["H","K"]]`, or `[["A"],["E","F"],["K"]]` for `1-2-1`).
   - **Partial / missing-seat rows** (e.g., `A21N` row `41` = `B, C`; `A321` row `12` = `A,B / E,F`, row `25` = `B,C / D,E,F`).
   - **Seat pitch** (inches) and **width** (inches) per cabin.
   - Which **doors / overwing exits** sit between which rows.
3. **Aircraft Side Photo (`.webp`)**:
   - Check `frontend/src/assets/aircraft-photos/<ICAO>.webp` (all major QR types already exist).
   - If the DB `type_icao` differs from the filename (like `A33F` → `A332F.webp`), map it in `aircraftPhoto()` inside `frontend/src/components/ops/FlightAssignment.tsx`.

---

## 2. Fleet Status & Seat SVG Mapping

All 6 seat micro-SVGs and the passenger silhouette **already exist** in `frontend/public/airframes/seats/` — **do not recreate them**.

| ICAO | Variant | Status | Cabin Blueprint Hull | Seat Micro-SVGs Used | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`A21N`** | `236Y` All-Economy | **Done** | `A21N-cabin-*.svg` (`aca32101-jul-2026.pdf` p. 98) | `economy` | Reference single-class ACF |
| **`A321`** | `12J/165Y = 177` | **Done** | `A321-cabin-*.svg` (`aca32101-jul-2026.pdf` p. 97) | `business-recliner`, `economy` | Reference two-class classic |
| `A320` | Narrowbody | To do | Need A320 ACAP + QR seat map | `business-recliner`, `economy` | Reuse `A321` pattern |
| `A333` | Widebody | To do | Need A330 ACAP (`ac-a330-dec-2026.pdf`) + QR seat map | `business-flatbed`, `economy` | `A33F` freighter already exists |
| `A359` | `36J/247Y = 283` | To do | Need A350 ACAP | `business-herringbone`, `economy` | Non-Qsuite QR seat map |
| `A35K` | `46J/281Y = 327` | To do | Need A350 ACAP | `business-qsuite`, `economy` | Qsuite QR seat map |
| `B788` | Widebody | To do | Need B787 ACAP + QR seat map | `business-herringbone`, `economy` | Missing QR seat map PDF |
| `B789` | `30J/281Y = 311` | To do | Need B787 ACAP | `business-herringbone`, `economy` | QR seat map PDF ready |
| `B77W` | `42J/312Y = 354` | To do | Need B777 ACAP (`777-200LR-300ER-F_Rev_G.pdf`) | `business-qsuite`, `economy` | Qsuite QR seat map |
| `B77L` | `42J/234Y = 276` | To do | Need B777 ACAP (`777-200LR-300ER-F_Rev_G.pdf`) | `business-qsuite`, `economy` | Qsuite QR seat map |
| `A388` | `8F/48J/461Y = 517` | To do | Need A380 ACAP (Main + Upper deck) | `first`, `business-herringbone`, `economy` | Two decks |

---

## 3. Files Created / Updated Per Aircraft

For each new aircraft `<ICAO>`:

### Create (under `frontend/public/airframes/`)
- `<ICAO>-cabin-floor.svg` — solid `#000000` outer fuselage silhouette (masked with `var(--card)`).
- `<ICAO>-cabin-amenities.svg` — `#000000` galleys, lavatories, stowage, jumpseats with opacity `0.45–0.95` (masked with `var(--pax-amenity-bg)`).
- `<ICAO>-cabin-lines.svg` — `#000000` strokes for walls, cockpit windows, cabin windows, doors, overwing hatches, bulkheads (masked with `var(--cargo-hull-stroke)`).
- *(Optional, when lower-deck layout differs from `A21N`)* `<ICAO>-lower-fuselage.svg` + `frontend/src/components/pax/<ICAO>Hull.tsx`.

### Update
- `frontend/src/config/cabinLayouts.ts` — add the `<ICAO>` entry to `CABIN_LAYOUTS`.
- `frontend/src/pages/admin/PaxCabinLab.tsx` — add `"<ICAO>"` to `AIRCRAFT_ORDER`.
- `frontend/src/components/pax/__tests__/PaxCabinMap.test.tsx` — assert exact per-zone seat counts, total seat count, and section row completeness.
- *(Optional)* `frontend/src/components/ops/FlightAssignment.tsx` — only if `type_icao` differs from the `.webp` filename in `src/assets/aircraft-photos/`.

### Do NOT Duplicate or Modify
- `frontend/public/airframes/seats/*.svg` (6 seat types + `pax-silhouette.svg`) — shared by all aircraft.
- `frontend/src/style.css` cabin color tokens — already defined for both light & dark modes:
  - `--pax-seat-economy` (`#6A0C2C` light / `#A8244E` dark)
  - `--pax-seat-business` (`#4B505A` light / `#64748B` dark)
  - `--pax-seat-first` (`#B58E43` light / `#D4AF37` dark)
  - `--pax-figure` (`#38BDF8` sky cyan) + `--pax-figure-halo`
  - `--pax-amenity-bg` (`#E2E8F0` light / `#1E2430` dark)
- `frontend/src/components/cargo/B77F*` files — keep freighter artwork untouched.

---

## 4. Exact Process to Build the 3 Cabin Hull SVGs

**Tools required:** [Inkscape](https://inkscape.org/) (CLI) + Python 3 (`Pillow` optional for ruler PNGs).

### Step 1 — Export the ACAP Interior Plan-View Page to Plain SVG

Use `--pages=<N>` (**not** `--pdf-page=<N>`, which Inkscape rejects) and `--export-plain-svg --export-filename=...`:

```powershell
inkscape --pages=98 --export-type=svg --export-plain-svg --export-filename="scratch\a321_p98.svg" "path\to\acap.pdf"
```

### Step 2 — Inspect Fills, Strokes & Bounding Boxes

Parse the exported SVG with Python (`xml.etree.ElementTree`) and list the top `fill` and `stroke` colors plus bounding boxes of all paths. On Airbus ACAP drawings the palette is consistent:

| Fill / Stroke | Meaning | Action |
| :--- | :--- | :--- |
| `#ffffcc` | Fuselage shell / floor | Keep in **`floor`** layer |
| `#33ccff` | Lavatories | Keep in **`amenities`** layer (`fill-opacity="0.95"`) |
| `#993300` | Galleys | Keep in **`amenities`** layer (`fill-opacity="0.72"`) |
| `#00ff00` | Stowage | Keep in **`amenities`** layer (`fill-opacity="0.55"`) |
| `#ccccff` | Attendant jumpseats (nose/aft only) | Keep in **`amenities`** layer (`fill-opacity="0.45"`) |
| `#000000` stroke (`fill: none`) | Walls, windows, cockpit panes, doors, bulkheads | Keep in **`lines`** layer |
| `#000000` fill (`stroke: none`) | Small solid exit/overwing hatch ticks | Keep in **`lines`** layer |
| `#ccffff`, `#009900`, `#0000ff` | Dummy seats & blue dimension brackets | **Drop** |
| Anything outside fuselage bbox | Callout arrows, text labels, legend | **Drop** |

> Boeing ACAP PDFs use different hex fills — run the same fill-histogram script first to identify the equivalent colors.

### Step 3 — Strip Dummy Seats & Stray Callout Lines

1. Clip strictly to `[fuse_x0 - pad, fuse_x1 + pad]` and `[fuse_y0 - pad, fuse_y1 + pad]`.
2. Inside the seat-zone Y range (`[seat_y0, seat_y1]`), keep **only** paths pinned tightly against the outer walls (cabin windows, door frames, overwing hatch ticks). Drop every interior seat outline, horizontal row divider, and attendant seat inside the seat zone.
3. Inspect the rendered preview PNG! If 1–2 diagonal galley/lav callout lines still poke out of the nose or tail, print candidate path IDs by bbox and add them to a `drop_ids` set.

### Step 4 — Write 3 Valid CSS-Mask SVG Layers

All three files **must share the exact same `viewBox`** so CSS masks stack with zero drift.

> **Important XML Gotcha:** If you call `ET.register_namespace("", "http://www.w3.org/2000/svg")`, do **not** also pass `"xmlns": "http://www.w3.org/2000/svg"` in `ET.Element(...)` — Python writes a duplicate `xmlns` attribute and browsers reject the entire SVG silently. Always validate each output file with `ET.fromstring(xml_str)`.

- Output `#000000` shapes only (no hardcoded colors inside the mask files).
- Keep stroke widths legible (`max(0.35, min(1.15, sw * 0.85))`).
- Use `stroke-linecap="round" stroke-linejoin="round"`.

### Step 5 — Rotate Horizontal, **Nose-LEFT**

OryxOps renders all passenger and cargo decks **horizontal with the nose pointing LEFT** (`←`), **Starboard (`D/E/F`, `H/K`) on TOP**, and **Port (`A/B/C`) on the BOTTOM**.

- If your source blueprint is **nose-UP** (`0 0 old_w old_h`), rotate `-90° CCW` so `(x, y) -> (y, old_w - x)`:
  ```xml
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {old_h:.2f} {old_w:.2f}" fill="none">
    <g transform="matrix(0,-1,1,0,0,{old_w:.3f})">
      ...
    </g>
  </svg>
  ```
- If your source blueprint is **nose-DOWN** (common in Airbus ACAP), rotate `+90° CW` directly (or rotate `180°` to nose-UP first, then apply the `-90° CCW` matrix above).
- Double-check aerodynamics: facing LEFT toward the nose, your **right hand (Starboard)** points **UP** (top of screen) and your **left hand (Port)** points **DOWN** (bottom of screen).

### Step 6 — Measure Compartment Percentages With a Ruler PNG

Render the clean horizontal hull to PNG with thin red vertical ruler ticks every `5%` from `5%` to `95%`. Record:
- **`innerTopPct`** and **`innerBottomPct`**: vertical padding (%) from top/bottom edges to clear the fuselage window frames and door hinges.
- For each compartment between doors (e.g., `Door 1 → Overwing`, `Overwing`, `Overwing → Door 3`, `Door 3 → Door 4`), record **`leftPct`** and **`rightPct`**.
- Choose **`minWidthPx`** so the hull renders at **`~200px` tall** (gives `~22px` Economy seats and `~31px` Business seats with readable sky-cyan passengers):
  ```
  minWidthPx ≈ 200 × (viewBoxWidth / viewBoxHeight)
  ```
  For example: `A21N` (`684.60 / 67.70 = 10.11`) → `2020px`; `A321` (`674.40 / 75.60 = 8.92`) → `1784px`.

### Step 7 — Visual Preview Before Committing

Always render and inspect a PNG preview (in **light** and **dark** modes) showing:
1. All 3 mask layers stacked with **empty** seats.
2. Seats **with passengers** (`pax-silhouette.svg` head on the **RIGHT** headrest, shoulders facing **LEFT** toward the nose).
3. Every door, overwing hatch, galley, and lavatory clearly aligned with the correct row gaps — zero stray lines, zero clipped seats.

---

## 5. `cabinLayouts.ts` Entry Template

Add an entry to `CABIN_LAYOUTS` in [`frontend/src/config/cabinLayouts.ts`](../frontend/src/config/cabinLayouts.ts):

```ts
YOUR_ICAO: {
  icao: "YOUR_ICAO",
  name: "Aircraft Name (QR Config)",
  shortLabel: "ICAO · XXJ/YYYY",
  variantNote: "ACAP source page · QR seat layout summary · belly hold note",
  cabinHull: {
    aspectRatio: "684.60 / 67.70",   // exact viewBox W / H
    minWidthPx: 2020,                // ~200 * (W / H)
    floorSvg: "/airframes/YOUR_ICAO-cabin-floor.svg",
    amenitiesSvg: "/airframes/YOUR_ICAO-cabin-amenities.svg",
    linesSvg: "/airframes/YOUR_ICAO-cabin-lines.svg",
    innerTopPct: 9.2,
    innerBottomPct: 9.2,
  },
  sections: [
    // One entry per compartment between real doors/exits
    { zoneIndex: 0, rows: [1, 2, 3], leftPct: 14.9, rightPct: 22.8 },
    { zoneIndex: 1, rows: [8, 9, 10, 11, 12], leftPct: 24.4, rightPct: 33.4 },
  ],
  lowerHullSvg: "/airframes/A21N-lower-fuselage.svg", // replace when aircraft has its own lower hull
  aspectRatio: "484 / 71",
  maxPayloadKg: 25000,
  zones: [
    {
      cabin: "BUSINESS",
      label: "Business Class",
      seatType: "business-recliner",
      columns: [["A", "C"], ["H", "K"]],
      rows: [1, 2, 3],
      pitchInches: 45,
      widthLabel: '21.0"',
      totalSeats: 12,
    },
    {
      cabin: "ECONOMY",
      label: "Economy Class",
      seatType: "economy",
      columns: [["A", "B", "C"], ["D", "E", "F"]],
      rows: [/* exact row list, e.g. skip 13 */],
      pitchInches: 32,
      widthLabel: '18.0"',
      totalSeats: 165,
      rowColumns: {
        // Empty string preserves alignment when a seat is missing
        12: [["A", "B", ""], ["", "E", "F"]],
      },
    },
  ],
  belly: {
    forwardSlots: 5,
    aftSlots: 5,
    bagsPerSlot: 35,
    stdPaxWeightKg: 80,
    bagWeightPerPaxKg: 20,
  },
},
```

> **Note for widebodies (`1-2-1` / `2-2-2` / `3-3-3` / `3-4-3`):** `PaxCabinMap.tsx` currently lays out 2-block narrowbody rows (`[portBlock, stbdBlock]`). When adding your first widebody with a center block, update the row renderer in `PaxCabinMap.tsx` to iterate over all blocks in `getRowColumns(zone, rowNum)` with aisles between them (and place the quiet row number in the first aisle).

---

## 6. Rules & Common Gotchas Checklist

- [ ] **No Unicode emojis** anywhere — `@remixicon/react` only (`AGENTS.md`).
- [ ] **Zero clutter markings** — no seat letters stamped on seats, no amber legroom bars, no dashed horizontal `EXIT` banners across the cabin. Only one quiet centered aisle row number per row.
- [ ] **Seats keep their cabin color** whether empty or occupied (`--pax-seat-*`). Only `pax-silhouette.svg` overlays in `--pax-figure` (`#38BDF8`).
- [ ] **Passenger orientation:** in `pax-silhouette.svg`, head sits at the headrest (`cy="16.4"`), so when `SeatIcon` applies `facing="left"` (`-rotate-90`), the head is on the **RIGHT** and shoulders face **LEFT** toward the nose.
- [ ] **Single `xmlns`** in every SVG — validate all 3 layers with `ET.fromstring()`.
- [ ] **Identical `viewBox`** across `-floor.svg`, `-amenities.svg`, and `-lines.svg`.
- [ ] **PWA / Service Worker cache:** after deploying brand-new `/airframes/*.svg` files to `live-dev`, a hard reload or waiting for the service worker prompt to update loads the new precached SVGs.
- [ ] **Widebody `Lower Deck`:** add a matching `<ICAO>LowerHull` component and swap it in `PaxCabinMap.tsx` (currently falls back to `A21NLowerHull`).
- [ ] **Tests pass:** run `npx.cmd vitest run src/components/pax/__tests__/PaxCabinMap.test.tsx src/pages/admin/__tests__/PaxCabinLab.test.tsx` (asserting `mappedRows === zone.rows` and exact `totalSeats`).
- [ ] **Visual check:** inspect light and dark modes, phone (`390px` horizontal scroll) and desktop (`1440px+`).
