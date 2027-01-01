# OryxOps Cargo Ops — Complete Data & Design Brief (for Google Stitch)

> **Older layout advice.** For how screens are laid out and which components to use, follow [ui-patterns.md](ui-patterns.md); this document does not override it.

> **Purpose:** Complete, single-source-of-truth inventory of **every single piece of data, state, field, enum, rule, catalog item, asset, endpoint, route, and design token** generated and displayed by **Qatar Airways Virtual — OryxOps Cargo Ops (v2)**.
>
> Feed this Markdown file directly into **Google Stitch** (or any UI/UX design tool) when designing new screens, redesigning existing pages, or prototyping **Cargo Reputation** and **Admin** dashboards.

---

## 1. Brand Identity & Design System Rules

### Non-Negotiable Constraints
- **Brand:** Qatar Airways Virtual (`qatarivirtual.com`) — *OryxOps* EFB & Flight Ops portal.
- **Iconography:** **Zero Unicode emojis** anywhere in UI. Use vector line/fill icons only (implementation uses **`@remixicon/react`** exclusively; Lucide icons are prohibited).
- **Typography:**
  - UI Sans: `system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif`
  - Aviation Data / IDs / Timestamps / ICAO / Weights / FPM: **`font-mono` with `tabular-nums`**
  - Accent Airport City Name (hero route cards): **`El Messiri` (`--font-artistic`)**
- **Themes:** Must support **both** Light Mode (`#fdf8f9`) and Dark Mode (`#0d0e12`).
- **Elevation:** Soft hairline borders (`1px`), `rounded-xl` / `rounded-2xl`, subtle backdrop blur — avoid heavy generic drop shadows.

### Exact Color Tokens (`frontend/src/style.css`)

| Token | Light Mode | Dark Mode | Usage |
| :--- | :--- | :--- | :--- |
| `--background` | `#fdf8f9` | `#0d0e12` | Page canvas |
| `--card` | `#ffffff` | `#161920` | Cards, panels, modals |
| `--muted` | `oklch(96% 0.005 240)` | `#1e2028` | Subtle strips, tabs |
| `--border` | `oklch(92% 0.01 240)` | `oklch(26% 0.01 250)` | Hairline borders |
| `--foreground` | `oklch(25% 0.02 250)` | `#f3f4f6` | Primary text |
| `--muted-foreground` | `oklch(50% 0.01 250)` | `#94a3b8` | Labels, hints |
| `--primary` / `--brand` | `#6A0C2C` | `#a8244e` | Al-Annabi burgundy CTA |
| `--brand-dark` | `#4A0820` | `#6A0C2C` | Hover / table header |
| `--brand-light` | `#8A1840` | `#c23867` | Highlights, progress |
| `--brand-gold` | `#C5A059` | `#E5C378` | Q-Prime / executive accent |
| `--destructive` | `#be123c` | `#e11d48` | Errors, DG, release |
| `--status-airborne` | `#047857` | `#34d399` | Live / Approved / Pass |
| `--status-radar` | `#0284c7` | `#38bdf8` | Info / Radar |
| `--status-tod` | `#B45309` | `#fbbf24` | Pending / Warning / TOD |
| `--status-stopped` | `#e11d48` | `#fb7185` | Rejected / Locked / Fail |
| `--status-parked` | `#6366f1` | `#818cf8` | Parked / Completed |
| `--cargo-bay-floor` | `#f4f5f7` | `#161920` | Cargo deck bay background |
| `--cargo-due-bg` | `#D1FAE5` | `rgba(16, 185, 129, 0.28)` | Due-for-unload pallet highlight |
| `--cargo-due-border` | `#059669` | `#34D399` | Due-for-unload border |
| `--cargo-hull-fill` | `#F4F5F7` | `#141821` | B777F SVG fuselage fill |
| `--cargo-hull-stroke` | `#64748B` | `#64748B` | B777F SVG CAD outline |
| `--cargo-door-stroke` | `#B45309` | `#FBBF24` | Main cargo door label |

### Product Tier Color Coding (Deck & Warehouse Cards)

| Tier Family | Light BG | Light Border | Light Text | Dark Text |
| :--- | :--- | :--- | :--- | :--- |
| General / Courier / Mail | `#DCE8F5` | `#7BA3CC` | `#2B547E` | `#93c5fd` |
| Pharma | `#D6F2E4` | `#68B88E` | `#1D6F47` | `#6ee7b7` |
| Drive | `#EAE0F8` | `#9E7FD1` | `#55308C` | `#d8b4fe` |
| Fresh | `#D4F0F2` | `#5CB8C2` | `#1A6B73` | `#67e8f9` |
| Live | `#FEF0C7` | `#E5A93B` | `#925A0A` | `#fcd34d` |
| Aerospace / EnergyLift / TechLift | `#DBEAFE` | `#60A5FA` | `#1E40AF` | `#a5b4fc` |

