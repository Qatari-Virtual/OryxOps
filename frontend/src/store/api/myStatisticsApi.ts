/** The signed-in pilot's own figures (docs/my-statistics-spec.md). */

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

export interface MyStatistics {
  flights: number;
  credited_hours: number;
  average_hours: number;
  fuel_used: number;
  airports: number;
  routes: number;
  top_routes: { departure: string; arrival: string; flights: number; return_flights: number }[];
  top_aircraft: NamedCount[];
  top_airports: NamedCount[];
  top_registrations: NamedCount[];
  longest: FlightRecord | null;
  shortest: FlightRecord | null;
  months: { month: string; flights: number; credited_hours: number }[];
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
