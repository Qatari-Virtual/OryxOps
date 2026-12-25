import { createApi, fetchBaseQuery } from "@reduxjs/toolkit/query/react";
import { BASE_URL } from "../../api/client";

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

export const oryxOpsApi = createApi({
  reducerPath: "oryxOpsApi",
  baseQuery: fetchBaseQuery({
    baseUrl: resolveBaseUrl(BASE_URL),
    prepareHeaders: (headers, { getState }) => {
      const stateToken = (getState() as { auth?: { token?: string | null } })?.auth?.token;
      const token = stateToken || getStoredToken();
      if (token) {
        headers.set("Authorization", `Bearer ${token}`);
      }
      return headers;
    },
  }),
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
  ],
  endpoints: () => ({}),
});
