import { createSlice, createAsyncThunk } from "@reduxjs/toolkit";
import { api } from "../../api/client";

interface AircraftType {
  id: number;
  name: string;
  icao: string;
  liveryname: string | null;
}

interface LiveAircraft {
  id: number;
  aircraft_type_id: number;
  aircraft_type_name: string;
  registration: string;
  if_aircraft_id: string | null;
  if_organization_aircraft_id: string | null;
  current_airport: string;
  status: string;
  current_pilot_name: string | null;
  total_flight_hours: number;
  total_flights: number;
  home_base: string;
  group_id?: number;
  group_name?: string;
  last_flight_at?: string;
}

export interface AvailableNextSchedule {
  schedule_id: number;
  flight_number: string | null;
  departure: string;
  arrival: string;
  scheduled_departure: string;
  scheduled_arrival: string;
}

export interface AvailableAircraft {
  aircraft_id: string | null;
  registration: string;
  aircraft_icao: string | null;
  aircraft_name: string | null;
  category: string;
  current_airport: string | null;
  home_base: string | null;
  state: string | null;
  is_on_ground: boolean | null;
  is_stopped: boolean | null;
  released_from_stopped: boolean;
  next_schedule: AvailableNextSchedule | null;
}

export interface AvailableFleetResponse {
  count: number;
  aircraft: AvailableAircraft[];
}

export interface ClaimAirframePayload {
  aircraftId: string | number;
  schedule_id?: number | string;
  callsign?: string;
  origin_icao?: string;
  destination_icao?: string;
  pilot_if_user_id?: string;
}

export interface ClaimAirframeResponse {
  aircraft_id: string;
  registration: string;
  pilot_id: number;
  assigned_pilot_if_user_id: string;
  schedule_id: string | null;
  status: string;
}

export interface ReleaseAirframePayload {
  aircraftId: string | number;
  schedule_id?: number | string;
  reason?: string;
}

export interface ReleaseAirframeResponse {
  aircraft_id: string;
  registration: string;
  status: string;
  released_schedule_id?: string | null;
  released_at?: string;
  released_by?: number;
}

interface AircraftState {
  types: AircraftType[];
  airframes: LiveAircraft[];
  currentAirframe: (LiveAircraft & { history?: any[] }) | null;
  specs: any | null;
  loading: boolean;
  availableFleet: AvailableAircraft[];
  availableLoading: boolean;
  availableError: string | null;
  claimLoading: boolean;
  claimError: string | null;
  claimConflict: boolean;
  lastClaim: ClaimAirframeResponse | null;
}

const initialState: AircraftState = {
  types: [],
  airframes: [],
  currentAirframe: null,
  specs: null,
  loading: false,
  availableFleet: [],
  availableLoading: false,
  availableError: null,
  claimLoading: false,
  claimError: null,
  claimConflict: false,
  lastClaim: null,
};

export const fetchAircraftTypes = createAsyncThunk("aircraft/fetchTypes", () =>
  api.get<AircraftType[]>("/aircraft/types"),
);

export const fetchAircraftSpecs = createAsyncThunk("aircraft/fetchSpecs", () =>
  api.get<any>("/aircraft/specs"),
);

export const fetchAirframes = createAsyncThunk(
  "aircraft/fetchAll",
  (params?: { status?: string; group_id?: number; airport?: string }) => {
    const qs = new URLSearchParams();
    if (params?.status) qs.set("status", params.status);
    if (params?.group_id) qs.set("group_id", String(params.group_id));
    if (params?.airport) qs.set("airport", params.airport);
    const query = qs.toString();
    return api.get<LiveAircraft[]>(`/aircraft${query ? `?${query}` : ""}`);
  },
);

export const fetchAirframeDetail = createAsyncThunk(
  "aircraft/fetchDetail",
  (id: number) => api.get<LiveAircraft>(`/aircraft/${id}`),
);

export const fetchAirframeHistory = createAsyncThunk(
  "aircraft/fetchHistory",
  (id: number) => api.get<any[]>(`/aircraft/${id}/history`),
);

export const createAirframe = createAsyncThunk(
  "aircraft/create",
  (data: any) => api.post<LiveAircraft>("/aircraft", data),
);

export const updateAirframe = createAsyncThunk(
  "aircraft/update",
  ({ id, data }: { id: number; data: any }) =>
    api.patch<LiveAircraft>(`/aircraft/${id}`, data),
);

