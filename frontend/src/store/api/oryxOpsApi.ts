import {
  createApi,
  fetchBaseQuery,
  type BaseQueryFn,
  type FetchArgs,
  type FetchBaseQueryError,
} from "@reduxjs/toolkit/query/react";
import { logout } from "../slices/authSlice";

const API_BASE_URL = import.meta.env.VITE_API_URL || "/api";

function getStoredToken(): string | null {
  if (typeof localStorage === "undefined") return null;
  const token = localStorage.getItem("token");
  if (!token || token === "undefined" || token === "null") {
    return null;
  }
  return token;
}

/**
 * Strips `undefined`, `null`, and empty-string fields before passing query params
 * to `fetchBaseQuery` so optional filters never serialize as `?search=undefined`.
 */
export function cleanQueryParams(
  params?: object | void,
): Record<string, string | number | boolean> | undefined {
  if (!params) return undefined;
  const cleaned: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") {
      cleaned[key] = value as string | number | boolean;
    }
  }
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

function resolveBaseUrl(baseUrl: string): string {
  if (/^https?:\/\//i.test(baseUrl)) {
    return baseUrl;
  }
  if (
    typeof window !== "undefined" &&
    window.location?.origin &&
    window.location.origin !== "null"
  ) {
    return `${window.location.origin}${baseUrl.startsWith("/") ? "" : "/"}${baseUrl}`;
  }
  return `http://localhost${baseUrl.startsWith("/") ? "" : "/"}${baseUrl}`;
}

const rawBaseQuery = fetchBaseQuery({
  baseUrl: resolveBaseUrl(API_BASE_URL),
  prepareHeaders: (headers, { getState }) => {
    const stateToken = (getState() as { auth?: { token?: string | null } })?.auth?.token;
    const token = stateToken || getStoredToken();
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }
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

export const oryxOpsApi = createApi({
  reducerPath: "oryxOpsApi",
  baseQuery,
  tagTypes: [
    "AvailableFleet",
    "ActiveBooking",
    "Telemetry",
    "ACARS",
    "GuardAlerts",
    "Schedules",
    "CargoFleet",
    "CargoWarehouse",
    "CargoDeck",
    "CargoManifest",
    "CargoAdmin",
    "StaffOperations",
    "StaffPlanner",
    "Pirep",
    "VipBoard",
    "VipFleet",
    "VipAssignment",
    "VipAdmin",
  ],
  endpoints: () => ({}),
});
