# OryxOps ✈️🇶🇦

> Next-Generation Virtual Aviation Operations Portal & EFB for Qatar Airways Virtual (`qatarivirtual.com`).

---

## 📖 Overview

**OryxOps** is the premier web operations portal and Electronic Flight Bag (EFB) for **Qatar Airways Virtual (Qatari Virtual)** on the Infinite Flight flight simulation platform. It gives virtual pilots and flight operations staff a comprehensive workspace for schedule bidding, flight planning, aircraft management, live flight tracking, and operational automation.

The platform is being modernized under a **Spec-Driven Development (SDD)** discipline and an updated luxury aviation design system powered by **shadcn/ui** and **Kokonut UI**, themed around Qatari Virtual's iconic **Al-Annabi (Deep Burgundy)** visual identity (`qatarivirtual.com`).

Backend aviation state, rate-limited telemetry caching, and fleet data are abstracted by the sibling microservice [**OryxGate**](file:///c:/Users/bum90/Bumy/Coding/OryxGate).

---

## 🏛️ System Architecture

```mermaid
flowchart TD
    subgraph Upstream ["Aviation Infrastructure & Gateway"]
        OG["OryxGate Microservice (FastAPI)"]
        CC["Crew Center (PHP API)"]
        DB[("MySQL Database")]
        Bot["Oryxie Discord Bot"]
    end

    subgraph OryxOps ["OryxOps WebApp (React 19 + TypeScript)"]
        subgraph DesignSystem ["Design System (Qatari Virtual Theme)"]
            CSS["Global Tokens (globals.css / Al-Annabi Burgundy)"]
            Shadcn["shadcn/ui Core Primitives"]
            Kokonut["Kokonut UI Micro-Interactions"]
            Showcase["Component Showcase Page (/design-system)"]
        end

        subgraph Modules ["Operational Modules (MVP Roadmap)"]
            Assign["Pilot Self-Assignment & Rostering"]
            Fleet["Categorized Fleet & Unassigned Aircraft"]
            LiveTrack["Real-Time Flight Tracker (TOD & Step-Climb)"]
            ACARS["Live ACARS Stream & Fleet Logs"]
            Guards["Automated Assignment & Stopped Guards"]
        end

        DesignSystem --> Modules
    end

    OG <--> OryxOps
    CC <--> OryxOps
    DB <--> OryxOps
    Bot -.->|"Migrating Logic to Ops Stack"| OryxOps
```

---

## 📜 Development Paradigm: Spec-Driven Development (SDD)

This repository strictly practices **Spec-Driven Development**:
1. **Documentation First (`/docs`):** Every design token, component interface, user story, and API contract is specified before writing code.
2. **Tests Second (`/tests` or Vitest component tests):** Automated tests asserting visual states, accessibility, and interactions are written before or alongside components.
3. **Implementation Third (`/frontend/src`):** Clean, accessible, composable React components implementing the specification.

👉 Read [**AGENTS.md**](file:///c:/Users/bum90/Bumy/Coding/OryxOps/AGENTS.md) and [**Spec-Driven Development Guide**](file:///c:/Users/bum90/Bumy/Coding/OryxOps/docs/spec-driven-development.md) before contributing.

---

## 📚 Documentation Index

All technical specifications, design tokens, and sprint execution plans are organized in [`/docs`](file:///c:/Users/bum90/Bumy/Coding/OryxOps/docs/README.md):

- [**AGENTS.md**](file:///c:/Users/bum90/Bumy/Coding/OryxOps/AGENTS.md) — Contributor & AI Agent Instructions (The Iron Law of SDD)
- [**Documentation Index**](file:///c:/Users/bum90/Bumy/Coding/OryxOps/docs/README.md) — Directory map and reading guide
- [**Spec-Driven Development Guide**](file:///c:/Users/bum90/Bumy/Coding/OryxOps/docs/spec-driven-development.md) — SDD workflow, test requirements, and DoD
- [**UI Patterns**](docs/ui-patterns.md): how every screen is built. Read it before any UI work.
- [**Design System Specification**](file:///c:/Users/bum90/Bumy/Coding/OryxOps/docs/design-system-spec.md) — Qatar Airways Virtual brand tokens, Al-Annabi palette, shadcn & Kokonut UI architecture
- [**Design Inspiration Reference**](file:///c:/Users/bum90/Bumy/Coding/OryxOps/docs/design-inspiration.md) — Visual screenshots & component blueprints from `qatarivirtual.com`
- [**Component Showcase Specification**](file:///c:/Users/bum90/Bumy/Coding/OryxOps/docs/component-showcase-spec.md) — Showcase page contract, proof-of-concept widgets, and interactive playground
- [**Pilot Operations Domain & Migration**](file:///c:/Users/bum90/Bumy/Coding/OryxOps/docs/pilot-operations-domain.md) — IF Live gaps, automated guards, and Oryxie bot logic migration (Architecture Reference)
- [**Implementation Roadmap**](file:///c:/Users/bum90/Bumy/Coding/OryxOps/docs/roadmap.md) — Phased delivery plan for design system & showcase
- [**Tasks & Sprints Execution Plan**](file:///c:/Users/bum90/Bumy/Coding/OryxOps/docs/tasks-and-sprints.md) — Granular, copy-pasteable GitHub Issue tasks
