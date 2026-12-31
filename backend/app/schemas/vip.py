from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

VipDivision = Literal["AMIRI", "EXECUTIVE"]
VipAirportCategory = Literal["AMIRI_HUB", "FBO_HUB", "DIPLOMATIC", "TECH_STOP"]
VipAirportRegion = Literal["ME", "EU", "NA", "SA", "APAC", "AF"]
VipFleetMode = Literal["LIVE", "VIRTUAL", "RETIRED"]
VipFleetStatus = Literal["READY", "CLAIMED", "IN_FLIGHT", "MAINTENANCE"]
VipMissionType = Literal["ROUND_TRIP", "STATE_TOUR", "CONVOY", "CHARTER", "EMPTY_LEG", "EVENT"]
VipConvoyRole = Literal["NONE", "LEAD", "ESCORT"]
VipContractSource = Literal["GENERATOR", "EMPTY_LEG_AUTO", "STAFF_EVENT", "FREE_MODE"]
VipContractStatus = Literal["OPEN", "CLAIMED", "EXPIRED", "ARCHIVED"]
VipAssignmentMode = Literal["LIVE", "VIRTUAL"]
VipAssignmentStatus = Literal[
    "PLANNED", "IN_FLIGHT", "AWAITING_PIREP", "COMPLETED", "CANCELLED", "EXPIRED"
]
VipLegStatus = Literal["PENDING", "IN_FLIGHT", "AWAITING_PIREP", "COMPLETED", "CANCELLED"]


def _upper_icao(value: str) -> str:
    cleaned = value.strip().upper()
    if len(cleaned) != 4 or not cleaned.isalpha():
        raise ValueError("ICAO must be exactly 4 uppercase letters")
    return cleaned


def _upper_icao_optional(value: str | None) -> str | None:
    if value is None:
        return None
    return _upper_icao(value)


# ---------------------------------------------------------------------------
# VIP FBO / Diplomatic / Tech-Stop Airports
# ---------------------------------------------------------------------------
class VipFboAirportOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    icao: str
    category: VipAirportCategory
    fbo_name: str | None = None
    parking_notes: str | None = None
    region: VipAirportRegion
    supports_amiri: bool
    supports_executive: bool
    is_tech_stop: bool
    is_active: bool
    created_at: datetime
    updated_at: datetime


class VipFboAirportCreate(BaseModel):
    icao: str = Field(..., min_length=4, max_length=4)
    category: VipAirportCategory = "DIPLOMATIC"
    fbo_name: str | None = Field(None, max_length=96)
    parking_notes: str | None = Field(None, max_length=255)
    region: VipAirportRegion = "ME"
    supports_amiri: bool = True
    supports_executive: bool = True
    is_tech_stop: bool = False
    is_active: bool = True

    @field_validator("icao")
    @classmethod
    def normalize_icao(cls, v: str) -> str:
        return _upper_icao(v)


class VipFboAirportUpdate(BaseModel):
    category: VipAirportCategory | None = None
    fbo_name: str | None = Field(None, max_length=96)
    parking_notes: str | None = Field(None, max_length=255)
    region: VipAirportRegion | None = None
    supports_amiri: bool | None = None
    supports_executive: bool | None = None
    is_tech_stop: bool | None = None
    is_active: bool | None = None


# ---------------------------------------------------------------------------
# Aircraft Profiles & Fleet
# ---------------------------------------------------------------------------
class VipAircraftProfileOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    type_icao: str
    division: VipDivision
    display_name: str
    if_livery_hint: str
    min_rank_name: str
    is_heavy: bool
    max_range_nm: int
    fuel_stop_trigger_nm: int
    asset_key: str
    is_active: bool


class VipFleetOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    registration: str
    callsign_suffix: str | None = None
    division: VipDivision
    type_icao: str
    mode: VipFleetMode
    live_aircraft_id: str | None = None
    current_icao: str
    status: VipFleetStatus
    claimed_by_pilot_id: int | None = None
    claimed_at: datetime | None = None
    claim_expires_at: datetime | None = None
    profile: VipAircraftProfileOut | None = None


