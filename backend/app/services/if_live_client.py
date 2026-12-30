import logging
import re
import time
import urllib.parse
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from enum import IntEnum
from typing import Any

import httpx
from sqlalchemy import select

from app.core.config import settings
from app.core.database import async_session
from app.models.live_models import LiveIFOAuthToken
from app.services.oryxgate import OryxGateClient, OryxGateError

logger = logging.getLogger("uvicorn")


# ---------------------------------------------------------------------------
# IF PublicApi v3 enums
# ---------------------------------------------------------------------------

class PersistentOrganizationType(IntEnum):
    AUTO_JOIN = 0
    MANUAL_JOIN = 1
    APPLY_TO_JOIN = 2
    INVITE_ONLY = 3
    SINGLE_MEMBER = 4


class OrganizationOperationType(IntEnum):
    UNDEFINED = 0
    AIRLINE = 1
    CHARTER = 2
    FREIGHT = 3
    MILITARY = 4
    FLIGHT_SCHOOL = 5
    PRIVATE = 6


class WorldType(IntEnum):
    SOLO = 0
    CASUAL = 1
    TRAINING = 2
    EXPERT = 3
    PRIVATE = 4


class PersistentOrganizationRecordStatus(IntEnum):
    ACTIVE = 0
    SUSPENDED = 1
    DELETED = 2


class PersistentAircraftRecordStatus(IntEnum):
    ACTIVE = 0
    DELETED = 1


class PersistentAircraftVisibility(IntEnum):
    UNKNOWN = 0
    VISIBLE = 1
    HANGARED = 2


class ScheduledFlightStatus(IntEnum):
    UNKNOWN = 0
    SCHEDULED = 1
    BOARDING = 2
    BOARDED = 3
    TAXIING_TO_RUNWAY = 4
    IN_FLIGHT = 6
    DIVERTED = 7
    DELAYED = 8
    CANCELLED = 9
    TAXIING_TO_PARKING = 10
    ARRIVED = 11


class PersistentFlightType(IntEnum):
    NONE = 0
    COMMERCIAL = 1
    CHARTER = 2
    CARGO = 3
    TRAINING = 4
    TEST_FLIGHT = 5
    MEDICAL_EMERGENCY = 6
    MILITARY = 7
    VIP_EXECUTIVE = 8
    HUMANITARIAN_RELIEF = 9
    GENERAL_AVIATION = 10
    AIRSHOW = 11
    OTHER = 12


# ---------------------------------------------------------------------------
# IF API response models (dataclasses are fine — no DB persistence needed)
# ---------------------------------------------------------------------------

@dataclass
class IFOrganization:
    id: str
    name: str
    type: int
    operation_type: int
    world_type: int
    status: int
    description: str | None = None


@dataclass
class IFAircraft:
    id: str
    aircraft_id: str
    organization_id: str
    registration: str
    status: int
    visibility: int
    created_at: str


@dataclass
class IFSchedule:
    id: str
    status: int
    callsign: str
    organization_id: str
    aircraft_id: str
    flight_type: int
    origin_icao: str
    destination_icao: str
    scheduled_departure_utc: str
    scheduled_arrival_utc: str
    actual_departure_utc: str | None = None
    actual_arrival_utc: str | None = None
    briefing: str | None = None
    debriefing: str | None = None
    flight_plan: str | None = None
    sequence: int = 0
    created_at: str = ""
    updated_at: str = ""


@dataclass
class IFScheduleRequest:
    callsign: str
    flight_type: PersistentFlightType
    origin_icao: str
    destination_icao: str
    scheduled_departure_utc: str | None = None
    scheduled_arrival_utc: str | None = None
    is_timeless: bool = False
    briefing: str | None = None
    flight_plan: str | None = None


@dataclass
class IFScheduleFlightPlanRequest:
    flight_plan: str | None = None


@dataclass
class IFScheduleReorderRequest:
    schedule_id: str
    after_id: str | None = None


# ---------------------------------------------------------------------------
# Exceptions
# ---------------------------------------------------------------------------

class IFLiveError(Exception):
    """Raised when the IF API returns a non-zero errorCode."""

    def __init__(self, status_code: int, error_code: int, detail: str = ""):
        self.status_code = status_code
        self.error_code = error_code
        self.detail = detail
        super().__init__(f"IF API error {error_code} (HTTP {status_code}): {detail}")


class IFLiveAuthError(IFLiveError):
    """401 — missing, expired, or invalid bearer token."""