---

## 2. All Application Routes & Screens

| Route | Screen Name | Audience | Primary Purpose |
| :--- | :--- | :--- | :--- |
| `/cargo` | **Cargo Fleet** | Pilots | Browse `LIVE` & `VIRTUAL` freighters, claim/release aircraft, view location, status, claim timer, live Infinite Flight telemetry, open active manifests & open-handoff legs |
| `/cargo/warehouse` | **Global Cargo Warehouse** | Pilots | Filter, search, browse all warehouse pallets (`OPEN`, `RESERVED`, `DELIVERED`), reserve/unreserve cargo up to pilot cap (`60`), view batch counts & expiry timers |
| `/cargo/dispatch/:fleetId` | **Load / Unload Bay** | Pilots | Interactive Boeing 777F top-down CAD **Main Deck (`MD 27`: 1–26 paired + 27 center)** & **Lower Deck (`LD 10`: `BF` L1–L5 + unlabeled wingbox + `BA` L6–L10)**, drag-and-drop / Auto-Pack / Move / Unload Due / Unload All / Clear Deck, **Loadsheet & NOTOC** slide-over, `Dispatch (N)` / `Dispatch (Ferry)` |
| `/cargo/flights/:manifestId` | **Flight Dispatch Center** | Pilots | Hero header (`A7-BFA` + `B77F.webp` side view + route strip card), destination selector (Recommended / Hub Stops / Out-of-Range map & cards), SimBrief link & printable **Air Cargo Manifest / NOTOC** sheet, multi-leg chain & handoff, **File / Re-file PIREP** modal, **Refresh** approval status, **Flight Result** dialog (PIREP status + landing FPM check + Go to Unload Bay) |
| `/cargo/admin` | **Cargo Admin Console** | Staff / Admin | Overview KPIs, Generator Run / Pause toggle, Cleanup Run, Settings editor, Airports CRUD, Product Tiers editor, Pallet Templates CRUD, Fleet CRUD & Force-Release, Pallets admin editor, Manifests log |

---

## 3. Complete Enumerations & State Machines

### Enums
- **`AirportTier`:** `HUB` | `MAJOR` | `SPOKE`
- **`DeckRule`:** `ANY` | `MAIN_ONLY`
- **`FleetMode`:** `LIVE` | `VIRTUAL` | `RETIRED`
- **`FleetStatus`:** `READY` | `CLAIMED` | `IN_FLIGHT` | `MAINTENANCE`
- **`PalletStatus`:** `OPEN` | `RESERVED` | `IN_PLANE` | `DELIVERED` | `EXPIRED`
- **`ManifestStatus`:** `PLANNED` | `LOADING` | `IN_FLIGHT` | `AWAITING_PIREP` | `COMPLETED` | `CANCELLED`
- **`UnloadedAction`:** `ONBOARD` | `DELIVERED` | `DROPPED_OPEN` | `CARRIED_OVER`
- **`LandingCheck`:** `PENDING` | `PASS` | `FAIL` | `NOT_SET`
- **`PirepStatus` (CrewCenter `pireps.status`):** `0 = PENDING` | `1 = APPROVED` | `2 = REJECTED`
- **`PalletEventType`:** `GENERATED` | `RESERVED` | `RESERVATION_RELEASED` | `LOADED` | `MOVED_SLOT` | `UNLOADED_OPEN` | `DEPARTED` | `DELIVERED` | `EXPIRED`
- **`LandingCheckLiveStatus`:** `PASS` | `FAIL` | `OK` | `UNAVAILABLE`
- **`PirepSuggestionSource`:** `ORYXGATE` | `IF_V3` | `MANUAL`
- **`UnloadScope`:** `selected` | `due` | `all`

### Core Lifecycle Flows
- **Fleet:** `READY` → *(Claim)* → `CLAIMED` → *(Depart)* → `IN_FLIGHT` → *(PIREP Approved)* → `CLAIMED` *(at destination ICAO)* → *(Release / Auto-timeout)* → `READY`
- **Pallet:** `GENERATED` (`OPEN`) → *(Reserve)* → `RESERVED` → *(Load)* → `IN_PLANE` → *(Depart)* → `IN_PLANE` *(in flight)* → *(Unload at destination)* → `DELIVERED` *(or returned `OPEN` at wrong station, or `CARRIED_OVER` to next leg, or `EXPIRED`)*
- **Manifest:** `LOADING` → *(Confirm Dispatch & Depart)* → `IN_FLIGHT` → *(Submit PIREP)* → `AWAITING_PIREP` → *(Staff Approves)* → `COMPLETED` *(or Rejected → clears `departure_pirep_id` → pilot clicks `Re-file PIREP`)*
- **Empty Ferry Flight:** Allowed! A pilot can dispatch with **`0` pallets onboard** and **`0` waiting at warehouse** (`Dispatch (Ferry)`).

