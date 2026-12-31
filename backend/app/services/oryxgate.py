"""Server-side client for the supported OryxGate API."""

from __future__ import annotations

import time
from dataclasses import dataclass
from math import asin, cos, isfinite, radians, sin, sqrt
from typing import Any
from urllib.parse import quote

import httpx
from pydantic import ValidationError

from app.core.config import settings

from app.schemas.fleet_pirep import FleetPirepFileData, FleetPirepFlightsData
from app.schemas.flight_log import AircraftFlightLogData, FleetFlightsData
from app.schemas.monitors import (
    AircraftAlertsData,
    MonitorAck,
    MonitorData,
    MonitorLifecycle,
    MonitorsData,
    MonitorType,
)
from app.schemas.telemetry import (
    OryxGateMeta,
    HealthData,
    LiveFleetData,
    StoppedFleetData,
    LiveAircraft,
    FleetEventsData,
    FleetSchedulesData,
    ClaimAircraftData,
    RefreshData,
    ReleaseAircraftData,
    FlightRouteData,
    FlightPlanData,
    PirepSubmitData,
    PilotDetailData,
    PilotFlightsData,
    PilotIdentifyData,
)


DEFAULT_TIMEOUT = 15.0
#: A fleet-wide flight-log sweep reads every aircraft from Infinite Flight.
FLEET_LOG_TIMEOUT = 60.0
DEFAULT_BASE_URL = "https://oryxgate.qatarivirtual.com/api/v1"


