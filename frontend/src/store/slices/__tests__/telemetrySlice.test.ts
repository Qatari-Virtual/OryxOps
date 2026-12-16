import { configureStore } from "@reduxjs/toolkit";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../../api/client";
import telemetryReducer, {
  fetchAcarsLogs,
  fetchLiveTelemetry,
  type AcarsLogsResponse,
  type LiveTelemetryResponse,
} from "../telemetrySlice";

function createTestStore() {
  return configureStore({
    reducer: {
      telemetry: telemetryReducer,
    },
  });
}

describe("telemetrySlice", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("handles fetchLiveTelemetry pending, fulfilled, and rejected states", async () => {
    const store = createTestStore();

    const mockPayload: LiveTelemetryResponse = {
      total_aircraft: 1,
      active_flights_count: 1,
      stopped_aircraft_count: 0,
      parked_aircraft_count: 0,
      flights: [
        {
          aircraft_id: "ac-1",
          registration: "A7-APA",
          state: "IN_FLIGHT",
          is_on_ground: false,
          is_stopped: false,
          is_actively_flying: true,
          is_stopped_at_tod: false,
          callsign: "QTR101",
          origin_icao: "OTHH",
          destination_icao: "EGLL",
          pilot: { user_id: "p-1", username: "PilotOne" },
          telemetry: {
            latitude: 25.2609,
            longitude: 51.5651,
            altitude: 36000,
            ground_speed: 480,
            heading: 135,
            vertical_speed: 0,
          },
          route_progress_percent: null,
          tod_distance_nm: 96,
          tod_eta_minutes: 12,
          step_climb_advisory: {
            current_altitude_ft: 36000,
            recommended_altitude_ft: 38000,
            altitude_gain_ft: 2000,
            should_climb: true,
          },
        },
      ],
    };

    const getSpy = vi.spyOn(api, "get").mockResolvedValueOnce(mockPayload);

    const promise = store.dispatch(fetchLiveTelemetry());
    expect(store.getState().telemetry.liveLoading).toBe(true);
    expect(store.getState().telemetry.liveError).toBeNull();

    await promise;
    expect(getSpy).toHaveBeenCalledWith("/v1/telemetry/live");
    expect(store.getState().telemetry.liveLoading).toBe(false);
    expect(store.getState().telemetry.flights).toHaveLength(1);
    expect(store.getState().telemetry.flights[0].callsign).toBe("QTR101");

    vi.spyOn(api, "get").mockRejectedValueOnce(new Error("OryxGate unavailable"));
    await store.dispatch(fetchLiveTelemetry("STOPPED"));
    expect(store.getState().telemetry.liveLoading).toBe(false);
    expect(store.getState().telemetry.liveError).toBe("OryxGate unavailable");
  });

  it("handles fetchAcarsLogs pending, fulfilled, and rejected states", async () => {
    const store = createTestStore();

    const mockAcars: AcarsLogsResponse = {
      callsign: "QTR101",
      count: 1,
      entries: [
        {
          event_id: "evt-1",
          event_type: "TAKEOFF",
          occurred_at: "2026-12-16T11:30:00Z",
          utc_time: "11:30Z",
          aircraft_id: "ac-1",
          registration: "A7-APA",
          flight_id: "fl-1",
          callsign: "QTR101",
          pilot: { user_id: "p-1", username: "PilotOne" },
          telemetry: { altitude: 1850, ground_speed: 168 },
          message: "TAKEOFF · A7-APA · 1850 ft · 168 kt",
        },
      ],
    };

    const getSpy = vi.spyOn(api, "get").mockResolvedValueOnce(mockAcars);

    const promise = store.dispatch(
      fetchAcarsLogs({ callsign: "QTR101", since: "2026-12-16T11:00:00Z", limit: 50 }),
    );
    expect(store.getState().telemetry.acarsLoading).toBe(true);
    expect(store.getState().telemetry.acarsError).toBeNull();

    await promise;
    expect(getSpy).toHaveBeenCalledWith(
      "/v1/telemetry/acars/QTR101?since=2026-12-16T11%3A00%3A00Z&limit=50",
    );
    expect(store.getState().telemetry.acarsLoading).toBe(false);
    expect(store.getState().telemetry.acarsByCallsign["QTR101"]).toHaveLength(1);

    vi.spyOn(api, "get").mockRejectedValueOnce(new Error("ACARS fetch failed"));
    await store.dispatch(fetchAcarsLogs({ callsign: "QTR101" }));
    expect(store.getState().telemetry.acarsLoading).toBe(false);
    expect(store.getState().telemetry.acarsError).toBe("ACARS fetch failed");
  });
});
