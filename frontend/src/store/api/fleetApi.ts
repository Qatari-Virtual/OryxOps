import type { MyAssignment } from "@/types/ops";
import { oryxOpsApi } from "./oryxOpsApi";

/** `MyAssignmentResponse` of `GET /v1/fleet/my-assignment`. */
interface MyAssignmentResponse {
  linked: boolean;
  assignments: {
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
      scheduled_departure_utc?: string | null;
      takeoff_at?: string | null;
      stopped?: boolean;
    }[];
  }[];
}

function toMyAssignment({ linked, assignments }: MyAssignmentResponse): MyAssignment {
  return {
    linked,
    assignments: assignments.map((assignment) => ({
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
        scheduledDeparture: leg.scheduled_departure_utc ?? null,
        takeoffAt: leg.takeoff_at ?? null,
        stopped: leg.stopped ?? false,
      })),
    })),
  };
}

export type PirepStatus = "ready" | "filed" | "not_linked";

export interface PirepPilot {
  isYou: boolean;
  callsign: string | null;
  name: string | null;
  flightTime: string;
  multiplier: string;
  status: PirepStatus;
  similarPirep: boolean;
}

/** A completed flight of the pilot, with what would be filed for it. */
export interface PirepFlight {
  aircraftId: string;
  flightId: string;
  registration: string;
  departure: string | null;
  departureCity: string | null;
  departureCountry: string | null;
  arrival: string | null;
  arrivalCity: string | null;
  arrivalCountry: string | null;
  date: string;
  totalTime: string;
  blocker: "no_route" | "no_flight_time" | null;
  liftCheckOk: boolean;
  pilots: PirepPilot[];
}

export interface PirepResult {
  callsign: string | null;
  status: "filed" | "already_filed" | "not_linked" | "failed";
  flightTime: string;
  message: string | null;
}

interface PirepFlightsResponse {
  lift_check_ok?: boolean;
  flights: {
    aircraft_id: string;
    flight_id: string;
    registration: string;
    departure: string | null;
    departure_city?: string | null;
    departure_country?: string | null;
    arrival: string | null;
    arrival_city?: string | null;
    arrival_country?: string | null;
    date: string;
    total_time: string;
    blocker?: PirepFlight["blocker"];
    pilots: {
      is_you: boolean;
      callsign: string | null;
      name: string | null;
      flight_time: string;
      multiplier: string;
      status: PirepStatus;
      similar_pirep?: boolean;
    }[];
  }[];
}

function toPirepFlights({ flights, lift_check_ok }: PirepFlightsResponse): PirepFlight[] {
  return flights.map((flight) => ({
    aircraftId: flight.aircraft_id,
    flightId: flight.flight_id,
    registration: flight.registration,
    departure: flight.departure,
    departureCity: flight.departure_city ?? null,
    departureCountry: flight.departure_country ?? null,
    arrival: flight.arrival,
    arrivalCity: flight.arrival_city ?? null,
    arrivalCountry: flight.arrival_country ?? null,
    date: flight.date,
    totalTime: flight.total_time,
    blocker: flight.blocker ?? null,
    liftCheckOk: lift_check_ok ?? true,
    pilots: flight.pilots.map((pilot) => ({
      isYou: pilot.is_you,
      callsign: pilot.callsign,
      name: pilot.name,
      flightTime: pilot.flight_time,
      multiplier: pilot.multiplier,
      status: pilot.status,
      similarPirep: pilot.similar_pirep ?? false,
    })),
  }));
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
  scheduledDeparture?: string | null;
}

/** Legs that are claimed together. */
export interface OpenTrip {
  /** Crewed routes flown before this one. */
  flightsAhead: number;
  legs: OpenLeg[];
}

/** An aircraft with something to claim, as Available Fleet uses it. */
export interface OpenAircraft {
  registration: string;
  aircraftIcao: string | null;
  aircraftName: string | null;
  liveryName: string | null;
  category: string;
  isStopped: boolean;
  stoppedAtTod: boolean;
  stoppedSince: string | null;
  lastPilot: string | null;
  lastPilotAvatarUrl: string | null;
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
  scheduled_departure_utc?: string | null;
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
  scheduledDeparture: leg.scheduled_departure_utc ?? null,
});

