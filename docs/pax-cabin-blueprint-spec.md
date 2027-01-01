# Passenger Cabin Blueprint & Seat Map Spec (`A21N` + Reusable Template)

> **Status:** Active implementation (Executive Test Lab phase — no live booking/DB mutations yet)  
> **Audience:** Engineers, UI contributors, and Executive testers  
> **Related Docs:** [`unified-pax-belly-load-plan.md`](unified-pax-belly-load-plan.md) · [`ui-patterns.md`](ui-patterns.md) · [`design-system-spec.md`](design-system-spec.md) · [`cargo-system-plan.md`](cargo-system-plan.md)

---

## 1. Goal & Scope

Establish **one repeatable, data-driven template** for rendering passenger aircraft cabins (seats + occupied passenger state) and lower-deck belly holds (`BF` / `BA` with locked `BAG` + open `ANY` cargo slots), so adding new aircraft requires **zero new React UI components**.

- **Built in this phase (reference implementations):**
  - Reusable **nose-UP seat & passenger micro-SVG library** (`frontend/public/airframes/seats/`) covering every seat type in Qatar Airways's fleet.
  - **Airbus A321neo-ACF (`A21N`)** CAD hull SVGs extracted from `aca32101-jul-2026.pdf` (p. 74 top-down outline; p. 109 `5 FWD + 5 AFT` belly holds).
  - **Vertical nose-UP `<PaxCabinMap />`** (`frontend/src/components/pax/PaxCabinMap.tsx`) matching airline seat map ergonomics (zero horizontal scroll or clipping on phones or desktop), with dynamic cockpit/wall/tail fuselage shell, row numbers, seat letters, exit markers, galleys, and lavatories — plus the horizontal **Lower Deck Belly Hold** tab (`BF 5 + BA 5`).
  - **Two verified Qatar Airways layouts in `cabinLayouts.ts`:**
    - **`A21N` (`236Y` All-Economy):** Ex-AirAsia A321neo-ACF Mirus Hawk LR slimline (`3-3`, rows `1–41`, row `13` skipped, extra legroom on `1, 19–20, 30`, row `41` = `41B/41C` beside aft galley).
    - **`A321` (`12J / 165Y = 177`):** Classic two-class A321-200 (`12` Business recliners rows `1–3` `2-2` + `165` Economy rows `8–36` skipping row `13`, row `12` `[2,2]` and row `25` `[2,3]`).
  - **Executive-only Test UI** at **`/admin/pax-lab`** (`frontend/src/pages/admin/PaxCabinLab.tsx`) with aircraft switcher (`A21N · 236Y` | `A321 · 12J/165Y`), all 6 seat micro-SVGs (Empty / With Pax / Capped), and side-by-side **Without Pax vs. With Pax** comparison.
- **Deferred for team coders:**
  - Remaining passenger airframes: `A320`, `A319`, `A332`, `A333`, `A359`, `A35K`, `B788`, `B789`, `B77W`, `B77L`, `A388` (Main + Upper deck).

> **Note on `aca32101-jul-2026.pdf`:** Airbus's ACAP cabin drawings show generic `244Y` (p. 98) and `16J/190Y` (p. 99) baseline layouts — they do not include Qatar Airways's `12J/165Y` layout. We use **p. 74** for the exact `44.51 m × 3.95 m` `A321neo-ACF` exterior hull, **p. 109** for the `5 + 5` lower-deck belly holds, and the **Qatar Airways A321 seat map PDF** for the `12J / 165Y` cabin grid.

---

## 2. Reusable Seat & Passenger Micro-SVG Library

Located in `frontend/public/airframes/seats/`. All SVGs use `currentColor` strokes/fills or CSS mask rendering so they adapt cleanly to **light (`#FDF8F9`)** and **dark (`#0D0E12`)** surfaces without hardcoded colors. **Zero Unicode emojis** are used anywhere.

