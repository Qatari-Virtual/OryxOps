import type {
  ACARSEvent,
  ActiveBooking,
  AvailableAircraft,
  GuardAlert,
  LiveFlightTelemetry,
  RouteLeg,
} from "@/types/ops";

// Every factory describes the same aircraft, so fixtures can be combined in one test.
const AIRCRAFT_ID = "if-a7-ann";
const REGISTRATION = "A7-ANN";
const AIRCRAFT_NAME = "Airbus A350-1000";

export function createMockRouteLeg(overrides: Partial<RouteLeg> = {}): RouteLeg {
  return {
    scheduleId: 101,
    flightNumber: "QR001",
    departure: "OTHH",
    arrival: "EGLL",
    scheduledDeparture: "2027-01-15T08:00:00Z",
    scheduledArrival: "2027-01-15T15:00:00Z",
    ...overrides,
  };
}

export function createMockAvailableAircraft(
  overrides: Partial<AvailableAircraft> = {},
): AvailableAircraft {
  return {
    aircraftId: AIRCRAFT_ID,
    registration: REGISTRATION,
    aircraftIcao: "A35K",
    aircraftName: AIRCRAFT_NAME,
    category: "Widebody",
    currentAirport: "OTHH",
    homeBase: "OTHH",
    state: "PARKED",
    isOnGround: true,
    isStopped: false,
    nextRouteClaimed: false,
    releasedFromStopped: false,
    nextRoute: createMockRouteLeg(),
    ...overrides,
  };
}

export function createMockOneLegBooking(overrides: Partial<ActiveBooking> = {}): ActiveBooking {
  return {
    bookingId: 501,
    aircraftId: AIRCRAFT_ID,
    registration: REGISTRATION,
    aircraftName: AIRCRAFT_NAME,
    homeBase: "OTHH",
    status: "booked",
    bookedAt: "2027-01-15T06:00:00Z",
    legs: [createMockRouteLeg()],
    takeoffDeadlineAt: null,
    ...overrides,
  };
}

export function createMockTwoLegBooking(overrides: Partial<ActiveBooking> = {}): ActiveBooking {
  return createMockOneLegBooking({
    legs: [
      createMockRouteLeg(),
      createMockRouteLeg({
        scheduleId: 102,
        flightNumber: "QR002",
        departure: "EGLL",
        arrival: "OTHH",
        scheduledDeparture: "2027-01-15T17:00:00Z",
        scheduledArrival: "2027-01-15T23:45:00Z",
      }),
    ],
    takeoffDeadlineAt: "2027-01-15T12:00:00Z",
    ...overrides,
  });
}

export function createMockLiveFlight(
  overrides: Partial<LiveFlightTelemetry> = {},
): LiveFlightTelemetry {
  return {
    aircraftId: AIRCRAFT_ID,
    registration: REGISTRATION,
    callsign: "Qatari 123",
    state: "FLYING",
    isOnGround: false,
    isActivelyFlying: true,
    isStopped: false,
    isStoppedAtTod: false,
    stoppedMinutes: 0,
    originIcao: "OTHH",
    destinationIcao: "EGLL",
    pilot: { userId: "if-user-123", username: "QRV123" },
    telemetry: {
      latitude: 45.2,
      longitude: 22.4,
      altitude: 36000,
      groundSpeed: 488,
      heading: 312,
      verticalSpeed: 0,
    },
    routeProgressPercent: 64,
    todDistanceNm: 820,
    todEtaMinutes: 101,
    stepClimbAdvisory: {
      currentAltitudeFt: 36000,
      recommendedAltitudeFt: 38000,
      altitudeGainFt: 2000,
      shouldClimb: true,
    },
    ...overrides,
  };
}

/** A flight paused in the air at top of descent. */
export function createMockStoppedFlight(
  overrides: Partial<LiveFlightTelemetry> = {},
): LiveFlightTelemetry {
  return createMockLiveFlight({
    state: "STOPPED",
    isActivelyFlying: false,
    isStopped: true,
    isStoppedAtTod: true,
    stoppedMinutes: 18,
    telemetry: {
      latitude: 50.9,
      longitude: 2.1,
      altitude: 38000,
      groundSpeed: 0,
      heading: 295,
      verticalSpeed: 0,
    },
    routeProgressPercent: 96,
    todDistanceNm: 0,
    todEtaMinutes: 0,
    stepClimbAdvisory: null,
    ...overrides,
  });
}

export function createMockGuardAlert(overrides: Partial<GuardAlert> = {}): GuardAlert {
  return {
    alertId: "tod:101",
    type: "stopped_at_tod",
    aircraftId: AIRCRAFT_ID,
    registration: REGISTRATION,
    pilotId: 123,
    pilotCallsign: "QRV123",
    status: "StoppedAlert",
    escalatesAt: "2027-01-15T14:30:00Z",
    secondsRemaining: 720,
    lastRemindedAt: null,
    ...overrides,
  };
}

export function createMockAcarsEvent(overrides: Partial<ACARSEvent> = {}): ACARSEvent {
  return {
    id: "evt-1",
    timestamp: "08:04Z",
    level: "SUCCESS",
    message: "TAKEOFF · A7-ANN · 420 ft · 165 kt",
    eventType: "TAKEOFF",
    occurredAt: "2027-01-15T08:04:00Z",
    ...overrides,
  };
}
