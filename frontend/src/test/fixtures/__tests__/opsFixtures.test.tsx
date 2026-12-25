import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ACARSConsole } from "@/components/ops/ACARSConsole";
import { FlightTrackerHUD } from "@/components/ops/FlightTrackerHUD";
import { OperationalGuardBanner } from "@/components/ops/OperationalGuardBanner";
import { SelfAssignmentCard, type SelfAssignment } from "@/components/ops/SelfAssignmentCard";
import {
  UnassignedAircraftList,
  type UnassignedAircraft,
} from "@/components/ops/UnassignedAircraftList";
import type { ActiveBooking, AvailableAircraft, GuardAlertType } from "@/types/ops";
import {
  createMockAcarsEvent,
  createMockAvailableAircraft,
  createMockGuardAlert,
  createMockLiveFlight,
  createMockOneLegBooking,
  createMockRouteLeg,
  createMockStoppedFlight,
  createMockTwoLegBooking,
} from "../opsFixtures";

describe("ops fixtures", () => {
  it("creates an unclaimed aircraft that can be marked as released from a stop", () => {
    expect(createMockAvailableAircraft()).toMatchObject({
      category: "Widebody",
      nextRouteClaimed: false,
      releasedFromStopped: false,
    });
    expect(createMockAvailableAircraft({ releasedFromStopped: true }).releasedFromStopped).toBe(
      true,
    );
  });

  it("creates a 1-leg booking without a takeoff deadline", () => {
    const booking = createMockOneLegBooking();
    expect(booking.legs).toHaveLength(1);
    expect(booking.takeoffDeadlineAt).toBeNull();
  });

  it("creates a 2-leg booking with consecutive legs and a deadline after booking", () => {
    const { legs, bookedAt, takeoffDeadlineAt } = createMockTwoLegBooking();
    expect(legs).toHaveLength(2);
    expect(legs[1].departure).toBe(legs[0].arrival);
    expect(legs[1].scheduleId).not.toBe(legs[0].scheduleId);
    expect(Date.parse(legs[1].scheduledDeparture)).toBeGreaterThan(
      Date.parse(legs[0].scheduledArrival!),
    );
    expect(Date.parse(takeoffDeadlineAt!)).toBeGreaterThan(Date.parse(bookedAt));
  });

  it("creates an airborne flight stopped at TOD", () => {
    const flight = createMockStoppedFlight();
    expect(flight).toMatchObject({
      isStopped: true,
      isStoppedAtTod: true,
      isActivelyFlying: false,
      isOnGround: false,
    });
    expect(flight.stoppedMinutes).toBeGreaterThan(0);
    expect(createMockLiveFlight()).toMatchObject({ isStoppedAtTod: false, stoppedMinutes: 0 });
  });

  it.each<GuardAlertType>(["stopped_at_tod", "takeoff_deadline_expired", "idle_parked"])(
    "creates a %s guard alert",
    (type) => {
      const alert = createMockGuardAlert({ type });
      expect(alert.type).toBe(type);
      expect(Date.parse(alert.escalatesAt!)).not.toBeNaN();
    },
  );

  it.each([
    ["aircraft", createMockAvailableAircraft],
    ["1-leg booking", createMockOneLegBooking],
    ["2-leg booking", createMockTwoLegBooking],
    ["live flight", createMockLiveFlight],
    ["stopped flight", createMockStoppedFlight],
    ["guard alert", createMockGuardAlert],
    ["ACARS event", createMockAcarsEvent],
    ["route leg", createMockRouteLeg],
  ])("returns equal but independent %s objects", (_name, create) => {
    const [a, b] = [create(), create()];
    expect(a).toEqual(b);
    expect(a).not.toBe(b);
    const bValues = Object.values(b);
    Object.values(a).forEach((value, index) => {
      if (typeof value === "object" && value !== null) expect(value).not.toBe(bValues[index]);
    });
  });
});

