from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

AirportTier = Literal["HUB", "MAJOR", "SPOKE"]
DeckRule = Literal["ANY", "MAIN_ONLY"]
FleetMode = Literal["LIVE", "VIRTUAL", "RETIRED"]
FleetStatus = Literal["READY", "CLAIMED", "IN_FLIGHT", "MAINTENANCE"]
PalletStatus = Literal["OPEN", "RESERVED", "IN_PLANE", "DELIVERED", "EXPIRED"]
ManifestStatus = Literal[
    "PLANNED", "LOADING", "IN_FLIGHT", "AWAITING_PIREP", "COMPLETED", "CANCELLED"
]
UnloadedAction = Literal["ONBOARD", "DELIVERED", "DROPPED_OPEN", "CARRIED_OVER"]
LandingCheck = Literal["PENDING", "PASS", "FAIL", "NOT_SET"]
TimeCheck = Literal["PENDING", "PASS", "FAIL", "NOT_SET"]


def _check_even_slots(value: int | None) -> int | None:
    if value is None:
        return None
    if value < 1 or (value > 1 and value % 2 != 0):
        raise ValueError("slots_required must be 1 (standard) or an even number (2, 4, 6, 8, 10)")
    return value


# ---------------------------------------------------------------------------
# Airports
# ---------------------------------------------------------------------------
class CargoAirportOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    icao: str
    tier: AirportTier
    pallet_capacity: int
    is_active: bool
    created_at: datetime
    updated_at: datetime


class CargoAirportCreate(BaseModel):
    icao: str = Field(..., min_length=4, max_length=4)
    tier: AirportTier = "SPOKE"
    pallet_capacity: int = Field(50, ge=0, le=2000)
    is_active: bool = True


class CargoAirportUpdate(BaseModel):
    tier: AirportTier | None = None
    pallet_capacity: int | None = Field(None, ge=0, le=2000)
    is_active: bool | None = None


# ---------------------------------------------------------------------------
# Aircraft Profiles & Fleet
# ---------------------------------------------------------------------------
class CargoAircraftProfileOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    type_icao: str
    display_name: str
    main_deck_slots: int
    lower_deck_slots: int
    max_payload_kg: int
    max_range_nm: int
    is_active: bool


class CargoLiveStatusOut(BaseModel):
    state: str | None = None
    is_on_ground: bool | None = None
    is_stopped: bool | None = None
    is_actively_flying: bool | None = None
    pilot_username: str | None = None
    callsign: str | None = None
    session_name: str | None = None
    schedule_id: str | None = None
    schedule_origin: str | None = None
    schedule_destination: str | None = None


class CargoFleetOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    registration: str
    type_icao: str
    mode: FleetMode
    live_aircraft_id: str | None = None
    current_icao: str
    status: FleetStatus
    claimed_by_pilot_id: int | None = None
    claimed_by_copilot_id: int | None = None
    claimed_at: datetime | None = None
    claim_expires_at: datetime | None = None
    profile: CargoAircraftProfileOut | None = None
    live_status: CargoLiveStatusOut | None = None


class CargoFleetCreate(BaseModel):
    registration: str = Field(..., min_length=2, max_length=12)
    type_icao: str = Field("B77F", min_length=2, max_length=8)
    mode: FleetMode = "VIRTUAL"
    live_aircraft_id: str | None = Field(None, max_length=36)
    current_icao: str = Field("OTHH", min_length=4, max_length=4)
    status: FleetStatus = "READY"


class CargoFleetUpdate(BaseModel):
    mode: FleetMode | None = None
    live_aircraft_id: str | None = Field(None, max_length=36)
    current_icao: str | None = Field(None, min_length=4, max_length=4)
    status: FleetStatus | None = None


class CargoClaimRequest(BaseModel):
    copilot_pilot_id: int | None = None


# ---------------------------------------------------------------------------
# Product Tiers & Pallet Templates
# ---------------------------------------------------------------------------
class CargoProductTierOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    id_prefix: str
    name: str
    next_seq: int
    asset_key: str
    deck_rule: DeckRule
    slots_required: int
    min_weight_kg: int
    max_weight_kg: int
    export_icaos: list[str] | None = None
    expiry_days: int | None = None
    max_landing_fpm: int | None = None
    notoc_code: str | None = None
    spawn_weight: int
    is_active: bool


