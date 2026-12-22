import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import { ApiError, api } from "../../api/client";

export interface GuardAlertItem {
  alert_id: string;
  alert_type: string;
  aircraft_id: string;
  registration: string;
  pilot_id: number | null;
  pilot_callsign: string | null;
  status: string;
  escalates_at: string | null;
  seconds_remaining: number;
  last_reminded_at: string | null;
}

export interface GuardAlertsResponse {
  count: number;
  alerts: GuardAlertItem[];
}

export interface RemindResponse {
  alert_id: string;
  sent: boolean;
  reminded_at: string;
  cooldown_seconds: number;
}

export interface ForceReleaseResponse {
  alert_id: string;
  aircraft_id: string;
  registration: string;
  status: string;
  released_at: string;
  released_by: number;
}

interface GuardState {
  alerts: GuardAlertItem[];
  loading: boolean;
  error: string | null;
  remindLoading: boolean;
  remindError: string | null;
  remindThrottled: boolean;
  releaseLoading: boolean;
  releaseError: string | null;
}

const initialState: GuardState = {
  alerts: [],
  loading: false,
  error: null,
  remindLoading: false,
  remindError: null,
  remindThrottled: false,
  releaseLoading: false,
  releaseError: null,
};

export const fetchGuardAlerts = createAsyncThunk("guards/fetchAlerts", () =>
  api.get<GuardAlertsResponse>("/v1/guards/alerts"),
);

export const sendPilotReminder = createAsyncThunk<
  RemindResponse,
  string,
  { rejectValue: { message: string; throttled: boolean } }
>("guards/sendReminder", async (alertId, { rejectWithValue }) => {
  try {
    return await api.post<RemindResponse>(
      `/v1/guards/${encodeURIComponent(alertId)}/remind`,
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to send reminder";
    const throttled = err instanceof ApiError && err.status === 429;
    return rejectWithValue({ message, throttled });
  }
});

export const forceReleaseAirframe = createAsyncThunk<
  ForceReleaseResponse,
  string,
  { rejectValue: string }
>("guards/forceRelease", async (alertId, { rejectWithValue }) => {
  try {
    return await api.post<ForceReleaseResponse>(
      `/v1/guards/${encodeURIComponent(alertId)}/force-release`,
    );
  } catch (err) {
    return rejectWithValue(
      err instanceof Error ? err.message : "Failed to force-release airframe",
    );
  }
});

const guardSlice = createSlice({
  name: "guards",
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(fetchGuardAlerts.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchGuardAlerts.fulfilled, (state, action) => {
        state.loading = false;
        state.alerts = action.payload.alerts;
      })
      .addCase(fetchGuardAlerts.rejected, (state, action) => {
        state.loading = false;
        state.error = action.error.message ?? "Failed to load guard alerts";
      })
      .addCase(sendPilotReminder.pending, (state) => {
        state.remindLoading = true;
        state.remindError = null;
        state.remindThrottled = false;
      })
      .addCase(sendPilotReminder.fulfilled, (state, action) => {
        state.remindLoading = false;
        state.remindThrottled = false;
        const alert = state.alerts.find((a) => a.alert_id === action.payload.alert_id);
        if (alert) {
          alert.last_reminded_at = action.payload.reminded_at;
        }
      })
      .addCase(sendPilotReminder.rejected, (state, action) => {
        state.remindLoading = false;
        if (action.payload) {
          state.remindError = action.payload.message;
          state.remindThrottled = action.payload.throttled;
        } else {
          state.remindError = action.error.message ?? "Failed to send reminder";
          state.remindThrottled = false;
        }
      })
      .addCase(forceReleaseAirframe.pending, (state) => {
        state.releaseLoading = true;
        state.releaseError = null;
      })
      .addCase(forceReleaseAirframe.fulfilled, (state, action) => {
        state.releaseLoading = false;
        state.alerts = state.alerts.filter(
          (a) => a.alert_id !== action.payload.alert_id,
        );
      })
      .addCase(forceReleaseAirframe.rejected, (state, action) => {
        state.releaseLoading = false;
        state.releaseError =
          action.payload ?? action.error.message ?? "Failed to force-release airframe";
      });
  },
});

export default guardSlice.reducer;
