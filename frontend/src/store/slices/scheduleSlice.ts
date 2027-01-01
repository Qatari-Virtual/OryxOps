import { createSlice, createAsyncThunk } from "@reduxjs/toolkit";
import { api } from "../../api/client";

interface ScheduleItem {
  id: number;
  group_id?: number | null;
  aircraft_id: number;
  aircraft_registration: string;
  departure: string;
  arrival: string;
  flight_number: string | null;
  scheduled_departure: string;
  scheduled_arrival: string;
  wave_id: number | null;
  wave_name: string | null;
  ground_time_minutes: number;
  status: string;
  created_by?: number;
  created_by_name: string;
  approved_by?: number | null;
  week_start: string;
  booking_count: number;
}

interface Wave {
  id: number;
  name: string;
  wave_type: string;
  departure_window_start: string;
  departure_window_end: string;
}


export interface ScheduleRoute {
  id: number;
  flight_number: string | null;
  dep_icao: string;
  arr_icao: string;
  duration_minutes: number | null;
  duration: string | null;
  multiplier: number;
  featured: boolean;
  available_aircraft_count: number;
}

export interface RouteSearchFilters {
  dep_icao?: string;
  arr_icao?: string;
  aircraft_type?: string;
  unclaimed_only?: boolean;
  page?: number;
  limit?: number;
}

interface RouteSearchResponse {
  items: ScheduleRoute[];
  page: number;
  limit: number;
  total: number;
  pages: number;
}

interface NextLegOptionsResponse {
  first_leg_id: number;
  connection_icao: string;
  aircraft_type_matching: string;
  items: ScheduleRoute[];
  total: number;
}

interface RouteSearchState {
  items: ScheduleRoute[];
  page: number;
  limit: number;
  total: number;
  pages: number;
  filters: RouteSearchFilters;
  loading: boolean;
  error: string | null;
}

interface NextLegOptionsState {
  first_leg_id: number | null;
  connection_icao: string | null;
  aircraft_type_matching: string | null;
  items: ScheduleRoute[];
  total: number;
  loading: boolean;
  error: string | null;
}
interface ScheduleState {
  schedules: ScheduleItem[];
  waves: Wave[];
  loading: boolean;
  routeSearch: RouteSearchState;
  nextLegOptions: NextLegOptionsState;
}

const initialState: ScheduleState = {
  schedules: [],
  waves: [],
  loading: false,
  routeSearch: {
    items: [],
    page: 1,
    limit: 20,
    total: 0,
    pages: 0,
    filters: {},
    loading: false,
    error: null,
  },
  nextLegOptions: {
    first_leg_id: null,
    connection_icao: null,
    aircraft_type_matching: null,
    items: [],
    total: 0,
    loading: false,
    error: null,
  },
};

export const fetchSchedules = createAsyncThunk(
  "schedule/fetchAll",
  (params?: { group_id?: number; week_start?: string; status?: string }) => {
    const qs = new URLSearchParams();
    if (params?.group_id) qs.set("group_id", String(params.group_id));
    if (params?.week_start) qs.set("week_start", params.week_start);
    if (params?.status) qs.set("status", params.status);
    return api.get<ScheduleItem[]>(`/schedules?${qs.toString()}`);
  },
);

export const createSchedule = createAsyncThunk(
  "schedule/create",
  async (data: any, { rejectWithValue }) => {
    try {
      return await api.post<ScheduleItem>("/schedules", data);
    } catch (err: any) {
      return rejectWithValue(err.message || "Failed to create schedule");
    }
  },
);

export const updateSchedule = createAsyncThunk(
  "schedule/update",
  async ({ id, data }: { id: number; data: any }, { rejectWithValue }) => {
    try {
      return await api.patch<ScheduleItem>(`/schedules/${id}`, data);
    } catch (err: any) {
      return rejectWithValue(err.message || "Failed to update schedule");
    }
  },
);

export const deleteSchedule = createAsyncThunk(
  "schedule/delete",
  async (id: number, { rejectWithValue }) => {
    try {
      return await api.delete(`/schedules/${id}`);
    } catch (err: any) {
      return rejectWithValue(err.message || "Failed to delete schedule");
    }
  },
);

export const proposeSchedule = createAsyncThunk(
  "schedule/propose",
  async (id: number, { rejectWithValue }) => {
    try {
      return await api.post<ScheduleItem>(`/schedules/${id}/propose`);
    } catch (err: any) {
      return rejectWithValue(err.message || "Failed to propose schedule");
    }
  },
);

export const approveSchedule = createAsyncThunk(
  "schedule/approve",
  async (id: number, { rejectWithValue }) => {
    try {
      return await api.post<ScheduleItem>(`/schedules/${id}/approve`);
    } catch (err: any) {
      return rejectWithValue(err.message || "Failed to approve schedule");
    }
  },
);

export const rejectSchedule = createAsyncThunk(
  "schedule/reject",
  async (id: number, { rejectWithValue }) => {
    try {
      return await api.post<ScheduleItem>(`/schedules/${id}/reject`);
    } catch (err: any) {
      return rejectWithValue(err.message || "Failed to reject schedule");
    }
  },
);

