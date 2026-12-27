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

function renderCargoAdmin(callsign = "QRV002", canManageCargoAdmin = true) {
  const store = configureStore({
    reducer: {
      auth: authReducer,
      [oryxOpsApi.reducerPath]: oryxOpsApi.reducer,
    },
    preloadedState: {
      auth: {
        user: {
          id: 2,
          callsign,
          name: "Test Staff",
          is_staff: true,
          is_admin: false,
          can_manage_cargo_admin: canManageCargoAdmin,
        },
        token: "staff-token",
        loading: false,
        error: null,
      },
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
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      if (url.includes("/admin/pallets")) {
        return new Response(
          JSON.stringify({
            items: [],
            total: 0,
            page: 1,
            page_size: 20,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/admin/manifests")) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/admin/fleet")) {
        return new Response(
          JSON.stringify([
            {
              id: 1,
              registration: "A7-BFA",
              type_icao: "B77F",
              mode: "LIVE",
              live_aircraft_id: null,
              current_icao: "OTHH",
              status: "READY",
              claimed_by_pilot_id: null,
              claimed_by_copilot_id: null,
              claimed_at: null,
              claim_expires_at: null,
              profile: null,
            },
          ]),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/admin/product-tiers") || url.includes("/admin/templates")) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/admin/airports")) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/admin/settings")) {
        return new Response(
          JSON.stringify([
            {
              setting_key: "generation_enabled",
              setting_value: "1",
              description: "Auto generation toggle",
              updated_by_pilot_id: 1,
              updated_at: "2026-12-25T08:20:00Z",
            },
          ]),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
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
      );
    });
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
    expect(await screen.findByText("generation_enabled")).toBeInTheDocument();

    const fleetTab = screen.getByRole("tab", { name: "Fleet" });
    fireEvent.mouseDown(fleetTab, { button: 0 });
    fireEvent.click(fleetTab);
    expect(fleetTab).toHaveAttribute("data-state", "active");
    expect(await screen.findByText("A7-BFA")).toBeInTheDocument();

    const palletsTab = screen.getByRole("tab", { name: "Pallets & Events" });
    fireEvent.mouseDown(palletsTab, { button: 0 });
    fireEvent.click(palletsTab);
    expect(palletsTab).toHaveAttribute("data-state", "active");
    expect(
      await screen.findByText(/no pallets match the current filters/i),
    ).toBeInTheDocument();

    const manifestsTab = screen.getByRole("tab", { name: "Manifests" });
    fireEvent.mouseDown(manifestsTab, { button: 0 });
    fireEvent.click(manifestsTab);
    expect(manifestsTab).toHaveAttribute("data-state", "active");
    expect(
      await screen.findByText(/no manifests match the current filters/i),
    ).toBeInTheDocument();
  });

  it("restricts staff without can_manage_cargo_admin to Airports and Tiers & Templates", async () => {
    renderCargoAdmin("QRV008", false);

    expect(screen.getByRole("tab", { name: "Airports" })).toHaveAttribute(
      "data-state",
      "active",
    );
    expect(screen.getByRole("tab", { name: "Tiers & Templates" })).toBeInTheDocument();

    for (const hiddenLabel of [
      "Overview",
      "Settings",
      "Fleet",
      "Pallets & Events",
      "Manifests",
    ]) {
      expect(screen.queryByRole("tab", { name: hiddenLabel })).not.toBeInTheDocument();
    }
  });
});