class IFLiveForbiddenError(IFLiveError):
    """403 — missing scope, disabled client, testing-only client, or no access."""


class IFLiveNotFoundError(IFLiveError):
    """404 — resource not found for the signed-in user."""


class IFLiveRateLimitError(IFLiveError):
    """429 — rate limit exceeded."""


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

_STATUS_ERROR_MAP = {
    401: IFLiveAuthError,
    403: IFLiveForbiddenError,
    404: IFLiveNotFoundError,
    429: IFLiveRateLimitError,
}


def _parse_if_response(response: httpx.Response) -> Any:
    """Extract ``result`` from the IF PublicApi response envelope.

    Raises an appropriate ``IFLiveError`` on failure.
    """
    if response.is_success:
        body = response.json()
        error_code = body.get("errorCode", -1)
        if error_code == 0:
            return body.get("result")
        raise IFLiveError(response.status_code, error_code, body.get("error", ""))

    try:
        body = response.json()
    except Exception:
        body = {}

    error_code = body.get("errorCode", response.status_code)
    detail = body.get("error", body.get("detail", response.text))
    exc_cls = _STATUS_ERROR_MAP.get(response.status_code, IFLiveError)
    raise exc_cls(response.status_code, error_code, detail)


def _build_if_org(raw: dict) -> IFOrganization:
    return IFOrganization(
        id=raw["id"],
        name=raw["name"],
        type=raw["type"],
        operation_type=raw["operationType"],
        world_type=raw["worldType"],
        status=raw["status"],
        description=raw.get("description"),
    )


def _build_if_aircraft(raw: dict) -> IFAircraft:
    return IFAircraft(
        id=raw["id"],
        aircraft_id=raw["aircraftId"],
        organization_id=raw["organizationId"],
        registration=raw["registration"],
        status=raw["status"],
        visibility=raw["visibility"],
        created_at=raw["createdAt"],
    )


def _build_if_schedule(raw: dict) -> IFSchedule:
    return IFSchedule(
        id=raw["id"],
        status=raw["status"],
        callsign=raw["callsign"],
        organization_id=raw["organizationId"],
        aircraft_id=raw["aircraftId"],
        flight_type=raw["flightType"],
        origin_icao=raw["originIcao"],
        destination_icao=raw["destinationIcao"],
        scheduled_departure_utc=raw["scheduledDepartureUtc"],
        scheduled_arrival_utc=raw["scheduledArrivalUtc"],
        actual_departure_utc=raw.get("actualDepartureUtc"),
        actual_arrival_utc=raw.get("actualArrivalUtc"),
        briefing=raw.get("briefing"),
        debriefing=raw.get("debriefing"),
        flight_plan=raw.get("flightPlan"),
        sequence=raw.get("sequence", 0),
        created_at=raw.get("createdAt", ""),
        updated_at=raw.get("updatedAt", ""),
    )


# ---------------------------------------------------------------------------
# Client
# ---------------------------------------------------------------------------


# In-memory TTL cache for PublicApi v3 user flights (5 min minimum, 1h max retention)
_USER_FLIGHTS_CACHE_TTL_SECONDS = 300.0
_USER_FLIGHTS_CACHE: dict[tuple[str, int], tuple[float, list[dict[str, Any]]]] = {}
_USER_FLIGHTS_RETRY_AFTER: dict[str, float] = {}
MPS_TO_FPM = 196.850394


def extract_hardest_landing(flight: dict[str, Any]) -> dict[str, Any] | None:
    """Return the hardest landing from a v3 UserFlight's `landingStats` list.

    Go-arounds produce no `landingStats` entry; multiple entries occur on
    bounces, touch-and-goes, or diversions. Selecting the largest magnitude
    vertical speed protects fragile/live cargo.
    """
    raw_stats = flight.get("landingStats")
    if not isinstance(raw_stats, list) or not raw_stats:
        return None

    best_stat: dict[str, Any] | None = None
    best_abs_vs = -1.0

    for entry in raw_stats:
        if not isinstance(entry, dict):
            continue
        vs = entry.get("verticalSpeed")
        if not isinstance(vs, (int, float)):
            continue
        abs_vs = abs(float(vs))
        if abs_vs > best_abs_vs:
            best_abs_vs = abs_vs
            best_stat = entry

    if best_stat is None:
        return None

    vs_mps = float(best_stat["verticalSpeed"])
    return {
        "vertical_speed_mps": vs_mps,
        "landing_fpm": -round(abs(vs_mps) * MPS_TO_FPM),
        "max_g_force": best_stat.get("maxGForce"),
        "timestamp": best_stat.get("timestamp"),
        "landing_count": len([e for e in raw_stats if isinstance(e, dict)]),
    }


