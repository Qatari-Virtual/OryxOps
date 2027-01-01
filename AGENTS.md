# AGENTS.md — OryxOps Contributor & AI Agent Guide

Welcome to **OryxOps**. This repository houses the front-facing flight operations web portal and Electronic Flight Bag (EFB) for **Qatar Airways Virtual (Qatari Virtual)** (`qatarivirtual.com`).

All AI coding assistants (Antigravity, Copilot, Claude, etc.) and human engineers contributing to this repository **must strictly adhere** to the principles, workflows, and standards documented below.

---

## 1. The Core Philosophy: Spec-Driven Development (SDD)

> **THE IRON LAW OF ORYXOPS:**
> **Documentation First $\rightarrow$ Tests Second $\rightarrow$ Implementation Third.**
> Never write UI component code or application logic without first having an approved specification in `/docs` and corresponding test coverage in `/frontend/src` or `/tests`.

Every component, design token update, or feature must progress through three discrete phases:

```mermaid
flowchart LR
    Docs["1. Specification (/docs)"] --> Tests["2. Tests (Vitest / RTL)"]
    Tests --> Code["3. Code (/frontend/src)"]
    Code --> Verify["4. Verification & Polish"]
```

1. **Phase 1: Specification (`/docs/`)**:
   - Define component APIs, visual design tokens (light/dark Al-Annabi burgundy theme), props, accessibility requirements (ARIA), and edge cases.
   - Update the relevant document in `/docs/` (e.g. `design-system-spec.md`, `component-showcase-spec.md`).
2. **Phase 2: Tests (`/frontend/src/**/__tests__/`)**:
   - Write component unit/render tests using Vitest and React Testing Library asserting proper rendering, variant classes, keyboard accessibility, and state transitions.
   - Tests **must fail** initially (red) or prove the absence of the component.
3. **Phase 3: Implementation (`/frontend/src/`)**:
   - Implement the minimal, clean, accessible React component required to satisfy the specification and turn tests green.
   - Ensure full compatibility with Tailwind CSS v4, shadcn/ui primitives, and Kokonut UI micro-interactions.
4. **Phase 4: Verification & Component Showcase Sync**:
   - Verify the component on the interactive Component Showcase page (`/design-system`).
   - Run linters, TypeScript type checks (`npx tsc --noEmit`), and test suites (`npm test`).

---

> **UI work:** read [`docs/ui-patterns.md`](docs/ui-patterns.md) before building or restyling any screen. It wins over older layout and component advice anywhere in the repo, including issue texts.

---

## 2. Project Architecture & Stack

