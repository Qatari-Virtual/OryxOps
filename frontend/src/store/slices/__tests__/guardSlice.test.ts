import { configureStore } from "@reduxjs/toolkit";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, api } from "../../../api/client";
import guardReducer, {
  fetchGuardAlerts,
  forceReleaseAirframe,
  sendPilotReminder,
} from "../guardSlice";

function createTestStore() {
  return configureStore({
    reducer: {
      guards: guardReducer,
    },
  });
}

describe("guardSlice", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("fetchGuardAlerts loads active guard alerts", async () => {
    const store = createTestStore();
    const getSpy = vi.spyOn(api, "get").mockResolvedValueOnce({
      count: 1,
      alerts: [
        {
          alert_id: "tod:sched-1",
          alert_type: "stopped_at_tod",
          aircraft_id: "if-bab",
          registration: "A7-BAB",
          pilot_id: 7,
          pilot_callsign: "QRV007",
          status: "StoppedAlert",
          escalates_at: "2026-12-19T14:30:00Z",
          seconds_remaining: 720,
          last_reminded_at: null,
        },
      ],
    });

    await store.dispatch(fetchGuardAlerts());
    expect(getSpy).toHaveBeenCalledWith("/v1/guards/alerts");
    expect(store.getState().guards.loading).toBe(false);
    expect(store.getState().guards.alerts).toHaveLength(1);
    expect(store.getState().guards.alerts[0].registration).toBe("A7-BAB");
  });

  it("sendPilotReminder handles success and 429 cooldown throttling", async () => {
    const store = createTestStore();
    const postSpy = vi.spyOn(api, "post").mockResolvedValueOnce({
      alert_id: "tod:sched-1",
      sent: true,
      reminded_at: "2026-12-19T14:15:00Z",
      cooldown_seconds: 600,
    });

    await store.dispatch(sendPilotReminder("tod:sched-1"));
    expect(postSpy).toHaveBeenCalledWith("/v1/guards/tod%3Asched-1/remind");
    expect(store.getState().guards.remindThrottled).toBe(false);

    vi.spyOn(api, "post").mockRejectedValueOnce(
      new ApiError("Reminder cooldown active", 429),
    );
    await store.dispatch(sendPilotReminder("tod:sched-1"));
    expect(store.getState().guards.remindThrottled).toBe(true);
    expect(store.getState().guards.remindError).toBe("Reminder cooldown active");
  });

  it("forceReleaseAirframe removes the alert on success", async () => {
    const store = createTestStore();
    vi.spyOn(api, "get").mockResolvedValueOnce({
      count: 1,
      alerts: [
        {
          alert_id: "tod:sched-1",
          alert_type: "stopped_at_tod",
          aircraft_id: "if-bab",
          registration: "A7-BAB",
          pilot_id: 7,
          pilot_callsign: "QRV007",
          status: "StoppedAlert",
          escalates_at: "2026-12-19T14:30:00Z",
          seconds_remaining: 720,
          last_reminded_at: null,
        },
      ],
    });
    await store.dispatch(fetchGuardAlerts());

    const postSpy = vi.spyOn(api, "post").mockResolvedValueOnce({
      alert_id: "tod:sched-1",
      aircraft_id: "if-bab",
      registration: "A7-BAB",
      status: "AVAILABLE",
      released_at: "2026-12-19T14:18:00Z",
      released_by: 1,
    });

    await store.dispatch(forceReleaseAirframe("tod:sched-1"));
    expect(postSpy).toHaveBeenCalledWith("/v1/guards/tod%3Asched-1/force-release");
    expect(store.getState().guards.alerts).toHaveLength(0);
    expect(store.getState().guards.releaseLoading).toBe(false);
  });
});
