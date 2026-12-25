import type { MyAssignment } from "@/types/ops";
import { oryxOpsApi } from "./oryxOpsApi";

/** `MyAssignmentResponse` of `GET /v1/fleet/my-assignment`. */
interface MyAssignmentResponse {
  linked: boolean;
  assignment: {
    registration: string;
    aircraft_icao?: string | null;
    aircraft_name?: string | null;
    livery_name?: string | null;
    legs: {
      schedule_id: string | null;
      callsign: string | null;
      origin_icao: string | null;
      destination_icao: string | null;
      origin_city?: string | null;
      origin_country?: string | null;
      destination_city?: string | null;
      destination_country?: string | null;
      duration_seconds?: number | null;
    }[];
  } | null;
}

function toMyAssignment({ linked, assignment }: MyAssignmentResponse): MyAssignment {
  return {
    linked,
    assignment: assignment && {
      registration: assignment.registration,
      aircraftIcao: assignment.aircraft_icao ?? null,
      aircraftName: assignment.aircraft_name ?? null,
      liveryName: assignment.livery_name ?? null,
      legs: assignment.legs.map((leg) => ({
        scheduleId: leg.schedule_id,
        callsign: leg.callsign,
        departure: leg.origin_icao ?? "----",
        arrival: leg.destination_icao ?? "----",
        departureCity: leg.origin_city ?? null,
        departureCountry: leg.origin_country ?? null,
        arrivalCity: leg.destination_city ?? null,
        arrivalCountry: leg.destination_country ?? null,
        durationSeconds: leg.duration_seconds ?? null,
      })),
    },
  };
}

export const fleetApi = oryxOpsApi.injectEndpoints({
  endpoints: (build) => ({
    /** The live Infinite Flight crew assignment, not OryxOps bookings. */
    getMyAssignment: build.query<MyAssignment, number>({
      // The pilot id only keys the cache; the server reads it from the token.
      query: () => "/v1/fleet/my-assignment",
      transformResponse: toMyAssignment,
      providesTags: ["ActiveBooking"],
    }),
  }),
});

export const { useGetMyAssignmentQuery } = fleetApi;
