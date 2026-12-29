/**
 * Shared TypeScript interfaces for Cargo v2, mirroring `backend/app/schemas/cargo.py`.
 * Instants are ISO 8601 UTC strings.
 */

export type AirportTier = "HUB" | "MAJOR" | "SPOKE";
export type DeckRule = "ANY" | "MAIN_ONLY";
export type FleetMode = "LIVE" | "VIRTUAL" | "RETIRED";
export type FleetStatus = "READY" | "CLAIMED" | "IN_FLIGHT" | "MAINTENANCE";
export type PalletStatus = "OPEN" | "RESERVED" | "IN_PLANE" | "DELIVERED" | "EXPIRED";
export type ManifestStatus =
  | "PLANNED"
  | "LOADING"
  | "IN_FLIGHT"
  | "AWAITING_PIREP"
  | "COMPLETED"
  | "CANCELLED";
export type UnloadedAction = "ONBOARD" | "DELIVERED" | "DROPPED_OPEN" | "CARRIED_OVER";
export type LandingCheck = "PENDING" | "PASS" | "FAIL" | "NOT_SET";
export type TimeCheck = "PENDING" | "PASS" | "FAIL" | "NOT_SET";

export type PalletEventType =
  | "GENERATED"
  | "RESERVED"
  | "RESERVATION_RELEASED"
  | "LOADED"
  | "MOVED_SLOT"
  | "UNLOADED_OPEN"
  | "DEPARTED"
  | "DELIVERED"
  | "EXPIRED"
  | (string & {});

