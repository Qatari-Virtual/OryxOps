# Design System Specification

> The Official Visual and Component Architecture for OryxOps, harmonized with the Qatar Airways Virtual (`qatarivirtual.com`) brand identity.

---

## 1. Design Direction & Brand Personality

OryxOps is an executive-tier aviation operations console. Its visual language merges the luxury and heritage of **Qatar Airways Virtual (Al-Annabi / Annabi Burgundy)** with the dense, real-time utility demanded by virtual airline dispatchers, flight operations officers, and airline captains.

### Core Visual Attributes
- **Heritage & Luxury:** Centered around the iconic Qatar Al-Annabi deep burgundy (`#6A0C2C` / `#A8244E`) complemented by subtle champagne gold highlights (`#C5A059`).
- **Operational Clarity:** High information density without visual clutter. Operational numbers (UTC, altitude, ground speed, coordinates, registrations) use tabular monospace typography.
- **Surface Elevation:** Hairline borders (`1px`); no glass blur or heavy shadows.
- **Layout and components:** see [ui-patterns.md](ui-patterns.md).
- **Visual Blueprints:** For live screenshot references of headers, metric counters, flight phase rails, accordions, and pilot cards, see [**Design Inspiration Reference**](file:///c:/Users/bum90/Bumy/Coding/OryxOps/docs/design-inspiration.md).

---

## 2. Color Palette & Semantic Tokens

The design system is powered by semantic CSS variables defined in `frontend/src/style.css` (or `globals.css`). Components use semantic CSS tokens rather than hardcoded hex colors, enabling automatic light and dark mode adaptation.

Dark mode is the `.dark` class on `<html>`, set by the header toggle. The top bar has no currency switch: amounts are in QAR only. Tailwind `dark:` utilities follow that class, not the operating system (`@custom-variant dark` in `style.css`).

### 2.1 Brand Tokens (Al-Annabi & Champagne Gold)

```mermaid
flowchart LR
    subgraph BrandBurgundy ["Qatar Al-Annabi Palette"]
        B1["Deep Dark (#4A0820)"]
        B2["Primary Maroon (#6A0C2C)"]
        B3["Vibrant Rose (#A8244E)"]
        B4["Soft Highlight (#8A1840)"]
    end
    subgraph BrandAccents ["Aviation Accents"]
        G1["Champagne Gold (#C5A059)"]
        G2["Imperial Gold (#D4AF37)"]
        S1["Dark Canvas (#0D0E12)"]
        S2["Card Surface (#161920)"]
    end
```

| Token | Light Theme | Dark Theme | Role / Usage |
| :--- | :--- | :--- | :--- |
| `--brand` | `#6A0C2C` | `#A8244E` | Primary brand burgundy, selected states, CTA buttons |
| `--brand-dark` | `#4A0820` | `#6A0C2C` | Deep burgundy gradient stops, bold typography |
| `--brand-light` | `#8A1840` | `#C23867` | Hover backgrounds, secondary accents |
| `--brand-pale` | `#FDF8F9` | `#1A0E12` | Subtle brand-tinted surfaces & badge backgrounds |
| `--brand-border` | `#EAD9DF` | `#3F1E29` | Brand-tinted borders and dividers |
| `--brand-gold` | `#C5A059` | `#E5C378` | Champagne gold accent: VIP flights, TOD alerts, badges |
| `--brand-gold-glow` | `rgba(197, 160, 89, 0.15)` | `rgba(229, 195, 120, 0.25)` | Kokonut UI glow borders and focus rings |

---

### 2.2 Standard shadcn/ui Variable Mapping

To ensure seamless integration with the standard **shadcn/ui** component suite, the root tokens are mapped as follows:

```css
@layer base {
  :root {
    /* ── Light Mode (Clean Executive Portal) ──────────────── */
    --background: oklch(99.5% 0.002 240);
    --foreground: oklch(25% 0.02 250);
    --card: #ffffff;
    --card-foreground: oklch(25% 0.02 250);
    --popover: #ffffff;
    --popover-foreground: oklch(25% 0.02 250);
    --primary: #5C0632;               /* Al-Annabi Burgundy */
    --primary-foreground: #ffffff;
    --secondary: oklch(96% 0.005 240);
    --secondary-foreground: oklch(25% 0.02 250);
    --muted: oklch(96% 0.005 240);
    --muted-foreground: oklch(50% 0.01 250);
    --accent: oklch(75% 0.09 90);
    --accent-foreground: oklch(25% 0.05 80);
    --destructive: oklch(65% 0.22 25);
    --destructive-foreground: #ffffff;
    --border: oklch(92% 0.01 240);     /* Clean hairline border */
    --input: oklch(92% 0.01 240);
    --ring: #5C0632;
    --radius: 0.75rem;

    /* Operational Table Header (qatarivirtual.com style) */
    --table-header-bg: #6A0C2C;
    --table-header-fg: #ffffff;
    --table-header-burgundy: #6A0C2C;
    --table-header-burgundy-fg: #ffffff;

    /* Semantic Flight Status */
    --status-airborne: #10b981;
    --status-radar: #0284c7;
    --status-tod: #f59e0b;
    --status-stopped: #e11d48;
    --status-parked: #6366f1;
  }

  .dark {
    /* ── Dark Mode (Night Cockpit / Glass Aesthetic) ──────── */
    --background: #0d0e12;
    --foreground: #f3f4f6;
    --card: #161920;
    --card-foreground: #f3f4f6;
    --popover: #161920;
    --popover-foreground: #f3f4f6;
    --primary: #a8244e;               /* Regal Burgundy Highlight */
    --primary-foreground: #ffffff;
    --secondary: #1e2028;
    --secondary-foreground: #cbd5e1;
    --muted: #1e2028;
    --muted-foreground: #94a3b8;
    --accent: #2b141c;
    --accent-foreground: #f3f4f6;
    --destructive: #e11d48;
    --destructive-foreground: #ffffff;
    --border: #272a35;
    --input: #272a35;
    --ring: #a8244e;
    --radius: 0.75rem;

    /* Operational Table Header (Night Cockpit) */
    --table-header-bg: #4A0820;
    --table-header-fg: #ffffff;

    /* Semantic Flight Status (Night) */
    --status-airborne: #34d399;
    --status-radar: #38bdf8;
    --status-tod: #fbbf24;
    --status-stopped: #fb7185;
    --status-parked: #818cf8;
  }
}
```

---

### 2.3 Tailwind CSS v4 `@theme` Configuration

The semantic tokens are bound to Tailwind utility classes via `@theme static` in `frontend/src/style.css`:

```css
@theme static {
  /* Qatar Al-Annabi Brand Tokens */
  --color-brand: var(--brand);
  --color-brand-dark: var(--brand-dark);
  --color-brand-light: var(--brand-light);
  --color-brand-pale: var(--brand-pale);
  --color-brand-border: var(--brand-border);
  --color-brand-hover-bg: var(--brand-hover-bg);
  --color-brand-gold: var(--brand-gold);
  --color-brand-gold-glow: var(--brand-gold-glow);

  /* shadcn/ui Semantic Color Tokens */
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-card: var(--card);
  --color-card-foreground: var(--card-foreground);
  --color-popover: var(--popover);
  --color-popover-foreground: var(--popover-foreground);
  --color-primary: var(--primary);
  --color-primary-foreground: var(--primary-foreground);
  --color-secondary: var(--secondary);
  --color-secondary-foreground: var(--secondary-foreground);
  --color-muted: var(--muted);
  --color-muted-foreground: var(--muted-foreground);
  --color-accent: var(--accent);
  --color-accent-foreground: var(--accent-foreground);
  --color-destructive: var(--destructive);
  --color-destructive-foreground: var(--destructive-foreground);
  --color-border: var(--border);
  --color-input: var(--input);
  --color-ring: var(--ring);

  /* Flight Status Colors */
  --color-status-airborne: var(--status-airborne);
  --color-status-radar: var(--status-radar);
  --color-status-tod: var(--status-tod);
  --color-status-stopped: var(--status-stopped);
  --color-status-parked: var(--status-parked);

  /* Table Header */
  --color-table-header-bg: var(--table-header-bg);
  --color-table-header-fg: var(--table-header-fg);
  --color-table-header-burgundy: var(--table-header-burgundy);
  --color-table-header-burgundy-fg: var(--table-header-burgundy-fg);

  /* Radius Tokens */
  --radius-sm: calc(var(--radius) - 4px);
  --radius-md: calc(var(--radius) - 2px);
  --radius-lg: var(--radius);
  --radius-xl: calc(var(--radius) + 4px);
}
```

---

## 3. Typography & Monospace Rules

Aviation operations demand instant legibility and zero number jitter when values update in real time.

1. **Primary Sans:** System UI, `-apple-system`, BlinkMacSystemFont, `Inter`, `Segoe UI`, Roboto, sans-serif.
   - Clean, neutral, high x-height for readability.
2. **Tabular Monospace (`font-mono`):**
   - Mandatory for:
     - UTC timestamps (`14:25:00Z`).
     - Flight numbers & callsigns (`QTR843`, `QR001`).
     - ICAO/IATA codes (`OTHH/DOH`, `EGLL/LHR`).
     - Aircraft registrations (`A7-APC`).
     - Altitude, Ground Speed, Heading (`FL380`, `482 kts`, `312°`).
     - Coordinates (`25.2731° N, 51.6081° E`).
3. **Display Headings:** Tight tracking (`tracking-tight`), heavy weight (`font-extrabold` or `font-black`), branded with `--brand-dark` or gradient Al-Annabi clips.

---

## 3.1 Strict Iconography Standard: Zero Emojis, Remix Icons Only

> [!IMPORTANT]
> **Strict Repository Rule:** Never use raw Unicode emojis (`📌`, `⚡`, `✈️`, `⚠️`, `✅`, `❌`, `🔥`, `🗺️`, etc.) anywhere in UI components, buttons, badges, table headers, alerts, modals, status labels, or tooltips.

To maintain visual harmony, high-contrast readability, and alignment with Qatar Airways Virtual brand identity, OryxOps standardizes **exclusively on Remix Icon (`@remixicon/react`)**. Both Lucide icons (`lucide-react`) and raw emojis are strictly prohibited across the entire repository.

### Why Emojis Are Strictly Prohibited:
1. **Operating System Inconsistency:** Unicode emojis render with wildly different glyph geometries, colors, and line-heights across Windows (Segoe UI Emoji), macOS / iOS (Apple Color Emoji), Android (Noto Color Emoji), and Linux.
2. **Stroke Weight Disruption:** Colorful rasterized/bitmap emoji glyphs clash with the precise 2px / 1.5px optical stroke weight of OryxOps typography and vector icons.
3. **Inability to Inherit Theme Colors:** Emojis cannot inherit CSS variables (`currentColor`, `--brand`, `--primary`, `--muted-foreground`), resulting in harsh color mismatches in dark mode.
4. **Brand Tone Violation:** OryxOps is an executive-tier aviation operations system. Emojis degrade the premium, distinguished character of Qatar Airways Virtual (`qatarivirtual.com`).

### Standard Concept-to-Icon Mapping:
| Intended Meaning | Forbidden Emoji | Mandatory Remix Icon (`@remixicon/react`) |
| :--- | :--- | :--- |
| Pinned / Sticky Header | `📌` | `<RiPushpinLine className="h-4 w-4" />` |
| Speed / Virtualization / Performance | `⚡` | `<RiFlashlightLine className="h-4 w-4" />` / `<RiSpeedUpLine />` |
| Flight / Aircraft | `✈️` | `<RiPlaneLine className="h-4 w-4" />` |
| Departure / Takeoff | `🛫` | `<RiFlightTakeoffLine className="h-4 w-4" />` |
| Arrival / Landing | `🛬` | `<RiFlightLandLine className="h-4 w-4" />` |
| Route Map / Navigation | `🗺️` | `<RiRouteLine className="h-4 w-4" />` / `<RiMap2Line />` |
| Alert / Warning | `⚠️` | `<RiAlertLine className="h-4 w-4" />` |
| Confirmed / Success | `✅` | `<RiCheckLine className="h-4 w-4" />` |
| Error / Reject | `❌` | `<RiCloseLine className="h-4 w-4" />` |
| Search / Inspection | `🔍` | `<RiSearchLine className="h-4 w-4" />` |
| Configuration / Settings | `⚙️` | `<RiSettings3Line className="h-4 w-4" />` |
| Telemetry / Dashboard | `📊` | `<RiDashboardLine className="h-4 w-4" />` |

### Sizing Standard:
- **`size={14}` / `h-3.5 w-3.5`:** Compact table badges, inline status chips, dense monospace metrics.
- **`size={16}` / `h-4 w-4`:** Standard buttons, form triggers, table headers, tabs.
- **`size={20}` / `h-5 w-5`:** Primary navigation rails, drawer handles, action pickers.
- **`size={24}` / `h-6 w-6`:** Modal dialog headers, bento card title indicators.

---

### 3.2 Page Design Guidelines

Moved to [ui-patterns.md](ui-patterns.md), the guide for every screen.

**Cargo Fleet (`/cargo`, `TASK-7.19`):** one column of aircraft rows; assigned route and deck load in the row (no selected-aircraft panel); reputation as one card with a ring each for the score, landing rate and on time, and the delivery window; open handoff legs only when there are any.

**Pilot cargo pages (`TASK-7.21`):** two places, **Cargo** (`/cargo`: current flight on top, then aircraft and open legs) and **Cargo Map**, plus one page per flight.

**Flight page (`/cargo/flight/:fleetId`):** underline steps Load, Depart, Fly, Deliver. Load and Deliver are the load bay; Depart and Fly are the flight's route, departure and PIREP. It opens on the step the flight has reached. `/cargo/dispatch/:fleetId` redirects to it, `/cargo/warehouse` redirects to the map, and `/cargo/flights/:manifestId` still shows a single manifest. No monospace or all-caps text. On a phone the aircraft is the zoomed drawing scrolled sideways, edge to edge, pallets are rows as in docs/ui-patterns.md (destination, then name, weight and state as coloured text, no badges) on every screen size, the deck bar shows only load and view controls, the Depart and Fly steps are one column using Airport, Section and the same rows, and the deck bar shows only weight, slot count and Clear.

**Cargo Map (`/cargo/map`, `TASK-7.20`):** full screen like Fleet Tracker, using `TrackerMap`, a marker per airport. A floating panel (bottom sheet on phones) lists the airports with pallets; picking one draws its routes and lists its batches by route, where they can be reserved; picking a destination narrows to it. The airport's panel can be searched and filtered by product. A bar at the bottom shows reservations once there are any.

**Fleet rows:** on phones the registration spans the screen with the aircraft overlapping it. City names use `--font-artistic` in `--primary`.

**Charts and motion**
- A time bar is drawn to scale. No icon, ticks or legend dots; labels are small and quiet, with one accent colour (amber) for the action point.
- Motion is rare: one entrance on first load (never on refetch) and slow contrails while airborne, both off under `prefers-reduced-motion`.

## 4. Component Architecture: shadcn/ui + Kokonut UI

The component architecture is divided into two synergistic layers:

```mermaid
flowchart TD
    subgraph Layer1 ["Layer 1: shadcn/ui Primitives (/components/ui)"]
        Btn["Button (Variants: default, burgundy, gold, ghost, outline)"]
        Bdg["Badge (Flight status, ranking, assignment state)"]
        Crd["Card (Elevated, bordered, header/content/footer)"]
        Dlg["Dialog & Sheet (Modals, side drawers, slide-overs)"]
        Tbl["Table (Dense flight lists, schedule catalogs)"]
        Tbs["Tabs (Flight phases, briefing sections)"]
        Inp["Input & Select (Search, booking forms, filters)"]
        Sklt["Skeleton (Smooth loading states for telemetry)"]
    end

    subgraph Layer2 ["Layer 2: Kokonut UI Micro-Interactions (/components/kokonut)"]
        ActLst["Action List (Interactive flight/aircraft picker)"]
        GlwCrd["Glow Card (TOD alerts, executive callouts)"]
        ShmInp["Shimmer Input (Global ICAO / callsign search)"]
        PhsStp["Phase Rail (Flight phase progress tracker)"]
        BntGrd["Bento Grid (Operational metric cockpit)"]
        HldBtn["Hold to Confirm Button (High-stakes unassign / release)"]
        StsPl["Status Dot & Pill (Quiet static state indicator)"]
    end

    subgraph Layer3 ["Layer 3: Operational Mock Widgets (/components/ops)"]
        AssignCard["Self-Assignment Card"]
        TODWidget["Live TOD & Step-Climb Tracker"]
        AircraftList["Categorized Unassigned Aircraft Card"]
        ACARSConsole["ACARS Live Feed Log"]
    end

    Layer1 --> Layer3
    Layer2 --> Layer3
```

### 4.0 Core Utilities & Test Foundation

#### Class Name Merger (`frontend/src/lib/utils.ts`)
- **API:** `cn(...inputs: ClassValue[]): string`
- **Purpose:** Combines `clsx` and `tailwind-merge` (`twMerge`) to allow conditional styling without duplicate or conflicting Tailwind CSS classes (e.g. `cn("px-2", condition && "px-4", "text-white")` resolves cleanly to `"px-4 text-white"`).
- **Types:** `ClassValue` from `clsx`.

#### Test Environment Setup (`frontend/src/test/setup.ts` & `frontend/vite.config.ts`)
- **Framework:** Vitest with `jsdom` testing environment.
- **DOM Matchers:** `@testing-library/jest-dom/vitest` registered globally in `setup.ts`.
- **Path Aliasing:** `@/*` mapped to `frontend/src/*` in Vite and TypeScript configs.

### 4.1 shadcn/ui Core Primitives (`frontend/src/components/ui/`)

> **Iron Rule: Never Author shadcn Components from 0.**
> Always pull the official primitive from the shadcn registry via `npx shadcn@latest add <component>` (inside `frontend/`, configured via `frontend/components.json`) or copy from the official shadcn/ui repository, then apply the **3 Mandatory OryxOps Adaptations**:
> 1. **Remix Icon Only:** Swap any `lucide-react` icons to `@remixicon/react` (`RiCloseLine`, `RiCheckLine`, `RiArrowRightLine`).
> 2. **Tailwind CSS v4 & 60fps Animations:** Replace `tailwindcss-animate` classes with GPU-accelerated keyframe animations in `style.css` (`translate3d`, `opacity`, `cubic-bezier(0.16, 1, 0.3, 1)`).
> 3. **Al-Annabi Brand Tokens:** Map colors to Qatar Al-Annabi CSS variables (`--brand`, `--primary: #6A0C2C`, `--ring`, `--border: #ead9df`, `--card`) and use `rounded-xl` / `rounded-2xl` radii.

1. **Button (`button.tsx`):**
   - Variants: `default` (Burgundy), `secondary`, `outline`, `ghost`, `gold` (Champagne Accent), `destructive`.
   - Sizes: `sm` (compact ops table), `default`, `lg`, `icon`.
   - States: `loading` with spinning spinner, `disabled`.
2. **Badge (`badge.tsx`):**
   - Variants: `default`, `burgundy`, `gold`, `airborne` (emerald), `radar` (sky), `tod` (amber), `stopped` (rose), `parked` (indigo).
3. **Card (`card.tsx`):**
   - Standard container for telemetry panels, schedule cards, and operational advisories. Hairline border, `rounded-xl`, subtle backdrop blur, and dark-mode elevation.
   - **Subcomponents:** `CardHeader`, `CardTitle`, `CardDescription`, `CardContent`, `CardFooter`.
   - **Variants:**
     - `default`: Clean hairline border (`--border`), subtle backdrop blur (`backdrop-blur-md`), dark mode elevation, and standard card surface (`bg-card text-card-foreground`).
     - `accent-stripe`: Signature 4px vertical Al-Annabi burgundy stripe (`border-l-4 border-l-brand`) along the left edge for NOTAMs, dispatch advisories, and pilot quotes (as seen in `qatarivirtual.com`). Renders with hairline borders on top, right, and bottom to eliminate layout shift.
     - `fleet`: Deep burgundy canvas (`#4A0820` / `var(--brand-dark)`) with high-contrast text (`text-white`) and faded ICAO code watermark typography in the background.
   - **Props:**
     - `variant?: "default" | "accent-stripe" | "fleet"` (defaults to `"default"`).
     - `watermark?: string` (optional background watermark text, defaults to `"OTHH"` when `variant="fleet"`).
     - Standard HTML div attributes (`className`, `children`, `onClick`, ARIA attributes, etc.).
   - **Accessibility & Contrast:**
     - Meets WCAG AA contrast ratio (> 4.5:1) in both Light (`#FDF8F9`) and Dark (`#0D0E12`) canvases.
     - `variant="fleet"` ensures `CardTitle` and `CardDescription` maintain contrast against deep burgundy via group contextual tokens.
     - Background watermark is `aria-hidden="true"` and `pointer-events-none`.
4. **Vertical Timeline (`timeline.tsx`):**
   - Vertical operational timeline with continuous burgundy spine and circular state nodes for ACARS events and flight phase logs.
5. **Dialog & Sheet (`dialog.tsx`, `sheet.tsx`):**
   - Accessible modal dialog and sliding drawer overlays powered by `@radix-ui/react-dialog`.
   - **Dialog API:**
     - `Dialog` (Root state manager)
     - `DialogTrigger` (Trigger button or element)
     - `DialogPortal` (Portaled overlay mount)
     - `DialogClose` (Accessible close trigger)
     - `DialogOverlay` (Backdrop with `bg-black/60` and `backdrop-blur-xs`)
     - `DialogContent` (Centered elevated modal container with Al-Annabi border, smooth scale/fade animations, and Remix Icon `RiCloseLine` close button)
     - `DialogHeader`, `DialogFooter`, `DialogTitle`, `DialogDescription`
   - **Sheet API:**
     - `Sheet` (Root state manager)
     - `SheetTrigger`, `SheetPortal`, `SheetClose`, `SheetOverlay`
     - `SheetContent` with `side`: `"right" | "bottom" | "left" | "top"` (default: `"right"`).
       - `side="right"`: Slide-out drawer from right edge (`sm:max-w-md`), tailored for Flight Dispatch Briefing, route remarks, and operational NOTAMs.
       - `side="bottom"`: Slide-up bottom sheet (`max-h-[85vh]` with `rounded-t-2xl`), tailored for mobile aircraft inspection, quick telemetry checklist, and ramp status checks.
       - `side="left"` / `side="top"`: Standard directional drawer options.
     - `SheetHeader`, `SheetFooter`, `SheetTitle`, `SheetDescription`
   - **Accessibility & Focus Management:**
     - Focus trap: When opened, focus is automatically moved to within the dialog/sheet content and trapped.
     - Dismissal: Automatically dismisses on `Escape` keypress or backdrop overlay click.
     - ARIA roles: `role="dialog"`, `aria-modal="true"`, accessible title and description associations.
   - **Motion & Performance (60fps):**
     - GPU-accelerated transforms (`translate3d`, `scale3d`) and opacity transitions with cubic-bezier easing (`cubic-bezier(0.16, 1, 0.3, 1)`), guaranteeing buttery smooth 60fps performance on all viewports without layout thrashing.
5. **Table (`table.tsx`):**
   - High-density table support with monospace cell alignment for aviation operational data and Route Database views.
   - **Subcomponents:** `Table`, `TableHeader`, `TableBody`, `TableFooter`, `TableRow`, `TableHead`, `TableCell`, `TableCaption`.
   - **Header Variants:**
     - `variant="burgundy"`: Solid Qatar Al-Annabi burgundy header background (`--table-header-bg: #6A0C2C` with bold white text `--table-header-fg: #ffffff`), matching the `qatarivirtual.com` Route Database.
        > [!NOTE]
        > **Brand Consistency Rule:** The burgundy header intentionally preserves the signature Qatar Al-Annabi primary maroon (`#6A0C2C`) across both light and dark operational modes rather than shifting to muted tones, ensuring immediate brand recognition and high contrast identical to `qatarivirtual.com`.
     - `variant="default"`: Clean transparent/muted header background with subtle hairline border.
   - **Density & Monospace Rules:**
     - `density="compact"`: Compact vertical padding (`py-2 px-3`) optimized for multi-row operational telemetry, flight catalogs, and ACARS feeds.
     - `mono={true}` on `TableCell` / `TableHead`: Applies `font-mono tabular-nums` for UTC timestamps, ICAO codes, and flight numbers.
     - Right-aligned monospace duration cells (`align="right"`).
   - **Aviation Features:**
     - Callsign outline badge helpers (`QR1 Classic`, `QR1`, `QR3`, `+6`).
     - Route map modal/drawer trigger icon (`RiMapPin2Line` / `RiRouteLine`).
     - Sortable headers with visual direction indicator (`RiArrowUpSLine`, `RiArrowDownSLine`, `RiArrowUpDownLine`) and ARIA sort attributes.
     - Resizable column widths with accessible drag handles and column width presets (`fixedLayout` mode).
     - Configurable sticky header support (`stickyHeader` on `Table` or `sticky` on `TableHeader`) pinning the header at the top during scroll.
     - Full virtualization support via `@tanstack/react-virtual` enabling 60fps rendering across 5,000+ operational flight records.
6. **Select (`select.tsx`):**
   - Accessible dropdown select primitive powered by `@radix-ui/react-select`.
   - **Subcomponents:** `Select`, `SelectGroup`, `SelectValue`, `SelectTrigger`, `SelectContent`, `SelectLabel`, `SelectItem`, `SelectSeparator`.
   - Styled with `--ring: #6A0C2C`, rounded-xl popover elevations, and Remix Icon checkmarks (`RiCheckLine`) and chevrons (`RiArrowDownSLine`).
7. **Tabs (`tabs.tsx`):**
   - Horizontal phase and operational section switchers powered by `@radix-ui/react-tabs`.
   - **Subcomponents:** `Tabs`, `TabsList`, `TabsTrigger`, `TabsContent`.
   - **Variants:**
     - `variant="pill"` (default): Rounded container with solid Al-Annabi burgundy active pill (`data-[state=active]:bg-brand data-[state=active]:text-white data-[state=active]:shadow-sm`).
     - `variant="underline"`: Clean minimal border-bottom tab rail with burgundy active line.
   - **Accessibility & Focus:**
     - Complete keyboard navigation via `ArrowRight`, `ArrowLeft`, `Home`, and `End` keys.
     - Focus ring styled with `--ring` (`#6A0C2C`).
     - Proper WAI-ARIA roles (`tablist`, `tab`, `tabpanel`, `aria-selected`, `aria-controls`).
8. **Tooltip (`tooltip.tsx`):**
   - Micro-guidance for aviation acronyms (TOD, STEP, VNAV, ETE, ETA).

### 4.2 Kokonut UI Animated Components (`frontend/src/components/kokonut/`)

1. **Action List (`action-list.tsx`):**
   - Interactive list component with keyboard navigation, active highlight bar, and slot metadata. Ideal for selecting available aircraft or schedules.
2. **Glow Wash Card (`glow-card.tsx`):**
   - Quiet, compact callout banner: a single opaque `bg-card` panel with a hairline `--border` and `rounded-xl`, crowned by a soft aurora wash of Al-Annabi burgundy (`#6A0C2C` / `#A8244E`) and champagne gold (`#C5A059` / `#E5C378`) that bleeds in from the top edge and fades out within a fixed `3.5rem` crown. No spinning conic border, no badge slot, no dense telemetry blocks.
   - **Layout:** Compact single-column content (`flex flex-col gap-0.5`, `px-5 py-4`, no minimum height) so cards stack densely in alert feeds and HUD banner slots. Intended content is a single title plus one short description line; widget actions may compose below as children.
   - **Component API (`GlowCardProps`):**
     - `variant?: "default" | "tod" | "escalation"` — selects the two wash hues:
       - `"default"`: Burgundy (`--brand`) left, champagne gold (`--brand-gold`) right.
       - `"tod"`: Champagne gold (`--brand-gold`) left, burgundy-light (`--brand-light`) right.
       - `"escalation"`: Alert rose (`--destructive`) left, burgundy (`--brand`) right.
     - `intensity?: "subtle" | "normal" | "strong"` (default: `"subtle"`): Sets `--glow-wash-opacity` to `0.35` / `0.55` / `0.80` (dark mode adds `+0.15`, capped at `1`).
     - `glow?: boolean` (default: `true`): Enables the slow wash drift; `false` renders the identical wash fully static.
     - `entrance?: boolean` (default: `false`): Mount animation — card rises 10px and fades/scales in over 520ms (`glowCardEnter`, `cubic-bezier(0.16, 1, 0.3, 1)`). For callouts arriving live in an alert feed.
     - `as?: React.ElementType`: Container element tag (defaults to `"div"`).
   - **Hardware-Accelerated Architecture:**
     - Wash = two blurred radial blobs (`.glow-card-blob-a/b`, fixed rem sizes anchored to the top edge) inside a masked container (`.glow-card-wash`, vertical `mask-image` fade to transparent at `3.5rem`). Blur is painted once; motion is compositor-only `translate3d`/`scale` drift (`glowCardDriftA` 10s, `glowCardDriftB` 13s, ease-in-out) with `will-change: transform`.
     - Fully respects `@media (prefers-reduced-motion: reduce)` by disabling drift and entrance, keeping the static wash.
   - **Accessibility & Contrast:**
     - Supports `role="alert"` / `aria-live` passthrough; wash is `aria-hidden` and `pointer-events-none`.
     - Copy sits on the fully opaque card surface below the wash fade, preserving WCAG AA contrast in light (`#FDF8F9`) and dark (`#0D0E12`) modes.
3. **Shimmer Input (`shimmer-input.tsx`):**
   - Search bar with a subtle animated light sweep along the border. Used for global flight and pilot lookup.
4. **Flight Phase Rail (`phase-rail.tsx`):**
   - Interactive horizontal progress rail visualizing flight phases:
     `Preflight` $\rightarrow$ `Taxi` $\rightarrow$ `Climb` $\rightarrow$ `Cruise` $\rightarrow$ `TOD / Descent` $\rightarrow$ `Approach` $\rightarrow$ `Landed`.
5. **Bento Grid (`bento-grid.tsx`):**
   - High-density responsive grid layout for key operations statistics (Active Flights, Unassigned Airframes, Fleet Stopped, ACARS messages).
6. **Hold to Confirm Button (`hold-to-confirm.tsx`):**
   - High-stakes operational action trigger requiring a 1.5s press-and-hold with smooth radial/border fill. Used for critical non-undoable actions (e.g. *Hold to Release Airframe*, *Hold to Force Unassign*) to eliminate noisy modal prompts.
7. **Quiet Status Dot & Pill (`status-pill.tsx`):**
   - Crisp, static semantic state chip (6px indicator dot + monospace status code) without flashing or keyframe animations, ensuring a calm, distraction-free cockpit environment.

### 4.3 Application Navigation Shell (`frontend/src/components/layout/Layout.tsx`)

- **City names:** shown without the airport list's bracketed district (`Paris`, not `Paris (Roissy-en-France, Val-d'Oise)`).
- **One scrollbar:** only the content column scrolls. It is `relative`, so nothing positioned inside it can make the page scroll as well.

- **Installed app:** full screen, offline state and safe areas are in [pwa-spec.md](pwa-spec.md).

The authenticated shell exposes only the MVP pilot views plus one staff route (`TASK-6.9`).

| Label | Route | Icon | Visible to |
| :--- | :--- | :--- | :--- |
| My Scheduled Flights | `/` | `RiFlightTakeoffLine` | Pilots with portal access |
| Available Fleet | `/fleet` | `RiPlaneLine` | Pilots with portal access |
| Live Fleet | `/live-fleet` | `RiGlobalLine` | Pilots with portal access |
| My Statistics | `/statistics` | `RiBarChartBoxLine` | Pilots with portal access; last of the pilot group |
| Cargo Map | `/cargo/map` | `RiEarthLine` | Pilots with portal access |
| Guard Console | `/admin/track` | `RiShieldCheckLine` | Staff (`is_admin` or `is_executive`) |

- **Desktop (`lg+`):** Sticky sidebar, collapsible from `w-64` to an icon rail (`w-20`). Labels stay available to assistive technology when collapsed.
- **Mobile / tablet (`< lg`):** The same items in a left `Sheet` drawer opened from the top bar. It traps focus, closes on `Escape`, backdrop click, or navigation, and returns focus to its trigger.
- **Active route:** Solid Al-Annabi `--primary` (`#6A0C2C` light / `#A8244E` dark) with `aria-current="page"`. Child routes such as `/fleet/:id` keep their parent active; `/` matches exactly.
- **Dividers:** Hairline `--border` only.
- **Theme toggle:** `RiMoonLine` / `RiSunLine` in the top bar. Toggles `.dark` on `<html>` (canvas `#FDF8F9` / `#0D0E12`) and persists to `localStorage.theme`.
- **Route access:**
  - `/fleet` and `/fleet/:id` sit under `PilotAccessRoute`. Location sync controls on those pages stay staff-only, matching the API.
  - `/efb` and `/efb/*` redirect to `/`.
  - Signed-in users without portal access see a "Pilot access required" notice in place. The guard must not redirect them, because `/efb` now resolves to `/` and would loop.
  - Other legacy pages (`/shop`, `/transfers`, `/handbook`, `/admin/*`) are unlinked but still routable until `TASK-8.5` prunes them.

