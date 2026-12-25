import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { configureStore } from "@reduxjs/toolkit";
import { Provider } from "react-redux";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import authReducer from "@/store/slices/authSlice";
import { oryxOpsApi } from "@/store/api/oryxOpsApi";
import type { CargoFleetOut } from "@/types/cargo";
import AdminFleetTab from "../AdminFleetTab";

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

async function readJsonBody(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Record<string, unknown>> {
  if (typeof init?.body === "string") {
    return JSON.parse(init.body) as Record<string, unknown>;
  }
  if (typeof Request !== "undefined" && input instanceof Request) {
    const text = await input.clone().text();
    return text ? (JSON.parse(text) as Record<string, unknown>) : {};
  }
  return {};
}

function renderFleetTab() {
  const store = configureStore({
    reducer: {
      auth: authReducer,
      [oryxOpsApi.reducerPath]: oryxOpsApi.reducer,
    },
    preloadedState: {
      auth: { user: null, token: "staff-token", loading: false, error: null },
    },
    middleware: (getDefaultMiddleware) =>
      getDefaultMiddleware().concat(oryxOpsApi.middleware),
  });

  return render(
    <Provider store={store}>
      <AdminFleetTab />
    </Provider>,
  );
}

const sampleFleet: CargoFleetOut[] = [
  {
    id: 1,
    registration: "A7-BFA",
    type_icao: "B77F",
    mode: "LIVE",
    live_aircraft_id: "if-uuid-1",
    current_icao: "OTHH",
    status: "CLAIMED",
    claimed_by_pilot_id: 42,
    claimed_by_copilot_id: null,
    claimed_at: "2026-12-26T00:00:00Z",
    claim_expires_at: "2026-12-26T06:00:00Z",
    profile: null,
  },
  {
    id: 2,
    registration: "A7-VFA",
    type_icao: "B77F",
    mode: "VIRTUAL",
    live_aircraft_id: null,
    current_icao: "OTHH",
    status: "READY",
    claimed_by_pilot_id: null,
    claimed_by_copilot_id: null,
    claimed_at: null,
    claim_expires_at: null,
    profile: null,
  },
];

describe("AdminFleetTab (TASK-C3.6)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    if (!Element.prototype.hasPointerCapture) {
      Element.prototype.hasPointerCapture = vi.fn();
    }
    if (!Element.prototype.scrollIntoView) {
      Element.prototype.scrollIntoView = vi.fn();
    }
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("adds a VIRTUAL B77F and upgrades it to LIVE via Dialog", async () => {
    let fleet = sampleFleet.map((f) => ({ ...f }));
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url;
        const method = (
          init?.method ?? (input instanceof Request ? input.method : "GET")
        ).toUpperCase();

        if (url.endsWith("/admin/fleet") && method === "POST") {
          const body = await readJsonBody(input, init);
          const created: CargoFleetOut = {
            id: 3,
            registration: String(body.registration),
            type_icao: String(body.type_icao ?? "B77F"),
            mode: (body.mode as CargoFleetOut["mode"]) ?? "VIRTUAL",
            live_aircraft_id: (body.live_aircraft_id as string | null) ?? null,
            current_icao: String(body.current_icao ?? "OTHH"),
            status: "READY",
            claimed_by_pilot_id: null,
            claimed_by_copilot_id: null,
            claimed_at: null,
            claim_expires_at: null,
            profile: null,
          };
          fleet = [...fleet, created];
          return jsonResponse(created, 201);
        }

        if (url.includes("/admin/fleet/3") && method === "PATCH") {
          const body = await readJsonBody(input, init);
          fleet = fleet.map((f) => (f.id === 3 ? { ...f, ...body } : f));
          return jsonResponse(fleet.find((f) => f.id === 3));
        }

        return jsonResponse(fleet);
      });

    renderFleetTab();
    expect(await screen.findByText("A7-BFA")).toBeInTheDocument();
    expect(screen.getByText("A7-VFA")).toBeInTheDocument();

    // Add a VIRTUAL B77F
    fireEvent.click(screen.getByRole("button", { name: /add aircraft/i }));
    fireEvent.change(screen.getByLabelText(/registration/i), {
      target: { value: "a7-vfb" },
    });
    fireEvent.click(screen.getByRole("button", { name: /create aircraft/i }));

    expect(await screen.findByText("A7-VFB")).toBeInTheDocument();

    // Upgrade A7-VFB from VIRTUAL -> LIVE with live_aircraft_id
    fireEvent.click(screen.getByRole("button", { name: /edit A7-VFB/i }));
    const modeSelect = screen.getByRole("combobox", { name: /aircraft mode/i });
    fireEvent.keyDown(modeSelect, { key: "ArrowDown" });
    const liveOption = await screen.findByRole("option", { name: "LIVE" });
    fireEvent.click(liveOption);

    fireEvent.change(screen.getByLabelText(/live aircraft uuid/i), {
      target: { value: "if-uuid-new" },
    });
    fireEvent.click(screen.getByRole("button", { name: /save aircraft/i }));

    expect(await screen.findByText(/updated A7-VFB/i)).toBeInTheDocument();

    expect(
      fetchSpy.mock.calls.some(([u, init]) => {
        const url = typeof u === "string" ? u : u instanceof URL ? u.toString() : u.url;
        const m = (init?.method ?? (u instanceof Request ? u.method : "GET")).toUpperCase();
        return url.includes("/api/cargo/admin/fleet/3") && m === "PATCH";
      }),
    ).toBe(true);
  });

  it("requires 1.5s hold for Force Release and refreshes table via cache invalidation", async () => {
    vi.useFakeTimers();
    let fleet = sampleFleet.map((f) => ({ ...f }));
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url;
        const method = (
          init?.method ?? (input instanceof Request ? input.method : "GET")
        ).toUpperCase();

        if (url.includes("/admin/fleet/1/force-release") && method === "POST") {
          fleet = fleet.map((f) =>
            f.id === 1
              ? {
                  ...f,
                  status: "READY",
                  claimed_by_pilot_id: null,
                  claim_expires_at: null,
                }
              : f,
          );
          return jsonResponse(fleet[0]);
        }
        return jsonResponse(fleet);
      });

    renderFleetTab();

    await act(async () => {
      await vi.runOnlyPendingTimersAsync();
    });

    const releaseBtn = screen.getByRole("button", {
      name: /force release A7-BFA/i,
    });

    // Release early (<1500ms) does not call API
    fireEvent.pointerDown(releaseBtn);
    act(() => {
      vi.advanceTimersByTime(600);
    });
    fireEvent.pointerUp(releaseBtn);

    const callsBefore = fetchSpy.mock.calls.filter(([u]) => {
      const url = typeof u === "string" ? u : u instanceof URL ? u.toString() : u.url;
      return url.includes("/force-release");
    });
    expect(callsBefore).toHaveLength(0);

    // Full 1500ms hold calls force-release & invalidates fleet list
    fireEvent.pointerDown(releaseBtn);
    await act(async () => {
      vi.advanceTimersByTime(1500);
    });
    await act(async () => {
      await vi.runOnlyPendingTimersAsync();
    });

    const callsAfter = fetchSpy.mock.calls.filter(([u]) => {
      const url = typeof u === "string" ? u : u instanceof URL ? u.toString() : u.url;
      return url.includes("/force-release");
    });
    expect(callsAfter).toHaveLength(1);
    expect(
      screen.queryByRole("button", { name: /force release A7-BFA/i }),
    ).not.toBeInTheDocument();
  });
});
