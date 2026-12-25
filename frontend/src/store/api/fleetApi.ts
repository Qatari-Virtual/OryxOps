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
    takeoff_deadline_at?: string | null;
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
      takeoff_at?: string | null;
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
      takeoffDeadlineAt: assignment.takeoff_deadline_at ?? null,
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
        takeoffAt: leg.takeoff_at ?? null,
      })),
    },
  };
}

export interface OpenLeg {
  scheduleId: string | null;
  flightNumber: string | null;
  departure: string;
  arrival: string;
  departureCity: string | null;
  departureCountry: string | null;
  arrivalCity: string | null;
  arrivalCountry: string | null;
  durationSeconds: number | null;
}

/** Legs that are claimed together. */
export interface OpenTrip {
  /** Crewed routes flown before this one. */
  flightsAhead: number;
  legs: OpenLeg[];
}

/** One aircraft of `GET /v1/fleet/available`, as the Fleet page uses it. */
export interface OpenAircraft {
  registration: string;
  aircraftIcao: string | null;
  aircraftName: string | null;
  liveryName: string | null;
  category: string;
  isStopped: boolean;
  stoppedAtTod: boolean;
  stoppedFor: string | null;
  lastPilot: string | null;
  trips: OpenTrip[];
}

interface LegResponse {
  schedule_id?: string | null;
  flight_number?: string | null;
  departure: string;
  arrival: string;
  departure_city?: string | null;
  departure_country?: string | null;
  arrival_city?: string | null;
  arrival_country?: string | null;
  duration_seconds?: number | null;
}

interface AvailableFleetResponse {
  aircraft: {
    registration: string;
    aircraft_icao?: string | null;
    aircraft_name?: string | null;
    livery_name?: string | null;
    category: string;
    is_stopped?: boolean;
    stopped_at_tod?: boolean;
    stopped_for?: string | null;
    last_pilot?: string | null;
    trips?: { flights_ahead?: number; legs: LegResponse[] }[];
  }[];
}

const toOpenLeg = (leg: LegResponse): OpenLeg => ({
  scheduleId: leg.schedule_id ?? null,
  flightNumber: leg.flight_number ?? null,
  departure: leg.departure,
  arrival: leg.arrival,
  departureCity: leg.departure_city ?? null,
  departureCountry: leg.departure_country ?? null,
  arrivalCity: leg.arrival_city ?? null,
  arrivalCountry: leg.arrival_country ?? null,
  durationSeconds: leg.duration_seconds ?? null,
});

function toOpenAircraft({ aircraft }: AvailableFleetResponse): OpenAircraft[] {
  return aircraft.map((item) => ({
    registration: item.registration,
    aircraftIcao: item.aircraft_icao ?? null,
    aircraftName: item.aircraft_name ?? null,
    liveryName: item.livery_name ?? null,
    category: item.category,
    isStopped: item.is_stopped ?? false,
    stoppedAtTod: item.stopped_at_tod ?? false,
    stoppedFor: item.stopped_for ?? null,
    lastPilot: item.last_pilot ?? null,
    trips: (item.trips ?? []).map((trip) => ({
      flightsAhead: trip.flights_ahead ?? 0,
      legs: trip.legs.map(toOpenLeg),
    })),
  }));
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
    getAvailableFleet: build.query<OpenAircraft[], void>({
      query: () => "/v1/fleet/available",
      transformResponse: toOpenAircraft,
      providesTags: ["AvailableFleet"],
    }),
    claimAirframe: build.mutation<void, { registration: string; scheduleIds: string[] }>({
      query: ({ registration, scheduleIds }) => ({
        url: `/v1/fleet/${encodeURIComponent(registration)}/claim`,
        method: "POST",
        body: { schedule_ids: scheduleIds },
      }),
      transformResponse: () => undefined,
      // Not after a failure: the panel stays so it can say what happened.
      invalidatesTags: (_result, error) => (error ? [] : ["AvailableFleet", "ActiveBooking"]),
    }),
    takeOverFlight: build.mutation<void, string>({
      query: (registration) => ({
        url: `/v1/fleet/${encodeURIComponent(registration)}/takeover`,
        method: "POST",
      }),
      transformResponse: () => undefined,
      invalidatesTags: (_result, error) => (error ? [] : ["AvailableFleet", "ActiveBooking"]),
    }),
    releaseAirframe: build.mutation<void, { registration: string; pilotId: number }>({
      query: ({ registration }) => ({
        url: `/v1/fleet/${encodeURIComponent(registration)}/release`,
        method: "POST",
      }),
      transformResponse: () => undefined,
      // Also after an error: a 404 from OryxGate still clears the local claim.
      invalidatesTags: () => ["ActiveBooking", "AvailableFleet"],
    }),
  }),
});

export const {
  useGetMyAssignmentQuery,
  useGetAvailableFleetQuery,
  useClaimAirframeMutation,
  useTakeOverFlightMutation,
  useReleaseAirframeMutation,
} = fleetApi;
