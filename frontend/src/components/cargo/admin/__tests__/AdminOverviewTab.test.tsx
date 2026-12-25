import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { configureStore } from "@reduxjs/toolkit";
import { Provider } from "react-redux";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import authReducer from "@/store/slices/authSlice";
import { oryxOpsApi } from "@/store/api/oryxOpsApi";
import type {
  CargoAdminOverviewOut,
  CargoCleanupRunOut,
  CargoGeneratorRunOut,
} from "@/types/cargo";
import AdminOverviewTab from "../AdminOverviewTab";

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function createStore() {
  return configureStore({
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
}

function renderWithStore() {
  const store = createStore();
  return {
    store,
    ...render(
      <Provider store={store}>
        <AdminOverviewTab />
      </Provider>,
    ),
  };
}

const baseOverview: CargoAdminOverviewOut = {
  generation_enabled: true,
  active_pallets: 142,
  global_active_pallet_cap: 1000,
  open_pallets: 112,
  reserved_pallets: 18,
  in_plane_pallets: 15,
  delivered_pallets: 38,
  expired_pallets: 3,
  ready_fleet: 26,
  claimed_fleet: 2,
  in_flight_fleet: 1,
  active_airports: 59,
  active_tiers: 12,
  active_templates: 24,
};

describe("AdminOverviewTab (TASK-C3.2)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("renders live stats, progress bar, and fleet/catalog breakdowns from overview API", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      jsonResponse(baseOverview),
    );

    renderWithStore();

    expect(await screen.findByText("142")).toBeInTheDocument();
    expect(screen.getByText(/1,000/)).toBeInTheDocument();

    const progressBar = screen.getByRole("progressbar");
    expect(progressBar).toHaveAttribute("aria-valuenow", "142");
    expect(progressBar).toHaveAttribute("aria-valuemax", "1000");

    expect(screen.getByText("112")).toBeInTheDocument();
    expect(screen.getByText("18")).toBeInTheDocument();
    expect(screen.getByText("15")).toBeInTheDocument();
    expect(screen.getByText("12")).toBeInTheDocument();
    expect(screen.getByText("26")).toBeInTheDocument();
    expect(screen.getByText("59 Airports")).toBeInTheDocument();
    expect(screen.getByText("38")).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();
  });

  it("shows GlowCard paused banner when generation_enabled is false and resumes on click", async () => {
    let currentOverview: CargoAdminOverviewOut = {
      ...baseOverview,
      generation_enabled: false,
    };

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

        if (url.includes("/admin/settings/generation_enabled") && method === "PATCH") {
          currentOverview = { ...currentOverview, generation_enabled: true };
          return jsonResponse({
            setting_key: "generation_enabled",
            setting_value: "1",
            description: "Toggle",
            updated_by_pilot_id: 1,
            updated_at: "2026-12-26T00:00:00Z",
          });
        }
        return jsonResponse(currentOverview);
      });

    renderWithStore();

    const bannerTitle = await screen.findByText(
      /automatic pallet generation is paused/i,
    );
    expect(bannerTitle.closest("[data-variant='escalation']")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /resume generation/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/automatic pallet generation active/i),
      ).toBeInTheDocument();
    });

    const patchCall = fetchSpy.mock.calls.find(([input, init]) => {
      const url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      const method = (
        init?.method ?? (input instanceof Request ? input.method : "GET")
      ).toUpperCase();
      return (
        url.includes("/api/cargo/admin/settings/generation_enabled") &&
        method === "PATCH"
      );
    });
    expect(patchCall).toBeDefined();
  });

  it("runs manual generator batch and displays created pallet count or skipped_reason", async () => {
    const createdResp: CargoGeneratorRunOut = {
      batches_created: 2,
      pallets_created: 14,
      skipped_reason: null,
      pallet_ids: ["Qrlive1000001", "Qrlive1000002"],
    };
    const skippedResp: CargoGeneratorRunOut = {
      batches_created: 0,
      pallets_created: 0,
      skipped_reason: "Global active pallet cap reached",
      pallet_ids: [],
    };

    let runCount = 0;
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url;
        if (url.includes("/admin/generator/run")) {
          runCount += 1;
          return jsonResponse(runCount === 1 ? createdResp : skippedResp);
        }
        return jsonResponse(baseOverview);
      });

    renderWithStore();
    await screen.findByText("142");

    fireEvent.change(screen.getByLabelText(/departure airport/i), {
      target: { value: "othh" },
    });
    fireEvent.change(screen.getByLabelText(/number of batches/i), {
      target: { value: "2" },
    });
    fireEvent.click(screen.getByRole("button", { name: /run batch now/i }));

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(
        /created 14 pallets across 2 batch\(es\)/i,
      );
    });
    expect(screen.getByText(/Qrlive1000001/)).toBeInTheDocument();

    const genCall = fetchSpy.mock.calls.find(([input]) => {
      const url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      return url.includes("/api/cargo/admin/generator/run");
    });
    expect(genCall).toBeDefined();

    // Second run shows skipped_reason cleanly
    fireEvent.click(screen.getByRole("button", { name: /run batch now/i }));
    expect(
      await screen.findByText(/global active pallet cap reached/i),
    ).toBeInTheDocument();
  });

  it("requires 1.5s hold via HoldToConfirmButton before triggering cleanup", async () => {
    vi.useFakeTimers();
    const cleanupResp: CargoCleanupRunOut = {
      reservations_released: 2,
      pallets_expired: 1,
      claims_auto_released: 3,
      old_pallets_deleted: 4,
    };

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url;
        if (url.includes("/admin/cleanup/run")) {
          return jsonResponse(cleanupResp);
        }
        return jsonResponse(baseOverview);
      });

    renderWithStore();

    await act(async () => {
      await vi.runOnlyPendingTimersAsync();
    });

    const holdBtn = screen.getByRole("button", {
      name: /hold 1\.5s to run cleanup now/i,
    });

    // Early release (< 1500ms) must NOT trigger cleanup
    fireEvent.pointerDown(holdBtn);
    act(() => {
      vi.advanceTimersByTime(800);
    });
    fireEvent.pointerUp(holdBtn);

    const cleanupCallsBefore = fetchSpy.mock.calls.filter(([input]) => {
      const url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      return url.includes("/api/cargo/admin/cleanup/run");
    });
    expect(cleanupCallsBefore).toHaveLength(0);

    // Full 1500ms hold triggers cleanup
    fireEvent.pointerDown(holdBtn);
    await act(async () => {
      vi.advanceTimersByTime(1500);
    });

    await act(async () => {
      await vi.runOnlyPendingTimersAsync();
    });

    const cleanupCallsAfter = fetchSpy.mock.calls.filter(([input]) => {
      const url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      return url.includes("/api/cargo/admin/cleanup/run");
    });
    expect(cleanupCallsAfter).toHaveLength(1);
    expect(screen.getByRole("status")).toHaveTextContent(
      /2 expired reservations cleared/i,
    );
    expect(screen.getByRole("status")).toHaveTextContent(/4 old records purged/i);
  });
});
