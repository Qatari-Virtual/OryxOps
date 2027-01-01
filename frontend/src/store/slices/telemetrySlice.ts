import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import { api } from "../../api/client";

export interface TelemetryCoordinates {
  latitude?: number | null;
  longitude?: number | null;
  altitude?: number | null;
  ground_speed?: number | null;
  heading?: number | null;
  vertical_speed?: number | null;
}

export interface TelemetryPilot {
  user_id?: string | null;
  username?: string | null;
}

export interface StepClimbAdvisory {
  current_altitude_ft: number;
  recommended_altitude_ft: number;
  altitude_gain_ft: number;
  should_climb: boolean;
}

export interface LiveTelemetryFlight {
  aircraft_id: string | null;
  registration: string | null;
  state: string | null;
  is_on_ground: boolean | null;
  is_stopped: boolean | null;
  is_actively_flying: boolean | null;
  is_stopped_at_tod: boolean;
  callsign: string | null;
  origin_icao: string | null;
  destination_icao: string | null;
  pilot: TelemetryPilot | null;
  telemetry: TelemetryCoordinates | null;
  route_progress_percent: number | null;
  tod_distance_nm: number | null;
  tod_eta_minutes: number | null;
  step_climb_advisory: StepClimbAdvisory | null;
}

export interface LiveTelemetryResponse {
  total_aircraft: number | null;
  active_flights_count: number | null;
  stopped_aircraft_count: number | null;
  parked_aircraft_count: number | null;
  flights: LiveTelemetryFlight[];
}

export interface AcarsLogEntry {
  event_id: string;
  event_type: string;
  occurred_at: string;
  utc_time: string;
  aircraft_id: string;
  registration: string;
  flight_id?: string | null;
  callsign?: string | null;
  pilot?: TelemetryPilot | null;
  telemetry?: TelemetryCoordinates | null;
  message: string;
}

export interface AcarsLogsResponse {
  callsign: string;
  count: number;
  entries: AcarsLogEntry[];
}

export interface FetchAcarsLogsParams {
  callsign: string;
  since?: string;
  limit?: number;
}

export interface TelemetryState {
  flights: LiveTelemetryFlight[];
  totalAircraft: number | null;
  activeFlightsCount: number | null;
  stoppedAircraftCount: number | null;
  parkedAircraftCount: number | null;
  acarsByCallsign: Record<string, AcarsLogEntry[]>;
  liveLoading: boolean;
  liveError: string | null;
  acarsLoading: boolean;
  acarsError: string | null;
}

const initialState: TelemetryState = {
  flights: [],
  totalAircraft: null,
  activeFlightsCount: null,
  stoppedAircraftCount: null,
  parkedAircraftCount: null,
  acarsByCallsign: {},
  liveLoading: false,
  liveError: null,
  acarsLoading: false,
  acarsError: null,
};

export const fetchLiveTelemetry = createAsyncThunk<
  LiveTelemetryResponse,
  string | undefined
>("telemetry/fetchLive", async (status) => {
  const qs = status ? `?status=${encodeURIComponent(status)}` : "";
  return api.get<LiveTelemetryResponse>(`/v1/telemetry/live${qs}`);
});

export const fetchAcarsLogs = createAsyncThunk<
  AcarsLogsResponse,
  FetchAcarsLogsParams
>("telemetry/fetchAcars", async ({ callsign, since, limit }) => {
  const qs = new URLSearchParams();
  if (since) qs.set("since", since);
  if (limit !== undefined) qs.set("limit", String(limit));
  const query = qs.toString();
  const encodedCallsign = encodeURIComponent(callsign);
  return api.get<AcarsLogsResponse>(
    `/v1/telemetry/acars/${encodedCallsign}${query ? `?${query}` : ""}`,
  );
});

const telemetrySlice = createSlice({
  name: "telemetry",
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(fetchLiveTelemetry.pending, (state) => {
        state.liveLoading = true;
        state.liveError = null;
      })
      .addCase(fetchLiveTelemetry.fulfilled, (state, action) => {
        state.liveLoading = false;
        state.flights = action.payload.flights;
        state.totalAircraft = action.payload.total_aircraft;
        state.activeFlightsCount = action.payload.active_flights_count;
        state.stoppedAircraftCount = action.payload.stopped_aircraft_count;
        state.parkedAircraftCount = action.payload.parked_aircraft_count;
      })
      .addCase(fetchLiveTelemetry.rejected, (state, action) => {
        state.liveLoading = false;
        state.liveError = action.error.message ?? "Failed to fetch live telemetry";
      })
      .addCase(fetchAcarsLogs.pending, (state) => {
        state.acarsLoading = true;
        state.acarsError = null;
      })
      .addCase(fetchAcarsLogs.fulfilled, (state, action) => {
        state.acarsLoading = false;
        state.acarsByCallsign[action.payload.callsign] = action.payload.entries;
      })
      .addCase(fetchAcarsLogs.rejected, (state, action) => {
        state.acarsLoading = false;
        state.acarsError = action.error.message ?? "Failed to fetch ACARS logs";
      });
  },
});

export default telemetrySlice.reducer;