---

## 4. Every Database Table & Field (10 Tables)

### 4.1 `cargo_v2_airports`
| Field | Type | Notes |
| :--- | :--- | :--- |
| `icao` | `CHAR(4)` PK | Airport ICAO code |
| `tier` | Enum | `HUB`, `MAJOR`, `SPOKE` |
| `pallet_capacity` | `SmallInt` | Max pallets allowed (default `30`; live: HUB `200`, MAJOR `100`, SPOKE `50`) |
| `is_active` | `Boolean` | Active for spawning/routing |
| `created_at` / `updated_at` | `DateTime` | Audit timestamps |

### 4.2 `cargo_v2_aircraft_profiles`
| Field | Type | Notes |
| :--- | :--- | :--- |
| `type_icao` | `String(8)` PK | e.g. `B77F` |
| `display_name` | `String(64)` | e.g. `Boeing 777F` |
| `main_deck_slots` | `SmallInt` | `27` (1–26 paired + 27 centerline tail) |
| `lower_deck_slots` | `SmallInt` | `10` (`BF` L1–L5 + `BA` L6–L10, wingbox divider between `LD-05` & `LD-06`) |
| `max_payload_kg` | `Integer` | `102,000` kg (`224,871` lbs) |
| `max_range_nm` | `SmallInt` | `4,970` nm |
| `is_active` | `Boolean` | Enabled profile |
| `created_at` / `updated_at` | `DateTime` | Audit timestamps |

### 4.3 `cargo_v2_fleet`
| Field | Type | Notes |
| :--- | :--- | :--- |
| `id` | `Integer` PK | Fleet record ID |
| `registration` | `String(12)` Unique | e.g. `A7-BFA`, `A7-BFB`, `A7-AYU`, `A7-CAA` |
| `type_icao` | `String(8)` FK | Links to `cargo_v2_aircraft_profiles` |
| `mode` | Enum | `LIVE`, `VIRTUAL`, `RETIRED` |
| `live_aircraft_id` | `String(36)` Unique Nullable | Infinite Flight live persistent aircraft UUID |
| `current_icao` | `CHAR(4)` | Current station ICAO (default `OTHH`) |
| `status` | Enum | `READY`, `CLAIMED`, `IN_FLIGHT`, `MAINTENANCE` |
| `claimed_by_pilot_id` | `Integer` Nullable | Primary pilot / Captain |
| `claimed_by_copilot_id` | `Integer` Nullable | Optional dual-pilot co-pilot (`LIVE` mode) |
| `claimed_at` | `DateTime` Nullable | Claim timestamp |
| `claim_expires_at` | `DateTime` Nullable | Auto-release deadline (`6h` at `OTHH`, `12h` outstation) |
| `created_at` / `updated_at` | `DateTime` | Audit timestamps |

**Enriched API-only `live_status` object (from Infinite Flight / OryxGate):**
- `state`, `is_on_ground`, `is_stopped`, `is_actively_flying`, `pilot_username`, `callsign`, `session_name`, `schedule_id`, `schedule_origin`, `schedule_destination`

### 4.4 `cargo_v2_product_tiers`
| Field | Type | Notes |
| :--- | :--- | :--- |
| `id` | `SmallInt` PK | Tier ID (`1`–`12`) |
| `id_prefix` | `String(24)` Unique | e.g. `Qrpharma`, `Qrdrive`, `Qrtechlift` |
| `name` | `String(64)` | e.g. `QR Pharma` |
| `next_seq` | `Integer` | Auto-increment sequence starting at `1000001` |
| `asset_key` | `String(64)` | Base asset folder/key prefix |
| `deck_rule` | Enum | `ANY` or `MAIN_ONLY` |
| `slots_required` | `SmallInt` | `1` or even (`2, 4, 6, 8, 10`) |
| `min_weight_kg` / `max_weight_kg` | `SmallInt` | Random weight range per pallet |
| `export_icaos` | `JSON` Nullable | Optional allowed origin airports |
| `expiry_days` | `SmallInt` Nullable | Auto-expire window (e.g. Fresh `7d`, TechLift `10d`) |
| `max_landing_fpm` | `SmallInt` Nullable | Universal law **`500 fpm`**; stricter overrides (`250` TechLift, `350` EnergyLift) |
| `notoc_code` | `String(16)` Nullable | e.g. `PER`, `PIL`, `VAL`, `AVI` |
| `spawn_weight` | `SmallInt` | Weighted random generation frequency |
| `is_active` | `Boolean` | Enabled for generator |