export interface FlightPilot {
  callsign: string | null;
  name: string | null;
  avatarUrl: string | null;
  isYou: boolean;
}

export interface FleetFlight extends OpenLeg {
  /** The flight in the air now. */
  current: boolean;
  /** Percent of the route flown, on the flight in the air. */
  progressPercent: number | null;
  departurePosition?: Point | null;
  arrivalPosition?: Point | null;
  pilots: FlightPilot[];
}

/** `[longitude, latitude]` */
export type Point = [number, number];

/** One airborne aircraft of `GET /v1/fleet/paths`. */
export interface FlightPath {
  registration: string;
  plan: Point[];
  /** Flown since takeoff, ending at the aircraft. */
  flown?: Point[];
}

/** One aircraft of `GET /v1/fleet/live`. Times are ISO 8601 UTC. */
export interface FleetAircraft {
  registration: string;
  aircraftIcao: string | null;
  aircraftName: string | null;
  liveryName: string | null;
  manufacturer: string | null;
  category: string;
  state: "ground" | "flying" | "stopped";
  position: "hub" | "away" | "inbound" | "outbound" | "enroute" | "unknown";
  airport: { code: string; city: string | null; country: string | null } | null;
  latitude?: number | null;
  longitude?: number | null;
  altitude?: number | null;
  groundSpeed?: number | null;
  heading?: number | null;
  isHangared?: boolean;
  groundSince: string | null;
  stoppedSince: string | null;
  claimedSince: string | null;
  takeoffDeadlineAt: string | null;
  stoppedAtTod: boolean;
  lastPilot: string | null;
  lastPilotAvatarUrl: string | null;
  trips: OpenTrip[];
  /** Staff only: flights still to create. Null for everyone else. */
  schedulesNeeded: number | null;
  flights: FleetFlight[];
}

interface LiveFleetResponse {
  aircraft: {
    registration: string;
    aircraft_icao?: string | null;
    aircraft_name?: string | null;
    livery_name?: string | null;
    manufacturer?: string | null;
    category: string;
    state: FleetAircraft["state"];
    position: FleetAircraft["position"];
    airport?: { code: string; city?: string | null; country?: string | null } | null;
    latitude?: number | null;
    longitude?: number | null;
    altitude?: number | null;
    ground_speed?: number | null;
    heading?: number | null;
    is_hangared?: boolean;
    ground_since?: string | null;
    stopped_since?: string | null;
    claimed_since?: string | null;
    takeoff_deadline_at?: string | null;
    stopped_at_tod?: boolean;
    last_pilot?: string | null;
    last_pilot_avatar_url?: string | null;
    trips?: { flights_ahead?: number; legs: LegResponse[] }[];
    schedules_needed?: number | null;
    flights?: (LegResponse & {
      current?: boolean;
      progress_percent?: number | null;
      departure_position?: Point | null;
      arrival_position?: Point | null;
      pilots?: { callsign?: string | null; name?: string | null; avatar_url?: string | null; is_you?: boolean }[];
    })[];
  }[];
}