- **Framework / Runtime:** [React 19](https://react.dev/) + [Vite](https://vitejs.dev/) + [TypeScript 5+](https://www.typescriptlang.org/)
- **Styling Pipeline:** [Tailwind CSS v4](https://tailwindcss.com/) with `@tailwindcss/vite`
- **Component Primitives:** [shadcn/ui](https://ui.shadcn.com/) (Radix UI primitives / Tailwind-styled accessible tokens)
- **Extra controls:** [Kokonut UI](https://kokonutui.com/) pieces where `docs/ui-patterns.md` lists them (search input, hold to confirm)
- **Icons:** [`@remixicon/react`](https://remixicon.com/) (Remix Icon exclusively across all navigation, shadcn primitives, and EFB tools)
- **State Management:** `@reduxjs/toolkit` (**RTK Query `createApi`** for all Phase 2+ server queries, mutations, and live polling; `createSlice` for local client UI/auth state) and `react-redux`
- **Routing:** `react-router-dom` (v7)
- **Testing:** Vitest, React Testing Library (`@testing-library/react`), `@testing-library/jest-dom`, `jsdom`
- **Upstream Telemetry Gateway:** OryxGate REST API (`/api/v1/fleet/*`, `/api/v1/flights/*`)

---

## 3. Brand Identity & Visual Guidelines

OryxOps reflects the luxury, precision, and distinction of **Qatar Airways Virtual** (`qatarivirtual.com`):
- **Primary Brand Color (Al-Annabi Burgundy):**
  - Light mode: Deep burgundy `#6A0C2C` / Dark accent `#4A0820` / Pale surface `#FDF8F9`
  - Dark mode: Regal burgundy `#A8244E` / Deep surface `#161920` / Canvas `#0D0E12`
- **Secondary Accents:** Warm champagne gold (`#C5A059` / `#D4AF37`) for executive alerts, pilot rankings, and flight highlights.
- **Surface Contrast:** High contrast, soft hairline borders (`#EAD9DF` light, `#272A35` dark). No glass blur, gradients or heavy shadows.
- **Aviation Typography:** `tabular-nums` for times, airport codes, callsigns and altitudes. No monospace on pilot pages (see `docs/ui-patterns.md`).
- **Strict Iconography Standard (Never Use Emojis):**
  - **Never use raw Unicode emojis (`📌`, `⚡`, `✈️`, `⚠️`, `✅`, `❌`, `🔥`, etc.)** anywhere in UI components, buttons, badges, table headers, alerts, or status text.
  - Emojis render inconsistently across client operating systems (Windows, macOS, iOS, Android, Linux), disrupt typography stroke weights, lack theme color inheritance, and violate OryxOps luxury brand identity.
  - **Always use Remix Icons (`@remixicon/react`) exclusively** (e.g. `<RiPushpinLine />`, `<RiFlashlightLine />`, `<RiPlaneLine />`, `<RiAlertLine />`, `<RiCheckLine />`).
  - Lucide icons (`lucide-react`) are also strictly prohibited.

---

## 4. Engineering & Contribution Rules

### A. Strict Scope Discipline
- For the initial phase, **do not implement backend or complex pilot operations logic** (e.g. actual automated unassignment cron jobs or raw Infinite Flight API polling).
- Backend abstraction belongs in **OryxGate**.
- Future pilot operations features (assignment, schedule booking, stopped aircraft guard, ACARS) are documented in `docs/pilot-operations-domain.md` for architectural context only.
- Focus strictly on building the design system, shadcn/kokonut UI component library, and the **Component Showcase Page**.

### B. Accessibility & Responsive Standards
- All shadcn and Kokonut UI components must support full keyboard navigation (`Tab`, `Space`, `Enter`, `Escape`, arrow keys).
- Contrast ratios must comply with WCAG AA standards against both light (`#FDF8F9`) and dark (`#0D0E12`) canvases.
- Breakpoints must behave smoothly across mobile (`375px+`), tablet (`768px+`), and widescreen operational monitors (`1440px+`).

### C. No Dead Code or Stray Styles
- Styles must route through CSS variables in `globals.css` / `style.css` rather than arbitrary one-off Tailwind hex values.
- Shared components reside in `frontend/src/components/ui/` or `frontend/src/components/kokonut/`.

### D. Strict Iconography Standard: Zero Emojis, Remix Icons Only
- Under no circumstances may code introduce raw Unicode emojis into user-facing markup, button labels, badges, or string templates.
- Any status indicators, action buttons, table pills, and operational badges must pair vector SVG Remix Icons (`@remixicon/react`) with accessible ARIA labels or semantic text.

### E. OryxGate vs. Direct Database Boundary (Phase 2+)
- **Always call OryxGate (`docs/oryxgate-api-contract.md`)** for **all** Infinite Flight v2/v3 data, live fleet telemetry, `stopped` TOD flags, ACARS/state-transition events, fleet claim/release (`live:schedules.write`), pilot flight history/takeoff checks, pilot lookup/identification, and Crew Center PIREP submission.
- **Never call Infinite Flight APIs directly** from OryxOps backend services.
- **Call the DB directly** only for OryxOps' own local database tables (route schedules, 1-leg/2-leg bookings and audit logs). The `if_*` tables belong to OryxGate and Oryxie: use OryxGate `/monitors` and `/alerts`.
- **Database Schema Reference (`docs/db-schema-reference.txt`):** Before writing SQLAlchemy models, migrations, or queries, always check [`docs/db-schema-reference.txt`](docs/db-schema-reference.txt) for the exact production MySQL table names, column types, and defaults (no guessing table/column names).

### F. Frontend Data Fetching Standard: RTK Query (Phase 2+)
- **Use RTK Query (`createApi`)** for all new Phase 2+ server queries, mutations, and live telemetry polling (e.g. `frontend/src/store/api/oryxOpsApi.ts` with `injectEndpoints` per domain).
- **Do not write new `createAsyncThunk` boilerplate** for server data fetching or polling. Use RTK Query cache tags (`AvailableFleet`, `ActiveBooking`, `Telemetry`, `ACARS`, `GuardAlerts`, `Schedules`) for automatic UI invalidation after claim/release/booking/force-release mutations, and `pollingInterval` for live OryxGate feeds.
- **Reserve `createSlice`** strictly for local client UI state and auth session state.

---

## 5. Agent Instructions for Common Tasks

### Task 1: Adding a New shadcn or Kokonut Component
1. **Update Specs:** Read `docs/ui-patterns.md`, then check `docs/design-system-spec.md` or `docs/component-showcase-spec.md` for props, variants, and token mapping.
2. **Write Tests:** Add unit tests in `frontend/src/components/ui/__tests__/<Component>.test.tsx` asserting rendering, variants, and keyboard focus.
3. **Implement via Official shadcn Scaffolding (Do NOT create from 0):**
   - **Download/Scaffold:** Pull the primitive directly from the official shadcn registry via `npx shadcn@latest add <component>` (inside `frontend/`) or retrieve the official component template from `ui.shadcn.com`.
   - **Apply the 3 Mandatory OryxOps Adaptations:**
     - **a. Iconography Standard:** Replace any `lucide-react` icons and Unicode emojis with `@remixicon/react` (e.g. `RiCloseLine`, `RiCheckLine`, `RiArrowRightLine`, `RiPushpinLine`). Both Lucide and raw Unicode emojis are strictly prohibited across the entire repository.
     - **b. Tailwind CSS v4 & 60fps Animations:** Replace legacy `tailwindcss-animate` classes (`animate-in`, `fade-in-0`, `zoom-in-95`, `slide-in-from-*`) with GPU-accelerated keyframe animations in `frontend/src/style.css` using `cubic-bezier(0.16, 1, 0.3, 1)` and `transform3d`.
     - **c. Brand Tokens & Radii:** Map classes to Qatar Al-Annabi CSS tokens (`--border`, `--ring`, `--primary: #6A0C2C`, `--card`), `rounded-xl` / `rounded-2xl` radii, and high-contrast dark mode surface elevations.
4. **Showcase:** Add a dedicated interactive sample block in the Component Showcase page (`frontend/src/pages/ComponentShowcase.tsx`).

### Task 2: Modifying Design Tokens or Theme
1. **Update Specs:** Update `docs/design-system-spec.md` with new CSS variable definitions.
2. **Implement:** Update `:root` and `.dark` variables in `frontend/src/style.css` (or `globals.css`).
3. **Verify:** Check both light and dark mode appearance in the Component Showcase.

### Task 3: Authoring GitHub Issue Descriptions
All GitHub issues created for OryxOps sprints (including Phase 2 and beyond) **must use the standard issue description format** below so that contributors and the automated OpenCode PR reviewer (`.github/workflows/opencode.yml`) receive complete, actionable context:

```markdown
TASK-X.Y: <Concise Task Title>

## Overview & Operational Context
<Problem statement, IF Live / operational gap addressed, and high-level goal.>

## Specifications & Requirements
- **<Category / Feature Area>:**
  - <Concrete UI, API, or behavioral requirements, design tokens, and typography.>
- **Brand & Theme:**
  - <Al-Annabi burgundy tokens, light/dark surface compliance.>
  - <Zero Unicode emojis; list exact `@remixicon/react` icon names.>

## Dependencies
- <Prerequisite tasks, primitives, or API endpoints.>

## Files Affected
- `<path/to/implementation>`
- `<path/to/test>`

## Acceptance Criteria (AC)
- [ ] <Testable, measurable assertion 1>
- [ ] <Testable, measurable assertion 2>
- [ ] `npm test` and `npx tsc --noEmit` pass with zero errors.
```

---

## 6. Definition of Done (DoD)

A pull request or task is complete only when:
- [ ] Specification in `/docs/` is updated or created.
- [ ] Screens follow `docs/ui-patterns.md`.
- [ ] Automated tests assert rendering, variants, and interactions.
- [ ] Component is showcased with interactive controls on `/design-system`.
- [ ] TypeScript compiles cleanly (`tsc --noEmit`).
- [ ] Both light mode and dark mode render flawlessly with Qatar Al-Annabi branding.
- [ ] Strictly zero Unicode emojis used; all iconography utilizes `@remixicon/react`.
- [ ] No regression across existing application routes.