class VipFleetCreate(BaseModel):
    registration: str = Field(..., min_length=2, max_length=12)
    callsign_suffix: str | None = Field(None, max_length=16)
    division: VipDivision
    type_icao: str = Field(..., min_length=2, max_length=8)
    mode: VipFleetMode = "VIRTUAL"
    live_aircraft_id: str | None = Field(None, max_length=36)
    current_icao: str = Field("OTHH", min_length=4, max_length=4)
    status: VipFleetStatus = "READY"

    @field_validator("registration", "type_icao")
    @classmethod
    def upper_code(cls, v: str) -> str:
        return v.strip().upper()

    @field_validator("current_icao")
    @classmethod
    def normalize_icao(cls, v: str) -> str:
        return _upper_icao(v)


class VipFleetUpdate(BaseModel):
    callsign_suffix: str | None = Field(None, max_length=16)
    mode: VipFleetMode | None = None
    live_aircraft_id: str | None = Field(None, max_length=36)
    current_icao: str | None = Field(None, min_length=4, max_length=4)
    status: VipFleetStatus | None = None

    @field_validator("current_icao")
    @classmethod
    def normalize_icao(cls, v: str | None) -> str | None:
        return _upper_icao_optional(v)


# ---------------------------------------------------------------------------
# Contracts
# ---------------------------------------------------------------------------
class VipRouteLeg(BaseModel):
    leg: int = Field(..., ge=1)
    origin: str = Field(..., min_length=4, max_length=4)
    dest: str = Field(..., min_length=4, max_length=4)
    nm: int = Field(..., ge=0)

    @field_validator("origin", "dest")
    @classmethod
    def normalize_icao(cls, v: str) -> str:
        return _upper_icao(v)


class VipContractOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    flight_number: str
    division: VipDivision
    mission_type: VipMissionType
    title: str
    briefing_text: str
    ai_enriched: bool
    required_type_icao: str | None = None
    min_rank_name: str
    preferred_fleet_id: int | None = None
    origin_icao: str
    destination_icao: str
    route_json: list[VipRouteLeg]
    suggested_tech_stops: list[str] | None = None
    convoy_group_id: str | None = None
    convoy_role: VipConvoyRole
    vip_persona: str | None = None
    deadline_days: int
    multiplier: float
    source: VipContractSource
    status: VipContractStatus
    created_by_pilot_id: int | None = None
    expires_at: datetime | None = None
    created_at: datetime
    updated_at: datetime
    required_profile: VipAircraftProfileOut | None = None


class VipContractCreate(BaseModel):
    division: VipDivision
    mission_type: VipMissionType = "EVENT"
    title: str = Field(..., min_length=3, max_length=120)
    briefing_text: str = Field(..., min_length=10, max_length=4000)
    required_type_icao: str | None = Field(None, max_length=8)
    min_rank_name: str = Field("Ruby", max_length=32)
    preferred_fleet_id: int | None = None
    route_json: list[VipRouteLeg] = Field(..., min_length=1, max_length=8)
    suggested_tech_stops: list[str] | None = None
    convoy_enabled: bool = False
    escort_type_icao: str | None = Field("A319", max_length=8)
    vip_persona: str | None = Field(None, max_length=64)
    deadline_days: int = Field(7, ge=1, le=30)
    multiplier: float = Field(1.5, ge=1.0, le=3.0)
    expires_in_hours: int | None = Field(168, ge=1, le=720)


class VipClaimRequest(BaseModel):
    fleet_id: int | None = None
    type_icao: str | None = Field(None, max_length=8)
    free_mode: bool = False


# ---------------------------------------------------------------------------
# Assignments & Legs
# ---------------------------------------------------------------------------
class VipAssignmentLegOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    assignment_id: int
    leg_number: int
    origin_icao: str
    destination_icao: str
    distance_nm: int
    is_fuel_stop: bool
    schedule_id: str | None = None
    status: VipLegStatus
    landing_fpm: int | None = None
    fbo_stand_note: str | None = None
    pirep_id: int | None = None
    pirep_status: int | None = None
    departed_at: datetime | None = None
    completed_at: datetime | None = None


