import { oryxOpsApi } from "./oryxOpsApi";

export interface Airframe {
  registration: string;
  aircraftName: string | null;
  homeBase: string;
  /** Pilot who has claimed the aircraft. */
  currentPilotId: number | null;
}

interface AirframeOut {
  registration: string;
  aircraft_type_name: string | null;
  home_base: string;
  current_pilot_id: number | null;
}

export const fleetApi = oryxOpsApi.injectEndpoints({
  endpoints: (builder) => ({
    getAirframes: builder.query<Airframe[], void>({
      query: () => "/aircraft",
      transformResponse: (rows: AirframeOut[]) =>
        rows.map((row) => ({
          registration: row.registration,
          aircraftName: row.aircraft_type_name,
          homeBase: row.home_base,
          currentPilotId: row.current_pilot_id,
        })),
      // Claims change the pilot on an airframe, so it goes stale with the available fleet.
      providesTags: ["AvailableFleet"],
    }),

    getAvailableFleetCount: builder.query<number, void>({
      query: () => "/v1/fleet/available",
      transformResponse: (response: { count: number }) => response.count,
      providesTags: ["AvailableFleet"],
    }),
  }),
});

export const { useGetAirframesQuery, useGetAvailableFleetCountQuery } = fleetApi;