export const fetchAvailableFleet = createAsyncThunk(
  "aircraft/fetchAvailableFleet",
  (params?: { category?: string; search?: string; hub?: string }) => {
    const qs = new URLSearchParams();
    if (params?.category) qs.set("category", params.category);
    if (params?.search) qs.set("search", params.search);
    if (params?.hub) qs.set("hub", params.hub);
    const query = qs.toString();
    return api.get<AvailableFleetResponse>(
      `/v1/fleet/available${query ? `?${query}` : ""}`,
    );
  },
);

export const claimAirframe = createAsyncThunk<
  ClaimAirframeResponse,
  ClaimAirframePayload,
  { rejectValue: { message: string; isConflict: boolean } }
>("aircraft/claimAirframe", async ({ aircraftId, ...body }, { rejectWithValue }) => {
  try {
    return await api.post<ClaimAirframeResponse>(
      `/v1/fleet/${encodeURIComponent(String(aircraftId))}/claim`,
      body,
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to claim airframe";
    const lower = message.toLowerCase();
    const isConflict =
      lower.includes("409") ||
      lower.includes("conflict") ||
      lower.includes("already claimed");
    return rejectWithValue({ message, isConflict });
  }
});

export const releaseAirframe = createAsyncThunk<
  ReleaseAirframeResponse,
  ReleaseAirframePayload,
  { rejectValue: string }
>("aircraft/releaseAirframe", async ({ aircraftId, ...body }, { rejectWithValue }) => {
  try {
    return await api.post<ReleaseAirframeResponse>(
      `/v1/fleet/${encodeURIComponent(String(aircraftId))}/release`,
      body,
    );
  } catch (err) {
    return rejectWithValue(
      err instanceof Error ? err.message : "Failed to release airframe",
    );
  }
});

const aircraftSlice = createSlice({
  name: "aircraft",
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(fetchAircraftTypes.fulfilled, (state, action) => {
        state.types = action.payload;
      })
      .addCase(fetchAircraftSpecs.fulfilled, (state, action) => {
        state.specs = action.payload;
      })
      .addCase(fetchAirframes.fulfilled, (state, action) => {
        state.airframes = action.payload;
      })
      .addCase(fetchAirframeDetail.fulfilled, (state, action) => {
        state.currentAirframe = action.payload;
      })
      .addCase(fetchAirframeHistory.fulfilled, (state, action) => {
        if (state.currentAirframe) {
          state.currentAirframe.history = action.payload;
        }
      })
      .addCase(fetchAvailableFleet.pending, (state) => {
        state.availableLoading = true;
        state.availableError = null;
      })
      .addCase(fetchAvailableFleet.fulfilled, (state, action) => {
        state.availableLoading = false;
        state.availableFleet = action.payload.aircraft;
      })
      .addCase(fetchAvailableFleet.rejected, (state, action) => {
        state.availableLoading = false;
        state.availableError = action.error.message ?? "Failed to load available fleet";
      })
      .addCase(claimAirframe.pending, (state) => {
        state.claimLoading = true;
        state.claimError = null;
        state.claimConflict = false;
      })
      .addCase(claimAirframe.fulfilled, (state, action) => {
        state.claimLoading = false;
        state.lastClaim = action.payload;
        state.claimConflict = false;
        state.availableFleet = state.availableFleet.filter(
          (ac) =>
            ac.registration !== action.payload.registration &&
            ac.aircraft_id !== action.payload.aircraft_id,
        );
      })
      .addCase(claimAirframe.rejected, (state, action) => {
        state.claimLoading = false;
        if (action.payload) {
          state.claimError = action.payload.message;
          state.claimConflict = action.payload.isConflict;
        } else {
          state.claimError = action.error.message ?? "Failed to claim airframe";
          state.claimConflict = false;
        }
      })
      .addCase(releaseAirframe.pending, (state) => {
        state.claimLoading = true;
        state.claimError = null;
      })
      .addCase(releaseAirframe.fulfilled, (state) => {
        state.claimLoading = false;
        state.lastClaim = null;
      })
      .addCase(releaseAirframe.rejected, (state, action) => {
        state.claimLoading = false;
        state.claimError =
          action.payload ?? action.error.message ?? "Failed to release airframe";
      });
  },
});

export default aircraftSlice.reducer;