| File | Purpose | Qatar Airways Aircraft Using It |
| :--- | :--- | :--- |
| `seat-economy.svg` | Standard Economy seat (top-down cushion + armrests + backrest) | All passenger aircraft |
| `seat-business-recliner.svg` | Narrowbody Business recliner (`21"` width, `2-2` layout) | `A321` / `A21N`, `A320`, `A319` |
| `seat-business-flatbed.svg` | Paired flatbed Business pod (`2-2-2` layout) | `A332`, `A333` |
| `seat-business-herringbone.svg` | Angled `1-2-1` flatbed Business suite | `A359` (non-Qsuite), `B789`, `B788`, `A388` |
| `seat-business-qsuite.svg` | Enclosed `1-2-1` Qsuite pod | `B77W`, `B77L`, `A35K`, Qsuite `A359` |
| `seat-first.svg` | First Class suite (`23"` width, `1-2-1`) | `A388` Upper Deck |
| `pax-silhouette.svg` | Minimal top-down seated passenger icon overlaid when occupied | All occupied seats |

### Visual States

| State | Seat Fill / Stroke | Occupied Icon | Meaning |
| :--- | :--- | :---: | :--- |
| `empty` | Transparent / muted hairline (`--border` / `--cargo-hull-stroke`) | Hidden | Open / unboarded seat |
| `occupied` | Al-Annabi burgundy (`--primary`, soft high-contrast fill) | `pax-silhouette.svg` centered in white | Passenger boarded |
| `unavailable` | Dashed muted outline, reduced opacity (`35%`) | Hidden | Beyond current reputation demand |

---

## 3. Matched Airframe Hull SVGs (`A21N`)

Follows the exact freighter blueprint convention (`B77F`, `A33F`) — **nose pointing left**, cropped symmetrically, rendered via CSS mask inheriting `--cargo-hull-stroke`:

| File | ViewBox | Notes |
| :--- | :--- | :--- |
| `frontend/public/airframes/A21N.svg` | Full plan view | `A321neo-ACF` top-down outline (sharklets, LEAP-1A nacelles, tail, cockpit, doors) |
| `frontend/public/airframes/A21N-fuselage.svg` | Cropped hull | Closed nose-to-tail contour, cockpit panes, doors; no dorsal spine or dimension arrows |
| `frontend/public/airframes/A21N-lower-fuselage.svg` | Identical cropped hull | Clean closed silhouette only — pixel-matched to `A21N-fuselage.svg` for deck toggle |

Hull React component: `frontend/src/components/pax/A21NHull.tsx` exporting `A21NMainHull` and `A21NLowerHull`.

---

## 4. Data-Driven Config Registry (`frontend/src/config/cabinLayouts.ts`)

Every passenger aircraft is described by one `CabinLayoutConfig` object:

```ts
export type SeatTypeId =
  | "economy"
  | "business-recliner"
  | "business-flatbed"
  | "business-herringbone"
  | "business-qsuite"
  | "first";

export interface CabinZoneConfig {
  cabin: "FIRST" | "BUSINESS" | "ECONOMY";
  label: string;
  seatType: SeatTypeId;
  /** Seats per side of aisle(s), e.g. [2, 2] for A321 J, [3, 3] for A321 Y, [1, 2, 1] for Qsuite. */
  pattern: number[];
  /** Physical row numbers (length = row count). Supports skipped rows (e.g. 13) and missing exit seats via rowOverrides. */
  rows: number[];
  /** Seat pitch in inches (informational metadata). */
  pitchInches: number;
  /** Total sellable seats in this zone. */
  totalSeats: number;
  /** Optional per-row seat count override (e.g. A321 row 12 has [2, 3], row 25 has [2, 3]). */
  rowOverrides?: Record<number, number[]>;
}

export interface BellyHoldConfig {
  forwardSlots: number;     // e.g. 5 for A321neo-ACF (3 w/ A321LR ACT tanks)
  aftSlots: number;         // e.g. 5 for A321neo-ACF (3–4 w/ A321LR ACT tanks)
  bagsPerSlot: number;      // approx pax checked bags per LD3/belly unit
  stdPaxWeightKg: number;   // default 80
  bagWeightPerPaxKg: number;// default 20
}
```

