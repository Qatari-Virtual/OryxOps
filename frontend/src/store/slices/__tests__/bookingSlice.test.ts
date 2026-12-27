import { configureStore } from "@reduxjs/toolkit";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, api } from "../../../api/client";
import { releaseAirframe } from "../aircraftSlice";
import bookingReducer, { createBooking, createScheduleBooking } from "../bookingSlice";
import type { DispatchBriefing } from "../bookingSlice";

const DEADLINE = "2026-12-24T18:00:00Z";

function createTestStore() {
  return configureStore({ reducer: { booking: bookingReducer } });
}

function createBriefing(overrides: Partial<DispatchBriefing> = {}): DispatchBriefing {
  return {
    aircraft_id: "if-ac-1",
    registration: "A7-APA",
    aircraft_icao: "A359",
    callsign: "QR1",
    route: "OTHH-EGLL",
    cruise_flight_level: "FL340",
    ete_minutes: 420,
    ete: "07:00",
    block_fuel_kg: 45600,
    booked_at: "2026-12-24T12:00:00Z",
    takeoff_deadline_at: null,
    legs: [],
    ...overrides,
  };
}

describe("bookingSlice createBooking", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("books one leg without a takeoff deadline", async () => {
    const store = createTestStore();
    const post = vi.spyOn(api, "post").mockResolvedValueOnce(createBriefing());

    const pending = store.dispatch(createBooking({ aircraftId: "A7-APA", routeIds: [1] }));
    expect(store.getState().booking.creating).toBe(true);
    await pending;

    expect(post).toHaveBeenCalledWith("/v1/bookings", { aircraft_id: "A7-APA", route_ids: [1] });
    const state = store.getState().booking;
    expect(state.creating).toBe(false);
    expect(state.briefing?.route).toBe("OTHH-EGLL");
    expect(state.takeoffDeadlineAt).toBeNull();
  });

  it("books two legs and stores takeoffDeadlineAt", async () => {
    const store = createTestStore();
    const post = vi
      .spyOn(api, "post")
      .mockResolvedValueOnce(
        createBriefing({ route: "OTHH-EGLL-OTHH", takeoff_deadline_at: DEADLINE }),
      );

    await store.dispatch(createBooking({ aircraftId: "A7-APA", routeIds: [1, 2] }));

    expect(post).toHaveBeenCalledWith("/v1/bookings", {
      aircraft_id: "A7-APA",
      route_ids: [1, 2],
    });
    expect(store.getState().booking.takeoffDeadlineAt).toBe(DEADLINE);
  });

  it("keeps the current briefing and exposes the error when a duplicate is rejected", async () => {
    const store = createTestStore();
    vi.spyOn(api, "post")
      .mockResolvedValueOnce(createBriefing({ takeoff_deadline_at: DEADLINE }))
      .mockRejectedValueOnce(new ApiError("You already have an active booking", 409));

    await store.dispatch(createBooking({ aircraftId: "A7-APA", routeIds: [1, 2] }));
    const result = await store.dispatch(createBooking({ aircraftId: "A7-APB", routeIds: [3] }));

    expect(createBooking.rejected.match(result)).toBe(true);
    const state = store.getState().booking;
    expect(state.creating).toBe(false);
    expect(state.createError).toBe("You already have an active booking");
    expect(state.takeoffDeadlineAt).toBe(DEADLINE);
  });

  it("clears the briefing and deadline when the airframe is released", async () => {
    const store = createTestStore();
    vi.spyOn(api, "post")
      .mockResolvedValueOnce(createBriefing({ takeoff_deadline_at: DEADLINE }))
      .mockResolvedValueOnce({ aircraft_id: "if-ac-1", registration: "A7-APA" });

    await store.dispatch(createBooking({ aircraftId: "A7-APA", routeIds: [1, 2] }));
    await store.dispatch(releaseAirframe({ aircraftId: "if-ac-1" }));

    expect(store.getState().booking.briefing).toBeNull();
    expect(store.getState().booking.takeoffDeadlineAt).toBeNull();
  });

  it("createScheduleBooking still uses the legacy schedule endpoint", async () => {
    const store = createTestStore();
    const post = vi.spyOn(api, "post").mockResolvedValueOnce([]);

    await store.dispatch(createScheduleBooking({ scheduleId: 7 }));

    expect(post).toHaveBeenCalledWith("/bookings", { schedule_id: 7, booking_type: "both" });
  });
});