def _parse_retry_after(header_value: str | None) -> float:
    if not header_value:
        return 60.0
    try:
        return max(1.0, float(header_value.strip()))
    except ValueError:
        return 60.0


class IFLiveClient:
    """Async HTTP client for the Infinite Flight PublicApi v3 Live endpoints.

    Typical usage::

        async with IFLiveClient(access_token) as client:
            orgs = await client.list_organizations()
            for org in orgs:
                aircraft = await client.list_organization_aircraft(org.id)
                for ac in aircraft:
                    schedules = await client.list_aircraft_schedules(ac.id)
    """

    def __init__(
        self,
        access_token: str,
        base_url: str | None = None,
        timeout: float = 30.0,
    ):
        self.access_token = access_token
        self.base_url = (base_url or settings.if_api_base_url).rstrip("/")
        self._client: httpx.AsyncClient | None = None
        self._timeout = timeout

    async def __aenter__(self):
        self._client = httpx.AsyncClient(
            base_url=self.base_url,
            headers={
                "Authorization": f"Bearer {self.access_token}",
                "Accept": "application/json",
            },
            timeout=self._timeout,
        )
        return self

    async def __aexit__(self, *args):
        if self._client:
            await self._client.aclose()

    @property
    def _http(self) -> httpx.AsyncClient:
        if self._client is None:
            raise RuntimeError("Use 'async with IFLiveClient(...)' or call .open() first")
        return self._client

    async def open(self):
        """Open the underlying HTTP client without a context manager."""
        if self._client is None:
            self._client = httpx.AsyncClient(
                base_url=self.base_url,
                headers={
                    "Authorization": f"Bearer {self.access_token}",
                    "Accept": "application/json",
                },
                timeout=self._timeout,
            )
        return self

    async def close(self):
        if self._client:
            await self._client.aclose()
            self._client = None

    # ------------------------------------------------------------------
    # Organizations
    # ------------------------------------------------------------------

    async def list_organizations(self) -> list[IFOrganization]:
        response = await self._http.get("/live/organizations")
        return [_build_if_org(o) for o in _parse_if_response(response)]

    async def get_organization(self, organization_id: str) -> IFOrganization:
        response = await self._http.get(f"/live/organizations/{organization_id}")
        return _build_if_org(_parse_if_response(response))

    async def list_organization_aircraft(self, organization_id: str) -> list[IFAircraft]:
        response = await self._http.get(f"/live/organizations/{organization_id}/aircraft")
        return [_build_if_aircraft(a) for a in _parse_if_response(response)]

    # ------------------------------------------------------------------
    # Aircraft
    # ------------------------------------------------------------------

    async def get_aircraft(self, aircraft_id: str) -> IFAircraft:
        response = await self._http.get(f"/live/aircraft/{aircraft_id}")
        return _build_if_aircraft(_parse_if_response(response))

    async def get_aircraft_position(self, aircraft_id: str) -> dict:
        response = await self._http.get(f"/live/aircraft/{aircraft_id}/position")
        return _parse_if_response(response)

    # ------------------------------------------------------------------
    # Schedules — read
    # ------------------------------------------------------------------

    async def list_aircraft_schedules(self, aircraft_id: str) -> list[IFSchedule]:
        response = await self._http.get(f"/live/aircraft/{aircraft_id}/schedules")
        return [_build_if_schedule(s) for s in _parse_if_response(response)]

    # ------------------------------------------------------------------
    # Schedules — write
    # ------------------------------------------------------------------

    async def create_schedule(
        self, aircraft_id: str, data: IFScheduleRequest
    ) -> IFSchedule:
        response = await self._http.post(
            f"/live/aircraft/{aircraft_id}/schedules",
            json=_schedule_request_body(data),
        )
        return _build_if_schedule(_parse_if_response(response))

    async def update_schedule(
        self, schedule_id: str, data: IFScheduleRequest
    ) -> IFSchedule:
        response = await self._http.put(
            f"/live/schedules/{schedule_id}",
            json=_schedule_request_body(data),
        )
        return _build_if_schedule(_parse_if_response(response))

    async def update_flightplan(
        self, schedule_id: str, flight_plan: str | None
    ) -> IFSchedule:
        response = await self._http.put(
            f"/live/schedules/{schedule_id}/flightplan",
            json={"flightPlan": flight_plan if flight_plan else None},
        )
        return _build_if_schedule(_parse_if_response(response))

    async def reorder_schedules(
        self, aircraft_id: str, schedule_id: str, after_id: str | None = None
    ) -> bool:
        response = await self._http.put(
            f"/live/aircraft/{aircraft_id}/schedules/reorder",
            json={"scheduleId": schedule_id, "afterId": after_id},
        )
        return _parse_if_response(response) is True

    async def delete_schedule(self, schedule_id: str) -> bool:
        response = await self._http.delete(f"/live/schedules/{schedule_id}")
        return _parse_if_response(response) is True

    async def list_aircraft_schedules(self, aircraft_id: str) -> list[dict[str, Any]]:
        """List schedules currently assigned/queued on an organization aircraft."""
        response = await self._http.get(f"/live/aircraft/{aircraft_id}/schedules")
        data = _parse_if_response(response)
        if isinstance(data, list):
            return [r for r in data if isinstance(r, dict)]
        if isinstance(data, dict):
            for key in ("data", "items", "schedules"):
                val = data.get(key)
                if isinstance(val, list):
                    return [r for r in val if isinstance(r, dict)]
        return []

    async def assign_crew(
        self,
        schedule_id: str,
        user_id: str,
        *,
        role: int = 0,
    ) -> dict[str, Any]:
        """Assign an organization member to an IF v3 schedule (role: 0=Captain, 1=FO)."""
        response = await self._http.put(
            f"/live/schedules/{schedule_id}/crew/{user_id}",
            json={"role": role},
        )
        data = _parse_if_response(response)
        return data if isinstance(data, dict) else {"result": data}

    async def remove_crew(self, schedule_id: str, user_id: str) -> bool:
        """Remove a crew assignment from an IF v3 schedule."""
        response = await self._http.delete(
            f"/live/schedules/{schedule_id}/crew/{user_id}"
        )
        return _parse_if_response(response) is True

    async def get_user_flights(
        self,
        user_id: str,
        *,
        page: int = 1,
        cache_ttl_seconds: float = _USER_FLIGHTS_CACHE_TTL_SECONDS,
    ) -> list[dict[str, Any]]:
        """Fetch recent flights for a user from PublicApi v3 with a 5-min TTL cache.

        Enforces IF PublicApi v3 minimum polling interval (300s), keeps only the
        latest response per ``(user_id, page)``, and respects ``429 Retry-After``.
        """
        now = time.monotonic()
        effective_ttl = max(_USER_FLIGHTS_CACHE_TTL_SECONDS, cache_ttl_seconds)
        key = (user_id, max(1, page))

        cached = _USER_FLIGHTS_CACHE.get(key)
        if cached is not None and (now - cached[0]) < effective_ttl:
            return cached[1]

        retry_key = f"user_flights:{user_id}"
        retry_until = _USER_FLIGHTS_RETRY_AFTER.get(retry_key, 0.0)
        if now < retry_until:
            return cached[1] if cached is not None else []

        response = await self._http.get(
            f"/users/{urllib.parse.quote(user_id, safe='')}/flights",
            params={"page": max(1, page)},
        )
        if response.status_code == 429:
            delay = _parse_retry_after(response.headers.get("Retry-After"))
            _USER_FLIGHTS_RETRY_AFTER[retry_key] = now + delay
            return cached[1] if cached is not None else []

        data = _parse_if_response(response)
        items: list[dict[str, Any]] = []
        if isinstance(data, dict) and isinstance(data.get("data"), list):
            items = [r for r in data["data"] if isinstance(r, dict)]
        elif isinstance(data, list):
            items = [r for r in data if isinstance(r, dict)]

        _USER_FLIGHTS_CACHE[key] = (now, items)
        return items

    async def list_aircraft_flights(
        self,
        aircraft_id: str,
        *,
        page: int = 1,
        page_size: int = 10,
        cache_ttl_seconds: float = _USER_FLIGHTS_CACHE_TTL_SECONDS,
    ) -> list[dict[str, Any]]:
        """Fetch completed/recent flights for an IF org aircraft (mirrors Oryxie).

        Calls ``GET /live/aircraft/{aircraftId}/flights`` with a 5-min in-memory
        TTL cache and respects ``429 Retry-After``.
        """
        now = time.monotonic()
        effective_ttl = max(_USER_FLIGHTS_CACHE_TTL_SECONDS, cache_ttl_seconds)
        key = (f"ac:{aircraft_id}:{max(1, page_size)}", max(1, page))

        cached = _USER_FLIGHTS_CACHE.get(key)
        if cached is not None and (now - cached[0]) < effective_ttl:
            return cached[1]

        retry_key = f"aircraft_flights:{aircraft_id}"
        retry_until = _USER_FLIGHTS_RETRY_AFTER.get(retry_key, 0.0)
        if now < retry_until:
            return cached[1] if cached is not None else []

        response = await self._http.get(
            f"/live/aircraft/{urllib.parse.quote(aircraft_id, safe='')}/flights",
            params={"page": max(1, page), "pageSize": min(100, max(1, page_size))},
        )
        if response.status_code == 429:
            delay = _parse_retry_after(response.headers.get("Retry-After"))
            _USER_FLIGHTS_RETRY_AFTER[retry_key] = now + delay
            return cached[1] if cached is not None else []

        data = _parse_if_response(response)
        items: list[dict[str, Any]] = []
        if isinstance(data, dict) and isinstance(data.get("items"), list):
            items = [r for r in data["items"] if isinstance(r, dict)]
        elif isinstance(data, list):
            items = [r for r in data if isinstance(r, dict)]

        _USER_FLIGHTS_CACHE[key] = (now, items)
        return items


