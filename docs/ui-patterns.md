# UI Patterns

**Read this before building or restyling any screen.** It is how OryxOps pages look now. Where another document (older specs, the Stitch brief, design inspiration, issue texts) says otherwise about layout or components, this one wins. Colour tokens stay in [design-system-spec.md](design-system-spec.md).

Pages to copy from: `pages/Dashboard.tsx`, `pages/Fleet.tsx`, `pages/LiveFleet.tsx`, `pages/cargo/CargoFleet.tsx` (all under `frontend/src/`).

## 1. Principles

- Show only what the pilot acts on. No section subtitles, explanatory captions or labels that repeat what is already visible.
- The normal state has no label. "Ready", "Parked" and "On ground" are silent; "Airborne", "Stopped" and "Claimed" are shown.
- Compact. No large empty areas or tall cards. A heading sits right above what it names.
- One action per row, on the row. No side panel that repeats the selected row.

## 2. Page skeleton

```tsx
<Page title="Cargo Fleet" actions={<Button variant="outline" size="sm">Browse Warehouse</Button>}>
  <Section title="LIVE Fleet" note="2 aircraft">
    <div className="md:space-y-3">{rows}</div>
  </Section>
</Page>
```

- `Page`, `Section` and `Stat` come from `components/layout/Page.tsx`. Never write a page container, `h1` or section heading by hand.
- One column (`max-w-4xl`, set by `Page`). No sidebars or 12-column dashboards on pilot pages. A dense staff table may pass a wider `className`.
- No logo banners or hero headers. The sidebar already carries the brand.

## 3. A row of something (aircraft, flight, load)

```tsx
<article className="border-t border-border py-3 md:rounded-2xl md:border-x md:border-b md:bg-card md:px-4">
```

- Phones: no card box, a hairline between items, full width. From `md`: a card.
- Never a card inside a card. Padding above and below is equal.
- Order: the identifier, then where and what state, then details, then the action.
- Identifier (registration): `text-2xl font-black leading-none tracking-tight sm:text-3xl`.
- The action button sits at the end of the row; on phones it is full width (`max-sm:w-full`).
- Aircraft artwork on the right, from `aircraftPhoto()` in `components/ops/FlightAssignment.tsx`.

A short list of simple lines (handoff legs, API logins) goes in one `Card` with `divide-y divide-border px-4`.

## 4. Type, places and state

| What | How |
| :--- | :--- |
| Body | `text-sm`; secondary text `text-muted-foreground` |
| Numbers | `tabular-nums`. No `font-mono` and no tiny uppercase tracked labels. |
| ICAO code | Bold and large; flag beside it |
| City | `[font-family:var(--font-artistic)] text-primary` |
| Route | `components/ops/Airport.tsx`: departure left, arrival right and mirrored, on every screen |
| State | Coloured text with a Remix icon, not a badge or pill. Amber `text-amber-600 dark:text-amber-400` needs attention; emerald `text-emerald-700 dark:text-emerald-400` is flying |

## 5. Components to use

| Need | Use |
| :--- | :--- |
| Buttons | `ui/button` with its variants. Do not restyle its colours |
| Switching views or filtering | `ui/tabs` with `variant="underline"`; `ui/select` for long lists |
| Search | `kokonut/shimmer-input` |
| Big numbers | `Stat`, in one row inside a `Card`, only if the pilot uses them |
| Destructive or hard to undo | `kokonut/hold-to-confirm` |
| Time and progress | `ui/timeline` |
| A score out of a maximum | A ring with the number inside (`Ring` in `CargoFleet.tsx`), or `ui/progress` for a long bar |

**Do not use on new or redesigned screens:** `BentoGrid`, `GlowCard`, `PhaseRail`, KPI tile grids, `StatusPill` for normal states, gradients, watermarks or blurred glass panels. Some older screens still have them until they are redesigned; do not copy them.

## 6. Loading, empty and errors

- Loading: `ui/skeleton` blocks shaped like the content.
- Empty: one plain sentence, no card. Leave out a whole section that is only ever optional.
- Failed to load: one sentence and a `Retry` button.
- A failed action: a line with `role="alert"` near the top of the page.

## 7. Before you finish

- [ ] Checked on a phone width (390px) and desktop, in light and dark.
- [ ] Every action the old screen had still works.
- [ ] No emojis; icons from `@remixicon/react` only.
- [ ] Keyboard reaches every control; decorative images have `alt=""` and icons `aria-hidden`.
- [ ] If the page needed a new pattern, it is added here.