class OryxGateError(Exception):
    """Base exception for OryxGate client errors."""

    def __init__(
        self,
        message: str,
        *,
        status_code: int | None = None,
        code: str | None = None,
        detail: Any = None,
        request_id: str | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.detail = detail
        self.request_id = request_id


class OryxGateAuthenticationError(OryxGateError):
    """The gateway rejected the supplied credentials (401)."""


class OryxGatePermissionError(OryxGateError):
    """The gateway rejected the requested permission (403)."""


class OryxGateNotFoundError(OryxGateError):
    """The requested gateway resource was not found (404)."""


class OryxGateConflictError(OryxGateError):
    """The request conflicts with the current gateway state (409)."""


class OryxGateValidationError(OryxGateError):
    """The gateway rejected request validation (422)."""


class OryxGateServerError(OryxGateError):
    """The gateway returned a server-side error (5xx)."""


class OryxGateTimeoutError(OryxGateError):
    """The gateway request timed out."""


class OryxGateConnectionError(OryxGateError):
    """The gateway could not be reached."""


class OryxGateResponseError(OryxGateError):
    """The gateway returned an unexpected response."""


@dataclass(frozen=True)
class _OryxGatePayload:
    data: dict[str, Any]
    meta: OryxGateMeta | None = None


class OryxGateClient:
    """Async HTTP client for the currently supported OryxGate endpoints.

    The health endpoint is unauthenticated. Fleet endpoints require a
    gateway Bearer token.

    An externally supplied httpx.AsyncClient is not closed by this class.
    """

    def __init__(
        self,
        base_url: str | None = None,
        api_token: str | None = None,
        timeout: float = DEFAULT_TIMEOUT,
        http_client: httpx.AsyncClient | None = None,
        stale_cache_ttl: float = 60.0,
    ) -> None:
        configured_url = base_url or settings.oryxgate_base_url
        self.base_url = configured_url.rstrip("/")
        self.api_token = (
            api_token
            if api_token is not None
            else settings.oryxgate_api_token
        )
        self.timeout = timeout
        if stale_cache_ttl < 0:
            raise ValueError("stale_cache_ttl cannot be negative.")
        self.stale_cache_ttl = stale_cache_ttl
        self._fleet_cache: dict[str, tuple[Any, float]] = {}
        self._http_client = http_client
        self._owns_http_client = http_client is None

    async def __aenter__(self) -> "OryxGateClient":
        return self

    async def __aexit__(self, exc_type: Any, exc: Any, tb: Any) -> None:
        await self.close()

    async def close(self) -> None:
        """Close the HTTP client only when this class created it."""
        if self._owns_http_client and self._http_client is not None:
            await self._http_client.aclose()
            self._http_client = None

    async def _get_http_client(self) -> httpx.AsyncClient:
        if self._http_client is None:
            self._http_client = httpx.AsyncClient(timeout=self.timeout)
        return self._http_client

    def _headers(self, *, authenticated: bool = True) -> dict[str, str]:
        headers = {"Accept": "application/json"}

        if authenticated:
            if not self.api_token:
                raise OryxGateAuthenticationError(
                    "ORYXGATE_API_TOKEN is not configured."
                )
            headers["Authorization"] = f"Bearer {self.api_token}"

        return headers

    @staticmethod
    def _error_from_payload(
        status: int,
        body: dict[str, Any],
    ) -> OryxGateError:
        error = body.get("error", {})
        if not isinstance(error, dict):
            error = {}

        meta = body.get("meta", {})
        if not isinstance(meta, dict):
            meta = {}

        code = error.get("code")
        message = error.get("message") or (
            f"OryxGate returned HTTP {status}."
        )
        detail = error.get("detail")
        request_id = meta.get("request_id")

        exception_type: type[OryxGateError]

        if code == "AIRCRAFT_ALREADY_CLAIMED":
            exception_type = OryxGateConflictError
        elif code in {"AIRCRAFT_NOT_FOUND", "PILOT_NOT_FOUND"}:
            exception_type = OryxGateNotFoundError
        elif status == 401:
            exception_type = OryxGateAuthenticationError
        elif status == 403:
            exception_type = OryxGatePermissionError
        elif status == 404:
            exception_type = OryxGateNotFoundError
        elif status == 409:
            exception_type = OryxGateConflictError
        elif status == 422:
            exception_type = OryxGateValidationError
        elif status >= 500:
            exception_type = OryxGateServerError
        else:
            exception_type = OryxGateResponseError

        return exception_type(
            message,
            status_code=status,
            code=code,
            detail=detail,
            request_id=request_id,
        )

    @staticmethod
    def _error_from_response(response: httpx.Response) -> OryxGateError:
        try:
            body = response.json()
        except ValueError:
            body = {}

        if not isinstance(body, dict):
            body = {}

        return OryxGateClient._error_from_payload(
            response.status_code,
            body,
        )
    async def _request_envelope(
        self,
        method: str,
        path: str,
        *,
        params: dict[str, Any] | None = None,
        json: dict[str, Any] | None = None,
        authenticated: bool = True,
        timeout: float | None = None,
    ) -> _OryxGatePayload:
        headers = self._headers(authenticated=authenticated)
        client = await self._get_http_client()
        url = f"{self.base_url}/{path.lstrip('/')}"

        try:
            response = await client.request(
                method,
                url,
                params=params,
                json=json,
                headers=headers,
                timeout=timeout or self.timeout,
            )
        except httpx.TimeoutException as exc:
            raise OryxGateTimeoutError(
                "The OryxGate request timed out."
            ) from exc
        except httpx.RequestError as exc:
            raise OryxGateConnectionError(
                "Could not connect to OryxGate."
            ) from exc

        if response.is_error:
            raise self._error_from_response(response)

        try:
            body = response.json()
        except ValueError as exc:
            raise OryxGateResponseError(
                "OryxGate returned invalid JSON.",
                status_code=response.status_code,
            ) from exc

        if not isinstance(body, dict):
            raise OryxGateResponseError(
                "OryxGate returned an unexpected response format.",
                status_code=response.status_code,
            )

        if body.get("success") is False:
            raise self._error_from_payload(response.status_code, body)

        data = body.get("data")
        if not isinstance(data, dict):
            raise OryxGateResponseError(
                "OryxGate response did not contain a valid data object.",
                status_code=response.status_code,
            )

        raw_meta = body.get("meta")
        meta = (
            OryxGateMeta.model_validate(raw_meta)
            if isinstance(raw_meta, dict)
            else None
        )
        return _OryxGatePayload(data=data, meta=meta)

    async def _request(
        self,
        method: str,
        path: str,
        *,
        params: dict[str, Any] | None = None,
        json: dict[str, Any] | None = None,
        authenticated: bool = True,
    ) -> dict[str, Any]:
        """Return only response data for methods that do not consume metadata."""
        payload = await self._request_envelope(
            method,
            path,
            params=params,
            json=json,
            authenticated=authenticated,
        )
        return payload.data

    async def health(self) -> HealthData:
        """Check gateway health without sending a Bearer token."""
        payload = await self._request_envelope(
            "GET",
            "/health",
            authenticated=False,
        )
        return HealthData.model_validate({
            **payload.data,
            "meta": payload.meta,
        })

    async def _get_fleet_with_fallback(
        self,
        *,
        cache_key: str,
        path: str,
        model: Any,
        params: dict[str, Any] | None = None,
    ) -> Any:
        """Use recent marked fleet data only when the gateway is unreachable."""
        try:
            payload = await self._request_envelope("GET", path, params=params)
            result = model.model_validate({
                **payload.data,
                "meta": payload.meta,
            })
        except (OryxGateTimeoutError, OryxGateConnectionError):
            cached = self._fleet_cache.get(cache_key)
            if cached is None:
                raise

            cached_result, cached_at = cached
            age = max(0.0, time.monotonic() - cached_at)
            if age >= self.stale_cache_ttl:
                raise

            return cached_result.model_copy(
                update={
                    "meta": OryxGateMeta(
                        cached=True,
                        cache_age_seconds=age,
                    )
                }
            )

        self._fleet_cache[cache_key] = (result, time.monotonic())
        return result

    async def get_live_fleet(
        self,
        status: str | None = None,
    ) -> LiveFleetData:
        """Retrieve live fleet data with a marked recent-cache fallback."""
        params = {"status": status} if status is not None else None
        cache_key = f"live:{status!r}"
        return await self._get_fleet_with_fallback(
            cache_key=cache_key,
            path="/fleet/live",
            params=params,
            model=LiveFleetData,
        )

    async def get_stopped_fleet(self) -> StoppedFleetData:
        """Retrieve stopped fleet data with a marked recent-cache fallback."""
        return await self._get_fleet_with_fallback(
            cache_key="stopped",
            path="/fleet/stopped",
            model=StoppedFleetData,
        )













    # ------------------------------------------------------------------
    # Verified fleet endpoints
    # ------------------------------------------------------------------

    async def get_fleet_events(
        self,
        since: str | None = None,
        event_type: str | None = None,
        limit: int = 100,
    ) -> FleetEventsData:
        """Retrieve recent state-transition and ACARS events from OryxGate."""
        params: dict[str, Any] = {"limit": limit}
        if since is not None:
            params["since"] = since
        if event_type is not None:
            params["event_type"] = event_type

        payload = await self._request_envelope("GET", "/fleet/events", params=params)
        return FleetEventsData.model_validate({
            **payload.data,
            "meta": payload.meta,
        })

    async def get_fleet_schedules(
        self,
        *,
        registration_or_id: str | None = None,
        unassigned_only: bool = False,
        include_inactive: bool = False,
    ) -> FleetSchedulesData:
        params: dict[str, Any] = {
            "unassigned_only": unassigned_only,
            "include_inactive": include_inactive,
        }
        if registration_or_id is not None:
            params["registration_or_id"] = registration_or_id

        payload = await self._request_envelope("GET", "/fleet/schedules", params=params)
        return FleetSchedulesData.model_validate(payload.data)

    # -- Infinite Flight flight log ------------------------------------
    # Data rules: no stale fallback, no logging. A validation error would
    # quote the data, so it is replaced before anything can log it.

    async def get_fleet_flights(self, since: str) -> FleetFlightsData:
        """Flights of the whole fleet that departed at or after ``since``."""
        payload = await self._request_envelope(
            "GET", "/fleet/flights", params={"since": since}, timeout=FLEET_LOG_TIMEOUT
        )
        return self._parse_flight_log(FleetFlightsData, payload.data)

    async def get_aircraft_flight_log(
        self, registration_or_id: str, page: int = 1, page_size: int = 25
    ) -> AircraftFlightLogData:
        """One page of an aircraft's flight log, newest first."""
        path = f"/fleet/aircraft/{quote(registration_or_id, safe='')}/flights"
        payload = await self._request_envelope(
            "GET", path, params={"page": page, "page_size": page_size}
        )
        return self._parse_flight_log(AircraftFlightLogData, payload.data)

    async def get_fleet_pirep_flights(self, if_user_id: str) -> FleetPirepFlightsData:
        """A pilot's completed flights, with what would be filed for each."""
        payload = await self._request_envelope(
            "GET",
            "/pireps/fleet/flights",
            params={"if_user_id": if_user_id},
            timeout=FLEET_LOG_TIMEOUT,
        )
        return self._parse_flight_log(FleetPirepFlightsData, payload.data)

    async def file_fleet_pirep(
        self, *, if_user_id: str, aircraft_id: str, flight_id: str
    ) -> FleetPirepFileData:
        """File a completed flight for every pilot of it who has no PIREP yet."""
        payload = await self._request_envelope(
            "POST",
            "/pireps/fleet",
            json={"if_user_id": if_user_id, "aircraft_id": aircraft_id, "flight_id": flight_id},
            timeout=FLEET_LOG_TIMEOUT,
        )
        return self._parse_flight_log(FleetPirepFileData, payload.data)

    @staticmethod
    def _parse_flight_log(model: Any, data: dict[str, Any]) -> Any:
        try:
            return model.model_validate(data)
        except ValidationError:
            raise OryxGateResponseError("OryxGate returned an unexpected flight log.") from None

    async def get_aircraft(self, registration_or_id: str) -> LiveAircraft:
        path = f"/fleet/aircraft/{quote(registration_or_id, safe='')}"
        payload = await self._request_envelope("GET", path)
        return LiveAircraft.model_validate(payload.data)

    async def get_aircraft_schedules(
        self,
        registration_or_id: str,
        *,
        unassigned_only: bool = False,
        include_inactive: bool = False,
    ) -> FleetSchedulesData:
        path = f"/fleet/aircraft/{quote(registration_or_id, safe='')}/schedules"
        payload = await self._request_envelope(
            "GET",
            path,
            params={
                "unassigned_only": unassigned_only,
                "include_inactive": include_inactive,
            },
        )
        return FleetSchedulesData.model_validate(payload.data)

    async def claim_aircraft(
        self,
        registration_or_id: str,
        *,
        pilot_if_user_id: str,
        schedule_id: str | None = None,
        callsign: str | None = None,
        origin_icao: str | None = None,
        destination_icao: str | None = None,
    ) -> ClaimAircraftData:
        path = f"/fleet/aircraft/{quote(registration_or_id, safe='')}/claim"
        body = {
            "pilot_if_user_id": pilot_if_user_id,
            "schedule_id": schedule_id,
            "callsign": callsign,
            "origin_icao": origin_icao,
            "destination_icao": destination_icao,
        }
        payload = await self._request_envelope(
            "POST",
            path,
            json={key: value for key, value in body.items() if value is not None},
        )
        result = ClaimAircraftData.model_validate(payload.data)
        self._fleet_cache.clear()
        return result

    async def reorder_aircraft_schedules(
        self, registration_or_id: str, *, schedule_ids: list[str]
    ) -> None:
        """Move open schedules directly below the assigned block, so they are flown next."""
        # The gateway moves one schedule per Infinite Flight call and reads back the result.
        await self._request_envelope(
            "POST",
            f"/fleet/aircraft/{quote(registration_or_id, safe='')}/schedules/reorder",
            json={"schedule_ids": schedule_ids},
            timeout=60.0,
        )
        self._fleet_cache.clear()

    async def create_aircraft_schedules(
        self, registration_or_id: str, *, legs: list[dict[str, Any]]
    ) -> list[dict[str, Any]]:
        """Append legs to an aircraft's queue; one result per leg the gateway processed."""
        # One Infinite Flight call per leg, so a long chain takes a while.
        payload = await self._request_envelope(
            "POST",
            f"/fleet/aircraft/{quote(registration_or_id, safe='')}/schedules",
            json={"legs": legs},
            timeout=90.0,
        )
        self._fleet_cache.clear()
        results = payload.data.get("legs")
        if not isinstance(results, list):
            raise OryxGateResponseError("OryxGate did not report the created legs.")
        return results

    async def update_schedule(self, schedule_id: str, body: dict[str, Any]) -> None:
        """Change an open leg. The gateway refuses crewed and flying legs."""
        await self._request_envelope(
            "PUT", f"/fleet/schedules/{quote(schedule_id, safe='')}", json=body, timeout=30.0
        )
        self._fleet_cache.clear()

    async def delete_schedule(self, schedule_id: str) -> None:
        """Delete an open leg. Never forced, so a crewed or flying leg stays."""
        await self._request_envelope(
            "DELETE", f"/fleet/schedules/{quote(schedule_id, safe='')}", timeout=30.0
        )
        self._fleet_cache.clear()

    async def refresh_fleet(self) -> RefreshData:
        """Make the gateway drop its cached live data. It limits how often."""
        payload = await self._request_envelope("POST", "/fleet/refresh")
        result = RefreshData.model_validate(payload.data)
        self._fleet_cache.clear()
        return result

    async def get_if_login_status(self) -> dict[str, Any]:
        """Which admins are signed in to Infinite Flight, without their tokens."""
        return await self._request("GET", "/auth/if/status")

    async def get_if_request_history(self, range_name: str) -> dict[str, Any]:
        """OryxGate's calls to Infinite Flight over a range, grouped for a chart."""
        return await self._request("GET", "/auth/if/history", params={"range": range_name})

    async def start_if_login(self, pilot_id: int, redirect_uri: str) -> dict[str, Any]:
        return await self._request(
            "GET", "/auth/if/login", params={"pilot_id": pilot_id, "redirect_uri": redirect_uri}
        )

    async def complete_if_login(self, code: str, state: str, redirect_uri: str) -> dict[str, Any]:
        return await self._request(
            "GET",
            "/auth/if/callback",
            params={"code": code, "state": state, "redirect_uri": redirect_uri},
        )

    async def takeover_aircraft(
        self, registration_or_id: str, *, pilot_if_user_id: str
    ) -> ClaimAircraftData:
        """Replace the crew of a flight that is stopped in the air."""
        path = f"/fleet/aircraft/{quote(registration_or_id, safe='')}/takeover"
        payload = await self._request_envelope(
            "POST", path, json={"pilot_if_user_id": pilot_if_user_id}
        )
        result = ClaimAircraftData.model_validate(payload.data)
        self._fleet_cache.clear()
        return result

    async def release_aircraft(
        self,
        registration_or_id: str,
        *,
        pilot_if_user_id: str | None = None,
        schedule_id: str | None = None,
        reason: str | None = None,
    ) -> ReleaseAircraftData:
        path = f"/fleet/aircraft/{quote(registration_or_id, safe='')}/release"
        body = {
            "pilot_if_user_id": pilot_if_user_id,
            "schedule_id": schedule_id,
            "reason": reason,
        }
        payload = await self._request_envelope(
            "POST",
            path,
            json={key: value for key, value in body.items() if value is not None},
        )
        result = ReleaseAircraftData.model_validate(payload.data)
        self._fleet_cache.clear()
        return result

    # ------------------------------------------------------------------
    # Monitors and alerts, owned by OryxGate (OryxGate issue 89, not live yet)
    # ------------------------------------------------------------------

    async def get_monitors(
        self,
        monitor_type: MonitorType | None = None,
        lifecycle: MonitorLifecycle | None = None,
        limit: int = 100,
    ) -> MonitorsData:
        """Takeoff timers and stopped flights."""
        params: dict[str, Any] = {"limit": limit}
        if monitor_type is not None:
            params["monitor_type"] = monitor_type
        if lifecycle is not None:
            params["lifecycle"] = lifecycle

        payload = await self._request_envelope("GET", "/monitors", params=params)
        return MonitorsData.model_validate({**payload.data, "meta": payload.meta})

    async def get_monitor(self, schedule_id: str) -> MonitorData:
        payload = await self._request_envelope("GET", self._monitor_path(schedule_id))
        return MonitorData.model_validate(payload.data)

    async def claim_monitor(self, schedule_id: str, pilot_if_user_id: str) -> MonitorData:
        """Give a stopped flight to a pilot. Conflicts when someone was first or it has landed."""
        payload = await self._request_envelope(
            "POST",
            f"{self._monitor_path(schedule_id)}/claim",
            json={"pilot_if_user_id": pilot_if_user_id},
        )
        self._fleet_cache.clear()
        return MonitorData.model_validate(payload.data)

    async def release_monitor(self, schedule_id: str, reason: str | None = None) -> MonitorData:
        """Take the crew off the schedule and mark its monitor as unassigned."""
        payload = await self._request_envelope(
            "POST",
            f"{self._monitor_path(schedule_id)}/release",
            json={"reason": reason} if reason is not None else {},
        )
        self._fleet_cache.clear()
        return MonitorData.model_validate(payload.data)

    async def ack_monitor(self, schedule_id: str, payload: MonitorAck) -> MonitorData:
        """Record the reminder or alert that was sent to Discord."""
        response = await self._request_envelope(
            "POST",
            f"{self._monitor_path(schedule_id)}/ack",
            json=payload.model_dump(mode="json", exclude_unset=True),
        )
        return MonitorData.model_validate(response.data)

    async def get_alerts(self, needs_route_alert: bool | None = None) -> AircraftAlertsData:
        """Route availability per aircraft."""
        params = (
            {"needs_route_alert": needs_route_alert} if needs_route_alert is not None else None
        )
        payload = await self._request_envelope("GET", "/alerts", params=params)
        return AircraftAlertsData.model_validate({**payload.data, "meta": payload.meta})

    @staticmethod
    def _monitor_path(schedule_id: str) -> str:
        return f"/monitors/{quote(schedule_id, safe='')}"

    # ------------------------------------------------------------------
    # Verified flight endpoints
    # ------------------------------------------------------------------

    async def get_flight_route(
        self,
        flight_id: str,
        *,
        session_id: str | None = None,
    ) -> FlightRouteData:
        path = f"/flights/{quote(flight_id, safe='')}/route"
        params = {"session_id": session_id} if session_id is not None else None
        payload = await self._request_envelope("GET", path, params=params)
        return FlightRouteData.model_validate(payload.data)

    async def get_flight_plan(
        self,
        flight_id: str,
        *,
        session_id: str | None = None,
    ) -> FlightPlanData:
        path = f"/flights/{quote(flight_id, safe='')}/flightplan"
        params = {"session_id": session_id} if session_id is not None else None
        payload = await self._request_envelope("GET", path, params=params)
        return FlightPlanData.model_validate(payload.data)

    # ------------------------------------------------------------------
    # Verified PIREP and aircraft catalog endpoints
    # ------------------------------------------------------------------

    async def submit_pirep(
        self,
        *,
        pilot_id: int,
        flight_num: str,
        departure: str,
        arrival: str,
        flight_time: str,
        date: str,
        aircraft_id: int,
        fuel_used: float,
        multiplier: str | None = None,
    ) -> PirepSubmitData:
        body = {
            "pilot_id": pilot_id,
            "flight_num": flight_num,
            "departure": departure,
            "arrival": arrival,
            "flight_time": flight_time,
            "date": date,
            "aircraft_id": aircraft_id,
            "fuel_used": fuel_used,
            "multiplier": multiplier,
        }
        payload = await self._request_envelope(
            "POST",
            "/pireps",
            json={key: value for key, value in body.items() if value is not None},
        )
        return PirepSubmitData.model_validate(payload.data)

    async def get_aircraft_catalog(self) -> dict[str, int]:
        data = await self._request("GET", "/aircraft/catalog")
        try:
            return {str(key): int(value) for key, value in data.items()}
        except (TypeError, ValueError) as exc:
            raise OryxGateResponseError(
                "OryxGate returned an invalid aircraft catalog."
            ) from exc

    # ------------------------------------------------------------------
    # Verified pilot endpoints
    # ------------------------------------------------------------------

    async def get_pilot(self, identifier: str) -> PilotDetailData:
        path = f"/pilots/{quote(identifier, safe='')}"
        payload = await self._request_envelope("GET", path)
        return PilotDetailData.model_validate(payload.data)

    async def get_pilot_flights(
        self,
        if_user_id: str,
        *,
        since: str | None = None,
        limit: int = 20,
    ) -> PilotFlightsData:
        path = f"/pilots/{quote(if_user_id, safe='')}/flights"
        params: dict[str, Any] = {"limit": limit}
        if since is not None:
            params["since"] = since
        payload = await self._request_envelope("GET", path, params=params)
        return PilotFlightsData.model_validate(payload.data)

    async def identify_pilot(
        self,
        *,
        ifc_username: str | None = None,
        if_user_id: str | None = None,
        discord_id: str | None = None,
    ) -> PilotIdentifyData:
        body = {
            "ifc_username": ifc_username,
            "if_user_id": if_user_id,
            "discord_id": discord_id,
        }
        if not any(value and value.strip() for value in body.values()):
            raise ValueError(
                "At least one of ifc_username, if_user_id, or discord_id is required."
            )
        payload = await self._request_envelope(
            "POST",
            "/pilots/identify",
            json={key: value for key, value in body.items() if value is not None},
        )
        return PilotIdentifyData.model_validate(payload.data)


# ---------------------------------------------------------------------------
# Aviation calculation helpers
# ---------------------------------------------------------------------------



EARTH_RADIUS_NM = 3440.065


@dataclass(frozen=True)
class GreatCircleProgress:
    total_distance_nm: float
    remaining_distance_nm: float
    progress_percent: float


@dataclass(frozen=True)
class TODAdvisory:
    distance_to_tod_nm: float
    eta_to_tod_minutes: float


@dataclass(frozen=True)
class StepClimbAdvisory:
    current_altitude_ft: float
    recommended_altitude_ft: float
    altitude_gain_ft: float
    should_climb: bool


def filter_null_island(
    latitude: float | None,
    longitude: float | None,
) -> tuple[float, float] | None:
    """Return valid coordinates, filtering missing and Null Island positions."""
    if latitude is None or longitude is None:
        return None

    if not isfinite(latitude) or not isfinite(longitude):
        return None

    if not (-90.0 <= latitude <= 90.0):
        return None

    if not (-180.0 <= longitude <= 180.0):
        return None

    if latitude == 0.0 and longitude == 0.0:
        return None

    return latitude, longitude


def great_circle_distance_nm(
    latitude_a: float,
    longitude_a: float,
    latitude_b: float,
    longitude_b: float,
) -> float:
    """Calculate the great-circle distance between two coordinates in NM."""
    coordinates = (
        filter_null_island(latitude_a, longitude_a),
        filter_null_island(latitude_b, longitude_b),
    )
    if any(coordinate is None for coordinate in coordinates):
        raise ValueError("Coordinates must be valid and not Null Island.")

    lat_a, lon_a = radians(latitude_a), radians(longitude_a)
    lat_b, lon_b = radians(latitude_b), radians(longitude_b)

    delta_lat = lat_b - lat_a
    delta_lon = lon_b - lon_a

    haversine = (
        sin(delta_lat / 2) ** 2
        + cos(lat_a) * cos(lat_b) * sin(delta_lon / 2) ** 2
    )
    central_angle = 2 * asin(sqrt(min(1.0, haversine)))

    return EARTH_RADIUS_NM * central_angle


def calculate_great_circle_progress(
    origin_latitude: float,
    origin_longitude: float,
    destination_latitude: float,
    destination_longitude: float,
    current_latitude: float,
    current_longitude: float,
) -> GreatCircleProgress:
    """Estimate route progress using great-circle distances.

    Progress is based on the ratio of travelled distance to total route
    distance. It is a geometric estimate, not a route-waypoint calculation.
    """
    total = great_circle_distance_nm(
        origin_latitude,
        origin_longitude,
        destination_latitude,
        destination_longitude,
    )
    travelled = great_circle_distance_nm(
        origin_latitude,
        origin_longitude,
        current_latitude,
        current_longitude,
    )
    remaining = great_circle_distance_nm(
        current_latitude,
        current_longitude,
        destination_latitude,
        destination_longitude,
    )

    if total == 0:
        progress = 100.0
    else:
        progress = min(100.0, max(0.0, travelled / total * 100.0))

    return GreatCircleProgress(
        total_distance_nm=total,
        remaining_distance_nm=remaining,
        progress_percent=progress,
    )


def calculate_tod_advisory(
    current_altitude_ft: float,
    target_altitude_ft: float,
    ground_speed_knots: float,
    *,
    descent_gradient: float = 3.0,
) -> TODAdvisory:
    """Estimate TOD using a configurable 3:1-style descent gradient.

    The default uses 3 NM per 1,000 ft to lose. ETA assumes constant
    ground speed and does not account for wind changes or ATC constraints.
    """
    altitude_to_lose = current_altitude_ft - target_altitude_ft

    if altitude_to_lose < 0:
        raise ValueError("Current altitude must be at or above target altitude.")

    if ground_speed_knots <= 0:
        raise ValueError("Ground speed must be greater than zero.")

    if descent_gradient <= 0:
        raise ValueError("Descent gradient must be greater than zero.")

    distance = altitude_to_lose / 1000.0 * descent_gradient
    eta_minutes = distance / ground_speed_knots * 60.0

    return TODAdvisory(
        distance_to_tod_nm=distance,
        eta_to_tod_minutes=eta_minutes,
    )


def calculate_step_climb_advisory(
    current_altitude_ft: float,
    recommended_altitude_ft: float,
    *,
    minimum_gain_ft: float = 2000.0,
) -> StepClimbAdvisory:
    """Compare current altitude with a caller-supplied recommendation.

    This is an advisory comparison only. It does not determine aircraft
    performance, optimum altitude, RVSM clearance, or ATC authorization.
    """
    if minimum_gain_ft < 0:
        raise ValueError("Minimum altitude gain cannot be negative.")

    gain = recommended_altitude_ft - current_altitude_ft

    return StepClimbAdvisory(
        current_altitude_ft=current_altitude_ft,
        recommended_altitude_ft=recommended_altitude_ft,
        altitude_gain_ft=gain,
        should_climb=gain >= minimum_gain_ft and gain > 0,
    )