### 4.5 `cargo_v2_pallet_templates`
| Field | Type | Notes |
| :--- | :--- | :--- |
| `id` | `Integer` PK | Template ID |
| `product_id` | `SmallInt` FK | Parent product tier |
| `display_name` | `String(100)` | Human name (e.g. `Bugatti Chiron`, `Frozen mRNA Vaccines (Dry Ice)`) |
| `image_id` | `String(64)` | `.webp` asset ID in `backend/app/assets/cargo/` |
| `deck_rule` | Enum Nullable | Overrides tier `deck_rule` |
| `slots_required` | `SmallInt` Nullable | Overrides tier `slots_required` (`1` or even `2..10`) |
| `min_weight_kg` / `max_weight_kg` | `SmallInt` Nullable | Overrides tier weight range |
| `export_icaos` | `JSON` Nullable | Overrides tier allowed origins |
| `is_active` | `Boolean` | Enabled for generator |

### 4.6 `cargo_v2_pallets`
| Field | Type | Notes |
| :--- | :--- | :--- |
| `pallet_id` | `String(32)` PK | e.g. `Qrpharma1000083` (`id_prefix` + `seq`) |
| `product_id` | `SmallInt` FK | Links to `cargo_v2_product_tiers` |
| `template_id` | `Integer` FK Nullable | Links to `cargo_v2_pallet_templates` |
| `image_id` | `String(64)` | Asset filename |
| `origin_icao` | `CHAR(4)` | Spawn airport |
| `current_icao` | `CHAR(4)` Nullable | Current warehouse airport (`NULL` while `IN_PLANE`) |
| `current_fleet_id` | `Integer` FK Nullable | Aircraft holding the pallet while `IN_PLANE` |
| `current_slot_code` | `String(16)` Nullable | `MD-01`..`MD-27` or `LD-01`..`LD-10` |
| `destination_icao` | `CHAR(4)` | Target delivery airport |
| `weight_kg` | `SmallInt` | Exact pallet weight (kg) |
| `slots_required` | `SmallInt` | `1` or even (`2..10`) |
| `is_q_prime` | `Boolean` | Rush/VIP cargo flag (`10%` spawn chance) |
| `is_dangerous_goods` | `Boolean` | Dangerous Goods / CAO flag (`5%` spawn chance, triggers NOTOC) |
| `status` | Enum | `OPEN`, `RESERVED`, `IN_PLANE`, `DELIVERED`, `EXPIRED` |
| `reserved_by_pilot_id` | `Integer` Nullable | Pilot who reserved |
| `reserved_expires_at` | `DateTime` Nullable | Hold deadline (default `7` days) |
| `current_manifest_id` | `Integer` FK Nullable | Current/last manifest |
| `expires_at` | `DateTime` Nullable | Cargo spoilage/expiry deadline |
| `delivered_at` | `DateTime` Nullable | Exact delivery timestamp |
| `created_at` / `updated_at` | `DateTime` | Generation & update timestamps |

**Enriched API-only pallet fields (`CargoPalletOut`):**
- `tier_name`, `id_prefix`, `display_name`, `effective_deck_rule`, `notoc_code`, `max_landing_fpm`
- `reserved_by_callsign`, `reserved_by_avatar`
- `delivered_by_pilot_id`, `delivered_by_callsign`, `delivered_by_avatar`

### 4.7 `cargo_v2_manifests`
| Field | Type | Notes |
| :--- | :--- | :--- |
| `id` | `Integer` PK | Manifest ID (`#0007`, callsign `QTR8007`) |
| `chain_id` | `String(36)` Nullable | Links multi-leg routes together |
| `leg_number` | `SmallInt` | `1`, `2`, ... |
| `schedule_id` | `String(64)` Unique | `v-sch-...` or Infinite Flight schedule ID |
| `fleet_id` | `Integer` FK | Assigned freighter |
| `mode` | Enum | `LIVE` or `VIRTUAL` |
| `departure_pilot_id` / `arrival_pilot_id` | `Integer` | Crew IDs (same in `VIRTUAL`, can differ in `LIVE` dual-pilot) |
| `origin_icao` / `destination_icao` | `CHAR(4)` | Leg route |
| `status` | Enum | `PLANNED`, `LOADING`, `IN_FLIGHT`, `AWAITING_PIREP`, `COMPLETED`, `CANCELLED` |
| `total_pallets` | `SmallInt` | Count on manifest |
| `total_weight_kg` | `Integer` | Total payload (API also computes `total_weight_lbs`) |
| `has_notoc` | `Boolean` | True if any DG / `notoc_code` pallet onboard |
| `open_for_handoff` | `Boolean` | Visible on Open Legs board for another pilot to claim |
| `landing_fpm` | `SmallInt Unsigned` Nullable | Stored as positive magnitude `abs(landing_fpm)` (e.g. `283`) |
| `time_score` | `Decimal(3,2)` Nullable | Delivery SLA score (`0.00–2.50`), **only** destination-matched pallets (`(pass / dest_total) * 2.5`) |
| `landing_score` | `Decimal(3,2)` Nullable | Landing rate score (`0.00–2.50`), **every** pallet on the manifest (`(pass / total) * 2.5`) |
| `reputation_score` | `Decimal(3,2)` Nullable | Combined manifest rating (`0.00–5.00` = `time_score + landing_score`; `NULL` if either is `NULL`) |
| `departure_pirep_id` / `arrival_pirep_id` | `Integer` Nullable | Linked CrewCenter `pireps.id` |
| `departed_at` / `arrived_at` | `DateTime` Nullable | Departure / approval timestamps |
| `created_at` / `updated_at` | `DateTime` | Audit timestamps |

