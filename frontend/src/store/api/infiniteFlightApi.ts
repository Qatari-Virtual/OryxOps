import { oryxOpsApi } from "./oryxOpsApi";

export interface IfAdmin {
  pilot_id: number;
  callsign: string | null;
  name: string | null;
  is_valid: boolean;
  is_pending: boolean;
  invalid_reason: string | null;
  expires_at: string | null;
  updated_at: string | null;
  cooldown_until: string | null;
  requests_last_minute: number;
}

export interface IfLoginStatus {
  you: number;
  valid_admins: number;
  effective_rpm_limit: number;
  requests_last_minute: number;
  admins: IfAdmin[];
}

export const HISTORY_RANGES = [
  ["30m", "30 min"],
  ["1h", "1 hour"],
  ["12h", "12 hours"],
  ["24h", "24 hours"],
  ["7d", "1 week"],
  ["30d", "1 month"],
  ["365d", "1 year"],
] as const;

export type HistoryRange = (typeof HISTORY_RANGES)[number][0];

export interface RequestHistory {
  range: string;
  bucket_seconds: number;
  recorded_since: string | null;
  points: { start: string; requests: number; peak: number }[];
}

const BASE = "/v1/admin/infinite-flight";

export const infiniteFlightApi = oryxOpsApi.enhanceEndpoints({ addTagTypes: ["IfLogins"] }).injectEndpoints({
  endpoints: (builder) => ({
    getIfLogins: builder.query<IfLoginStatus, void>({
      query: () => `${BASE}/status`,
      providesTags: ["IfLogins"],
    }),
    getIfRequestHistory: builder.query<RequestHistory, HistoryRange>({
      query: (range) => `${BASE}/history?range=${range}`,
    }),
    startIfLogin: builder.mutation<{ authorization_url: string }, void>({
      query: () => ({ url: `${BASE}/login`, method: "POST" }),
    }),
    completeIfLogin: builder.mutation<{ connected: boolean }, { code: string; state: string }>({
      query: (body) => ({ url: `${BASE}/callback`, method: "POST", body }),
      invalidatesTags: ["IfLogins"],
    }),
  }),
});

export const { useGetIfLoginsQuery, useGetIfRequestHistoryQuery, useStartIfLoginMutation, useCompleteIfLoginMutation } = infiniteFlightApi;

/** What the server said went wrong. */
export function errorText(error: unknown): string {
  const data = (error as { data?: { detail?: unknown } } | undefined)?.data;
  return typeof data?.detail === "string" ? data.detail : "Something went wrong. Try again.";
}
