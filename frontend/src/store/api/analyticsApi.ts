/** Figures of `/v1/staff/stats` for the analytics pages (docs/staff-operations-spec.md section 6). */

import { cleanQueryParams, oryxOpsApi } from "./oryxOpsApi";

export type Source = "pireps" | "if_flight_log";

export interface StatsQuery {
  period: string;
  from?: string;
  to?: string;
  airport?: string;
  operation?: string;
  codeshare?: string;
  aircraft_type_id?: string;
  source?: Source;
  order_by?: string;
  page_size?: number;
}

export interface Envelope<T> {
  source: Source;
  source_label: string;
  data_starts_on: string | null;
  complete: boolean;
  fetched_at: string | null;
  expires_at?: string | null;
  missing_aircraft?: { registration: string | null; reason: string }[];
  total: number;
  period: { start: string; end: string };
  items: T[];
}

/** Hours are `credited_hours` from PIREPs and `block_hours` from the flight log. */
interface Hours {
  credited_hours?: number | null;
  block_hours?: number | null;
  prev_credited_hours?: number | null;
  prev_block_hours?: number | null;
}

export const hoursOf = (item: Hours) => item.block_hours ?? item.credited_hours ?? null;
export const prevHoursOf = (item: Hours) => item.prev_block_hours ?? item.prev_credited_hours ?? null;

export interface RouteRank extends Hours {
  departure: string;
  arrival: string;
  flights: number;
  return_flights: number;
  pilots: number;
  prev_flights: number | null;
}

export interface RouteGap extends Hours {
  route_id: number;
  fltnum: string | null;
  departure: string;
  arrival: string;
  flights: number;
  ever_flown: boolean;
}

export interface DayRow extends Hours {
  date: string;
  flights: number;
  prev_flights: number | null;
}

export interface PilotRank extends Hours {
  pilot_id: number;
  callsign: string | null;
  name: string | null;
  flights: number;
  routes: number;
  aircraft_types: number;
  prev_flights: number | null;
  newly_active: boolean | null;
}

export interface AircraftRank extends Hours {
  registration: string;
  aircraft_type_name: string | null;
  flights: number | null;
  pilots: number | null;
  days_idle: number | null;
  partial?: boolean;
}

export interface AircraftDays {
  registration: string;
  aircraft_type_id?: number;
  aircraft_type_name?: string | null;
  days: (Hours & { date: string; flights: number | null })[] | null;
}

export interface WeekdayHour {
  weekday: number;
  hour: number;
  departures: number;
  arrivals: number;
}

export interface MapRoute {
  departure: string;
  arrival: string;
  flights: number;
  return_flights: number;
  /** `[longitude, latitude]` */
  from: [number, number];
  to: [number, number];
}

export interface RouteMapData {
  items: MapRoute[];
  total: number;
  complete: boolean;
  expires_at: string | null;
}

export interface RouteDetail {
  history: { date: string; flights: number }[];
  aircraft_types: { name: string; flights: number }[];
  pilots: { callsign: string | null; name: string | null; flights: number }[];
}

export interface PilotDetail {
  callsign: string | null;
  name: string | null;
  days: { date: string; flights: number; credited_hours: number }[];
  routes: { departure: string; arrival: string; flights: number; return_flights: number }[];
  aircraft_types: { name: string; flights: number }[];
}

export interface InactivePilot {
  pilot_id: number;
  callsign: string | null;
  name: string | null;
  prev_flights: number;
  prev_credited_hours: number;
}

export interface AircraftFlights {
  registration: string;
  fetched_at: string;
  expires_at?: string;
  flights: {
    departure: string | null;
    arrival: string | null;
    departed_at: string | null;
    block_hours: number | null;
    pilots: { callsign: string; block_hours: number }[];
  }[];
}

const stats = (path: string, query: object) => ({
  url: `/v1/staff/stats/${path}`,
  params: cleanQueryParams(query),
});

export const analyticsApi = oryxOpsApi.injectEndpoints({
  endpoints: (builder) => {
    // Infinite Flight figures may not outlive the page that asked for them.
    const figure = <T>(path: string) =>
      builder.query<Envelope<T>, StatsQuery>({
        query: (query) => stats(path, query),
        keepUnusedDataFor: 0,
      });
    return {
      getRouteRanking: figure<RouteRank>("routes/ranking"),
      getRouteGaps: figure<RouteGap>("routes/gaps"),
      getFlightsPerDay: figure<DayRow>("flights-per-day"),
      getPilotLeaderboard: figure<PilotRank>("pilots/leaderboard"),
      getUtilisation: figure<AircraftRank>("aircraft/utilisation"),
      getAircraftByDay: figure<AircraftDays>("aircraft/by-day"),
      getWeekdayHours: figure<WeekdayHour>("weekday-hours"),
      getAircraftTypes: builder.query<{ items: { id: number; name: string }[] }, void>({
        query: () => "/v1/staff/stats/aircraft-types",
      }),
      getAirportWeekday: builder.query<{ items: { airport: string; weekdays: number[] }[] }, StatsQuery>({
        query: (query) => stats("routes/airport-weekday", query),
      }),
      getRouteMap: builder.query<RouteMapData, StatsQuery & { hour_from?: string; hour_to?: string }>({
        query: (query) => stats("routes/map", query),
        keepUnusedDataFor: 0,
      }),
      getRouteDetail: builder.query<RouteDetail, StatsQuery & { departure: string; arrival: string }>({
        query: (query) => stats("routes/detail", query),
      }),
      getInactivePilots: builder.query<{ items: InactivePilot[] }, StatsQuery>({
        query: (query) => stats("pilots/inactive", query),
      }),
      getPilotDetail: builder.query<PilotDetail, StatsQuery & { pilotId: number }>({
        query: ({ pilotId, ...query }) => stats(`pilots/${pilotId}/detail`, query),
      }),
      getPirepAircraftDays: builder.query<{ items: AircraftDays[] }, StatsQuery>({
        query: (query) => stats("aircraft/pirep-days", query),
      }),
      getAircraftFlights: builder.query<AircraftFlights, string>({
        query: (registration) => `/v1/staff/stats/aircraft/${encodeURIComponent(registration)}/flights`,
        keepUnusedDataFor: 0,
      }),
      getRouteAircraft: builder.query<{ items: string[] }, { departure: string; arrival: string }>({
        query: (params) => ({ url: "/v1/staff/planner/route-aircraft", params }),
      }),
    };
  },
});

export const {
  useGetRouteRankingQuery,
  useGetRouteGapsQuery,
  useGetFlightsPerDayQuery,
  useGetPilotLeaderboardQuery,
  useGetUtilisationQuery,
  useGetAircraftByDayQuery,
  useGetWeekdayHoursQuery,
  useGetAircraftTypesQuery,
  useGetAirportWeekdayQuery,
  useGetRouteDetailQuery,
  useGetRouteMapQuery,
  useGetInactivePilotsQuery,
  useGetPilotDetailQuery,
  useGetPirepAircraftDaysQuery,
  useGetAircraftFlightsQuery,
  useGetRouteAircraftQuery,
} = analyticsApi;
