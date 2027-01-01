# OryxGate API Contract (v1)

> **MANDATORY ARCHITECTURAL BOUNDARY:**
> - **Always call OryxGate** (`backend/app/services/oryxgate.py`) for **all** Infinite Flight v2/v3 data, live fleet telemetry, `stopped` TOD flags, ACARS/state-transition events, fleet claim/release (`live:schedules.write`), pilot flight history/takeoff checks, pilot lookup/identification, and Crew Center PIREP submission.
> - **Never call Infinite Flight APIs directly** from OryxOps (`if_live_client.py`, `if_live_v2_client.py`, `if_v2_client.py`, `if_sync_service.py`, `if_tracking_service.py` are legacy and must be retired).
> - **Call the DB directly** only for OryxOps' own local database tables (route schedules, 1-leg/2-leg bookings, and audit logs). Takeoff timers, stopped flights and guard alerts belong to OryxGate, which alone enforces them.

---

## 1. General Principles & Protocols

- **Base URL:** `/api/v1`
- **Protocol:** HTTP/1.1 and HTTP/2 (via ASGI/Uvicorn)
- **Content-Type:** `application/json; charset=utf-8`
- **Authentication:** HTTP Bearer token via `Authorization: Bearer <GATEWAY_API_TOKEN>` header.

### Standard Response Envelope
All successful JSON responses are wrapped in a standard envelope:

```json
{
  "success": true,
  "data": { ... },
  "meta": {
    "cached": true,
    "cache_age_seconds": 4.15,
    "timestamp": "2026-11-04T15:30:00Z",
    "request_id": "req_01hxyz123"
  }
}
```

### Standard Error Envelope
Failed responses return appropriate HTTP status codes and a structured error object with `ORJSONResponse`:

```json
{
  "success": false,
  "error": {
    "code": "AIRCRAFT_NOT_FOUND",
    "message": "Aircraft with registration 'A7-XYZ' was not found in the organization fleet.",
    "detail": null
  },
  "meta": {
    "timestamp": "2026-11-04T15:30:00Z",
    "request_id": "req_01hxyz124"
  }
}
```

#### Global Error Handling & Codes
All exceptions across OryxGate are intercepted by global exception handlers to guarantee that **no unhandled HTML tracebacks** are ever returned to clients:
- **Unhandled Exceptions (`500 Internal Server Error`):** Returns code `"INTERNAL_SERVER_ERROR"` with a generic safe message and request ID in the meta object.
- **HTTP Exceptions (`4xx`/`5xx`):** Returns the corresponding code (e.g. `"NOT_FOUND"`, `"UNAUTHORIZED"`, `"FORBIDDEN"`), preserving HTTP status and headers (e.g. `WWW-Authenticate: Bearer`).
- **Validation Exceptions (`422 Unprocessable Content`):** Returns code `"VALIDATION_ERROR"` with structured detail describing field validation errors.

---

## 2. Authentication & Authorization

All endpoints except `GET /api/v1/health` require a valid gateway authentication token.

### 2.1. Standard Service-to-Service Header Format
Server-side consumers (Discord bot, WebApp backend, internal automation) authenticate using standard HTTP Bearer tokens:
```http
Authorization: Bearer <GATEWAY_API_TOKEN>
```

### 2.2. Upstream Infinite Flight OAuth Decoupling
Downstream clients do not pass or manage Infinite Flight OAuth tokens. OryxGate acts as a secure proxy using a rotating pool of signed-in Organization Admin accounts in `live_if_oauth_tokens` (each with organization permissions: `live:schedules.read`, `live:schedules.write`, `live:aircraft.read`, `live:organizations.read`), scaling throughput as `signed_in_valid_admins × 20 req/min`.

OryxGate automatically monitors, refreshes, and tracks validity (`is_valid`) for each admin token upstream, failing over automatically if any single admin's session is revoked. Downstream clients only need a valid `GATEWAY_API_TOKEN`.

