/** The signed-in pilot's own figures (docs/my-statistics-spec.md). */

import type { ActivityDay } from "@/lib/activity";
import { oryxOpsApi } from "./oryxOpsApi";

export interface NamedCount {
  name: string;
  flights: number;
}

export interface FlightRecord {
  departure: string;
  arrival: string;
  date: string | null;
  hours: number;
}

/** Only `linked` is sent when the Infinite Flight account is not linked. */
export interface MyStatistics {
  linked: boolean;
  complete: boolean;
  expires_at: string | null;
  flights: number;
  hours: number;
  average_hours: number;
  airports: number;
  routes: number;
  aircraft_types: number;
  top_routes: { departure: string; arrival: string; flights: number; return_flights: number }[];
  top_aircraft: NamedCount[];
  top_airports: NamedCount[];
  top_registrations: NamedCount[];
  longest: FlightRecord | null;
  shortest: FlightRecord | null;
  months: { month: string; flights: number; hours: number }[];
  days: ActivityDay[];
  /** Departures by UTC hour, 0 to 23. */
  departure_hours: number[];
}

export const myStatisticsApi = oryxOpsApi.injectEndpoints({
  endpoints: (builder) => ({
    getMyStatistics: builder.query<MyStatistics, string>({
      query: (period) => ({ url: "/v1/me/statistics", params: { period } }),
      // Personal figures: nothing is kept for whoever signs in next.
      keepUnusedDataFor: 0,
    }),
  }),
});

export const { useGetMyStatisticsQuery } = myStatisticsApi;