**Enriched API-only manifest fields (`CargoManifestOut` / `CargoManifestDetailOut`):**
- `departure_pirep_status`, `arrival_pirep_status` (`PENDING`, `APPROVED`, `REJECTED`)
- `briefing` (copyable dispatch text), `simbrief_url`, `flightaware_url`
- `items[]`, `notoc_items[]`, `total_weight_lbs`

### 4.8 `cargo_v2_manifest_items`
| Field | Type | Notes |
| :--- | :--- | :--- |
| `id` | `Integer` PK | Row ID |
| `manifest_id` | `Integer` FK | Links to `cargo_v2_manifests` |
| `pallet_id` | `String(32)` FK | Links to `cargo_v2_pallets` |
| `slot_code` | `String(16)` | `MD-01`..`MD-27` / `LD-01`..`LD-10` |
| `slots_required` | `SmallInt` | Footprint size |
| `unloaded_action` | Enum | `ONBOARD`, `DELIVERED`, `DROPPED_OPEN`, `CARRIED_OVER` |
| `landing_check` | Enum | `PENDING`, `PASS`, `FAIL`, `NOT_SET` (stamped for every pallet on PIREP submit/approval) |
| `time_check` | Enum | `PENDING`, `PASS`, `FAIL`, `NOT_SET` (stamped on PIREP approval for destination-matched pallets only; transit pallets stay `NOT_SET`) |
| `created_at` | `DateTime` | Timestamp |

### 4.9 `cargo_v2_pallet_events` (Full Chain-of-Custody Log)
| Field | Type | Notes |
| :--- | :--- | :--- |
| `id` | `BigInteger` PK | Event ID |
| `pallet_id` | `String(32)` FK | Tracked pallet |
| `event_type` | Enum | `GENERATED`, `RESERVED`, `RESERVATION_RELEASED`, `LOADED`, `MOVED_SLOT`, `UNLOADED_OPEN`, `DEPARTED`, `DELIVERED`, `EXPIRED` |
| `actor_pilot_id` | `Integer` Nullable | Pilot triggering event |
| `manifest_id` | `Integer` Nullable | Associated manifest |
| `from_location` / `to_location` | `String(24)` Nullable | e.g. `LOWW` → `A7-BFA_MD-05` → `ENGM` |
| `note` | `String(255)` Nullable | Human-readable note |
| `created_at` | `DateTime` | Event timestamp |

### 4.10 `cargo_v2_settings`
| Setting Key | Current Value | Description |
| :--- | :--- | :--- |
| `generation_enabled` | `0` | Global pause (`0`) / resume (`1`) for automatic generation |
| `generation_interval_minutes` | `60` | Generator cadence (minutes) |
| `global_active_pallet_cap` | `1000` | Max active (`OPEN + RESERVED + IN_PLANE`) pallets globally |
| `batch_size_min` / `batch_size_max` | `25` / `30` | Pallets spawned per batch |
| `max_batches_per_run` | `3` | Hard cap on batches per run |
| `min_route_distance_nm` / `max_route_distance_nm` | `500` / `4800` | Allowed spawned route distance (NM) |
| `hub_destination_weight` | `0.45` | Probability bias toward routing to `OTHH` |
| `q_prime_spawn_chance` | `0.10` | Probability (`10%`) of Q-Prime (VIC) rush tag |
| `dg_spawn_chance` | `0.05` | Probability (`5%`) of Dangerous Goods (CAO) tag |
| `max_reserved_pallets_per_pilot` | `60` | Max simultaneous reservations per pilot |
| `reservation_ttl_days` | `7` | Max reservation hold duration (days) |
| `claim_timeout_othh_hours` | `6` | Auto-release claim timer at `OTHH` (hours) |
| `claim_timeout_outstation_hours` | `12` | Auto-release claim timer outside `OTHH` (hours) |
| `retention_months` | `3` | Months before `DELIVERED`/`EXPIRED` pallets are purged |
| `reputation_qprime_days` | `3` | Q-Prime delivery SLA (days from generation) for positive time reputation score |
| `reputation_standard_days` | `7` | Standard (non-Q-Prime) delivery SLA (days from generation) for positive time reputation score |