function toLiveFleet({ aircraft }: LiveFleetResponse): FleetAircraft[] {
  return aircraft.map((item) => ({
    registration: item.registration,
    aircraftIcao: item.aircraft_icao ?? null,
    aircraftName: item.aircraft_name ?? null,
    liveryName: item.livery_name ?? null,
    manufacturer: item.manufacturer ?? null,
    state: item.state,
    position: item.position,
    airport: item.airport
      ? { code: item.airport.code, city: item.airport.city ?? null, country: item.airport.country ?? null }
      : null,
    latitude: item.latitude ?? null,
    longitude: item.longitude ?? null,
    altitude: item.altitude ?? null,
    groundSpeed: item.ground_speed ?? null,
    heading: item.heading ?? null,
    isHangared: item.is_hangared ?? false,
    groundSince: item.ground_since ?? null,
    stoppedSince: item.stopped_since ?? null,
    claimedSince: item.claimed_since ?? null,
    takeoffDeadlineAt: item.takeoff_deadline_at ?? null,
    category: item.category,
    schedulesNeeded: item.schedules_needed ?? null,
    stoppedAtTod: item.stopped_at_tod ?? false,
    lastPilot: item.last_pilot ?? null,
    lastPilotAvatarUrl: item.last_pilot_avatar_url ?? null,
    trips: (item.trips ?? []).map((trip) => ({
      flightsAhead: trip.flights_ahead ?? 0,
      legs: trip.legs.map(toOpenLeg),
    })),
    flights: (item.flights ?? []).map((flight) => ({
      ...toOpenLeg(flight),
      current: flight.current ?? false,
      progressPercent: flight.progress_percent ?? null,
      departurePosition: flight.departure_position ?? null,
      arrivalPosition: flight.arrival_position ?? null,
      pilots: (flight.pilots ?? []).map((pilot) => ({
        callsign: pilot.callsign ?? null,
        name: pilot.name ?? null,
        avatarUrl: pilot.avatar_url ?? null,
        isYou: pilot.is_you ?? false,
      })),
    })),
  }));
}

/** What can be claimed: stopped flights first, then by flights ahead. */
export function openAircraft(fleet: FleetAircraft[]): OpenAircraft[] {
  return fleet
    .filter((item) => item.trips.length > 0)
    .map((item) => ({ ...item, isStopped: item.state === "stopped" }))
    .sort(
      (a, b) =>
        Number(b.isStopped) - Number(a.isStopped) ||
        a.trips[0].flightsAhead - b.trips[0].flightsAhead ||
        a.registration.localeCompare(b.registration),
    );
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
    getLiveFleet: build.query<FleetAircraft[], void>({
      query: () => "/v1/fleet/live",
      transformResponse: toLiveFleet,
      // A claim or release changes who holds what.
      providesTags: ["AvailableFleet", "ActiveBooking"],
    }),
    /** How many aircraft the pilot may hold, and the registrations that count now. */
    getBookingLimit: build.query<{ limit: number; held: string[] }, void>({
      query: () => "/v1/fleet/booking-limit",
      providesTags: ["ActiveBooking"],
    }),
    getFleetPaths: build.query<FlightPath[], void>({
      query: () => "/v1/fleet/paths",
      transformResponse: (data: { paths: FlightPath[] }) => data.paths,
    }),
    /** Staff only. The gateway refuses to do it twice within 30 seconds. */
    refreshFleet: build.mutation<{ refreshed: boolean; retryAfterSeconds: number }, void>({
      query: () => ({ url: "/v1/fleet/refresh", method: "POST" }),
      transformResponse: (data: { refreshed: boolean; retry_after_seconds: number }) => ({
        refreshed: data.refreshed,
        retryAfterSeconds: data.retry_after_seconds,
      }),
      invalidatesTags: (result) => (result?.refreshed ? ["AvailableFleet", "ActiveBooking"] : []),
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
    getPirepFlights: build.query<PirepFlight[], void>({
      query: () => "/v1/fleet/pireps",
      transformResponse: toPirepFlights,
      providesTags: ["Pirep"],
    }),
    filePirep: build.mutation<PirepResult[], { aircraftId: string; flightId: string }>({
      query: ({ aircraftId, flightId }) => ({
        url: "/v1/fleet/pireps",
        method: "POST",
        body: { aircraft_id: aircraftId, flight_id: flightId },
      }),
      transformResponse: ({ results }: { results: (Omit<PirepResult, "flightTime"> & { flight_time: string })[] }) =>
        results.map(({ callsign, status, flight_time, message }) => ({ callsign, status, flightTime: flight_time, message })),
      // Also after an error: a timed out filing may still have gone through.
      invalidatesTags: ["Pirep"],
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
  useGetPirepFlightsQuery,
  useFilePirepMutation,
  useGetLiveFleetQuery,
  useGetBookingLimitQuery,
  useGetFleetPathsQuery,
  useRefreshFleetMutation,
  useClaimAirframeMutation,
  useTakeOverFlightMutation,
  useReleaseAirframeMutation,
} = fleetApi;
