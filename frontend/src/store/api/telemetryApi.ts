import { oryxOpsApi } from "./oryxOpsApi";

export interface NetworkFlight {
  registration: string | null;
  destinationIcao: string | null;
  isActivelyFlying: boolean;
  /** Share of the great-circle distance covered, 0 to 100. */
  routeProgressPercent: number | null;
}

export interface NetworkSnapshot {
  activeFlightsCount: number | null;
  flights: NetworkFlight[];
}

interface LiveTelemetryResponse {
  active_flights_count: number | null;
  flights: {
    registration: string | null;
    destination_icao: string | null;
    is_actively_flying: boolean | null;
    route_progress_percent?: number | null;
  }[];
}

export const telemetryApi = oryxOpsApi.injectEndpoints({
  endpoints: (build) => ({
    getLiveTelemetry: build.query<NetworkSnapshot, void>({
      query: () => "/v1/telemetry/live",
      transformResponse: (response: LiveTelemetryResponse) => ({
        activeFlightsCount: response.active_flights_count,
        flights: response.flights.map((flight) => ({
          registration: flight.registration,
          destinationIcao: flight.destination_icao,
          isActivelyFlying: flight.is_actively_flying ?? false,
          routeProgressPercent: flight.route_progress_percent ?? null,
        })),
      }),
      providesTags: ["Telemetry"],
    }),
  }),
});

export const { useGetLiveTelemetryQuery } = telemetryApi;
