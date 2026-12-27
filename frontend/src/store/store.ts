import { configureStore } from "@reduxjs/toolkit";
import authReducer from "./slices/authSlice";
import groupReducer from "./slices/groupSlice";
import aircraftReducer from "./slices/aircraftSlice";
import scheduleReducer from "./slices/scheduleSlice";
import bookingReducer from "./slices/bookingSlice";
import transferReducer from "./slices/transferSlice";
import pilotReducer from "./slices/pilotSlice";
import discoveryReducer from "./slices/discoverySlice";
import adminReducer from "./slices/adminSlice";
import telemetryReducer from "./slices/telemetrySlice";
import guardReducer from "./slices/guardSlice";
import { oryxOpsApi } from "./api/oryxOpsApi";

export const store = configureStore({
  reducer: {
    auth: authReducer,
    group: groupReducer,
    aircraft: aircraftReducer,
    schedule: scheduleReducer,
    booking: bookingReducer,
    transfer: transferReducer,
    pilot: pilotReducer,
    discovery: discoveryReducer,
    admin: adminReducer,
    telemetry: telemetryReducer,
    guards: guardReducer,
    [oryxOpsApi.reducerPath]: oryxOpsApi.reducer,
  },
  middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(oryxOpsApi.middleware),
});

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