---

### 4.4 My Scheduled Flights Dashboard (`frontend/src/pages/Dashboard.tsx`, `TASK-7.1`)

The `/` route is a single-glance home view. In order, top to bottom:

1. **Header:** `My Scheduled Flights` title.
2. **No guard banner.** The takeoff countdown covers the deadline. A guard alert of type `stopped_at_tod` for the signed-in pilot (or, without a `pilotId`, for a booked airframe) only marks the first leg `Stopped at TOD`. A leg the assignment reports as `stopped` is marked the same way, with no alert needed.
3. **Takeoff countdown** (`TASK-7.2`, two legs only): one line right above the legs, `Takeoff required within 01h 42m` with a timer icon, the time in tabular monospace, rounded up to the minute. Plain coloured text, no badge: amber above 30 minutes, rose at 30 or less, then `Takeoff deadline passed`. Hidden once a leg is airborne.
4. **`FlightAssignment`** (`components/ops/FlightAssignment.tsx`): no enclosing card around the whole assignment and no section subtitles. A pilot with several aircraft booked sees one such block per aircraft, each with its own countdown and release; `Book more flights` follows the last.
   - **Airframe:** a large registration on the left, close under the page title; on the right the side view for that ICAO type (`assets/aircraft-photos/`, one `<ICAO>.webp` per type, trimmed and 900 px wide; an A332 in a cargo livery uses `A332F`; an aircraft named `787-9`, such as `Boeing 787-9 (2026)`, uses `B789` whatever its ICAO code). No livery or model name is written out (the photo keeps the model as its alternative text). On phones the registration spans the screen and the aircraft overlaps its lower edge, in front of it. The photos show Qatar paint, so none is shown for another airline's livery or a type without one.
   - **Contrails:** while a leg is airborne, two thin sky-blue trails stream from under the aircraft towards its tail (the nose points left), behind the picture. They drift slowly; still under `prefers-reduced-motion`. None otherwise, or without a picture.
   - **Fly-in:** the aircraft enters from the right when the assignment first loads (`.animate-fly-in`), never on a refetch or when cached data is shown again. Off under `prefers-reduced-motion`.
   - **One panel per leg** (no visible "Leg 1" / "Leg 2" text; each keeps that accessible name): flight number, origin, timeline, destination, and Oryxie's two links. On phones there are no cards: legs are separated by a hairline, departure sits left and destination right, and the timeline runs full width below them.
   - **State:** no badge while a leg is only scheduled; "Airborne" or "Stopped" appears as plain coloured text with an icon.
   - **Airports:** a small flag (3:2) beside the ICAO code, on its outer side. It stays inside the padding. The city is under the code, in `--font-artistic` (El Messiri 500, Google Fonts), coloured `--primary`.
   - **Flags:** every country (`country-flag-icons`), 3:2, with a hairline ring so white fields stay visible.
   - **Flight number:** links to the Crew Center route search (`crew.qatarivirtual.com/routes/search`) with only `dep` and `arr` filled, in a new tab.
   - **Timeline** (only when the route duration is known): total time and a slim bar drawn to scale in time (no icon, ticks or legend dots; the TOD time is amber), split into Climb, AP+ (the pilot can close Infinite Flight) and descent from TOD; climb is labelled with an up-right arrow and TOD with a down-right arrow (names kept for screen readers). Climb is 25 min (at most a quarter of the flight), descent 30 min (at most 30 %), AP+ the rest; these are estimates. While the leg is airborne, the bar is filled emerald up to the live `route_progress_percent` (distance flown, so only approximately the time position) with a plane marker in the same colour at its end; the rest keeps the phase colours.
   - **In flight:** the airborne leg shows clock times in UTC (`08:12z`) instead of phase lengths: above the bar the current time and the time left, below it departure, TOD (amber) and arrival. Departure is the real takeoff time (`takeoff_at`); without one it is estimated from the route progress, and shown the same way. TOD is departure plus the planned TOD offset, arrival is departure plus the route duration. With neither, the phase lengths stay.
   - **Links** (same URLs as Oryxie, new tab): SimBrief `system/dispatch.php?orig&dest&type&callsign&airline=QRV` (left out when the type is unknown) and FlightAware `live/findflight?origin&destination`.
