"""Pydantic response models for supported OryxGate telemetry."""

from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field


class OryxGateModel(BaseModel):
    """Base model that tolerates additional gateway response fields."""

    model_config = ConfigDict(extra="allow")


class TelemetryData(OryxGateModel):
    latitude: float | None = None
    longitude: float | None = None
    altitude: float | None = None
    ground_speed: float | None = None
    heading: float | None = None
    vertical_speed: float | None = None


class PilotData(OryxGateModel):
    user_id: str | None = None
    username: str | None = None


class MultiplayerData(OryxGateModel):
    is_in_multiplayer: bool | None = None
    flight_id: str | None = None
    session_id: str | None = None
    session_name: str | None = None
    callsign: str | None = None


class ActiveScheduleData(OryxGateModel):
    id: str | None = None
    callsign: str | None = None
    origin_icao: str | None = None
    destination_icao: str | None = None
    status: str | None = None
    is_assigned: bool | None = None
    crew: list["ScheduleCrewData"] = Field(default_factory=list)


class LiveAircraft(OryxGateModel):
    aircraft_id: str | None = None
    registration: str | None = None
    livery_content_id: str | None = None
    state: str | None = None
    is_on_ground: bool | None = None
    is_stopped: bool | None = None
    is_actively_flying: bool | None = None
    on_ground_since: str | None = None
    is_hangared: bool | None = None
    # Where a hangared aircraft's next flight leaves from
    next_departure_icao: str | None = None
    telemetry: TelemetryData | None = None
    multiplayer: MultiplayerData | None = None
    pilot: PilotData | None = None
    active_schedule: ActiveScheduleData | None = None


class StoppedAircraft(OryxGateModel):
    aircraft_id: str | None = None
    registration: str | None = None
    stopped_since: str | None = None
    stopped_duration_seconds: float | None = None
    stopped_display_time: str | None = None
    stopped_at_tod: bool | None = None
    telemetry: TelemetryData | None = None
    last_pilot: PilotData | None = None
    active_schedule: ActiveScheduleData | None = None


class OryxGateMeta(OryxGateModel):
    timestamp: str | None = None
    request_id: str | None = None
    cached: bool | None = None
    cache_age_seconds: float | None = None


class LiveFleetData(OryxGateModel):
    meta: OryxGateMeta | None = None
    total_aircraft: int | None = None
    active_flights_count: int | None = None
    stopped_aircraft_count: int | None = None
    parked_aircraft_count: int | None = None
    aircraft: list[LiveAircraft] = Field(default_factory=list)


class StoppedFleetData(OryxGateModel):
    meta: OryxGateMeta | None = None
    count: int | None = None
    stopped_aircraft: list[StoppedAircraft] = Field(default_factory=list)


class FleetEventData(OryxGateModel):
    event_id: str
    event_type: str
    occurred_at: str
    aircraft_id: str
    registration: str
    flight_id: str | None = None
    callsign: str | None = None
    pilot: PilotData | None = None
    telemetry: TelemetryData | None = None


class FleetEventsData(OryxGateModel):
    meta: OryxGateMeta | None = None
    count: int = 0
    events: list[FleetEventData] = Field(default_factory=list)


class UpstreamStatus(OryxGateModel):
    if_v3: str | None = None
    if_v2: str | None = None
    crew_center: str | None = None
    database: str | None = None


class HealthData(OryxGateModel):
    meta: OryxGateMeta | None = None
    status: str | None = None
    uptime: float | None = None
    uptime_seconds: float | None = None
    upstream_status: UpstreamStatus | None = None


# ---------------------------------------------------------------------------
# Verified fleet, flight, PIREP, aircraft and pilot endpoint models
# ---------------------------------------------------------------------------

class ScheduleCrewData(OryxGateModel):
    user_id: str | None = None
    username: str | None = None


class OrganizationScheduleData(OryxGateModel):
    id: str | None = None
    aircraft_id: str | None = None
    registration: str | None = None
    callsign: str | None = None
    origin_icao: str | None = None
    destination_icao: str | None = None
    status: str | None = None
    is_assigned: bool | None = None
    crew: list[ScheduleCrewData] = Field(default_factory=list)
    sequence: int | None = None
    # OryxGate #107 (not yet released): only timed schedules carry these.
    # Older gateways never send them, so they stay optional here.
    is_timeless: bool | None = None
    scheduled_departure_utc: str | None = None
    scheduled_arrival_utc: str | None = None


class FleetSchedulesData(OryxGateModel):
    count: int = 0
    schedules: list[OrganizationScheduleData] = Field(default_factory=list)


class RefreshData(OryxGateModel):
    refreshed: bool
    retry_after_seconds: int = 0


class ClaimAircraftData(OryxGateModel):
    aircraft_id: str
    registration: str
    schedule_id: str
    assigned_pilot_if_user_id: str
    status: str = "CLAIMED"


class ReleaseAircraftData(OryxGateModel):
    aircraft_id: str
    registration: str
    released_schedule_id: str
    status: str = "AVAILABLE"


class FlightRoutePointData(OryxGateModel):
    latitude: float
    longitude: float
    altitude: float = 0.0
    track: float = 0.0
    ground_speed: float = 0.0
    date: str | None = None


class FlightRouteData(OryxGateModel):
    flight_id: str
    session_id: str
    count: int = 0
    points: list[FlightRoutePointData] = Field(default_factory=list)


class FlightPlanItemData(OryxGateModel):
    name: str
    type: int = 0
    identifier: str | None = None
    altitude: int = -1
    latitude: float | None = None
    longitude: float | None = None
    children: list["FlightPlanItemData"] = Field(default_factory=list)


class FlightPlanData(OryxGateModel):
    flight_id: str
    session_id: str
    flight_plan_id: str | None = None
    flight_plan_type: int | None = None
    last_update: str | None = None
    waypoints: list[str] = Field(default_factory=list)
    items: list[FlightPlanItemData] = Field(default_factory=list)


class PirepSubmitData(OryxGateModel):
    status: int
    pirep_id: int | None = None
    message: str


class AircraftPilotCurrentFlight(OryxGateModel):
    flight_id: str | None = None
    registration: str
    callsign: str | None = None
    stopped_at_tod: bool = False
    telemetry: TelemetryData | None = None


class PilotDetailData(OryxGateModel):
    pilot_id: int
    callsign: str
    name: str | None = None
    if_user_id: str | None = None
    discord_id: str | None = None
    is_flying: bool = False
    current_flight: AircraftPilotCurrentFlight | None = None


class PilotFlightHistoryItem(OryxGateModel):
    flight_id: str
    session_id: str | None = None
    callsign: str | None = None
    aircraft_id: str | None = None
    origin_icao: str | None = None
    destination_icao: str | None = None
    created_at: str | None = None
    is_active: bool = False
    has_taken_off: bool = False
    takeoff_at: str | None = None


class PilotFlightsData(OryxGateModel):
    if_user_id: str
    count: int = 0
    flights: list[PilotFlightHistoryItem] = Field(default_factory=list)


class PilotIdentifyData(OryxGateModel):
    pilot_id: int
    callsign: str
    if_user_id: str | None = None
    ifc_username: str | None = None
    matched_by: str


class OryxGateErrorDetail(OryxGateModel):
    code: str | None = None
    message: str | None = None
    detail: object | None = None


class OryxGateSuccessEnvelope(OryxGateModel):
    success: bool
    data: dict[str, object]
    meta: OryxGateMeta | None = None


class OryxGateErrorEnvelope(OryxGateModel):
    success: bool
    error: OryxGateErrorDetail
    meta: OryxGateMeta | None = None
