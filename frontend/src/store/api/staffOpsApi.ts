/** The Staff Operations Board of `GET /v1/staff/operations` (docs/staff-operations-spec.md). */

import { oryxOpsApi } from "./oryxOpsApi";

/** Flag keys in urgency order; the server sends rows already sorted. */
export const STAFF_FLAGS = ["stopped", "chain_broken", "no_routes", "needs_bookings", "few_routes"] as const;
export type StaffFlag = (typeof STAFF_FLAGS)[number];

export interface StaffLeg {
  scheduleId: string | null;
  flightNumber: string | null;
  departure: string;
  arrival: string;
  departureCity: string | null;
  departureCountry: string | null;
  arrivalCity: string | null;
  arrivalCountry: string | null;
  crew: string[];
  /** ISO 8601 UTC, timed legs only (OryxGate #107). */
  scheduledDeparture: string | null;
}

export interface StaffTodayLeg extends StaffLeg {
  registration: string;
  scheduledDeparture: string;
  needsBookings: boolean;
}

export interface StaffAircraft {
  registration: string;
  aircraftIcao: string | null;
  aircraftName: string | null;
  liveryName: string | null;
  manufacturer: string | null;
  category: string;
  state: string;
  position: string;
  airport: { code: string; city: string | null; country: string | null } | null;
  isHangared: boolean;
  openLegs: number;
  claimedLegs: number;
  crew: string[];
  nextLeg: StaffLeg | null;
  flags: StaffFlag[];
  daysSinceLastPirep: number | null;
}

export interface StaffSummary {
  aircraftTotal: number;
  available: number;
  flying: number;
  stopped: number;
  withoutRoutes: number;
  openLegs: number;
  claimedLegs: number;
}

export interface StaffOperations {
  summary: StaffSummary;
  aircraft: StaffAircraft[];
  todayLegs: StaffTodayLeg[];
}

interface StaffLegOut {
  schedule_id: string | null;
  flight_number: string | null;
  departure: string;
  arrival: string;
  departure_city: string | null;
  departure_country: string | null;
  arrival_city: string | null;
  arrival_country: string | null;
  crew: string[];
  scheduled_departure: string | null;
}

function toLeg(leg: StaffLegOut): StaffLeg {
  return {
    scheduleId: leg.schedule_id,
    flightNumber: leg.flight_number,
    departure: leg.departure,
    arrival: leg.arrival,
    departureCity: leg.departure_city,
    departureCountry: leg.departure_country,
    arrivalCity: leg.arrival_city,
    arrivalCountry: leg.arrival_country,
    crew: leg.crew ?? [],
    scheduledDeparture: leg.scheduled_departure,
  };
}

interface StaffAircraftOut {
  registration: string;
  aircraft_icao: string | null;
  aircraft_name: string | null;
  livery_name: string | null;
  manufacturer: string | null;
  category: string;
  state: string;
  position: string;
  airport: { code: string; city: string | null; country: string | null } | null;
  is_hangared: boolean;
  open_legs: number;
  claimed_legs: number;
  crew: string[];
  next_leg: StaffLegOut | null;
  flags: StaffFlag[];
  days_since_last_pirep: number | null;
}

interface StaffOperationsResponse {
  summary: {
    aircraft_total: number;
    available: number;
    flying: number;
    stopped: number;
    without_routes: number;
    open_legs: number;
    claimed_legs: number;
  };
  aircraft: StaffAircraftOut[];
  today_legs: (StaffLegOut & {
    registration: string;
    scheduled_departure: string;
    needs_bookings: boolean;
  })[];
}

function toOperations(response: StaffOperationsResponse): StaffOperations {
  return {
    summary: {
      aircraftTotal: response.summary.aircraft_total,
      available: response.summary.available,
      flying: response.summary.flying,
      stopped: response.summary.stopped,
      withoutRoutes: response.summary.without_routes,
      openLegs: response.summary.open_legs,
      claimedLegs: response.summary.claimed_legs,
    },
    aircraft: response.aircraft.map((item) => ({
      registration: item.registration,
      aircraftIcao: item.aircraft_icao,
      aircraftName: item.aircraft_name,
      liveryName: item.livery_name,
      manufacturer: item.manufacturer,
      category: item.category,
      state: item.state,
      position: item.position,
      airport: item.airport,
      isHangared: item.is_hangared,
      openLegs: item.open_legs,
      claimedLegs: item.claimed_legs,
      crew: item.crew ?? [],
      nextLeg: item.next_leg ? toLeg(item.next_leg) : null,
      flags: item.flags ?? [],
      daysSinceLastPirep: item.days_since_last_pirep,
    })),
    todayLegs: response.today_legs.map((leg) => ({
      ...toLeg(leg),
      registration: leg.registration,
      scheduledDeparture: leg.scheduled_departure,
      needsBookings: leg.needs_bookings,
    })),
  };
}

export const staffOpsApi = oryxOpsApi.injectEndpoints({
  endpoints: (builder) => ({
    getStaffOperations: builder.query<StaffOperations, void>({
      query: () => "/v1/staff/operations",
      transformResponse: toOperations,
      providesTags: ["StaffOperations"],
    }),
  }),
});

export const { useGetStaffOperationsQuery } = staffOpsApi;
