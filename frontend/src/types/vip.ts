export type VipDivision = "AMIRI" | "EXECUTIVE";
export type VipAirportCategory = "AMIRI_HUB" | "FBO_HUB" | "DIPLOMATIC" | "TECH_STOP";
export type VipAirportRegion = "ME" | "EU" | "NA" | "SA" | "APAC" | "AF";
export type VipFleetMode = "LIVE" | "VIRTUAL" | "RETIRED";
export type VipFleetStatus = "READY" | "CLAIMED" | "IN_FLIGHT" | "MAINTENANCE";
export type VipMissionType =
  | "ROUND_TRIP"
  | "STATE_TOUR"
  | "CONVOY"
  | "CHARTER"
  | "EMPTY_LEG"
  | "EVENT";
export type VipConvoyRole = "NONE" | "LEAD" | "ESCORT";
export type VipContractSource = "GENERATOR" | "EMPTY_LEG_AUTO" | "STAFF_EVENT" | "FREE_MODE";
export type VipContractStatus = "OPEN" | "CLAIMED" | "EXPIRED" | "ARCHIVED";
export type VipAssignmentMode = "LIVE" | "VIRTUAL";
export type VipAssignmentStatus =
  | "PLANNED"
  | "IN_FLIGHT"
  | "AWAITING_PIREP"
  | "COMPLETED"
  | "CANCELLED"
  | "EXPIRED";
export type VipLegStatus = "PENDING" | "IN_FLIGHT" | "AWAITING_PIREP" | "COMPLETED" | "CANCELLED";

