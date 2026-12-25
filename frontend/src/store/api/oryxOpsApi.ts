import {
  createApi,
  fetchBaseQuery,
  type BaseQueryFn,
  type FetchArgs,
  type FetchBaseQueryError,
} from "@reduxjs/toolkit/query/react";

import { BASE_URL } from "../../api/client";
import { logout } from "../slices/authSlice";

// Resolved against the page so `Request` also accepts it outside a browser (tests).
const rawBaseQuery = fetchBaseQuery({
  baseUrl: new URL(BASE_URL, window.location.origin).toString(),
  prepareHeaders: (headers, { getState }) => {
    const { token } = (getState() as { auth: { token: string | null } }).auth;
    if (token) headers.set("Authorization", `Bearer ${token}`);
    return headers;
  },
});

/** An expired session signs the pilot out, as the `api` client does. */
const baseQuery: BaseQueryFn<string | FetchArgs, unknown, FetchBaseQueryError> = async (
  args,
  api,
  extraOptions,
) => {
  const result = await rawBaseQuery(args, api, extraOptions);
  if (result.error?.status === 401) api.dispatch(logout());
  return result;
};

/** Base API for Phase 2+ server data. Add endpoints with `injectEndpoints`, one file per domain. */
export const oryxOpsApi = createApi({
  reducerPath: "oryxOpsApi",
  baseQuery,
  tagTypes: ["AvailableFleet", "ActiveBooking", "Telemetry", "ACARS", "GuardAlerts", "Schedules"],
  endpoints: () => ({}),
});