def _schedule_request_body(data: IFScheduleRequest) -> dict:
    body: dict[str, Any] = {
        "callsign": data.callsign,
        "flightType": int(data.flight_type),
        "originIcao": data.origin_icao.upper(),
        "destinationIcao": data.destination_icao.upper(),
    }
    if data.is_timeless:
        body["isTimeless"] = True
    else:
        if data.scheduled_departure_utc is not None:
            body["scheduledDepartureUtc"] = data.scheduled_departure_utc
        if data.scheduled_arrival_utc is not None:
            body["scheduledArrivalUtc"] = data.scheduled_arrival_utc
    if data.briefing is not None:
        body["briefing"] = data.briefing
    if data.flight_plan is not None:
        body["flightPlan"] = data.flight_plan
    return body


# ---------------------------------------------------------------------------
# Admin logins
# ---------------------------------------------------------------------------


async def _read_logins() -> list[LiveIFOAuthToken]:
    """The stored logins as they are now, not as an open transaction first saw them."""
    async with async_session() as db:
        return list((await db.execute(select(LiveIFOAuthToken))).scalars().all())


def _working(logins: list[LiveIFOAuthToken], pilot_id: int | None) -> list[LiveIFOAuthToken]:
    """The logins that work; with ``pilot_id``, only that pilot's own."""
    return [
        row
        for row in logins
        if row.is_valid and not row.access_token.startswith("pending:") and pilot_id in (None, row.pilot_id)
    ]


