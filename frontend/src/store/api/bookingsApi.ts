import { oryxOpsApi } from "./oryxOpsApi";
import type { Booking } from "../slices/bookingSlice";
import { calculatePilotBookingHours } from "../../utils/pilotHours";
import type { ActiveBooking, LegStatus, RouteLeg } from "../../types/ops";

export interface PilotBookings {
  activeBooking: ActiveBooking | null;
  /** Hours from the pilot's completed bookings. */
  flightHours: number;
}

/** The API sends naive UTC text such as "2027-01-15 08:00:00". */
function toIsoUtc(value: string): string {
  const iso = value.replace(" ", "T");
  return /(Z|[+-]\d{2}:?\d{2})$/.test(iso) ? iso : `${iso}Z`;
}

function toLegStatus(row: Booking): LegStatus {
  if (row.actual_arrival_if) return "arrived";
  if (row.actual_departure) return "airborne";
  return row.status === "dispatched" ? "dispatched" : "booked";
}

function toRouteLeg(row: Booking): RouteLeg {
  const scheduledDeparture = toIsoUtc(row.flight_scheduled_dep);
  return {
    scheduleId: row.schedule_id,
    flightNumber: row.flight_number ?? null,
    departure: row.flight_departure,
    arrival: row.flight_arrival,
    scheduledDeparture,
    scheduledArrival: row.scheduled_duration_minutes
      ? new Date(
          Date.parse(scheduledDeparture) + row.scheduled_duration_minutes * 60_000,
        ).toISOString()
      : null,
    status: toLegStatus(row),
  };
}

/** Each leg is its own row; legs booked together share the aircraft and `booked_at`. */
function toActiveBooking(rows: Booking[]): ActiveBooking | null {
  const active = rows
    .filter((row) => row.status === "booked" || row.status === "dispatched")
    .sort((a, b) => a.flight_scheduled_dep.localeCompare(b.flight_scheduled_dep));
  const lead = active.find((row) => row.status === "dispatched") ?? active[0];
  if (!lead) return null;

  const legs = active.filter(
    (row) =>
      row.booked_at === lead.booked_at &&
      row.aircraft_registration === lead.aircraft_registration,
  );
  const deadline = legs.find((row) => row.takeoff_deadline_at)?.takeoff_deadline_at;

  return {
    bookingId: lead.id,
    aircraftId: null,
    registration: lead.aircraft_registration,
    aircraftName: lead.aircraft_icao ?? null,
    homeBase: null,
    status: lead.status,
    bookedAt: toIsoUtc(lead.booked_at),
    legs: legs.map(toRouteLeg),
    takeoffDeadlineAt: deadline ? toIsoUtc(deadline) : null,
  };
}

export const bookingsApi = oryxOpsApi.injectEndpoints({
  endpoints: (builder) => ({
    getPilotBookings: builder.query<PilotBookings, number>({
      query: (pilotId) => ({ url: "/bookings", params: { pilot_id: pilotId } }),
      transformResponse: (rows: Booking[], _meta, pilotId) => ({
        activeBooking: toActiveBooking(rows),
        flightHours: calculatePilotBookingHours(rows, pilotId).totalHours,
      }),
      providesTags: ["ActiveBooking"],
    }),
  }),
});

export const { useGetPilotBookingsQuery } = bookingsApi;