**Only OryxGate signs in and refreshes.** Infinite Flight replaces the refresh token on every refresh, so a second service refreshing would break the login. Until TASK-7.12 moves the last OryxOps services over, they read a fresh access token from the table (`get_if_client` in `if_live_client.py`) and never write to it. What an admin does under their own name uses only their own login, never another admin's. When the login it needs has expired, OryxOps asks OryxGate for the live fleet, which makes OryxGate renew logins in turn; if that one is still expired, staff are told to try again shortly.

### 2.3. Error Codes
- `401 Unauthorized`: Missing or malformed `Authorization` header, or invalid token.
- `403 Forbidden`: Token is valid but lacks the required permission scope (e.g. read-only token attempting `POST /api/v1/pireps`, or non-admin attempting `force_refresh=true`).

---

## 3. Endpoints Reference

### 3.1. System & Cache

#### `GET /api/v1/health`
Checks the service health and upstream connectivity status.
- **Auth Required:** No
- **Response (200 OK):**
```json
{
  "success": true,
  "status": "healthy",
  "uptime": 86420.5,
  "data": {
    "status": "healthy",
    "uptime": 86420.5,
    "uptime_seconds": 86420.5,
    "upstream_status": {
      "if_v3": "connected",
      "if_v2": "connected",
      "crew_center": "connected",
      "database": "connected"
    }
  },
  "meta": {
    "timestamp": "2026-11-04T15:30:00Z",
    "request_id": "req_01hxyz123"
  }
}
```

#### `GET /api/v1/cache/stats`
Returns cache metrics, hit rates, and upstream API call counts.
- **Auth Required:** Yes
- **Response (200 OK):**
```json
{
  "success": true,
  "data": {
    "refetch_count": 142,
    "cache_hits": 9820,
    "hit_ratio": 0.985,
    "last_refetch_time": "2026-11-04T15:28:45Z",
    "cached_aircraft_count": 48,
    "cached_active_flights_count": 6,
    "api_call_counts": {
      "v3_aircraft": 142,
      "v3_schedules": 284,
      "v3_positions": 142,
      "v2_sessions": 24,
      "v2_flights": 720,
      "v2_routes": 45
    }
  }
}
```

#### `POST /api/v1/cache/invalidate`
Forcefully evicts all in-memory cache entries. Future queries will refetch fresh data upstream.
- **Auth Required:** Yes (Requires `admin` scope)
- **Response (200 OK):**
```json
{
  "success": true,
  "data": {
    "message": "Cache invalidated successfully."
  }
}
```

---

### 3.2. Live Fleet & Telemetry

#### `GET /api/v1/fleet/live`
Returns the consolidated live snapshot of the entire organization fleet, including parked ground aircraft, active multiplayer flights, and stopped aircraft.
- **Auth Required:** Yes
- **Query Parameters:**
  - `force_refresh` (boolean, optional, default `false`):
    > **Admin Only & Debounced:** To prevent triggering upstream Infinite Flight rate-limit bans, `force_refresh=true` is **strictly restricted to tokens with `admin` scope** and is limited by a **mandatory global 15-second debounce window**. Non-admin requests with `force_refresh=true` will ignore this flag and receive cached data; multiple admin requests within 15 seconds will receive cached data with `meta.cached: true`.
  - `status` (string, optional): Filter by state (`STOPPED`, `IN_FLIGHT`, `ON_GROUND`).