---

## 5. Additional Computed / Live-Only Payloads

### Route Options (`CargoManifestRouteOptionsOut`)
- `manifest_id`, `origin_icao`, `max_range_nm`
- Three buckets: `recommended[]`, `hub_stops[]`, `out_of_range[]`
- Each option (`CargoRouteOptionOut`):
  - `icao`, `tier`, `pallet_count`, `total_weight_kg`, `distance_nm`, `max_range_nm`, `in_range`, `has_q_prime`, `earliest_expiry`, `reason`

### PIREP Suggestion (`CargoPirepSuggestionOut`)
- `manifest_id`, `flight_num` (e.g. `QC002 A7-BFA`), `departure`, `arrival`, `aircraft_icao`, `flight_date`
- `suggested_minutes`, `suggested_fuel_kg`, `dual_pilot`, `departure_pilot_id`, `arrival_pilot_id`, `source` (`ORYXGATE` | `IF_V3` | `MANUAL`)
- `recent_flights[]` (`CargoRecentFlightOption`): `flight_id`, `callsign`, `origin_icao`, `destination_icao`, `flight_date`, `duration_minutes`, `fuel_used_kg`, `matches_route`

### Live Landing Check (`CargoLandingCheckOut` — IF PublicApi v3)
- `manifest_id`, `available`, `landing_fpm`, `landing_count`, `max_g_force`, `governing_max_fpm` (strictest onboard pallet limit, max `500`), `status` (`PASS` | `FAIL` | `OK` | `UNAVAILABLE`), `flight_id`, `origin_icao`, `destination_icao`, `timestamp`, `selection_rule` (`HARDEST`)

### Admin Overview (`CargoAdminOverviewOut`)
- `generation_enabled`
- `active_pallets` / `global_active_pallet_cap`
- Pallet status counts: `open_pallets`, `reserved_pallets`, `in_plane_pallets`, `delivered_pallets`, `expired_pallets`
- Fleet status counts: `ready_fleet`, `claimed_fleet`, `in_flight_fleet`
- Catalog counts: `active_airports`, `active_tiers`, `active_templates`

---

## 6. Live Seeded Catalog Snapshot

### Current Live Fleet (4 Aircraft — Profile: `B77F` Boeing 777F)
- **Specs:** `27` Main Deck slots + `10` Lower Deck slots = **`37` total slots** | Max Payload: **`102,000 kg`** (`224,871 lbs`) | Max Range: **`4,970 nm`**
- `A7-BFA` (`LIVE`, id `1`) — `ENGM` (`CLAIMED`)
- `A7-CAA` (`VIRTUAL`, id `2`) — `OTHH` (`READY`)
- `A7-AYU` (`VIRTUAL`, id `3`) — `EDDF` (`CLAIMED`)
- `A7-BFB` (`VIRTUAL`, id `4`) — `EDDF` (`CLAIMED`)

### Current Live Pallet Counts
- `OPEN`: `124` | `RESERVED`: `24` | `IN_PLANE`: `31` | `DELIVERED`: `66`

### Network Airports (68+ Active Stations)
- **HUB (1, cap `200`):** `OTHH` (Doha)
- **MAJOR (36, cap `100`):** `CYUL`, `EBBR`, `EBLG`, `EDDF`, `EGLL`, `EGSS`, `EHAM`, `EKCH`, `ELLX`, `ENGM`, `EPWA`, `KATL`, `KDFW`, `KIAH`, `KJFK`, `KLAX`, `KMIA`, `KORD`, `KPAE`, `LEMD`, `LFPG`, `LIMC`, `MMMX`, `OMDB`, `RJAA`, `RKSI`, `SBGR`, `SKBO`, `VABB`, `VHHH`, `VTBS`, `WSSS`, `YMML`, `YSSY`, `ZBAA`, `ZSPD`
- **SPOKE (cap `50`):** `DNMM`, `EFHK`, `EGBB`, `EGNX`, `FAOR`, `HAAB`, `HECA`, `HKJK`, `KLAS`, `KSTL`, `LEBL`, `LFBO`, `LFMN`, `LFSB`, `LGAV`, `LHBP`, `LIPO`, `LKPR`, `LOWW`, `OEJN`, `OERK`, `OKKK`, `OMAA`, `OOMS`, `OPIS`, `OPKC`, `RJBB`, `SCEL`, `SEQM`, `UBBB`, `VMMC`

### All 12 Product Tiers