// ---------------------------------------------------------------------------
// Airports
// ---------------------------------------------------------------------------
export interface CargoAirportOut {
  icao: string;
  tier: AirportTier;
  pallet_capacity: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface CargoAirportCreate {
  icao: string;
  tier?: AirportTier;
  pallet_capacity?: number;
  is_active?: boolean;
}

export interface CargoAirportUpdate {
  tier?: AirportTier | null;
  pallet_capacity?: number | null;
  is_active?: boolean | null;
}

// ---------------------------------------------------------------------------
// Aircraft Profiles & Fleet
// ---------------------------------------------------------------------------
export interface CargoAircraftProfileOut {
  type_icao: string;
  display_name: string;
  main_deck_slots: number;
  lower_deck_slots: number;
  max_payload_kg: number;
  max_range_nm: number;
  is_active: boolean;
}

export interface CargoLiveStatusOut {
  state: string | null;
  is_on_ground: boolean | null;
  is_stopped: boolean | null;
  is_actively_flying: boolean | null;
  pilot_username: string | null;
  callsign: string | null;
  session_name: string | null;
  schedule_id: string | null;
  schedule_origin: string | null;
  schedule_destination: string | null;
}

export interface CargoFleetOut {
  id: number;
  registration: string;
  type_icao: string;
  mode: FleetMode;
  live_aircraft_id: string | null;
  current_icao: string;
  status: FleetStatus;
  claimed_by_pilot_id: number | null;
  claimed_by_copilot_id: number | null;
  claimed_at: string | null;
  claim_expires_at: string | null;
  profile: CargoAircraftProfileOut | null;
  live_status?: CargoLiveStatusOut | null;
}

export interface CargoFleetCreate {
  registration: string;
  type_icao?: string;
  mode?: FleetMode;
  live_aircraft_id?: string | null;
  current_icao?: string;
  status?: FleetStatus;
}

export interface CargoFleetUpdate {
  mode?: FleetMode | null;
  live_aircraft_id?: string | null;
  current_icao?: string | null;
  status?: FleetStatus | null;
}

export interface CargoClaimRequest {
  copilot_pilot_id?: number | null;
}

export interface CargoFleetQuery {
  mode?: FleetMode;
  status?: FleetStatus;
  current_icao?: string;
}

// ---------------------------------------------------------------------------
// Product Tiers & Pallet Templates
// ---------------------------------------------------------------------------
export interface CargoProductTierOut {
  id: number;
  id_prefix: string;
  name: string;
  next_seq: number;
  asset_key: string;
  deck_rule: DeckRule;
  slots_required: number;
  min_weight_kg: number;
  max_weight_kg: number;
  export_icaos: string[] | null;
  expiry_days: number | null;
  max_landing_fpm: number | null;
  notoc_code: string | null;
  spawn_weight: number;
  is_active: boolean;
}

export interface CargoProductTierUpdate {
  deck_rule?: DeckRule | null;
  slots_required?: number | null;
  min_weight_kg?: number | null;
  max_weight_kg?: number | null;
  export_icaos?: string[] | null;
  expiry_days?: number | null;
  max_landing_fpm?: number | null;
  notoc_code?: string | null;
  spawn_weight?: number | null;
  is_active?: boolean | null;
}

export interface CargoAssetOut {
  filename: string;
  image_id: string;
}

export interface CargoPalletTemplateOut {
  id: number;
  product_id: number;
  display_name: string;
  image_id: string;
  deck_rule: DeckRule | null;
  slots_required: number | null;
  min_weight_kg: number | null;
  max_weight_kg: number | null;
  export_icaos: string[] | null;
  is_active: boolean;
}

export interface CargoPalletTemplateCreate {
  product_id: number;
  display_name: string;
  image_id: string;
  deck_rule?: DeckRule | null;
  slots_required?: number | null;
  min_weight_kg?: number | null;
  max_weight_kg?: number | null;
  export_icaos?: string[] | null;
  is_active?: boolean;
}

export interface CargoPalletTemplateUpdate {
  display_name?: string | null;
  image_id?: string | null;
  deck_rule?: DeckRule | null;
  slots_required?: number | null;
  min_weight_kg?: number | null;
  max_weight_kg?: number | null;
  export_icaos?: string[] | null;
  is_active?: boolean | null;
}

export interface CargoAdminTemplatesQuery {
  product_id?: number;
}

// ---------------------------------------------------------------------------
// Pallets & Events
// ---------------------------------------------------------------------------
export interface CargoPalletOut {
  pallet_id: string;
  product_id: number;
  tier_name: string;
  id_prefix: string;
  template_id: number | null;
  display_name: string;
  image_id: string;
  origin_icao: string;
  current_icao: string | null;
  current_fleet_id: number | null;
  current_slot_code: string | null;
  destination_icao: string;
  weight_kg: number;
  slots_required: number;
  effective_deck_rule: DeckRule;
  notoc_code: string | null;
  max_landing_fpm?: number | null;
  is_q_prime: boolean;
  is_dangerous_goods: boolean;
  status: PalletStatus;
  reserved_by_pilot_id: number | null;
  reserved_by_callsign?: string | null;
  reserved_by_avatar?: string | null;
  delivered_by_pilot_id?: number | null;
  delivered_by_callsign?: string | null;
  delivered_by_avatar?: string | null;
  reserved_expires_at: string | null;
  current_manifest_id: number | null;
  expires_at: string | null;
  delivered_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CargoPalletEventOut {
  id: number;
  pallet_id: string;
  event_type: PalletEventType;
  actor_pilot_id: number | null;
  manifest_id: number | null;
  from_location: string | null;
  to_location: string | null;
  note: string | null;
  created_at: string;
}

export interface CargoPalletAdminUpdate {
  status?: PalletStatus | null;
  current_icao?: string | null;
  reserved_by_pilot_id?: number | null;
  reserved_expires_at?: string | null;
}

export interface CargoWarehouseResponse {
  items: CargoPalletOut[];
  total: number;
  page: number;
  page_size: number;
}

export interface CargoWarehouseQuery {
  origin_icao?: string;
  current_icao?: string;
  destination_icao?: string;
  product_id?: number;
  deck_rule?: DeckRule;
  is_q_prime?: boolean;
  is_dangerous_goods?: boolean;
  status?: "OPEN" | "RESERVED" | "DELIVERED" | "ALL_WAREHOUSE";
  reserved_by_me?: boolean;
  search?: string;
  page?: number;
  page_size?: number;
}

export interface CargoAdminPalletsQuery {
  status?: PalletStatus;
  current_icao?: string;
  search?: string;
  page?: number;
  page_size?: number;
}

// ---------------------------------------------------------------------------
// Loading / Deck / Manifests
// ---------------------------------------------------------------------------
export interface CargoLoadItem {
  pallet_id: string;
  slot_code?: string | null;
}

export interface CargoLoadRequest {
  items: CargoLoadItem[];
  auto_pack?: boolean;
}

export interface CargoMoveSlotRequest {
  pallet_id: string;
  to_slot_code: string;
}

export type CargoUnloadScope = "selected" | "due" | "all";

export interface CargoUnloadToWarehouseRequest {
  pallet_ids?: string[];
  scope?: CargoUnloadScope;
}

export interface CargoDepartRequest {
  destination_icao: string;
  callsign?: string | null;
  schedule_id?: string | null;
  arrival_pilot_id?: number | null;
}

export interface CargoCompleteRequest {
  arrival_icao: string;
  landing_fpm?: number | null;
  departure_pirep_id?: number | null;
  arrival_pirep_id?: number | null;
  carry_over_pallet_ids?: string[];
}

export interface CargoManifestItemOut {
  id: number;
  manifest_id: number;
  pallet_id: string;
  slot_code: string;
  slots_required: number;
  unloaded_action: UnloadedAction;
  landing_check: LandingCheck;
  time_check?: TimeCheck;
  created_at: string;
}

export interface CargoManifestOut {
  id: number;
  chain_id?: string | null;
  leg_number?: number;
  schedule_id: string;
  fleet_id: number;
  mode: "LIVE" | "VIRTUAL";
  departure_pilot_id: number;
  arrival_pilot_id: number;
  origin_icao: string;
  destination_icao: string;
  status: ManifestStatus;
  total_pallets: number;
  total_weight_kg: number;
  has_notoc: boolean;
  open_for_handoff?: boolean;
  landing_fpm: number | null;
  time_score?: number | null;
  landing_score?: number | null;
  reputation_score?: number | null;
  departure_pirep_id: number | null;
  arrival_pirep_id: number | null;
  departure_pirep_status?: string | null;
  arrival_pirep_status?: string | null;
  departed_at: string | null;
  arrived_at: string | null;
  briefing?: string | null;
  simbrief_url?: string | null;
  flightaware_url?: string | null;
  created_at: string;
  updated_at: string;
}

export interface CargoPlanLegInput {
  destination_icao: string;
  callsign?: string | null;
  open_for_handoff?: boolean;
}

export interface CargoOpenLegOut {
  manifest_id: number;
  chain_id: string | null;
  leg_number: number;
  fleet_id: number;
  registration: string;
  type_icao: string;
  mode: "LIVE" | "VIRTUAL";
  origin_icao: string;
  destination_icao: string;
  status: ManifestStatus;
  schedule_id: string;
}

export interface CargoRecentFlightOption {
  flight_id: string;
  callsign: string | null;
  origin_icao: string | null;
  destination_icao: string | null;
  flight_date: string | null;
  duration_minutes: number | null;
  fuel_used_kg: number | null;
  matches_route: boolean;
}

export interface CargoPirepSuggestionOut {
  manifest_id: number;
  flight_num: string;
  departure: string;
  arrival: string;
  aircraft_icao: string;
  flight_date: string;
  suggested_minutes: number | null;
  suggested_fuel_kg?: number | null;
  dual_pilot: boolean;
  departure_pilot_id: number;
  arrival_pilot_id: number;
  source: "ORYXGATE" | "IF_V3" | "MANUAL";
  recent_flights?: CargoRecentFlightOption[];
}

export interface CargoPirepSubmitRequest {
  total_minutes: number;
  flight_date: string;
  fuel_used?: number;
  flight_num?: string | null;
  multiplier?: string | null;
  landing_fpm?: number | null;
}

export interface CargoPirepSubmitOut {
  manifest_id: number;
  status: ManifestStatus;
  departure_pirep_id: number | null;
  arrival_pirep_id: number | null;
  p1_flight_time: string;
  p2_flight_time: string | null;
  dual_pilot: boolean;
}

export interface CargoManifestDetailOut extends CargoManifestOut {
  items: CargoManifestItemOut[];
  notoc_items: CargoManifestItemOut[];
  total_weight_lbs: number;
}

export interface CargoLandingCheckOut {
  manifest_id: number;
  available: boolean;
  landing_fpm: number | null;
  landing_count: number;
  max_g_force: number | null;
  governing_max_fpm: number | null;
  status: "PASS" | "FAIL" | "OK" | "UNAVAILABLE";
  flight_id: string | null;
  origin_icao: string | null;
  destination_icao: string | null;
  timestamp: string | null;
  selection_rule: string;
}

export interface CargoRouteOptionOut {
  icao: string;
  tier: AirportTier;
  pallet_count: number;
  total_weight_kg: number;
  distance_nm: number | null;
  max_range_nm: number;
  in_range: boolean;
  has_q_prime: boolean;
  earliest_expiry: string | null;
  reason: string | null;
}

export interface CargoManifestRouteOptionsOut {
  manifest_id: number;
  origin_icao: string;
  max_range_nm: number;
  recommended: CargoRouteOptionOut[];
  hub_stops: CargoRouteOptionOut[];
  out_of_range: CargoRouteOptionOut[];
}

export interface CargoDeckOut {
  fleet: CargoFleetOut;
  manifest: CargoManifestOut | null;
  main_deck_slots: string[];
  lower_deck_slots: string[];
  loaded_pallets: CargoPalletOut[];
  total_weight_kg: number;
  total_weight_lbs: number;
  max_payload_kg: number;
  has_notoc: boolean;
}

export interface CargoAdminManifestsQuery {
  status?: ManifestStatus;
  fleet_id?: number;
  limit?: number;
}

// ---------------------------------------------------------------------------
// Settings & Admin Overview
// ---------------------------------------------------------------------------
export interface CargoSettingOut {
  setting_key: string;
  setting_value: string;
  description: string | null;
  updated_by_pilot_id: number | null;
  updated_at: string;
}

export interface CargoSettingUpdate {
  setting_value: string;
}

export interface CargoAdminOverviewOut {
  generation_enabled: boolean;
  active_pallets: number;
  global_active_pallet_cap: number;
  open_pallets: number;
  reserved_pallets: number;
  in_plane_pallets: number;
  delivered_pallets: number;
  expired_pallets: number;
  ready_fleet: number;
  claimed_fleet: number;
  in_flight_fleet: number;
  active_airports: number;
  active_tiers: number;
  active_templates: number;
}

export interface CargoGeneratorRunRequest {
  origin_icao?: string | null;
  batches?: number | null;
  ignore_paused?: boolean;
}

export interface CargoGeneratorRunOut {
  batches_created: number;
  pallets_created: number;
  skipped_reason: string | null;
  pallet_ids: string[];
}

export interface CargoCleanupRunOut {
  reservations_released: number;
  pallets_expired: number;
  claims_auto_released: number;
  old_pallets_deleted: number;
}

export interface CargoReputationManifestOut {
  manifest_id: number;
  fleet_id: number;
  origin_icao: string;
  destination_icao: string;
  landing_fpm: number | null;
  time_score: number | null;
  landing_score: number | null;
  reputation_score: number | null;
  total_pallets: number;
  arrived_at: string | null;
}

export interface CargoReputationOut {
  airline_reputation: number | null;
  avg_time_score: number | null;
  avg_landing_score: number | null;
  max_score: number;
  completed_manifests: number;
  scored_manifests: number;
  time_evaluated_manifests: number;
  landing_evaluated_manifests: number;
  qprime_sla_days: number;
  standard_sla_days: number;
  time_pass_count: number;
  time_total_count: number;
  time_pass_rate: number | null;
  landing_pass_count: number;
  landing_total_count: number;
  landing_pass_rate: number | null;
  recent_manifests: CargoReputationManifestOut[];
}
