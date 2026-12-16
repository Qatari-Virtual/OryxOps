from __future__ import annotations

from collections.abc import AsyncIterator
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field

from app.core.dependencies import get_current_pilot
from app.models.live_models import Pilot
from app.schemas.telemetry import OryxGateMeta, PilotData, TelemetryData
from app.services.oryxgate import (
    OryxGateClient,
    OryxGateError,
    OryxGateTimeoutError,
    calculate_step_climb_advisory,
    calculate_tod_advisory,
    filter_null_island,
)

router = APIRouter(prefix="/v1/telemetry", tags=["telemetry"])

ACARS_EVENT_TYPES = frozenset({"TAKEOFF", "LANDING", "STOPPED_TOD", "RESUMED"})


async def get_oryxgate_client() -> AsyncIterator[OryxGateClient]:
    """Provide an OryxGateClient instance for request-scoped telemetry queries."""
    async with OryxGateClient() as client:
        yield client


class StepClimbAdvisoryOut(BaseModel):
    current_altitude_ft: float
    recommended_altitude_ft: float
    altitude_gain_ft: float
    should_climb: bool


class LiveTelemetryFlight(BaseModel):
    aircraft_id: str | None = None
    registration: str | None = None
    state: str | None = None
    is_on_ground: bool | None = None
    is_stopped: bool | None = None
    is_actively_flying: bool | None = None
    is_stopped_at_tod: bool = False
    callsign: str | None = None
    origin_icao: str | None = None
    destination_icao: str | None = None
    pilot: PilotData | None = None
    telemetry: TelemetryData | None = None
    route_progress_percent: float | None = None
    tod_distance_nm: float | None = None
    tod_eta_minutes: float | None = None
    step_climb_advisory: StepClimbAdvisoryOut | None = None


class LiveTelemetryResponse(BaseModel):
    total_aircraft: int | None = None
    active_flights_count: int | None = None
    stopped_aircraft_count: int | None = None
    parked_aircraft_count: int | None = None
    flights: list[LiveTelemetryFlight] = Field(default_factory=list)
    meta: OryxGateMeta | None = None


class AcarsLogEntry(BaseModel):
    event_id: str
    event_type: str
    occurred_at: str
    utc_time: str
    aircraft_id: str
    registration: str
    flight_id: str | None = None
    callsign: str | None = None
    pilot: PilotData | None = None
    telemetry: TelemetryData | None = None
    message: str


class AcarsLogsResponse(BaseModel):
    callsign: str
    count: int
    entries: list[AcarsLogEntry] = Field(default_factory=list)
    meta: OryxGateMeta | None = None


def _parse_utc_hhmm(iso_timestamp: str) -> tuple[datetime, str]:
    normalized = iso_timestamp.replace("Z", "+00:00")
    try:
        dt = datetime.fromisoformat(normalized)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        else:
            dt = dt.astimezone(timezone.utc)
        return dt, dt.strftime("%H:%MZ")
    except ValueError:
        return datetime.min.replace(tzinfo=timezone.utc), ""