class CargoProductTierUpdate(BaseModel):
    deck_rule: DeckRule | None = None
    slots_required: int | None = Field(None, ge=1, le=10)
    min_weight_kg: int | None = Field(None, ge=50, le=50000)
    max_weight_kg: int | None = Field(None, ge=50, le=50000)
    export_icaos: list[str] | None = None
    expiry_days: int | None = Field(None, ge=1, le=365)
    max_landing_fpm: int | None = Field(None, ge=50, le=1000)
    notoc_code: str | None = Field(None, max_length=16)
    spawn_weight: int | None = Field(None, ge=0, le=1000)
    is_active: bool | None = None

    @field_validator("slots_required")
    @classmethod
    def validate_even_slots(cls, v: int | None) -> int | None:
        return _check_even_slots(v)


class CargoPalletTemplateOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    product_id: int
    display_name: str
    image_id: str
    deck_rule: DeckRule | None = None
    slots_required: int | None = None
    min_weight_kg: int | None = None
    max_weight_kg: int | None = None
    export_icaos: list[str] | None = None
    is_active: bool


class CargoPalletTemplateCreate(BaseModel):
    product_id: int
    display_name: str = Field(..., min_length=1, max_length=100)
    image_id: str = Field(..., min_length=1, max_length=64)
    deck_rule: DeckRule | None = None
    slots_required: int | None = Field(None, ge=1, le=10)
    min_weight_kg: int | None = Field(None, ge=50, le=50000)
    max_weight_kg: int | None = Field(None, ge=50, le=50000)
    export_icaos: list[str] | None = None
    is_active: bool = True

    @field_validator("slots_required")
    @classmethod
    def validate_even_slots(cls, v: int | None) -> int | None:
        return _check_even_slots(v)


class CargoPalletTemplateUpdate(BaseModel):
    display_name: str | None = Field(None, min_length=1, max_length=100)
    image_id: str | None = Field(None, min_length=1, max_length=64)
    deck_rule: DeckRule | None = None
    slots_required: int | None = Field(None, ge=1, le=10)
    min_weight_kg: int | None = Field(None, ge=50, le=50000)
    max_weight_kg: int | None = Field(None, ge=50, le=50000)
    export_icaos: list[str] | None = None
    is_active: bool | None = None

    @field_validator("slots_required")
    @classmethod
    def validate_even_slots(cls, v: int | None) -> int | None:
        return _check_even_slots(v)


# ---------------------------------------------------------------------------
# Pallets & Events
# ---------------------------------------------------------------------------
class CargoPalletOut(BaseModel):
    pallet_id: str
    product_id: int
    tier_name: str
    id_prefix: str
    template_id: int | None = None
    display_name: str
    image_id: str
    origin_icao: str
    current_icao: str | None = None
    current_fleet_id: int | None = None
    current_slot_code: str | None = None
    destination_icao: str
    weight_kg: int
    slots_required: int
    effective_deck_rule: DeckRule
    notoc_code: str | None = None
    max_landing_fpm: int | None = None
    is_q_prime: bool
    is_dangerous_goods: bool
    status: PalletStatus
    reserved_by_pilot_id: int | None = None
    reserved_by_callsign: str | None = None
    reserved_by_avatar: str | None = None
    delivered_by_pilot_id: int | None = None
    delivered_by_callsign: str | None = None
    delivered_by_avatar: str | None = None
    reserved_expires_at: datetime | None = None
    current_manifest_id: int | None = None
    expires_at: datetime | None = None
    delivered_at: datetime | None = None
    created_at: datetime
    updated_at: datetime


class CargoPalletEventOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    pallet_id: str
    event_type: str
    actor_pilot_id: int | None = None
    manifest_id: int | None = None
    from_location: str | None = None
    to_location: str | None = None
    note: str | None = None
    created_at: datetime


class CargoPalletAdminUpdate(BaseModel):
    status: PalletStatus | None = None
    current_icao: str | None = Field(None, min_length=4, max_length=4)
    reserved_by_pilot_id: int | None = None
    reserved_expires_at: datetime | None = None


class CargoWarehouseResponse(BaseModel):
    items: list[CargoPalletOut]
    total: int
    page: int
    page_size: int


# ---------------------------------------------------------------------------
# Loading / Deck / Manifests
# ---------------------------------------------------------------------------
class CargoLoadItem(BaseModel):
    pallet_id: str
    slot_code: str | None = None


class CargoLoadRequest(BaseModel):
    items: list[CargoLoadItem] = Field(..., min_length=1, max_length=37)
    auto_pack: bool = False


class CargoMoveSlotRequest(BaseModel):
    pallet_id: str
    to_slot_code: str