- **Response (200 OK):**
```json
{
  "success": true,
  "data": {
    "total_aircraft": 48,
    "active_flights_count": 5,
    "stopped_aircraft_count": 1,
    "parked_aircraft_count": 42,
    "aircraft": [
      {
        "aircraft_id": "c1f1076b-df2b-4ba5-8968-3e4dfcf23d9b",
        "registration": "A7-APA",
        "livery_content_id": "9df4a329-873b-419b-a3ea-ecfa7cf130a0",
        "state": "IN_FLIGHT",
        "is_on_ground": false,
        "is_stopped": false,
        "is_actively_flying": true,
        "telemetry": {
          "latitude": 25.2609,
          "longitude": 51.5651,
          "altitude": 38000,
          "ground_speed": 472.5,
          "heading": 135.0,
          "vertical_speed": 0.0
        },
        "multiplayer": {
          "is_in_multiplayer": true,
          "flight_id": "890d7973-c603-455b-bf92-49eeceb1e227",
          "session_name": "Expert Server",
          "callsign": "QTR101"
        },
        "pilot": {
          "user_id": "2d65f573-0ceb-4139-bf8c-4ae039367468",
          "username": "Ayush"
        },
        "active_schedule": {
          "id": "7df...",
          "callsign": "QTR101",
          "origin_icao": "OTHH",
          "destination_icao": "EGLL"
        }
      }
    ]
  }
}
```

