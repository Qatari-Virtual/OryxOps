import { configureStore } from "@reduxjs/toolkit";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, api } from "../../../api/client";
import aircraftReducer, {
  claimAirframe,
  fetchAvailableFleet,
  releaseAirframe,
} from "../aircraftSlice";

function createTestStore() {
  return configureStore({
    reducer: {
      aircraft: aircraftReducer,
    },
  });
}

describe("aircraftSlice fleet ops thunks", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("fetchAvailableFleet stores available aircraft list", async () => {
    const store = createTestStore();
    const getSpy = vi.spyOn(api, "get").mockResolvedValueOnce({
      count: 1,
      aircraft: [
        {
          aircraft_id: "if-ac-1",
          registration: "A7-APA",
          aircraft_icao: "A359",
          aircraft_name: "Airbus A350-900",
          category: "Widebody",
          current_airport: "OTHH",
          home_base: "OTHH",
          state: "PARKED",
          is_on_ground: true,
          is_stopped: false,
          released_from_stopped: false,
          next_schedule: null,
        },
      ],
    });

    await store.dispatch(fetchAvailableFleet({ category: "Widebody", hub: "OTHH" }));
    expect(getSpy).toHaveBeenCalledWith("/v1/fleet/available?category=Widebody&hub=OTHH");
    expect(store.getState().aircraft.availableFleet).toHaveLength(1);
    expect(store.getState().aircraft.availableFleet[0].registration).toBe("A7-APA");
    expect(store.getState().aircraft.availableLoading).toBe(false);
  });

  it("claimAirframe removes claimed aircraft on success and flags 409 conflict on error", async () => {
    const store = createTestStore();
    vi.spyOn(api, "get").mockResolvedValueOnce({
      count: 1,
      aircraft: [
        {
          aircraft_id: "if-ac-1",
          registration: "A7-APA",
          aircraft_icao: "A359",
          aircraft_name: "Airbus A350-900",
          category: "Widebody",
          current_airport: "OTHH",
          home_base: "OTHH",
          state: "PARKED",
          is_on_ground: true,
          is_stopped: false,
          released_from_stopped: false,
          next_schedule: null,
        },
      ],
    });
    await store.dispatch(fetchAvailableFleet());

    const postSpy = vi.spyOn(api, "post").mockResolvedValueOnce({
      aircraft_id: "if-ac-1",
      registration: "A7-APA",
      pilot_id: 1,
      assigned_pilot_if_user_id: "if-user-1",
      schedule_id: "10",
      status: "CLAIMED",
    });

    await store.dispatch(claimAirframe({ aircraftId: "1", schedule_id: 10 }));
    expect(postSpy).toHaveBeenCalledWith("/v1/fleet/1/claim", { schedule_id: 10 });
    expect(store.getState().aircraft.availableFleet).toHaveLength(0);
    expect(store.getState().aircraft.claimConflict).toBe(false);

    vi.spyOn(api, "post").mockRejectedValueOnce(new ApiError("Upstream gateway rejected claim", 409));
    await store.dispatch(claimAirframe({ aircraftId: "1" }));
    expect(store.getState().aircraft.claimConflict).toBe(true);
    expect(store.getState().aircraft.claimError).toBe("Upstream gateway rejected claim");

    vi.spyOn(api, "post").mockRejectedValueOnce(new ApiError("Conflict in server config", 500));
    await store.dispatch(claimAirframe({ aircraftId: "1" }));
    expect(store.getState().aircraft.claimConflict).toBe(false);
    expect(store.getState().aircraft.claimError).toBe("Conflict in server config");
  });

  it("releaseAirframe calls release endpoint and clears loading state", async () => {
    const store = createTestStore();
    const postSpy = vi.spyOn(api, "post").mockResolvedValueOnce({
      aircraft_id: "if-ac-1",
      registration: "A7-APA",
      status: "AVAILABLE",
    });

    await store.dispatch(releaseAirframe({ aircraftId: "1", reason: "Stepped down" }));
    expect(postSpy).toHaveBeenCalledWith("/v1/fleet/1/release", { reason: "Stepped down" });
    expect(store.getState().aircraft.claimLoading).toBe(false);
    expect(store.getState().aircraft.claimError).toBeNull();
  });
});
