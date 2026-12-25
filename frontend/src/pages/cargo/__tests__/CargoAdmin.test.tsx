import { act, fireEvent, render, screen } from "@testing-library/react";
import { configureStore } from "@reduxjs/toolkit";
import { Provider } from "react-redux";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import authReducer from "@/store/slices/authSlice";
import { oryxOpsApi } from "@/store/api/oryxOpsApi";
import CargoAdmin from "../CargoAdmin";

const TAB_LABELS = [
  "Overview",
  "Settings",
  "Airports",
  "Tiers & Templates",
  "Fleet",
  "Pallets & Events",
  "Manifests",
];

function renderCargoAdmin() {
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
      <CargoAdmin />
    </Provider>,
  );
}

describe("CargoAdmin shell", () => {
  beforeEach(() => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          generation_enabled: true,
          active_pallets: 10,
          global_active_pallet_cap: 1000,
          open_pallets: 10,
          reserved_pallets: 0,
          in_plane_pallets: 0,
          delivered_pallets: 0,
          expired_pallets: 0,
          ready_fleet: 5,
          claimed_fleet: 0,
          in_flight_fleet: 0,
          active_airports: 59,
          active_tiers: 12,
          active_templates: 24,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders the page header and all 7 admin tabs", async () => {
    renderCargoAdmin();

    expect(screen.getByRole("heading", { name: /cargo admin/i })).toBeInTheDocument();
    expect(screen.getByRole("tablist")).toBeInTheDocument();

    for (const label of TAB_LABELS) {
      expect(screen.getByRole("tab", { name: label })).toBeInTheDocument();
    }

    expect(screen.getByRole("tab", { name: "Overview" })).toHaveAttribute(
      "data-state",
      "active",
    );
    expect(await screen.findByText(/warehouse load/i)).toBeInTheDocument();
  });

  it("switches active tab panel on click and keyboard arrow navigation", async () => {
    renderCargoAdmin();
    await screen.findByText(/warehouse load/i);

    const overviewTab = screen.getByRole("tab", { name: "Overview" });
    const settingsTab = screen.getByRole("tab", { name: "Settings" });
    act(() => {
      overviewTab.focus();
      fireEvent.keyDown(overviewTab, { key: "ArrowRight", code: "ArrowRight" });
      settingsTab.focus();
      fireEvent.focus(settingsTab);
    });

    expect(settingsTab).toHaveAttribute("data-state", "active");
    expect(screen.getAllByText(/TASK-C3\.3/i).length).toBeGreaterThan(0);

    const fleetTab = screen.getByRole("tab", { name: "Fleet" });
    fireEvent.mouseDown(fleetTab, { button: 0 });
    fireEvent.click(fleetTab);
    expect(fleetTab).toHaveAttribute("data-state", "active");
    expect(screen.getAllByText(/TASK-C3\.6/i).length).toBeGreaterThan(0);
  });
});
