import { configureStore } from "@reduxjs/toolkit";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, api } from "../../../api/client";
import aircraftReducer, {
  claimAirframe,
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

  it("claimAirframe flags 409 conflict on error", async () => {
    const store = createTestStore();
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