export const bulkApproveSchedules = createAsyncThunk(
  "schedule/bulkApprove",
  async (data: { group_id?: number | null; week_start: string }, { rejectWithValue }) => {
    try {
      return await api.post("/schedules/bulk-approve", data);
    } catch (err: any) {
      return rejectWithValue(err.message || "Failed to bulk approve schedules");
    }
  },
);

export const fetchWaves = createAsyncThunk(
  "schedule/fetchWaves",
  async (params?: { group_id?: number }) => {
    const qs = new URLSearchParams();
    if (params?.group_id) qs.set("group_id", String(params.group_id));
    return api.get<Wave[]>(`/schedules/waves?${qs.toString()}`);
  },
);

export const fetchScheduleRoutes = createAsyncThunk(
  "schedule/fetchRoutes",
  async (filters: RouteSearchFilters = {}, { rejectWithValue }) => {
    try {
      const qs = new URLSearchParams();

      if (filters.dep_icao) qs.set("dep_icao", filters.dep_icao);
      if (filters.arr_icao) qs.set("arr_icao", filters.arr_icao);
      if (filters.aircraft_type) qs.set("aircraft_type", filters.aircraft_type);
      if (filters.unclaimed_only !== undefined) {
        qs.set("unclaimed_only", String(filters.unclaimed_only));
      }
      if (filters.page !== undefined) qs.set("page", String(filters.page));
      if (filters.limit !== undefined) qs.set("limit", String(filters.limit));

      const query = qs.toString();
      return await api.get<RouteSearchResponse>(
        `/schedules/routes${query ? `?${query}` : ""}`,
      );
    } catch (err: any) {
      return rejectWithValue(err.message || "Failed to search routes");
    }
  },
);

export const fetchNextLegOptions = createAsyncThunk(
  "schedule/fetchNextLegOptions",
  async (routeId: number, { rejectWithValue }) => {
    try {
      return await api.get<NextLegOptionsResponse>(
        `/schedules/routes/${routeId}/next-legs`,
      );
    } catch (err: any) {
      return rejectWithValue(err.message || "Failed to fetch next-leg options");
    }
  },
);
export const createWave = createAsyncThunk(
  "schedule/createWave",
  async (data: any, { rejectWithValue }) => {
    try {
      return await api.post<Wave>("/schedules/waves", data);
    } catch (err: any) {
      return rejectWithValue(err.message || "Failed to create wave");
    }
  },
);

export const deleteWave = createAsyncThunk(
  "schedule/deleteWave",
  async (id: number, { rejectWithValue }) => {
    try {
      return await api.delete(`/schedules/waves/${id}`);
    } catch (err: any) {
      return rejectWithValue(err.message || "Failed to delete wave");
    }
  },
);

const scheduleSlice = createSlice({
  name: "schedule",
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(fetchSchedules.pending, (state) => {
        state.loading = true;
      })
      .addCase(fetchSchedules.fulfilled, (state, action) => {
        state.schedules = action.payload;
        state.loading = false;
      })
      .addCase(fetchSchedules.rejected, (state) => {
        state.loading = false;
      })
      .addCase(fetchWaves.fulfilled, (state, action) => {
        state.waves = action.payload;
      })
      .addCase(fetchScheduleRoutes.pending, (state, action) => {
        state.routeSearch.loading = true;
        state.routeSearch.error = null;
        state.routeSearch.filters = action.meta.arg ?? {};
      })
      .addCase(fetchScheduleRoutes.fulfilled, (state, action) => {
        state.routeSearch.items = action.payload.items;
        state.routeSearch.page = action.payload.page;
        state.routeSearch.limit = action.payload.limit;
        state.routeSearch.total = action.payload.total;
        state.routeSearch.pages = action.payload.pages;
        state.routeSearch.loading = false;
      })
      .addCase(fetchScheduleRoutes.rejected, (state, action) => {
        state.routeSearch.loading = false;
        state.routeSearch.error = String(
          action.payload ?? action.error.message ?? "Failed to search routes",
        );
      })
      .addCase(fetchNextLegOptions.pending, (state) => {
        state.nextLegOptions.loading = true;
        state.nextLegOptions.error = null;
      })
      .addCase(fetchNextLegOptions.fulfilled, (state, action) => {
        state.nextLegOptions.first_leg_id = action.payload.first_leg_id;
        state.nextLegOptions.connection_icao = action.payload.connection_icao;
        state.nextLegOptions.aircraft_type_matching =
          action.payload.aircraft_type_matching;
        state.nextLegOptions.items = action.payload.items;
        state.nextLegOptions.total = action.payload.total;
        state.nextLegOptions.loading = false;
      })
      .addCase(fetchNextLegOptions.rejected, (state, action) => {
        state.nextLegOptions.loading = false;
        state.nextLegOptions.error = String(
          action.payload ?? action.error.message ?? "Failed to fetch next-leg options",
        );
      });
  },
});

export default scheduleSlice.reducer;
