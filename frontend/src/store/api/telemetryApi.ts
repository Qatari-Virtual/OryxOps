import { oryxOpsApi } from "./oryxOpsApi";

interface LiveTelemetryOut {
  active_flights_count: number | null;
  flights: { is_actively_flying: boolean | null }[];
}

export const telemetryApi = oryxOpsApi.injectEndpoints({
  endpoints: (builder) => ({
    getActiveFlightCount: builder.query<number, void>({
      query: () => "/v1/telemetry/live",
      transformResponse: ({ active_flights_count, flights }: LiveTelemetryOut) =>
        active_flights_count ?? flights.filter((flight) => flight.is_actively_flying).length,
      providesTags: ["Telemetry"],
    }),
  }),
});

export const { useGetActiveFlightCountQuery } = telemetryApi;