def _freshest(logins: list[LiveIFOAuthToken]) -> LiveIFOAuthToken | None:
    """The login that lasts longest; None if all are about to expire."""
    soon = datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(seconds=60)
    return max((row for row in logins if row.expires_at > soon), key=lambda row: row.expires_at, default=None)


async def get_if_client(pilot_id: int | None = None) -> IFLiveClient:
    """A client using an admin login that OryxGate keeps fresh.

    OryxOps never refreshes a login itself: Infinite Flight replaces the refresh token each
    time, so that would break the login OryxGate is using. With ``pilot_id``, only that
    pilot's own login is used, never another admin's.
    """
    logins = _working(await _read_logins(), pilot_id)
    if not logins:
        raise IFLiveAuthError(401, 0, "No working Infinite Flight login. Sign in under Settings.")

    login = _freshest(logins)
    if login is None:
        # OryxGate renews a login when it uses one, which it stops doing while nobody asks it anything.
        try:
            async with OryxGateClient() as oryxgate:
                await oryxgate.get_live_fleet()
        except OryxGateError as exc:
            logger.warning("OryxGate could not renew the Infinite Flight logins: %s", exc)
        login = _freshest(_working(await _read_logins(), pilot_id))
    if login is None:
        raise IFLiveAuthError(502, 0, "OryxGate has not renewed the Infinite Flight logins. Try again shortly.")
    return IFLiveClient(login.access_token)