| ID | Prefix | Name | Deck Rule | Slots | Weight (kg) | Expiry | Max FPM | NOTOC | Spawn Wt |
| :-: | :--- | :--- | :--- | :-: | :--- | :-: | :-: | :-: | :-: |
| 1 | `Qrgeneral` | QR General | `ANY` | `1` | 1,500–3,500 | — | **500** | — | 30 |
| 2 | `Qrfresh` | QR Fresh | `ANY` | `1` | 1,200–2,800 | `7d` | **500** | `PER` | 20 |
| 3 | `Qrpharma` | QR Pharma | `ANY` | `1` | 1,000–2,500 | — | **500** | `PIL` | 12 |
| 4 | `Qrcourier` | QR Courier | `ANY` | `1` | 1,200–2,600 | — | **500** | — | 18 |
| 5 | `Qrmail` | QR Mail | `ANY` | `1` | 800–2,000 | — | **500** | — | 15 |
| 6 | `Qrtechlift` | QR TechLift | `ANY` | `1` | 600–2,500 | `10d` | **250** | — | 10 |
| 7 | `Qrsecurelift` | QR SecureLift | `ANY` | `1` | 800–1,800 | — | **500** | `VAL` | 6 |
| 8 | `Qrmasterpiece` | QR Masterpiece | `ANY` | `1` | 1,000–2,200 | — | **500** | — | 5 |
| 9 | `Qrlive` | QR Live | `MAIN_ONLY` | `1` | 1,200–2,600 | — | **500** | `AVI` | 10 |
| 10 | `Qraerospace` | QR Aerospace | `MAIN_ONLY` | `1` | 2,000–4,500 | — | **500** | — | 8 |
| 11 | `Qrenergylift` | QR EnergyLift | `MAIN_ONLY` | `1` | 2,500–5,500 | — | **350** | — | 6 |
| 12 | `Qrdrive` | QR Drive | `MAIN_ONLY` | `1` | 1,800–3,200 | — | **500** | — | 8 |

### All 50 Pallet Visual Assets (`backend/app/assets/cargo/*.webp`)
- **General / Fresh / Courier / Mail / SecureLift / Masterpiece / Live / Aerospace:** `qr_general_01..02`, `qr_fresh_01..02`, `qr_courier_01..02`, `qr_mail_01..02`, `qr_securelift_01..02`, `qr_masterpiece_01..02`, `qr_live_01..02`, `qr_aerospace_01..02`
- **QR Pharma (11):** `qr_pharma_01..02`, `qr_pharma_animal_health_vaccines`, `qr_pharma_api_raw_material`, `qr_pharma_car_t_cell_therapy`, `qr_pharma_clinical_trial_materials`, `qr_pharma_danish_insulin`, `qr_pharma_frozen_blood_plasma`, `qr_pharma_frozen_mrna_vaccines`, `qr_pharma_medical_devices`, `qr_pharma_swiss_antibodies`
- **QR TechLift (7):** `qr_techlift_01..02`, `qr_techlift_5g_telecom`, `qr_techlift_lithography` (`2 slots`, `MAIN_ONLY`), `qr_techlift_microchips`, `qr_techlift_robotics` (`MAIN_ONLY`), `qr_techlift_ssd_arrays`
- **QR EnergyLift (7):** `qr_energylift_01..02`, `qr_energylift_drilling_bits`, `qr_energylift_lng_pump`, `qr_energylift_subsea_skids`, `qr_energylift_wellhead_bop` (`2 slots`), `qr_energylift_wind_turbine`
- **QR Drive (9):** `qr_drive_01..02`, `qr_drive_amg_gt_black`, `qr_drive_bugatti_chiron`, `qr_drive_ferrari_f40`, `qr_drive_lamborghini_revuelto`, `qr_drive_mclaren_720s`, `qr_drive_porsche_gt3_r`, `qr_drive_rolls_royce_cullinan` *(all named supercars are `2 slots`, `MAIN_ONLY`)*

### Aircraft Artwork Assets
- Top-down B777F ACAP CAD blueprints: `/airframes/B77F.svg`, `/airframes/B77F-fuselage.svg`, `/airframes/B77F-lower-fuselage.svg`
- Side-profile aircraft photo: `frontend/src/assets/aircraft-photos/B77F.webp` (reusable across all OryxOps fleet views)

---

## 7. Complete REST API Endpoint Map (`/api/cargo/*`)