class CargoUnloadToWarehouseRequest(BaseModel):
    pallet_ids: list[str] = Field(default_factory=list, max_length=37)
    scope: Literal["selected", "due", "all"] = "selected"


class CargoDepartRequest(BaseModel):
    destination_icao: str = Field(..., min_length=4, max_length=4)
    callsign: str | None = Field(None, min_length=2, max_length=16)
    schedule_id: str | None = Field(None, max_length=64)
    arrival_pilot_id: int | None = None


class CargoCompleteRequest(BaseModel):
    arrival_icao: str = Field(..., min_length=4, max_length=4)
    landing_fpm: int | None = Field(None, ge=-65535, le=65535)
    departure_pirep_id: int | None = None
    arrival_pirep_id: int | None = None
    carry_over_pallet_ids: list[str] = Field(default_factory=list)


class CargoManifestItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    manifest_id: int
    pallet_id: str
    slot_code: str
    slots_required: int
    unloaded_action: UnloadedAction
    landing_check: LandingCheck
    time_check: TimeCheck = "NOT_SET"
    created_at: datetime


class CargoManifestOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    chain_id: str | None = None
    leg_number: int = 1
    schedule_id: str
    fleet_id: int
    mode: Literal["LIVE", "VIRTUAL"]
    departure_pilot_id: int
    arrival_pilot_id: int
    origin_icao: str
    destination_icao: str
    status: ManifestStatus
    total_pallets: int
    total_weight_kg: int
    has_notoc: bool
    open_for_handoff: bool = False
    landing_fpm: int | None = None
    time_score: float | None = None
    landing_score: float | None = None
    reputation_score: float | None = None
    departure_pirep_id: int | None = None
    arrival_pirep_id: int | None = None
    departure_pirep_status: str | None = None
    arrival_pirep_status: str | None = None
    departed_at: datetime | None = None
    arrived_at: datetime | None = None
    briefing: str | None = None
    simbrief_url: str | None = None
    flightaware_url: str | None = None
    created_at: datetime
    updated_at: datetime


class CargoPlanLegInput(BaseModel):
    destination_icao: str = Field(..., min_length=4, max_length=4)
    callsign: str | None = Field(None, min_length=2, max_length=16)
    open_for_handoff: bool = False


class CargoPlanLegsRequest(BaseModel):
    legs: list[CargoPlanLegInput] = Field(..., min_length=1, max_length=2)


class CargoHandoffRequest(BaseModel):
    open_for_handoff: bool


class CargoOpenLegOut(BaseModel):
    manifest_id: int
    chain_id: str | None = None
    leg_number: int = 1
    fleet_id: int
    registration: str
    type_icao: str
    mode: Literal["LIVE", "VIRTUAL"]
    origin_icao: str
    destination_icao: str
    status: ManifestStatus
    schedule_id: str


class CargoRecentFlightOption(BaseModel):
    flight_id: str
    callsign: str | None = None
    origin_icao: str | None = None
    destination_icao: str | None = None
    flight_date: str | None = None
    duration_minutes: int | None = None
    fuel_used_kg: float | None = None
    matches_route: bool = False


class CargoPirepSuggestionOut(BaseModel):
    manifest_id: int
    flight_num: str
    departure: str
    arrival: str
    aircraft_icao: str
    flight_date: str
    suggested_minutes: int | None = None
    suggested_fuel_kg: float | None = None
    dual_pilot: bool = False
    departure_pilot_id: int
    arrival_pilot_id: int
    source: Literal["ORYXGATE", "IF_V3", "MANUAL"] = "MANUAL"
    recent_flights: list[CargoRecentFlightOption] = Field(default_factory=list)


class CargoPirepSubmitRequest(BaseModel):
    total_minutes: int = Field(..., gt=0, le=24 * 60)
    flight_date: str = Field(..., min_length=10, max_length=10)
    fuel_used: float = Field(0.0, ge=0.0)
    flight_num: str | None = Field(None, min_length=2, max_length=32)
    multiplier: str | None = Field(None, max_length=16)
    landing_fpm: int | None = Field(None, ge=-2000, le=2000)


class CargoPirepSubmitOut(BaseModel):
    manifest_id: int
    status: ManifestStatus
    departure_pirep_id: int | None = None
    arrival_pirep_id: int | None = None
    p1_flight_time: str
    p2_flight_time: str | None = None
    dual_pilot: bool = False