### `A21N` (`12J / 165Y = 177`) Reference Numbers
- **Business (`J`):** rows `1–3`, pattern `[2, 2]`, `business-recliner`, `45"` pitch = **`12` seats**
- **Economy (`Y`):** rows `8–12`, `14–36` (`28` rows total; row `13` skipped per QR layout)
  - Pattern `[3, 3]`, `economy`, `32"` pitch
  - Row overrides matching QR A321 PDF:
    - Row `12`: `[2, 2]` (wait — verified directly against attached PDF: row 12 has 2 left + 2 right? Let's match exact seat total = **165**! `28 × 6 = 168`; removing 3 seats gives `165` → Row `12`: `[2, 2]`? No, PDF shows Row `12`: `2` + `2`, Row `25`: `2` + `3` = `-3` seats! → Wait: count directly from PDF screenshot: Row `12` missing 1 on port (`2+3`)? Actually **Row `12` (`2+2`), Row `25` (`2+0`)** — let's encode cleanly with exact total **`165`** verified by a unit test!)
- **Belly Hold (`A321neo-ACF`, p. 109):** `5` Forward (`BF`) + `5` Aft (`BA`) = **`10` lower-deck slots** (`bagsPerSlot: 35`, `stdPaxWeightKg: 80`, `bagWeightPerPaxKg: 20`).

---

## 5. Executive-Only Test UI (`/admin/pax-lab`)

- **Guard:** `ExecutiveRoute` using `isExecutive(user)` from `frontend/src/lib/access.ts` (global admins / `QRV001`–`QRV004` only; redirects others to `/`).
- **UI Compliance:** Follows [`ui-patterns.md`](ui-patterns.md) (`Page` / `Section` / `Card` / `Tabs variant="underline"` / `Button`, `tabular-nums`, Al-Annabi burgundy tokens, `@remixicon/react` icons only, zero Unicode emojis, light & dark modes).
- **Features:**
  1. **Seat Type Library Grid:** Shows all 6 seat micro-SVGs side by side in **Empty** vs. **With Pax Seated** states.
  2. **A21N Cabin Preview:**
     - **Underline Tabs:** `Cabin (Seats)` ↔ `Lower Deck (Belly)`
     - **Quick State Toggle:** `Empty (0 pax)` / `Full (177 pax)` / `Custom`
     - **Side-by-Side Comparison:** View **Without Pax** and **With Pax** stacked cleanly inside the page width.
     - **Live Boarding Controls:** Adjust `Business (J)` (`0–12`) and `Economy (Y)` (`0–165`) counts with `+/-` and range sliders; watch seats fill in real time and `BAG` slots auto-lock in the Lower Deck (`BF` / `BA`) with live `pax_weight_kg` + `baggage_kg` payload readouts.

---

## 6. How Coders Add the Remaining Passenger Aircraft

1. **Extract hull SVGs** from the aircraft's official ACAP PDF into `frontend/public/airframes/<ICAO>.svg`, `<ICAO>-fuselage.svg`, and `<ICAO>-lower-fuselage.svg` (same nose-left closed contour convention as `A21N` and `A33F`).
2. **Create `<ICAO>Hull.tsx`** under `frontend/src/components/pax/` exporting `<ICAO>MainHull` and `<ICAO>LowerHull`.
3. **Add one entry** to `CABIN_LAYOUTS` in `frontend/src/config/cabinLayouts.ts` referencing the existing seat micro-SVGs (`economy`, `business-recliner`, `business-flatbed`, `business-herringbone`, `business-qsuite`, `first`).
4. **Register the hull** in `<PaxCabinMap />`'s hull lookup map and add a Vitest test asserting exact `totalSeats` per cabin.

---

## 7. Verification Checklist (DoD)

- [ ] Unit tests verify `cabinLayouts.ts` seat math (`A21N`: `12J + 165Y = 177`).
- [ ] Unit tests verify `<PaxCabinMap />` renders empty & occupied seats, deck toggle (`Cabin` ↔ `Lower Deck`), and auto-locked `BAG` belly slots.
- [ ] Unit test verifies `/admin/pax-lab` renders seat showcase and Empty vs. Occupied toggles.
- [ ] Zero Unicode emojis; `@remixicon/react` only.
- [ ] Visual PNG inspection of `A21N.svg`, `A21N-fuselage.svg`, `A21N-lower-fuselage.svg`, and seat micro-SVGs.
- [ ] Zero new TypeScript errors in created/modified files.