Also in each `aircraft[]` entry: `on_ground_since`, `is_hangared` and `next_departure_icao` (where a hangared aircraft's next flight leaves from).

Since OryxGate PR #113; OryxOps does not read these:
- `is_parked`: on the ground and not hangared, in maintenance or stopped.
- `v3_state`: `Unknown`, `OnGround`, `InFlight`, `Cancelled`, `Stopped` or `Maintenance`.
- `nearest_airport_icao`: within 25 NM, only on the ground.
- `position_updated_at`: when Infinite Flight last updated the position.

#### `GET /api/v1/fleet/stopped`
Returns only aircraft that are currently stopped in the air (requiring a pilot intervention, e.g. AP+ holding at TOD or paused).
- **Auth Required:** Yes
- **Response (200 OK):**
```json
{
  "success": true,
  "data": {
    "count": 1,
    "stopped_aircraft": [
      {
        "aircraft_id": "b8f047e1-8408-4122-83b3-8cbfa094dbe1",
        "registration": "A7-APC",
        "stopped_since": "2026-11-04T14:15:00Z",
        "stopped_duration_seconds": 4500.0,
        "stopped_display_time": "1.2h ago",
        "stopped_at_tod": true,
        "telemetry": {
          "latitude": 51.1537,
          "longitude": -0.1821,
          "altitude": 12000,
          "ground_speed": 0.0,
          "heading": 260.0
        },
        "last_pilot": {
          "user_id": "9e2c...",
          "username": "PilotAhmed"
        },
        "active_schedule": {
          "callsign": "QTR003",
          "origin_icao": "OTHH",
          "destination_icao": "EGLL"
        }
      }
    ]
  }
}
```

#### `GET /api/v1/fleet/aircraft/{registration_or_id}`
Returns telemetry, persistence state, and schedule status for a single aircraft.
- **Auth Required:** Yes
- **Path Parameters:**
  - `registration_or_id`: Registration (e.g. `A7-APC` or `A7APC`) or aircraft UUID.

#### `GET /api/v1/fleet/schedules`
Returns organization schedules with their assigned crew. OryxOps uses it to find a pilot's current assignment (`pilot-operations-domain.md` section 4.2). Shape as consumed by `OryxGateClient.get_fleet_schedules`.
- **Auth Required:** Yes
- **Query Parameters:** `registration_or_id` (optional), `unassigned_only` (default `false`), `include_inactive` (default `false`).
- **Response (200 OK):**
```json
{
  "success": true,
  "data": {
    "count": 1,
    "schedules": [
      {
        "id": "7df12345-0000-0000-0000-000000000001",
        "aircraft_id": "c1f1076b-df2b-4ba5-8968-3e4dfcf23d9b",
        "registration": "A7-APA",
        "callsign": "QTR101",
        "origin_icao": "OTHH",
        "destination_icao": "EGLL",
        "status": "active",
        "is_assigned": true,
        "crew": [{"user_id": "2d65f573-0ceb-4139-bf8c-4ae039367468", "username": "Ayush"}]
      }
    ]
  }
}
```

Each schedule also has its `sequence` on the aircraft. Since OryxGate PR #113 also `is_timeless`, `scheduled_departure_utc`, `actual_departure_utc`, `actual_arrival_utc` and `updated_at`.

#### `GET /api/v1/fleet/events`
Returns recent state-transition and ACARS events detected across fusion polling cycles (`TAKEOFF`, `LANDING`, `STOPPED_TOD`, `RESUMED`).
- **Auth Required:** Yes (`read` scope)
- **Query Parameters:**
  - `since` (string, optional): ISO-8601 UTC timestamp; returns events strictly after this timestamp.
  - `event_type` (string, optional): Filter by `TAKEOFF`, `LANDING`, `STOPPED`, `STOPPED_TOD`, or `RESUMED`. `STOPPED` is a stopped aircraft whose track could not be read.
  - `limit` (integer, optional, default `100`, max `500`): Maximum number of events returned (ordered newest-first).
- **Response (200 OK):**
```json
{
  "success": true,
  "data": {
    "count": 2,
    "events": [
      {
        "event_id": "evt_01hxyz901",
        "event_type": "TAKEOFF",
        "occurred_at": "2026-11-28T16:42:10Z",
        "aircraft_id": "c1f1076b-df2b-4ba5-8968-3e4dfcf23d9b",
        "registration": "A7-APA",
        "flight_id": "890d7973-c603-455b-bf92-49eeceb1e227",
        "callsign": "QTR101",
        "pilot": {
          "user_id": "2d65f573-0ceb-4139-bf8c-4ae039367468",
          "username": "Ayush"
        },
        "telemetry": {
          "latitude": 25.2731,
          "longitude": 51.6081,
          "altitude": 1850,
          "ground_speed": 168.0
        }
      }
    ]
  }
}
```

#### `POST /api/v1/fleet/aircraft/{registration_or_id}/schedules/reorder`
Moves open schedules directly below the assigned block, without changing crew.
- **Auth Required:** Yes (`write` scope)
- **Request Body:** `{ "schedule_ids": ["<uuid>", "<uuid>"] }`
- **Error Responses:** `404` unknown aircraft or schedule, `409` a schedule has crew, `502` Infinite Flight rejected a move or the order did not verify.

#### `POST /api/v1/fleet/aircraft/{registration_or_id}/claim`
Claims an organization aircraft / assigns crew to an IF v3 schedule (`live:schedules.write` via the rotating admin token pool).
- **Auth Required:** Yes (`write` scope)
- **Path Parameters:**
  - `registration_or_id`: Registration (e.g. `A7-APA`) or aircraft UUID.
- **Request Body:**
```json
{
  "pilot_if_user_id": "2d65f573-0ceb-4139-bf8c-4ae039367468",
  "schedule_id": "7df12345-0000-0000-0000-000000000001",
  "callsign": "QTR101",
  "origin_icao": "OTHH",
  "destination_icao": "EGLL"
}
```
*(Note: `schedule_id`, `callsign`, `origin_icao`, and `destination_icao` are optional when claiming an existing open schedule or creating an ad-hoc assignment.)*
- **Response (200 OK):**
```json
{
  "success": true,
  "data": {
    "aircraft_id": "c1f1076b-df2b-4ba5-8968-3e4dfcf23d9b",
    "registration": "A7-APA",
    "schedule_id": "7df12345-0000-0000-0000-000000000001",
    "assigned_pilot_if_user_id": "2d65f573-0ceb-4139-bf8c-4ae039367468",
    "status": "CLAIMED"
  }
}
```
- **Error Responses:** `404 AIRCRAFT_NOT_FOUND`, `409 AIRCRAFT_ALREADY_CLAIMED`.
- **`schedule_id` is an Infinite Flight schedule UUID** (`live_flight_schedule.if_schedule_id`), never the local `live_flight_schedule.id`. An unknown ID returns `404`.
- **Without `schedule_id`:** the aircraft's active schedule is used. If it has none, an ad-hoc schedule is created, which needs `callsign`, `origin_icao` and `destination_icao` (`422` otherwise).
- **Claiming twice returns `409`, also for the same pilot,** because the schedule already has crew. To move a pilot to another schedule, release the old one first (see `docs/pilot-operations-domain.md`, section 3.1).

#### `POST /api/v1/fleet/aircraft/{registration_or_id}/release`
Releases an active aircraft claim / unassigns crew from the IF v3 schedule.
- **Auth Required:** Yes (`write` scope)
- **Path Parameters:**
  - `registration_or_id`: Registration (e.g. `A7-APA`) or aircraft UUID.
- **Request Body:**
```json
{
  "pilot_if_user_id": "2d65f573-0ceb-4139-bf8c-4ae039367468",
  "schedule_id": "7df12345-0000-0000-0000-000000000001",
  "reason": "Pilot released aircraft"
}
```
- **Response (200 OK):**
```json
{
  "success": true,
  "data": {
    "aircraft_id": "c1f1076b-df2b-4ba5-8968-3e4dfcf23d9b",
    "registration": "A7-APA",
    "released_schedule_id": "7df12345-0000-0000-0000-000000000001",
    "status": "AVAILABLE"
  }
}
```

---

#### `GET /api/v1/fleet/flights?since=` and `GET /api/v1/fleet/aircraft/{registration_or_id}/flights`
Infinite Flight flight log (OryxGate PR #112, which holds the full contract in its `docs/api-spec.md`).
Client: `get_fleet_flights(since)` and `get_aircraft_flight_log(registration_or_id, page, page_size)`.
The data may only be held in memory, at most 1 hour from `fetched_at`; see
`docs/staff-statistics-spec.md` §8.

---

#### `GET /api/v1/pireps/fleet/flights?if_user_id=` and `POST /api/v1/pireps/fleet`
Live Fleet PIREPs (OryxGate #115; its `docs/api-spec.md` holds the rules and the full contract).
OryxGate decides pilots, time split, multiplier and whether a PIREP already exists.
Client: `get_fleet_pirep_flights(if_user_id)` and `file_fleet_pirep(if_user_id, aircraft_id, flight_id)`.
Flight log data: not cached, stored or logged by OryxOps.

---

#### Monitors and alerts
OryxGate owns the takeoff timers, stopped flights and route availability (OryxGate PR #114). Its worker is off until `MONITOR_ENABLED=true`: without it no timer starts or expires. OryxGate's `docs/api-spec.md` holds the full contract.

| Endpoint | Sent | `data` |
| :--- | :--- | :--- |
| `GET /api/v1/monitors` | `monitor_type` (`takeoff`, `stopped`), `lifecycle`, `limit` (100) | `count`, `monitors[]` |
| `GET /api/v1/monitors/{schedule_id}` | | monitor |
| `POST /api/v1/monitors/{schedule_id}/claim` | `pilot_if_user_id` | monitor |
| `POST /api/v1/monitors/{schedule_id}/release` | `reason` (optional) | monitor |
| `POST /api/v1/monitors/{schedule_id}/ack` | `warning_sent_at`, `warning_attempts`, `alert_channel_id`, `alert_message_id` (only those set) | monitor |
| `GET /api/v1/alerts` | `needs_route_alert` (optional) | `count`, `alerts[]` |

- **Monitor:** `schedule_id`, `monitor_type`, `aircraft_id`, `registration`, `lifecycle` (`monitoring`, `warned`, `claimed`, `unassigned`, `resolved`), `timer_started_at`, `parked_icao`, `limit_hours`, `warning_sent_at`, `warning_attempts`, `claim_user_id`, `alert_channel_id`, `alert_message_id`, `snapshot`, `updated_at`. `snapshot` is the flight as it was when the monitor started: `callsign`, `origin_icao`, `destination_icao`, `crew_user_ids[]`.
- **Alert:** `aircraft_id`, `registration`, `status_text`, `has_active_routes`, `route_alert_sent`, `updated_at`.
- **Errors:** `404` for an unknown schedule, `409` when a claim conflicts.

What OryxOps relies on (OPS-2, OPS-3):
- `POST /fleet/aircraft/{id}/claim` starts, or restarts, the `takeoff` monitor of that schedule as `monitoring`, but only when `MONITOR_ENABLED` is on, the aircraft is not hangared or in maintenance, and no earlier flight has crew. After an earlier flight, OryxGate's worker starts it once that one is flown. The claim succeeds either way, so an old monitor can still say `unassigned` while the schedule has crew. OryxOps claims only the first of 2 legs, so it keeps both while the pilot is crew of either.
- `POST /fleet/aircraft/{id}/release` sets the monitor to `unassigned` only when no crew is left. An expired deadline takes the whole crew off, then sets it.
- The takeoff limit (`limit_hours`) is 6 hours at a hub and 12 elsewhere.
- `monitoring` and `warned` are the open monitors. Only takeoff timers move to `warned`. The open ones feed the countdowns on Dashboard, Live Fleet and Available Fleet, and the Guard Console (`GET /api/v1/guards/alerts`).
- A Guard Console reminder is acknowledged with `warning_sent_at`, which starts its 10-minute cooldown. Force release calls `/monitors/{schedule_id}/release`.
- The crew and callsign in `snapshot` are those of the start and can be out of date, so OryxOps takes the current ones from `/fleet/schedules`.

#### Schedule management (OryxGate #111)
The staff planner uses `POST /api/v1/fleet/aircraft/{registration_or_id}/schedules` (`legs` form), `PUT /api/v1/fleet/schedules/{schedule_id}` and `DELETE /api/v1/fleet/schedules/{schedule_id}` (never `force`). Client: `create_aircraft_schedules`, `update_schedule`, `delete_schedule`. OryxGate's `docs/api-spec.md` holds the full contract.

---


---

---


### 3.3. Flights & Routes

#### `GET /api/v1/flights/{flight_id}/route`
Fetches the route breadcrumb trail for an active or recent flight.
- **Auth Required:** Yes
- **Caching:** 60 seconds TTL

#### `GET /api/v1/flights/{flight_id}/flightplan`
Fetches the active filed flight plan (waypoints) for a flight.
- **Auth Required:** Yes

---

### 3.4. PIREPs & Crew Center

#### `POST /api/v1/pireps`
Submits an approved or pilot-filed PIREP to the Crew Center PHP API.
- **Auth Required:** Yes (Requires `write` scope)
- **Request Body:**
```json
{
  "pilot_id": 2,
  "flight_num": "1234",
  "departure": "EGLL",
  "arrival": "OTHH",
  "flight_time": "06:45",
  "date": "2026-11-04",
  "aircraft_id": 6,
  "fuel_used": 28500.0,
  "multiplier": "Event"
}
```
- **Response (200 OK):**
```json
{
  "success": true,
  "data": {
    "status": 0,
    "pirep_id": 14920,
    "message": "PIREP submitted successfully."
  }
}
```

#### `GET /api/v1/aircraft/catalog`
Returns mapping of aircraft names and ICAO types to Crew Center database IDs.
- **Auth Required:** Yes
- **Response (200 OK):**
```json
{
  "success": true,
  "data": {
    "A359": 14,
    "A35K": 18,
    "B77W": 2,
    "B789": 7
  }
}
```

---

### 3.5. Pilots & Flight History

#### `GET /api/v1/pilots/{identifier}`
Resolves a VA pilot by internal `pilot_id`, `discord_id`, `if_user_id` (UUID), or `callsign`, and includes their current live flight/position if active.
- **Auth Required:** Yes (`read` scope)
- **Response (200 OK):**
```json
{
  "success": true,
  "data": {
    "pilot_id": 42,
    "callsign": "QRV101",
    "name": "Pilot Name",
    "if_user_id": "2d65f573-0ceb-4139-bf8c-4ae039367468",
    "discord_id": "123456789012345678",
    "is_flying": true,
    "current_flight": {
      "flight_id": "890d7973-c603-455b-bf92-49eeceb1e227",
      "registration": "A7-APA",
      "callsign": "QTR101",
      "stopped_at_tod": false,
      "telemetry": {
        "latitude": 25.2609,
        "longitude": 51.5651,
        "altitude": 38000,
        "ground_speed": 472.5,
        "heading": 135.0
      }
    }
  }
}
```
- **Error Responses:** `404 PILOT_NOT_FOUND`.

#### `GET /api/v1/pilots/{if_user_id}/flights`
Returns recent and active flights for an Infinite Flight user UUID (combining cached IF v2 `/users/{userId}/flights` history with live multiplayer takeoff state). Used by downstream 2-leg takeoff enforcers to verify whether a pilot took off within a given window.
- **Auth Required:** Yes (`read` scope)
- **Query Parameters:**
  - `since` (string, optional): ISO-8601 UTC timestamp to filter flights started/taken off at or after `since`.
  - `limit` (integer, optional, default `20`, max `100`): Maximum flights to return.
- **Response (200 OK):**
```json
{
  "success": true,
  "data": {
    "if_user_id": "2d65f573-0ceb-4139-bf8c-4ae039367468",
    "count": 1,
    "flights": [
      {
        "flight_id": "890d7973-c603-455b-bf92-49eeceb1e227",
        "session_id": "7e5dcd44-1fb7-42f0-bc5e-2c5f9b4c1d10",
        "callsign": "QTR101",
        "aircraft_id": "c1f1076b-df2b-4ba5-8968-3e4dfcf23d9b",
        "origin_icao": "OTHH",
        "destination_icao": "EGLL",
        "created_at": "2026-11-28T15:10:00Z",
        "is_active": true,
        "has_taken_off": true,
        "takeoff_at": "2026-11-28T15:24:30Z"
      }
    ]
  }
}
```

#### `POST /api/v1/pilots/identify`
Identifies and links a pilot record using Infinite Flight Community username, `if_user_id`, or `discord_id`.
- **Auth Required:** Yes (`write` scope)
- **Request Body:**
```json
{
  "ifc_username": "PilotAhmed",
  "if_user_id": null,
  "discord_id": "123456789012345678"
}
```
- **Response (200 OK):**
```json
{
  "success": true,
  "data": {
    "pilot_id": 42,
    "callsign": "QRV101",
    "if_user_id": "2d65f573-0ceb-4139-bf8c-4ae039367468",
    "ifc_username": "PilotAhmed",
    "matched_by": "ifc_username"
  }
}
```

---

### 3.6. Infinite Flight Admin OAuth Pool

#### `GET /api/v1/auth/if/status`
Returns the health and validity status of all signed-in organization admin tokens in the IF v3 rotation pool without exposing raw tokens.
- **Auth Required:** Yes (`admin` scope)
- **Response (200 OK):**
```json
{
  "success": true,
  "data": {
    "valid_admins": 3,
    "total_admins": 4,
    "effective_rpm_limit": 60,
    "admins": [
      {
        "pilot_id": 10,
        "if_user_id": "uuid-10",
        "is_valid": true,
        "invalid_reason": null,
        "is_pending": false,
        "expires_at": "2026-11-28T19:00:00Z",
        "is_expired": false
      }
    ]
  }
}
```

## Infinite Flight admin logins (`TASK-7.18`)

OryxOps' token must be listed in OryxGate's `IF_LOGIN_API_TOKENS` (OryxGate `GATE-9`).

| OryxOps (admins only) | OryxGate |
| :--- | :--- |
| `GET /api/v1/admin/infinite-flight/status` | `GET /api/v1/auth/if/status` |
| `POST /api/v1/admin/infinite-flight/login` | `GET /api/v1/auth/if/login?pilot_id=<signed-in admin>&redirect_uri=<IF_REDIRECT_URI>` |
| `POST /api/v1/admin/infinite-flight/callback` | `GET /api/v1/auth/if/callback` |

`GET /api/v1/admin/infinite-flight/history?range=30m|1h|12h|24h|7d|30d|365d` proxies `GET /api/v1/auth/if/history`.

No token value passes through OryxOps.