class CargoManifestDetailOut(CargoManifestOut):
    items: list[CargoManifestItemOut] = Field(default_factory=list)
    notoc_items: list[CargoManifestItemOut] = Field(default_factory=list)
    total_weight_lbs: int = 0


class CargoRouteOptionOut(BaseModel):
    icao: str
    tier: AirportTier
    pallet_count: int = 0
    total_weight_kg: int = 0
    distance_nm: int | None = None
    max_range_nm: int
    in_range: bool = True
    has_q_prime: bool = False
    earliest_expiry: datetime | None = None
    reason: str | None = None


class CargoManifestRouteOptionsOut(BaseModel):
    manifest_id: int
    origin_icao: str
    max_range_nm: int
    recommended: list[CargoRouteOptionOut] = Field(default_factory=list)
    hub_stops: list[CargoRouteOptionOut] = Field(default_factory=list)
    out_of_range: list[CargoRouteOptionOut] = Field(default_factory=list)


class CargoDeckOut(BaseModel):
    fleet: CargoFleetOut
    manifest: CargoManifestOut | None = None
    main_deck_slots: list[str]
    lower_deck_slots: list[str]
    loaded_pallets: list[CargoPalletOut]
    total_weight_kg: int
    total_weight_lbs: int
    max_payload_kg: int
    has_notoc: bool


# ---------------------------------------------------------------------------
# Settings & Admin Overview
# ---------------------------------------------------------------------------
class CargoSettingOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    setting_key: str
    setting_value: str
    description: str | None = None
    updated_by_pilot_id: int | None = None
    updated_at: datetime


class CargoSettingUpdate(BaseModel):
    setting_value: str = Field(..., min_length=1, max_length=255)


class CargoAdminOverviewOut(BaseModel):
    generation_enabled: bool
    active_pallets: int
    global_active_pallet_cap: int
    open_pallets: int
    reserved_pallets: int
    in_plane_pallets: int
    delivered_pallets: int
    expired_pallets: int
    ready_fleet: int
    claimed_fleet: int
    in_flight_fleet: int
    active_airports: int
    active_tiers: int
    active_templates: int


class CargoGeneratorRunRequest(BaseModel):
    origin_icao: str | None = Field(None, min_length=4, max_length=4)
    batches: int | None = Field(None, ge=1, le=20)
    ignore_paused: bool = False


class CargoGeneratorRunOut(BaseModel):
    batches_created: int
    pallets_created: int
    skipped_reason: str | None = None
    pallet_ids: list[str] = Field(default_factory=list)


class CargoCleanupRunOut(BaseModel):
    reservations_released: int
    pallets_expired: int
    claims_auto_released: int
    old_pallets_deleted: int


class CargoLandingCheckOut(BaseModel):
    """Live, non-persisted landing check derived from IF PublicApi v3 landingStats."""

    manifest_id: int
    available: bool
    landing_fpm: int | None = None
    landing_count: int = 0
    max_g_force: float | None = None
    governing_max_fpm: int | None = None
    status: Literal["PASS", "FAIL", "OK", "UNAVAILABLE"] = "UNAVAILABLE"
    flight_id: str | None = None
    origin_icao: str | None = None
    destination_icao: str | None = None
    timestamp: str | None = None
    selection_rule: str = "HARDEST"


# ---------------------------------------------------------------------------
# Cargo Reputation
# ---------------------------------------------------------------------------
class CargoReputationManifestOut(BaseModel):
    manifest_id: int
    fleet_id: int
    origin_icao: str
    destination_icao: str
    landing_fpm: int | None = None
    time_score: float | None = None
    landing_score: float | None = None
    reputation_score: float | None = None
    total_pallets: int = 0
    arrived_at: datetime | None = None


class CargoReputationOut(BaseModel):
    """Airline-wide Cargo Reputation aggregated from completed manifests (0.00-5.00 scale)."""

    airline_reputation: float | None = None
    avg_time_score: float | None = None
    avg_landing_score: float | None = None
    max_score: float = 5.0
    completed_manifests: int = 0
    scored_manifests: int = 0
    time_evaluated_manifests: int = 0
    landing_evaluated_manifests: int = 0
    qprime_sla_days: int = 3
    standard_sla_days: int = 7
    time_pass_count: int = 0
    time_total_count: int = 0
    time_pass_rate: float | None = None
    landing_pass_count: int = 0
    landing_total_count: int = 0
    landing_pass_rate: float | None = None
    recent_manifests: list[CargoReputationManifestOut] = Field(default_factory=list)