// These also fail `tsc` if a widget's props drift away from the domain types.
describe("ops widgets with domain data", () => {
  it("lists available aircraft and filters them by API category", () => {
    const toRow = (aircraft: AvailableAircraft): UnassignedAircraft => ({
      registration: aircraft.registration,
      category: aircraft.category,
      type: aircraft.aircraftName ?? "Unknown type",
      location: aircraft.currentAirport ?? "Unknown",
      rangeStatus: "Long range",
    });
    const fleet = [
      createMockAvailableAircraft(),
      createMockAvailableAircraft({ registration: "A7-BFG", category: "Cargo" }),
      createMockAvailableAircraft({ registration: "A7-XXX", category: "Other" }),
    ];
    render(<UnassignedAircraftList aircraft={fleet.map(toRow)} onClaim={vi.fn()} />);
    for (const { registration } of fleet) {
      expect(screen.getByText(registration)).toBeInTheDocument();
    }

    fireEvent.mouseDown(screen.getByRole("tab", { name: /Cargo/ }), { button: 0 });
    expect(screen.getByText("A7-BFG")).toBeInTheDocument();
    expect(screen.queryByText(fleet[0].registration)).not.toBeInTheDocument();
    expect(screen.queryByText("A7-XXX")).not.toBeInTheDocument();
  });

  it("shows a booked leg", () => {
    const utc = (iso: string | null) => (iso ? `${iso.slice(11, 16)} UTC` : "—");
    const toAssignment = (booking: ActiveBooking): SelfAssignment => ({
      registration: booking.registration,
      aircraft: booking.aircraftName ?? "Unknown type",
      homeBase: booking.homeBase,
      legs: booking.legs.map((leg) => ({
        flightNumber: leg.flightNumber,
        departure: leg.departure,
        arrival: leg.arrival,
        std: utc(leg.scheduledDeparture),
        sta: utc(leg.scheduledArrival),
      })),
    });
    const booking = createMockTwoLegBooking();
    render(<SelfAssignmentCard assignment={toAssignment(booking)} />);
    expect(screen.getByText(booking.registration)).toBeInTheDocument();
    for (const leg of booking.legs) {
      expect(screen.getByText(leg.flightNumber!)).toBeInTheDocument();
    }
  });

  it("tracks a live flight", () => {
    const flight = createMockLiveFlight();
    render(
      <FlightTrackerHUD
        origin={flight.originIcao ?? undefined}
        destination={flight.destinationIcao ?? undefined}
        progressPercent={flight.routeProgressPercent ?? undefined}
        distanceToTod={flight.todDistanceNm ?? undefined}
        groundSpeed={flight.telemetry?.groundSpeed ?? undefined}
      />,
    );
    expect(screen.getByText(flight.originIcao!)).toBeInTheDocument();
    expect(screen.getByText(flight.destinationIcao!)).toBeInTheDocument();
  });

  it("counts down a guard alert for a stopped flight", () => {
    const flight = createMockStoppedFlight();
    const alert = createMockGuardAlert({ secondsRemaining: 90 });
    expect(alert.registration).toBe(flight.registration);
    render(
      <OperationalGuardBanner
        aircraftRegistration={alert.registration}
        stoppedMinutes={flight.stoppedMinutes}
        escalationSecondsRemaining={alert.secondsRemaining}
      />,
    );
    expect(screen.getByTestId("escalation-countdown")).toHaveTextContent("01:30");
    expect(screen.getByText(`${flight.stoppedMinutes} minutes`)).toBeInTheDocument();
  });

  it("prints ACARS events", () => {
    const event = createMockAcarsEvent({ level: "WARNING" });
    render(<ACARSConsole initialLogs={[event]} streamIntervalMs={0} />);
    expect(screen.getByText(event.message)).toBeInTheDocument();
    expect(screen.getByText(`[${event.timestamp}]`)).toBeInTheDocument();
  });
});