### Public / Pilot Endpoints (27)
- `GET /assets/{image_id}` — Serve pallet `.webp` artwork
- `GET /warehouse` — Paginated warehouse list (filters: `current_icao`, `destination_icao`, `product_id`, `status`, `is_q_prime`, `is_dangerous_goods`, `search`)
- `POST /pallets/{pallet_id}/reserve` | `POST /pallets/{pallet_id}/unreserve` | `GET /pallets/{pallet_id}/events`
- `GET /fleet` | `POST /fleet/{fleet_id}/claim` | `POST /fleet/{fleet_id}/release` | `GET /fleet/{fleet_id}/deck`
- `POST /fleet/{fleet_id}/load` | `POST /fleet/{fleet_id}/move-slot` | `POST /fleet/{fleet_id}/open-manifest` | `POST /fleet/{fleet_id}/unload-to-warehouse`
- `GET /manifests/{manifest_id}/route-options` | `POST /manifests/{manifest_id}/depart` | `POST /manifests/{manifest_id}/complete`
- `GET /open-legs` | `GET /manifests/{manifest_id}/chain` | `POST /manifests/{manifest_id}/plan-legs`
- `POST /manifests/{manifest_id}/handoff` | `POST /manifests/{manifest_id}/claim-leg` | `DELETE /manifests/{manifest_id}/leg`
- `GET /manifests/{manifest_id}/pirep-suggestion` | `POST /manifests/{manifest_id}/pirep`
- `GET /manifests/{manifest_id}` | `GET /manifests/{manifest_id}/landing-check` | **`GET /reputation`** *(airline-wide Cargo Reputation `0.00–5.00`)*

### Admin Endpoints (21)
- `GET /admin/assets` | `GET /admin/overview`
- `POST /admin/generator/run` | `POST /admin/cleanup/run`
- `GET /admin/settings` | `PATCH /admin/settings/{setting_key}`
- `GET /admin/airports` | `POST /admin/airports` | `PATCH /admin/airports/{icao}`
- `GET /admin/product-tiers` | `PATCH /admin/product-tiers/{tier_id}`
- `GET /admin/templates` | `POST /admin/templates` | `PATCH /admin/templates/{template_id}` | `DELETE /admin/templates/{template_id}`
- `GET /admin/fleet` | `POST /admin/fleet` | `PATCH /admin/fleet/{fleet_id}` | `POST /admin/fleet/{fleet_id}/force-release`
- `GET /admin/pallets` | `PATCH /admin/pallets/{pallet_id}` | `DELETE /admin/pallets/{pallet_id}`
- `GET /admin/manifests`

---

## 8. Key Operational Rules & Planned Concept: Cargo Reputation

### Existing Rules to Reflect in UI
- **Universal Landing Rate Law:** Max allowed landing rate is **`-500 fpm`** on all cargo; stricter cargo limits override lower (`QR TechLift = -250 fpm`, `QR EnergyLift = -350 fpm`).
- **Wingbox Boundary (Lower Deck):** Multi-slot cargo cannot bridge across `LD-05` (`BF`) and `LD-06` (`BA`).
- **Main Deck Only:** `MAIN_ONLY` and Dangerous Goods (`DG` / `CAO`) cargo can only load on `MD-01`..`MD-27`.
- **CrewCenter PIREP Aircraft:** Cargo PIREPs always submit under CrewCenter aircraft ID `11` (`ROTW (or Events)`).
- **Empty Ferry Dispatch:** Allowed with `0` pallets loaded and `0` waiting at the airport.
- **PIREP Rejection Flow:** Staff rejection (`status = 2`) clears `departure_pirep_id`, displays a red alert banner, and shows a **`Re-file PIREP`** button.

### Implemented Feature: **Cargo Reputation** (`GET /api/cargo/reputation`)
Two automatic parameters scored on PIREP approval (**`0.00–5.00`** scale, matching Passenger Ops):
1. **Landing Rate Score (`0.00–2.50`):** Evaluated for **every** pallet on the manifest (`abs(landing_fpm) <= pallet.max_landing_fpm`, universal fallback `500`). `landing_score = (pass / total) * 2.5`.
2. **Delivery Time SLA Score (`0.00–2.50`):** Evaluated **only** for pallets where `pallet.destination_icao == manifest.destination_icao` (`arrived_at - created_at`):
   - **Q-Prime (`is_q_prime = true`):** `reputation_qprime_days` (default **`3` days**).
   - **Standard (`is_q_prime = false`):** `reputation_standard_days` (default **`7` days**).
   - `time_score = (pass / dest_total) * 2.5` (`NULL` if 0 due pallets on a transit stop).
3. **Manifest Rating (`0.00–5.00`):** `reputation_score = round(time_score + landing_score, 2)` when both exist (`NULL` for empty ferry or transit-only legs).
4. **Airline-Wide Rating (`0.00–5.00`):** `AVG(time_score) + AVG(landing_score)` across all `COMPLETED` manifests.
- **Suggested UI Widgets for Stitch:**
  - Airline Cargo Reputation KPI card (`Overall / 5.00`, split into **Landing (`avg_landing_score / 2.50`)** and **On-Time (`avg_time_score / 2.50`)** + pass rate percentages).
  - Recent scored manifests table (`origin → dest`, `landing_fpm`, `time_score`, `landing_score`, `reputation_score`).
  - Per-pallet SLA countdown pill on Warehouse cards (approaching 3-day Q-Prime / 7-day Standard limit).
  - Dual-check result card inside the **Flight Result** dialog (*Landing Rate* + *Delivery Time SLA*).