export interface VipFboAirportOut {
  icao: string;
  category: VipAirportCategory;
  fbo_name: string | null;
  parking_notes: string | null;
  region: VipAirportRegion;
  supports_amiri: boolean;
  supports_executive: boolean;
  is_tech_stop: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface VipFboAirportCreate {
  icao: string;
  category?: VipAirportCategory;
  fbo_name?: string | null;
  parking_notes?: string | null;
  region?: VipAirportRegion;
  supports_amiri?: boolean;
  supports_executive?: boolean;
  is_tech_stop?: boolean;
  is_active?: boolean;
}

export interface VipFboAirportUpdate {
  category?: VipAirportCategory;
  fbo_name?: string | null;
  parking_notes?: string | null;
  region?: VipAirportRegion;
  supports_amiri?: boolean;
  supports_executive?: boolean;
  is_tech_stop?: boolean;
  is_active?: boolean;
}

export interface VipAircraftProfileOut {
  type_icao: string;
  division: VipDivision;
  display_name: string;
  if_livery_hint: string;
  min_rank_name: string;
  is_heavy: boolean;
  max_range_nm: number;
  fuel_stop_trigger_nm: number;
  asset_key: string;
  is_active: boolean;
}

export interface VipFleetOut {
  id: number;
  registration: string;
  callsign_suffix: string | null;
  division: VipDivision;
  type_icao: string;
  mode: VipFleetMode;
  live_aircraft_id: string | null;
  current_icao: string;
  status: VipFleetStatus;
  claimed_by_pilot_id: number | null;
  claimed_at: string | null;
  claim_expires_at: string | null;
  profile: VipAircraftProfileOut | null;
}

export interface VipFleetCreate {
  registration: string;
  callsign_suffix?: string | null;
  division: VipDivision;
  type_icao: string;
  mode?: VipFleetMode;
  live_aircraft_id?: string | null;
  current_icao?: string;
  status?: VipFleetStatus;
}

export interface VipFleetUpdate {
  callsign_suffix?: string | null;
  mode?: VipFleetMode;
  live_aircraft_id?: string | null;
  current_icao?: string;
  status?: VipFleetStatus;
}

export interface VipRouteLeg {
  leg: number;
  origin: string;
  dest: string;
  nm: number;
}

export interface VipContractOut {
  id: number;
  flight_number: string;
  division: VipDivision;
  mission_type: VipMissionType;
  title: string;
  briefing_text: string;
  ai_enriched: boolean;
  required_type_icao: string | null;
  min_rank_name: string;
  preferred_fleet_id: number | null;
  origin_icao: string;
  destination_icao: string;
  route_json: VipRouteLeg[];
  suggested_tech_stops: string[] | null;
  convoy_group_id: string | null;
  convoy_role: VipConvoyRole;
  vip_persona: string | null;
  deadline_days: number;
  multiplier: number;
  source: VipContractSource;
  status: VipContractStatus;
  created_by_pilot_id: number | null;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
  required_profile: VipAircraftProfileOut | null;
}

export interface VipContractCreate {
  division: VipDivision;
  mission_type?: VipMissionType;
  title: string;
  briefing_text: string;
  required_type_icao?: string | null;
  min_rank_name?: string;
  preferred_fleet_id?: number | null;
  route_json: VipRouteLeg[];
  suggested_tech_stops?: string[] | null;
  convoy_enabled?: boolean;
  escort_type_icao?: string | null;
  vip_persona?: string | null;
  deadline_days?: number;
  multiplier?: number;
  expires_in_hours?: number | null;
}

export interface VipClaimRequest {
  fleet_id?: number | null;
  type_icao?: string | null;
  free_mode?: boolean;
}

export interface VipAssignmentLegOut {
  id: number;
  assignment_id: number;
  leg_number: number;
  origin_icao: string;
  destination_icao: string;
  distance_nm: number;
  is_fuel_stop: boolean;
  schedule_id: string | null;
  status: VipLegStatus;
  landing_fpm: number | null;
  fbo_stand_note: string | null;
  pirep_id: number | null;
  pirep_status: number | null;
  departed_at: string | null;
  completed_at: string | null;
}

export interface VipFuelStopAddRequest {
  after_leg_number: number;
  tech_stop_icao: string;
}

export interface VipAssignmentOut {
  id: number;
  contract_id: number;
  pilot_id: number;
  fleet_id: number | null;
  type_icao: string;
  mode: VipAssignmentMode;
  flight_number: string;
  callsign_used: string;
  convoy_partner_assignment_id: number | null;
  status: VipAssignmentStatus;
  total_legs: number;
  completed_legs: number;
  total_nm: number;
  smoothness_score: number | null;
  avg_landing_fpm: number | null;
  deadline_at: string;
  claimed_at: string;
  completed_at: string | null;
  contract: VipContractOut | null;
  fleet: VipFleetOut | null;
  profile: VipAircraftProfileOut | null;
  legs: VipAssignmentLegOut[];
  simbrief_url: string | null;
}

export interface VipPirepSuggestionOut {
  assignment_id: number;
  leg_id: number;
  flight_number: string;
  callsign_used: string;
  origin_icao: string;
  destination_icao: string;
  type_icao: string;
  multiplier: number;
  suggested_duration_minutes: number;
  suggested_duration_hhmm: string;
  suggested_landing_fpm: number | null;
  suggested_date: string;
  oryxgate_available: boolean;
}

export interface VipPirepSubmitRequest {
  leg_id: number;
  duration_minutes: number;
  landing_fpm?: number | null;
  flight_date?: string | null;
  comments?: string | null;
}

export interface VipFeedbackCreate {
  route_realism: number;
  briefing_accuracy: number;
  fuel_stop_suitability?: number | null;
  comment?: string | null;
}

export interface VipFeedbackOut {
  id: number;
  assignment_id: number;
  pilot_id: number;
  division: VipDivision;
  route_realism: number;
  briefing_accuracy: number;
  fuel_stop_suitability: number | null;
  comment: string | null;
  created_at: string;
}

export interface VipFeedbackSummaryOut {
  total_count: number;
  avg_route_realism: number | null;
  avg_briefing_accuracy: number | null;
  avg_fuel_stop_suitability: number | null;
  items: VipFeedbackOut[];
}

export interface VipSettingOut {
  setting_key: string;
  setting_value: string;
  description: string | null;
  updated_by_pilot_id: number | null;
  updated_at: string;
}

export interface VipSettingUpdate {
  setting_value: string;
}

export interface VipBoardOut {
  pilot_rank: string;
  active_assignment: VipAssignmentOut | null;
  contracts: VipContractOut[];
  fleet: VipFleetOut[];
  profiles: VipAircraftProfileOut[];
  tech_stops: VipFboAirportOut[];
  free_mode_overflow_enabled: boolean;
}

export interface VipAdminOverviewOut {
  open_amiri_contracts: number;
  open_executive_contracts: number;
  active_assignments: number;
  fleet_total: number;
  fleet_ready: number;
  fleet_claimed: number;
  fleet_in_flight: number;
  avg_smoothness_score: number | null;
  avg_feedback_rating: number | null;
  active_rows: VipAssignmentOut[];
}
