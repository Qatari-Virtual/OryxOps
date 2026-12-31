# OryxOps Documentation 📚✈️

Welcome to the central technical documentation and specification repository for **OryxOps**. 

OryxOps operates under **Spec-Driven Development (SDD)**. Every UI component, design token, user workflow, and architectural boundary is detailed here before code is written or tests are authored.

---

## 📑 Core Documentation Index

| Document | Description | Target Audience |
| :--- | :--- | :--- |
| [**AGENTS.md**](file:///c:/Users/bum90/Bumy/Coding/OryxOps/AGENTS.md) | Contributor and AI coding agent guidelines, The Iron Law of SDD, and constraints. | All contributors, AI Agents |
| [**Spec-Driven Development Guide**](file:///c:/Users/bum90/Bumy/Coding/OryxOps/docs/spec-driven-development.md) | Three-phase SDD workflow, test requirements, and Definition of Done. | All contributors |
| [**UI Patterns**](ui-patterns.md) | How every screen is built. Read it before any UI work. | All contributors, AI Agents |
| [**Installable App (PWA)**](pwa-spec.md) | Manifest, icons, service worker, offline handling, and safe-area layout (`TASK-7.17`). | Frontend Devs, QA Engineers |
| [**Cargo System Plan**](cargo-system-plan.md) | Cargo v2 product rules, 31-aircraft B777F fleet, Cargo Reputation, and unified flight flow. | All contributors, Ops Staff |
| [**Cargo DB Schema**](cargo-db-schema.md) | Exact schema for the 10 `cargo_v2_*` tables and migrations. | Backend Devs |
| [**VIP Operations Plan (Amiri & Executive)**](vip-system-plan.md) | Amiri & Executive product rules, 18-tail `LIVE`/`VIRTUAL` fleet, Fuel Stops, Convoys, Hybrid AI contracts, and Royal Smoothness. | All contributors, Ops Staff |
| [**VIP DB Schema (`vip_*`)**](vip-db-schema.md) | Exact schema for the 8 isolated `vip_*` tables and `007_vip_ops.sql` migration. | Backend Devs |
| [**VIP Development Plan**](vip-development-plan.md) | Phase 1–4 SDD task breakdown (`V0`–`V5`) ready for parallel coders and AI agents. | Backend & Frontend Devs |
| [**Design System Specification**](file:///c:/Users/bum90/Bumy/Coding/OryxOps/docs/design-system-spec.md) | Qatari Virtual brand tokens, Al-Annabi burgundy palette, shadcn/ui & Kokonut UI architecture. | UI/UX Engineers, Frontend Devs |
| [**Design Inspiration Reference**](file:///c:/Users/bum90/Bumy/Coding/OryxOps/docs/design-inspiration.md) | Visual reference screenshots and component blueprints from `qatarivirtual.com`. | UI/UX Engineers, Frontend Devs |
| [**Component Showcase Specification**](file:///c:/Users/bum90/Bumy/Coding/OryxOps/docs/component-showcase-spec.md) | Interactive living styleguide and proof-of-concept components for the upcoming MVP operations portal. | Frontend Devs, QA Engineers |
| [**Pilot Operations Domain & Migration**](file:///c:/Users/bum90/Bumy/Coding/OryxOps/docs/pilot-operations-domain.md) | IF Live limitations, future central pilot operations service, and Oryxie bot logic migration. | System Architects, Ops Staff |
| [**Sign In With Qatari Virtual (SSO)**](sso-spec.md) | OpenID Connect sign-in flow, configuration and error handling. | Backend & Frontend Devs |
| [**OryxGate API Contract (v1)**](file:///c:/Users/bum90/Bumy/Coding/OryxOps/docs/oryxgate-api-contract.md) | Frozen REST contract for OryxGate (the sole proxy for all IF v2/v3, Crew Center, telemetry, and claim/release calls). | Backend & Frontend Devs |
| [**Implementation Roadmap**](file:///c:/Users/bum90/Bumy/Coding/OryxOps/docs/roadmap.md) | Phased delivery plan from design token setup to component showcase cutover. | Tech Leads, Contributors |
| [**Tasks & Sprints Execution Plan**](file:///c:/Users/bum90/Bumy/Coding/OryxOps/docs/tasks-and-sprints.md) | Phase 1 (Sprints 1–4) granular tasks formatted ready for GitHub Issues. | Contributors, Project Managers |
| [**Phase 2 Parallel Sprints Plan**](file:///c:/Users/bum90/Bumy/Coding/OryxOps/docs/phase-2-sprints.md) | Phase 2 (Sprints 6–8) 5-track parallel execution plan for Pilot Portal & EFB modernization. | Contributors, Project Managers |

---

## 🏛️ High-Level System Context

```mermaid
flowchart LR
    subgraph Upstream ["Upstream Ecosystem"]
        OG["OryxGate API Gateway"]
        CC["Crew Center API"]
        IF["Infinite Flight Live APIs"]
        Bot["Oryxie Discord Bot"]
    end

    subgraph OryxOps ["OryxOps Frontend WebApp"]
        subgraph Style ["Design System Foundation"]
            Tokens["Brand Tokens (Al-Annabi)"]
            CSS["globals.css (shadcn / Kokonut)"]
        end

        subgraph Components ["Component Suite"]
            Shadcn["shadcn/ui Primitives"]
            Kokonut["Kokonut UI Micro-Interactions"]
            Showcase["Showcase Playground (/design-system)"]
        end

        subgraph FutureOps ["Future Pilot Ops (Planned)"]
            Assign["Self-Assignment"]
            Unassign["Auto-Unassignment"]
            Tracker["Live Flight & TOD Tracking"]
            ACARS["ACARS Console"]
        end

        Style --> Components
        Components --> Showcase
        Components -.-> FutureOps
    end

    OG -->|"Rate-Shielded Telemetry"| OryxOps
    CC -->|"PIREP & Pilot DB"| OryxOps
    Bot -.->|"Logic Migration"| FutureOps
```

---

## 🚀 Getting Started with Development

1. Review [**AGENTS.md**](file:///c:/Users/bum90/Bumy/Coding/OryxOps/AGENTS.md) for contribution rules.
2. Review the [**Design System Specification**](file:///c:/Users/bum90/Bumy/Coding/OryxOps/docs/design-system-spec.md) to understand Qatar Airways Virtual visual tokens.
3. Review [**Tasks & Sprints**](file:///c:/Users/bum90/Bumy/Coding/OryxOps/docs/tasks-and-sprints.md) to pick up open tasks for sprint execution.