class VipFuelStopAddRequest(BaseModel):
    after_leg_number: int = Field(..., ge=1)
    tech_stop_icao: str = Field(..., min_length=4, max_length=4)

    @field_validator("tech_stop_icao")
    @classmethod
    def normalize_icao(cls, v: str) -> str:
        return _upper_icao(v)


class VipAssignmentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    contract_id: int
    pilot_id: int
    fleet_id: int | None = None
    type_icao: str
    mode: VipAssignmentMode
    flight_number: str
    callsign_used: str
    convoy_partner_assignment_id: int | None = None
    status: VipAssignmentStatus
    total_legs: int
    completed_legs: int
    total_nm: int
    smoothness_score: float | None = None
    avg_landing_fpm: int | None = None
    deadline_at: datetime
    claimed_at: datetime
    completed_at: datetime | None = None
    contract: VipContractOut | None = None
    fleet: VipFleetOut | None = None
    profile: VipAircraftProfileOut | None = None
    legs: list[VipAssignmentLegOut] = Field(default_factory=list)
    simbrief_url: str | None = None


# ---------------------------------------------------------------------------
# PIREP & Smoothness
# ---------------------------------------------------------------------------
class VipPirepSubmitRequest(BaseModel):
    leg_id: int
    duration_minutes: int = Field(..., ge=1, le=1800)
    landing_fpm: int | None = Field(None, ge=0, le=3000)
    flight_date: str | None = Field(None, max_length=16)
    comments: str | None = Field(None, max_length=500)


class VipSmoothnessSummaryOut(BaseModel):
    smoothness_score: float
    landing_component: float
    discipline_component: float
    avg_landing_fpm: int | None = None
    target_fpm: int
    max_allowed_fpm: int
    royal_seal_awarded: bool


# ---------------------------------------------------------------------------
# Micro-Feedback
# ---------------------------------------------------------------------------
class VipFeedbackCreate(BaseModel):
    route_realism: int = Field(..., ge=1, le=5)
    briefing_accuracy: int = Field(..., ge=1, le=5)
    fuel_stop_suitability: int | None = Field(None, ge=1, le=5)
    comment: str | None = Field(None, max_length=500)


class VipFeedbackOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    assignment_id: int
    pilot_id: int
    division: VipDivision
    route_realism: int
    briefing_accuracy: int
    fuel_stop_suitability: int | None = None
    comment: str | None = None
    created_at: datetime


class VipFeedbackSummaryOut(BaseModel):
    total_count: int
    avg_route_realism: float | None = None
    avg_briefing_accuracy: float | None = None
    avg_fuel_stop_suitability: float | None = None
    items: list[VipFeedbackOut] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Settings & Admin Overview
# ---------------------------------------------------------------------------
class VipSettingOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    setting_key: str
    setting_value: str
    description: str | None = None
    updated_by_pilot_id: int | None = None
    updated_at: datetime


class VipSettingUpdate(BaseModel):
    setting_value: str = Field(..., min_length=1, max_length=255)


class VipBoardOut(BaseModel):
    pilot_rank: str
    active_assignment: VipAssignmentOut | None = None
    contracts: list[VipContractOut] = Field(default_factory=list)
    fleet: list[VipFleetOut] = Field(default_factory=list)
    profiles: list[VipAircraftProfileOut] = Field(default_factory=list)
    tech_stops: list[VipFboAirportOut] = Field(default_factory=list)
    free_mode_overflow_enabled: bool = True


class VipAdminOverviewOut(BaseModel):
    open_amiri_contracts: int
    open_executive_contracts: int
    active_assignments: int
    fleet_total: int
    fleet_ready: int
    fleet_claimed: int
    fleet_in_flight: int
    avg_smoothness_score: float | None = None
    avg_feedback_rating: float | None = None
    active_rows: list[VipAssignmentOut] = Field(default_factory=list)