def _enrich_aircraft(aircraft) -> LiveTelemetryFlight:
    callsign = (
        (aircraft.multiplayer.callsign if aircraft.multiplayer else None)
        or (aircraft.active_schedule.callsign if aircraft.active_schedule else None)
    )
    origin_icao = aircraft.active_schedule.origin_icao if aircraft.active_schedule else None
    destination_icao = aircraft.active_schedule.destination_icao if aircraft.active_schedule else None

    is_stopped_at_tod = bool(
        (aircraft.is_stopped or aircraft.state == "STOPPED") and not aircraft.is_on_ground
    )

    telemetry = aircraft.telemetry
    sanitized_telemetry: TelemetryData | None = None
    tod_distance_nm: float | None = None
    tod_eta_minutes: float | None = None
    step_climb: StepClimbAdvisoryOut | None = None

    if telemetry is not None:
        valid_coords = filter_null_island(telemetry.latitude, telemetry.longitude)
        sanitized_telemetry = telemetry.model_copy(
            update={
                "latitude": valid_coords[0] if valid_coords else None,
                "longitude": valid_coords[1] if valid_coords else None,
            }
        )

        if not aircraft.is_on_ground and telemetry.altitude is not None:
            if telemetry.altitude >= 10000 and telemetry.ground_speed is not None and telemetry.ground_speed > 0:
                tod = calculate_tod_advisory(
                    current_altitude_ft=telemetry.altitude,
                    target_altitude_ft=10000.0,
                    ground_speed_knots=telemetry.ground_speed,
                )
                tod_distance_nm = round(tod.distance_to_tod_nm, 1)
                tod_eta_minutes = round(tod.eta_to_tod_minutes, 1)

            if telemetry.altitude >= 18000:
                recommended = min(40000.0, float(((int(telemetry.altitude) // 2000) + 1) * 2000))
                advisory = calculate_step_climb_advisory(
                    current_altitude_ft=telemetry.altitude,
                    recommended_altitude_ft=recommended,
                )
                step_climb = StepClimbAdvisoryOut(
                    current_altitude_ft=advisory.current_altitude_ft,
                    recommended_altitude_ft=advisory.recommended_altitude_ft,
                    altitude_gain_ft=advisory.altitude_gain_ft,
                    should_climb=advisory.should_climb,
                )

    return LiveTelemetryFlight(
        aircraft_id=aircraft.aircraft_id,
        registration=aircraft.registration,
        state=aircraft.state,
        is_on_ground=aircraft.is_on_ground,
        is_stopped=aircraft.is_stopped,
        is_actively_flying=aircraft.is_actively_flying,
        is_stopped_at_tod=is_stopped_at_tod,
        callsign=callsign,
        origin_icao=origin_icao,
        destination_icao=destination_icao,
        pilot=aircraft.pilot,
        telemetry=sanitized_telemetry,
        route_progress_percent=None,
        tod_distance_nm=tod_distance_nm,
        tod_eta_minutes=tod_eta_minutes,
        step_climb_advisory=step_climb,
    )


def _format_acars_message(event_type: str, registration: str, telemetry: TelemetryData | None) -> str:
    parts = [event_type, registration]
    if telemetry is not None:
        if telemetry.altitude is not None:
            parts.append(f"{int(round(telemetry.altitude))} ft")
        if telemetry.ground_speed is not None:
            parts.append(f"{int(round(telemetry.ground_speed))} kt")
    return " · ".join(parts)


@router.get("/live", response_model=LiveTelemetryResponse)
async def get_live_telemetry(
    flight_status: str | None = Query(default=None, alias="status"),
    _pilot: Pilot = Depends(get_current_pilot),
    oryxgate: OryxGateClient = Depends(get_oryxgate_client),
) -> LiveTelemetryResponse:
    """Return live fleet telemetry enriched with TOD and step-climb advisories via OryxGate."""
    try:
        fleet = await oryxgate.get_live_fleet(status=flight_status)
    except OryxGateTimeoutError as exc:
        raise HTTPException(status_code=status.HTTP_504_GATEWAY_TIMEOUT, detail=str(exc)) from exc
    except OryxGateError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc

    return LiveTelemetryResponse(
        total_aircraft=fleet.total_aircraft,
        active_flights_count=fleet.active_flights_count,
        stopped_aircraft_count=fleet.stopped_aircraft_count,
        parked_aircraft_count=fleet.parked_aircraft_count,
        flights=[_enrich_aircraft(ac) for ac in fleet.aircraft],
        meta=fleet.meta,
    )


@router.get("/acars/{callsign}", response_model=AcarsLogsResponse)
async def get_acars_logs(
    callsign: str,
    since: str | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    _pilot: Pilot = Depends(get_current_pilot),
    oryxgate: OryxGateClient = Depends(get_oryxgate_client),
) -> AcarsLogsResponse:
    """Return chronological UTC ACARS milestone events for a callsign via OryxGate."""
    try:
        events_data = await oryxgate.get_fleet_events(since=since, limit=limit)
    except OryxGateTimeoutError as exc:
        raise HTTPException(status_code=status.HTTP_504_GATEWAY_TIMEOUT, detail=str(exc)) from exc
    except OryxGateError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc

    normalized_callsign = callsign.strip().upper()
    matching: list[tuple[datetime, AcarsLogEntry]] = []

    for evt in events_data.events:
        if (evt.callsign or "").strip().upper() != normalized_callsign:
            continue
        if evt.event_type not in ACARS_EVENT_TYPES:
            continue

        parsed_dt, utc_time = _parse_utc_hhmm(evt.occurred_at)
        matching.append(
            (
                parsed_dt,
                AcarsLogEntry(
                    event_id=evt.event_id,
                    event_type=evt.event_type,
                    occurred_at=evt.occurred_at,
                    utc_time=utc_time,
                    aircraft_id=evt.aircraft_id,
                    registration=evt.registration,
                    flight_id=evt.flight_id,
                    callsign=evt.callsign,
                    pilot=evt.pilot,
                    telemetry=evt.telemetry,
                    message=_format_acars_message(evt.event_type, evt.registration, evt.telemetry),
                ),
            )
        )

    matching.sort(key=lambda item: item[0])
    entries = [entry for _, entry in matching]

    return AcarsLogsResponse(
        callsign=normalized_callsign,
        count=len(entries),
        entries=entries,
        meta=events_data.meta,
    )