5. **Actions**, below the legs when a flight is assigned, shaped like leg panels (hairlines on phones, cards from md up): `Book more flights` (link to `/fleet`) and `Hold to unassign flights`: side by side from md up, on phones the unassign button comes first. The empty state keeps its own `Find Available Aircraft` button instead.
   - **Release** (`TASK-7.2`): a 1.5 s `HoldToConfirmButton`, quiet until hovered; letting go early sends nothing. It calls `POST /api/v1/fleet/{registration}/release`; on success the page goes to the empty state and refetches. On failure the assignment stays and the reason is shown. Hidden while a leg is airborne.

**States**

| State | Card |
| :--- | :--- |
| Assignment loading | `Skeleton` placeholder |
| Assignment request failed (OryxGate down) | Error message with a `Retry` button. It must not claim the pilot is unassigned. |
| Pilot has no Infinite Flight user ID | Message that the account is not linked to Infinite Flight |
| No crew assignment | A sad oryx (the logo mark with its head drooped and two falling tears outlined in white; still under `prefers-reduced-motion`), "No flights booked? Our oryx is heartbroken." and a `Find Available Aircraft` link to `/fleet` |
| Assigned | Airframe and one or two legs |

**Leg state:** `Stopped at TOD` (a `stopped` leg, or leg 1 with a matching `stopped_at_tod` alert; its timeline is the `Landing only` bar of 4.5, and there is no takeoff countdown) or `Airborne` (the airframe is actively flying to that leg's arrival); nothing otherwise. On phones `Airborne` is an icon only.

**Data (RTK Query, injected into `store/api/oryxOpsApi.ts`)**

| Hook | Endpoint |
| :--- | :--- |
| `useGetMyAssignmentQuery` | `GET /api/v1/fleet/my-assignment`: the live crew assignment from OryxGate (see `pilot-operations-domain.md` section 4.2), polled every 30 s. OryxOps bookings are not read. |
| `useGetGuardAlertsQuery` | `GET /api/v1/guards/alerts` (`TASK-6.8`), polled every 30 s |
| `useGetLiveTelemetryQuery` | `GET /api/v1/telemetry/live`, polled every 30 s |

**Database use:** the page reads live state through OryxGate and keeps database reads to a minimum. Flight hours and aircraft type are left off until OryxGate provides them.

**`OperationalGuardBanner`:** the action buttons appear only when their handler is passed; `stoppedMinutes={null}` when the duration is unknown (the alerts API does not report it).

---

### 4.5 Available Fleet (`frontend/src/pages/Fleet.tsx`, `TASK-7.5`)

The `/fleet` route: the aircraft a pilot can take, by the rules of Oryxie's "See Available Flights". Follows section 3.2 and looks like My Scheduled Flights (section 4.4). The staff registry with location sync stays at `/admin/fleet` (`pages/admin/FleetRegistry.tsx`).

1. **Header:** `Available Fleet` title. Under it, how many aircraft the pilot holds (`1 of 3 aircraft booked`); at the limit it turns amber and names them. Left out if it cannot be loaded.
2. **Filters:** underline `Tabs` by state (`All`, `Available`, `Queued` when every trip comes after other pilots' flights, `Stopped`, each with its count) and a `ShimmerInput` search over registration, aircraft type, airport ICAO, city and flight number.
3. **One panel per aircraft** (hairline on phones, card from md up), in the server's order: stopped aircraft first, then by flights ahead.
   - Large registration and the side view (same rules as 4.4). Only the aircraft type (not the livery) is written, centred over the side view (just above it on phones). Up to three trips are tabs under the registration, beside the picture, to keep the panel short. With more, a full-width `Route` select lists them as far airport and city, so nothing runs off a phone screen. Phones leave extra space between aircraft.
   - Stopped: only flights stopped for at least 6 hours. Amber `Stopped 7h ago` with `RiAlertLine`, on one line in whole hours, then `Last pilot` with their IFC picture before the name. Their `Claim` takes the flight over (`POST /api/v1/fleet/{registration}/takeover`), and a refusal shows the server's reason. They use the same flight row as every card, with the dashboard's timeline bar in the middle with no label above it: climb and cruise greyed, the descent in amber with the plane at its start, and `30m to land` (the §4.4 estimate, not to scale). This applies to every stopped flight: a flight is only flagged stopped once it reaches TOD (`pilot-operations-domain.md`), and `stopped_at_tod` is false merely when OryxGate could not read its track. Without a route duration there is an arrow and no time.
   - On the ground: the rotations nobody has taken. With more than one, underline tabs (or the select) named after the far airport pick between them. `1 flight ahead` / `2 flights ahead` when other pilots' routes come first.
   - A trip is listed flight by flight, one row under the other, exactly what `Claim` takes: flight number first, then departure and arrival with the flight's length above the arrow between them. On phones the middle lines up with the airports: flight number level with the ICAO codes, length and arrow on one line level with the cities. Each airport is the shared `components/ops/Airport` block also used by My Scheduled Flights, in its `compact` size: small flag beside the ICAO code, city below, arrival mirrored. No large flags or route header. From `sm`, a bracket joins the rows to `Claim` beside the list (no line for a single flight); on phones `Claim` is a full-width button under it, and each row has its flight number and length between the airports. OryxGate schedules have no departure time, so none is shown.
   - The registration sits at the top of the panel.
   - `Claim`: `POST /api/v1/fleet/{registration}/claim` with every leg's `schedule_ids`; on success the pilot is taken to `/`. A refusal by the booking limit shows the server's reason. On any other `409` the panel says another pilot claimed it first; other failures show the server's reason. Both are `role="alert"` inside the panel.

**States:** `Skeleton` while loading; an error with `Retry` when the request fails; `No aircraft available` / `No aircraft match` when empty.

**Arriving for one aircraft:** `/fleet?aircraft=<registration>` scrolls that aircraft into view and outlines it (`ring-2 ring-primary`), once. Scrolling is smooth unless reduced motion is asked for. If it is not in the list, `<registration> is no longer available` shows above the list.

**Data:** `useGetLiveFleetQuery` (`GET /api/v1/fleet/live`, the same cache as 4.6, polled every 60 s). The page shows the aircraft that have `trips`: stopped ones first, then by flights ahead, then registration. Filtering and ordering happen in the browser. A successful claim invalidates `AvailableFleet` and `ActiveBooking`.

### 4.6 Live Fleet (`frontend/src/pages/LiveFleet.tsx`, `TASK-7.6`)

The `/live-fleet` route: every aircraft of the live fleet, where it is and who holds its flights. **View only**: claiming stays on Available Fleet (4.5). Follows section 3.2 and reuses the pieces of 4.4 and 4.5. The nav entry is `Live Fleet`, under `Available Fleet`.

1. **Header:** `Live Fleet` title. Staff also have a refresh icon button beside it (`RiRefreshLine`, label `Refresh live data`): `POST /api/v1/fleet/refresh` makes OryxGate drop its cached live data, then the list reloads. The icon spins meanwhile. It works once every 30 seconds for everyone; sooner it says `Refreshed moments ago. Try again in 18s.`, and a failure says `Could not refresh.`
2. **Position:** underline `Tabs` with counts: `All`, `At hub` (on the ground at its hub), `Outbound` (flying from its hub), `Inbound` (flying to its hub), `Away` (on the ground elsewhere, or flying between outstations). An aircraft whose position is unknown is only in `All`.
3. **Search and filters:** a `ShimmerInput` search over registration, aircraft type, manufacturer, airport code, city, flight number and pilot callsign or name; then three `Select`s: `Status` (`Any status`, `Enroute`, `Stopped`, `On ground`, `Waiting to take off`), `Manufacturer` and `Type`, the last two (`All makes`, `All types`) built from the fleet on screen. `Type` lists only the picked manufacturer's types. All filters combine. A fourth `Select`, `Sort`, orders what is left (see **Sorting**); the four sit under the search, two per line on phones.
4. **Grouping:** by default (`Group by type`) rows are grouped under a type heading (`Airbus A350-900` and its count), ordered by manufacturer then type. An aircraft whose type is unknown is under `Unknown type`, always the last group. Inside a group: stopped, waiting to take off, flying, then parked (longest first).
5. **Row (closed):** the whole row is one button with `aria-expanded`. Large registration, the side view (rules of 4.4; on phones the expand arrow sits in the row's bottom right corner so the aircraft can be larger), and:
   - **Where:** `OTHH Doha` on the ground, `OTHH to LOWW` when flying, `Virtual hangar` for a hangared aircraft with no airport, else `Location unknown`.
   - **Status:** `On ground 3h 12m`, `Enroute` in the timeline's green (`emerald-700`, `emerald-400` in dark mode, for contrast), or amber `Stopped at TOD 7h 05m` with `RiAlertLine`.
   - **Claim waiting** (amber, only when a crewed aircraft has not taken off): `QRV001 claimed 4h 00m ago · take off within 2h 00m`, or `takeoff window over` once the deadline has passed.
6. **Row (open):** several may be open at once. The row slides open and closed with a fade (300 ms, `cubic-bezier(0.16,1,0.3,1)`; none with reduced motion). The details are not rendered until first opened, and are `inert` while closed.
   - A facts line, only what is known: `On ground since`, `Stopped since`, `Claimed`, `Take off by`. Clock times are UTC (`26 Dec 14:05 UTC`), in tabular figures, with the duration beside them.
   - `Flights`: the upcoming schedules in flying order, one row each as in 4.5 (flight number, `Airport` compact departure and arrival, length above the arrow), and at the end of the row who booked it: the pilot's callsign, their IFC profile picture and name (their Infinite Flight name when they are not in Crew Center), or the picture and `You` for the signed-in pilot. An unbooked flight shows nothing there. The picture comes from the IFC username in the pilot's profile (their Infinite Flight name otherwise); without one, or if it does not load, a `RiUserLine` circle stands in. The flight in progress is marked `Now flying`, and in place of the arrow it has the dashboard's live timeline (4.4, "In flight"): the green flown part with the plane, `Now` and time left, then departure, TOD and arrival times. They are estimated from the aircraft's position (`progress_percent`), with no extra logbook calls; without a position it shows the planned timeline. A stopped flight has the `Landing only` bar of 4.5. Below wide screens (`xl`) the timeline takes its own line under the airports. No flights: `No upcoming flights`.
   - When the aircraft can be taken, a `Claim on Available Fleet` link to `/fleet?aircraft=<registration>`, which lands on that aircraft (4.5).

**Sorting:** any choice but `Group by type` shows one list without headings, and each row then also names its type. Aircraft the choice does not apply to stay, at the bottom, by registration.

| Sort | First | Shown on the row |
| --- | --- | --- |
| `Closest to TOD` | enroute, soonest top of descent, then those past it | `TOD in 34m` or `Past TOD` |
| `Landing soonest` | enroute, soonest arrival | `Lands in 1h 10m` |
| `Longest on ground` | parked longest | the ground time |
| `Takeoff due soonest` | waiting to take off, earliest deadline | the claim line |
| `Longest stopped` | stopped longest | the stopped time |
| `Registration` | A to Z | |

Top of descent and arrival come from the same estimate as the timeline (route duration and position); a flight without either is at the bottom.

**Staff: schedules to create.** For staff only (the rule of the admin API: executive callsigns, `staff_roles`, or a staff permission), each aircraft has `schedules_needed`: 6 minus its flights still to be flown, not counting the one in the air, and never below 0. It is `null` for everyone else, so the server decides who sees it.

- A row that needs some shows `2 of 6 scheduled` in burgundy with `RiCalendarScheduleLine`.
- `Status` gains `Needs schedules`.
- `Sort` gains `Fewest scheduled`.

Durations tick in the browser (every 30 s) from the server's timestamps: `45m`, `3h 12m`, and `3d 4h` from 48 hours.

**States:** `Skeleton` while loading; an error with `Retry`; `No aircraft` / `No aircraft match` when empty.

**Data:** `useGetLiveFleetQuery` (`GET /api/v1/fleet/live`, polled every 60 s); filtering happens in the browser.

### 4.7 Guard Console (`frontend/src/pages/LiveTracker.tsx`, `TASK-7.10`)

The `/admin/track` route, staff only: every active guard alert, with a reminder and a release for each. It replaces the single-flight Leaflet map; the Fleet Tracker map shows live positions.

1. **Header:** `Guard Console` title.
2. **Filter:** underline `Tabs` with counts: `All Alerts`, `Stopped at TOD`, `Takeoff Expiry` (1 or 2 legs).
3. **One `OperationalGuardBanner` per alert**, stopped flights first, then the soonest deadline: registration and pilot callsign, what happened, a countdown to `escalates_at` in tabular figures (none when it is null, as for stopped flights), and two actions:
   - `Send Discord Reminder` (`RiDiscordLine`). For 10 minutes after `last_reminded_at`, whoever sent it, the button is disabled and shows `Remind again in 09:41`. A `429` says a reminder was already sent; other failures show the server's reason.
   - `Hold to Force Release` (`RiLockUnlockLine`): a 1.5 s hold.
4. **The banner waits for the server.** A handler may return a promise: success is shown when it resolves, and the error's message when it rejects. An alert is never shown as released before the server confirms it.
5. **No promise of automatic unassignment for stopped flights.** Only takeoff deadlines are released automatically, so a stopped alert has no countdown.

**States:** `Skeleton` while loading; an error with `Retry`; `No active alerts` when empty.

**Data (`store/api/guardsApi.ts`)**

| Hook | Endpoint | Invalidates |
| :--- | :--- | :--- |
| `useGetGuardAlertsQuery` | `GET /api/v1/guards/alerts`, polled every 30 s | |
| `useSendPilotReminderMutation` | `POST /api/v1/guards/{alert_id}/remind` | `GuardAlerts` |
| `useForceReleaseAirframeMutation` | `POST /api/v1/guards/{alert_id}/force-release` | `GuardAlerts`, `AvailableFleet`, `ActiveBooking` |

## 5. Responsive Breakpoint Rules

Check every screen at `375px+`, `768px+` and `1440px+`. Layout per width is in [ui-patterns.md](ui-patterns.md).

---

## 6. Accessibility & Testing Standards

- **WCAG AA Compliance:** All text combinations must exceed 4.5:1 contrast against their card and background canvas.
- **Keyboard Navigation:** Full keyboard navigation (`Tab`, `Shift+Tab`, `Enter`, `Space`, `Escape`) supported across all interactive elements.
- **Automated Tests:** Tested via Vitest and `@testing-library/react`.

## Fleet Tracker map (TASK-7.16)

Page `/tracker`, MapLibre GL.

- **Full bleed.** The map fills the area under the header. Everything floats on it; no bars or boxed toolbars.
- **Basemap.** CARTO `dark-matter-nolabels` in dark mode, `positron-nolabels` in light, land and water only (no borders or roads). No rotation or tilt.
- **Type.** As on the other pilot pages: heavy headings and registrations, airport codes with flags and script city names in the hover card. No monospace.
- **View switch.** Pills at the top right: `My Flights`, `All Fleet`, `Available`, each with a count.
- **The apron (legend and filter).** At the bottom left every aircraft in the view is a tiny silhouette, lined up in one block per state with its count. Pressing a block hides or shows that state, which then greys out.
- **Markers.** Every aircraft is a top-down silhouette of its type (private jet, narrow body, wide body, trijet, four engines) in its state's color. In the air it is full size, turned to its heading, with a shadow. Otherwise it is the same size and turned to its last heading (north without one), with no shadow, and carries a 19px state sign, outlined in the page background with no disc behind it, close on its top right, shaped differently for each state so color is not the only cue: stopped a stop sign (`RiSpam2Fill`), waiting to take off an up-right arrow (`RiArrowRightUpLine`), available a bare plus (`RiAddLine`), parked a parking square (`RiParkingBoxFill`). In `All Fleet` and `Available` the pilot's own have a soft gold halo; in `My Flights` every aircraft is theirs, so none has one. Registration labels show only where they fit. Aircraft parked at one airport share a marker with a count.
- **Lines.** Thin. Only what is still to fly: nothing already flown is drawn. The world is drawn once, never repeated to the sides. Behind every aircraft in the air, the last 1000 NM it flew, one line fading smoothly to nothing; pointing at or selecting it shows the whole flight since takeoff as a solid line instead. A stopped aircraft has neither, as it is not moving. Ahead: solid. Booked and earlier queued legs: faint dots. In `All Fleet` and `Available` a path shows only while its aircraft is hovered or focused.
- **Panel.** `My Flights` has one translucent card per aircraft at the right (a bottom sheet on phones): registration, aircraft picture, then a vertical queue line. Flights before the pilot's are single lines with the pilot's picture; the pilot's own are large, with flags, city names and duration. When the pilot has something to do, the card says so in place of the flights-ahead count: `Take off within 5h 20m` or `Takeoff window over` (their flight is next and the aircraft has a takeoff deadline), `Take control in 2h 10m` while their flight is in the air (time to the estimated top of descent, as on Live Fleet; amber in the last 30 minutes, then `At TOD, take control now`), or `Stopped at TOD, rejoin to land`. Each card collapses to the registration and one line: that action if there is one, otherwise the aircraft's state. The first card starts open and the others collapsed; the choice holds while the page is open.
- **Aircraft card.** Clicking or pressing Enter on an aircraft opens its card: bottom sheet on phones, bottom right on larger screens, in place of the `My Flights` list. It numbers the upcoming flights in flying order; the registration, with a link icon, opens Live Fleet (also on the `My Flights` cards). A click elsewhere or Escape closes it. On phones the sheet slides up, can be swiped down to close, and the map eases to the aircraft without zooming in far. Hovering on larger screens shows a summary just above the aircraft (below it near the top edge).
- **Hub.** In `All Fleet` and `Available`, OTHH has its own circle marker: the number on the ground inside a ring shared out by the colors of the aircraft there, plus those stopped within 300 NM (orange). Aircraft still flying to Doha are not counted. Its panel, headed by the Qatar flag, lists those aircraft under the same headings. Every aircraft list shows the aircraft type.
- **Touch.** On touch screens a tap that just misses a marker, or lands on its name, opens the closest one; a finger never triggers the hover preview.
- **Colors** (`style.css`, light / dark): flying burgundy #6a0c2c / #d64570, stopped orange #c2410c / #ea580c, waiting gold #8a6a1f / #bd9430, available green #2f6b57 / #3d9a72, parked mauve grey #857078 / #83727b. Each is at least 3:1 against both land and sea. In light mode the basemap keeps its neutral colors. In dark mode land and sea are recolored (`--map-land` #262c36, `--map-sea` #070b12) so land is the lighter of the two and they cannot be mistaken; the fade behind the title is the page background (white or near black).

### Settings and API Access (`/admin/settings`, `TASK-7.18`)

Admins only, linked in the sidebar as `Settings` (`RiSettings3Line`). `API Access` (the Infinite Flight logins) is its first section, above the existing settings; `/admin/infinite-flight` redirects here. Data through OryxGate; no token reaches the browser.

- **Section header:** `API Access`, with `Connect my account` when the signed-in admin has no login.
- **Warning:** a rose alert when no login works.
- **Totals:** working logins, and requests in the last minute against the combined limit.
- **Request chart:** beside the totals (below them on phones). Bars in the primary colour, one per bucket, refreshed every minute. Ranges `30 min` (default), `1 hour`, `12 hours`, `24 hours`, `1 week`, `1 month`, `1 year`; longer ranges use bigger buckets. A dashed limit line on the per-minute ranges. Hover or tap a bar for its time and count; a hidden table carries the same numbers.
- **One row per login:** callsign and name (`You` for yourself); `Connected`, `Login needed` (with OryxGate's reason) or `Waiting for login`, each with a Remix icon; cooldown, requests, token time and last update. `Sign in again` only on your own broken row. No disconnect.
- **Callback (`/oauth/if-callback`):** sends the code once, says whether it worked, and links back.
