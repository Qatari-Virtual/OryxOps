import { bookingsApi } from "./bookingsApi";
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

export interface ReleaseAirframeArgs {
  registration: string;
  pilotId: number;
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

    releaseAirframe: builder.mutation<void, ReleaseAirframeArgs>({
      query: ({ registration }) => ({
        url: `/v1/fleet/${encodeURIComponent(registration)}/release`,
        method: "POST",
      }),
      transformResponse: () => undefined,
      // Clear the caches right away, so the card does not pass through "claimed, not booked"
      // while the two refetches finish at different times.
      onQueryStarted: async ({ registration, pilotId }, { dispatch, queryFulfilled }) => {
        try {
          await queryFulfilled;
        } catch {
          return;
        }
        dispatch(
          fleetApi.util.updateQueryData("getAirframes", undefined, (airframes) => {
            const released = airframes.find((item) => item.registration === registration);
            if (released) released.currentPilotId = null;
          }),
        );
        dispatch(
          bookingsApi.util.updateQueryData("getPilotBookings", pilotId, (bookings) => {
            if (bookings.activeBooking?.registration === registration) {
              bookings.activeBooking = null;
            }
          }),
        );
      },
      // Also after an error: a 404 from OryxGate still clears the local claim.
      invalidatesTags: () => ["ActiveBooking", "AvailableFleet"],
    }),
  }),
});

export const {
  useGetAirframesQuery,
  useGetAvailableFleetCountQuery,
  useReleaseAirframeMutation,
} = fleetApi;
