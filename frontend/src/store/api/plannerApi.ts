/** The Schedule Planner of `/v1/staff/planner` (docs/staff-operations-spec.md section 5). */

import { oryxOpsApi } from "./oryxOpsApi";

interface Places {
  departure: string;
  arrival: string;
  departure_city: string | null;
  departure_country: string | null;
  arrival_city: string | null;
  arrival_country: string | null;
}

export interface PlannerLeg extends Places {
  schedule_id: string;
  flight_number: string | null;
  scheduled_departure: string | null;
  scheduled_arrival: string | null;
  crew: string[];
  open: boolean;
}

export interface PlannerRoute extends Places {
  id: number;
  flight_numbers: string[];
  /** Seconds. */
  duration: number;
  codeshare: boolean;
  featured: boolean;
  times_flown: number;
  last_flown: string | null;
}

export interface Planner {
  aircraft: {
    registration: string;
    aircraft_name: string | null;
    aircraft_icao: string | null;
    state: string;
    airport: string | null;
    hubs: string[];
  };
  queue: PlannerLeg[];
  routes: PlannerRoute[];
}

export interface PublishRequest {
  registration: string;
  known_schedule_ids: string[];
  legs: { route_id: number; callsign: string; departure_utc: string | null }[];
}

export interface PublishResult {
  legs: {
    index: number;
    status: "created" | "already_there" | "failed";
    schedule_id: string | null;
    detail: string | null;
  }[];
  warnings: string[];
}

const base = (registration: string) => `/v1/staff/planner/${encodeURIComponent(registration)}`;
const leg = (registration: string, id: string) => `${base(registration)}/legs/${encodeURIComponent(id)}`;
const CHANGED = ["StaffPlanner", "StaffOperations"] as const;

export const plannerApi = oryxOpsApi.injectEndpoints({
  endpoints: (builder) => ({
    getPlanner: builder.query<Planner, string>({
      query: base,
      providesTags: ["StaffPlanner"],
    }),
    publishLegs: builder.mutation<PublishResult, PublishRequest>({
      query: ({ registration, ...body }) => ({ url: `${base(registration)}/legs`, method: "POST", body }),
      // A timed-out publish may still have added legs, so read the queue again either way.
      invalidatesTags: [...CHANGED],
    }),
    setLegTimes: builder.mutation<
      void,
      { registration: string; scheduleId: string; departure_utc: string | null; arrival_utc: string | null }
    >({
      query: ({ registration, scheduleId, ...body }) => ({
        url: leg(registration, scheduleId),
        method: "PUT",
        body,
      }),
      invalidatesTags: [...CHANGED],
    }),
    moveLegUp: builder.mutation<void, { registration: string; scheduleId: string }>({
      query: ({ registration, scheduleId }) => ({
        url: `${leg(registration, scheduleId)}/move-up`,
        method: "POST",
      }),
      invalidatesTags: [...CHANGED],
    }),
    deleteLeg: builder.mutation<void, { registration: string; scheduleId: string }>({
      query: ({ registration, scheduleId }) => ({ url: leg(registration, scheduleId), method: "DELETE" }),
      invalidatesTags: [...CHANGED],
    }),
  }),
});

export const {
  useGetPlannerQuery,
  usePublishLegsMutation,
  useSetLegTimesMutation,
  useMoveLegUpMutation,
  useDeleteLegMutation,
} = plannerApi;
