/**
 * Shared flight-operations domain types: the camelCase form of the Sprint 6 API models.
 * Field mapping and derived fields: docs/pilot-operations-domain.md, section 4.1.
 *
 * Unless noted otherwise, instants are ISO 8601 UTC strings and altitudes are in feet.
 */

export type AircraftCategory = "Widebody" | "Narrowbody" | "Cargo" | "Other";

export type LegStatus = "booked" | "dispatched" | "airborne" | "arrived";

export interface RouteLeg {
  scheduleId: number;
  flightNumber: string | null;
  /** ICAO code. */
  departure: string;
  /** ICAO code. */
  arrival: string;
  scheduledDeparture: string;
  /** Null when the schedule has no known duration. */
  scheduledArrival: string | null;
  /** Only set for booked legs. */
  status?: LegStatus;
}

export interface AvailableAircraft {
  /** Infinite Flight aircraft id, used by the claim and release endpoints. */
  aircraftId: string | null;
  registration: string;
  aircraftIcao: string | null;
  aircraftName: string | null;
  category: AircraftCategory;
  currentAirport: string | null;
  homeBase: string | null;
  state: string | null;
  isOnGround: boolean | null;
  isStopped: boolean | null;
  /** Derived: the available-fleet endpoint only returns unclaimed aircraft. */
  nextRouteClaimed: boolean;
  /** Freed by a stopped-at-TOD release, so it may need a mid-air takeover. */
  releasedFromStopped: boolean;
  nextRoute: RouteLeg | null;
}

export interface ActiveBooking {
  bookingId: number;
  aircraftId: string | null;
  registration: string;
  aircraftName: string | null;
  homeBase: string | null;
  status: string;
  bookedAt: string;
  /** One or two consecutive legs, in flying order. */
  legs: RouteLeg[];
  /** Only set for 2-leg bookings: take off by then or both legs are released. */
  takeoffDeadlineAt?: string | null;
}

/** A leg of the live Infinite Flight crew assignment. It has no scheduled times. */
export interface AssignedLeg {
  scheduleId: string | null;
  callsign: string | null;
  departure: string;
  arrival: string;
  departureCity: string | null;
  /** ISO 3166-1 alpha-2. */
  departureCountry: string | null;
  arrivalCity: string | null;
  arrivalCountry: string | null;
  durationSeconds: number | null;
  /** ISO 8601 UTC, on timed legs. */
  scheduledDeparture?: string | null;
  /** ISO 8601 UTC, on the leg being flown. */
  takeoffAt?: string | null;
  /** Left in the air at its top of descent. */
  stopped?: boolean;
}

export interface CurrentAssignment {
  registration: string;
  aircraftIcao: string | null;
  aircraftName: string | null;
  liveryName: string | null;
  /** ISO 8601 UTC. Two legs only. */
  takeoffDeadlineAt?: string | null;
  /** One or two legs. */
  legs: AssignedLeg[];
}

export interface MyAssignment {
  /** False when the pilot has no Infinite Flight user id on file. */
  linked: boolean;
  /** One per aircraft the pilot has booked. */
  assignments: CurrentAssignment[];
}

export interface FlightPilot {
  userId: string | null;
  username: string | null;
}

export interface TelemetrySnapshot {
  latitude: number | null;
  longitude: number | null;
  altitude: number | null;
  /** Knots. */
  groundSpeed: number | null;
  heading: number | null;
  /** Feet per minute. */
  verticalSpeed: number | null;
}

export interface StepClimbAdvisory {
  currentAltitudeFt: number;
  recommendedAltitudeFt: number;
  altitudeGainFt: number;
  shouldClimb: boolean;
}

export interface LiveFlightTelemetry {
  aircraftId: string | null;
  registration: string | null;
  callsign: string | null;
  state: string | null;
  isOnGround: boolean | null;
  isActivelyFlying: boolean | null;
  isStopped: boolean | null;
  isStoppedAtTod: boolean;
  /** Derived: 0 unless the flight is stopped. */
  stoppedMinutes: number;
  originIcao: string | null;
  destinationIcao: string | null;
  pilot: FlightPilot | null;
  telemetry: TelemetrySnapshot | null;
  routeProgressPercent: number | null;
  todDistanceNm: number | null;
  todEtaMinutes: number | null;
  stepClimbAdvisory: StepClimbAdvisory | null;
}

export type GuardAlertType = "stopped_at_tod" | "takeoff_deadline_expired" | "idle_parked";

export interface GuardAlert {
  alertId: string;
  type: GuardAlertType;
  aircraftId: string;
  registration: string;
  pilotId: number | null;
  pilotCallsign: string | null;
  status: string;
  /** When the alert escalates. Only a takeoff deadline is released automatically. */
  escalatesAt: string | null;
  secondsRemaining: number;
  lastRemindedAt: string | null;
}

export type ACARSLogLevel = "INFO" | "SUCCESS" | "WARNING";

export interface ACARSEvent {
  id: string;
  /** UTC clock text for display, e.g. "14:10Z". */
  timestamp: string;
  /** Derived from the event type. */
  level: ACARSLogLevel;
  message: string;
  eventType?: string;
  occurredAt?: string;
}
