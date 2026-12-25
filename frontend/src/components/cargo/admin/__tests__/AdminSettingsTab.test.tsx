import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { configureStore } from "@reduxjs/toolkit";
import { Provider } from "react-redux";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import authReducer from "@/store/slices/authSlice";
import { oryxOpsApi } from "@/store/api/oryxOpsApi";
import type { CargoSettingOut } from "@/types/cargo";
import AdminSettingsTab from "../AdminSettingsTab";

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function renderSettingsTab() {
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
      <AdminSettingsTab />
    </Provider>,
  );
}

const sampleSettings: CargoSettingOut[] = [
  {
    setting_key: "generation_enabled",
    setting_value: "1",
    description: "Global pause (0) / resume (1) for automatic pallet generation",
    updated_by_pilot_id: 1,
    updated_at: "2026-12-25T08:20:00Z",
  },
  {
    setting_key: "generation_interval_minutes",
    setting_value: "60",
    description: "How often the generator runs (minutes)",
    updated_by_pilot_id: 1,
    updated_at: "2026-12-25T08:20:00Z",
  },
  {
    setting_key: "batch_size_min",
    setting_value: "5",
    description: "Minimum individual pallets spawned per batch",
    updated_by_pilot_id: 1,
    updated_at: "2026-12-25T08:20:00Z",
  },
  {
    setting_key: "batch_size_max",
    setting_value: "10",
    description: "Maximum individual pallets spawned per batch",
    updated_by_pilot_id: 1,
    updated_at: "2026-12-25T08:20:00Z",
  },
  {
    setting_key: "max_batches_per_run",
    setting_value: "3",
    description: "Hard cap on batches created per generator run",
    updated_by_pilot_id: 1,
    updated_at: "2026-12-25T08:20:00Z",
  },
  {
    setting_key: "global_active_pallet_cap",
    setting_value: "1000",
    description: "Global cap on active pallets",
    updated_by_pilot_id: 1,
    updated_at: "2026-12-25T08:20:00Z",
  },
  {
    setting_key: "hub_destination_weight",
    setting_value: "0.45",
    description: "Probability bias (0.0-1.0) toward routing spawned pallets to OTHH",
    updated_by_pilot_id: 1,
    updated_at: "2026-12-25T08:20:00Z",
  },
  {
    setting_key: "min_route_distance_nm",
    setting_value: "500",
    description: "Minimum allowed generated route distance (NM)",
    updated_by_pilot_id: 1,
    updated_at: "2026-12-25T08:20:00Z",
  },
  {
    setting_key: "max_route_distance_nm",
    setting_value: "4800",
    description: "Maximum allowed generated route distance (NM)",
    updated_by_pilot_id: 1,
    updated_at: "2026-12-25T08:20:00Z",
  },
  {
    setting_key: "max_reserved_pallets_per_pilot",
    setting_value: "60",
    description: "Maximum pallets a pilot can reserve simultaneously",
    updated_by_pilot_id: 1,
    updated_at: "2026-12-25T08:20:00Z",
  },
  {
    setting_key: "reservation_ttl_days",
    setting_value: "7",
    description: "Maximum reservation hold duration (days)",
    updated_by_pilot_id: 1,
    updated_at: "2026-12-25T08:20:00Z",
  },
  {
    setting_key: "claim_timeout_othh_hours",
    setting_value: "6",
    description: "Auto-release timer when aircraft is claimed at OTHH (hours)",
    updated_by_pilot_id: 1,
    updated_at: "2026-12-25T08:20:00Z",
  },
  {
    setting_key: "claim_timeout_outstation_hours",
    setting_value: "12",
    description: "Auto-release timer when aircraft is claimed outside OTHH (hours)",
    updated_by_pilot_id: 1,
    updated_at: "2026-12-25T08:20:00Z",
  },
  {
    setting_key: "retention_months",
    setting_value: "3",
    description: "Months before delivered or expired pallets are deleted",
    updated_by_pilot_id: 1,
    updated_at: "2026-12-25T08:20:00Z",
  },
  {
    setting_key: "q_prime_spawn_chance",
    setting_value: "0.10",
    description: "Probability a generated pallet gets Q-Prime rush tag",
    updated_by_pilot_id: 1,
    updated_at: "2026-12-25T08:20:00Z",
  },
  {
    setting_key: "dg_spawn_chance",
    setting_value: "0.05",
    description: "Probability a generated pallet gets Dangerous Goods tag",
    updated_by_pilot_id: 1,
    updated_at: "2026-12-25T08:20:00Z",
  },
];

describe("AdminSettingsTab (TASK-C3.3)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders all 16 settings with disabled Save buttons initially", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      jsonResponse(sampleSettings),
    );

    renderSettingsTab();

    expect(await screen.findByText("generation_enabled")).toBeInTheDocument();
    expect(screen.getByText("dg_spawn_chance")).toBeInTheDocument();
    expect(screen.getByText("16 settings")).toBeInTheDocument();

    const saveButtons = screen.getAllByRole("button", { name: /^save /i });
    expect(saveButtons).toHaveLength(16);
    for (const btn of saveButtons) {
      expect(btn).toBeDisabled();
    }
  });

  it("marks edited rows as Unsaved, enables Save, and persists via PATCH with inline feedback", async () => {
    let settings = sampleSettings.map((s) => ({ ...s }));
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

        if (url.includes("/admin/settings/hub_destination_weight") && method === "PATCH") {
          const updated: CargoSettingOut = {
            ...settings[6],
            setting_value: "0.60",
            updated_at: "2026-12-26T00:45:00Z",
          };
          settings = settings.map((s) =>
            s.setting_key === "hub_destination_weight" ? updated : s,
          );
          return jsonResponse(updated);
        }
        return jsonResponse(settings);
      });

    renderSettingsTab();
    await screen.findByText("hub_destination_weight");

    const input = screen.getByLabelText(/value for hub_destination_weight/i);
    fireEvent.change(input, { target: { value: "0.60" } });

    expect(screen.getByText("Unsaved")).toBeInTheDocument();
    expect(screen.getByText(/1 unsaved change/i)).toBeInTheDocument();

    const saveBtn = screen.getByRole("button", {
      name: /save hub_destination_weight/i,
    });
    expect(saveBtn).toBeEnabled();
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(/saved/i);
    });
    expect(screen.queryByText("Unsaved")).not.toBeInTheDocument();
    expect(saveBtn).toBeDisabled();

    const patchCall = fetchSpy.mock.calls.find(([inputArg, initArg]) => {
      const url =
        typeof inputArg === "string"
          ? inputArg
          : inputArg instanceof URL
            ? inputArg.toString()
            : inputArg.url;
      const method = (
        initArg?.method ?? (inputArg instanceof Request ? inputArg.method : "GET")
      ).toUpperCase();
      return (
        url.includes("/api/cargo/admin/settings/hub_destination_weight") &&
        method === "PATCH"
      );
    });
    expect(patchCall).toBeDefined();
  });

  it("shows inline error feedback when PATCH fails and filters settings by search", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      const method = (
        init?.method ?? (input instanceof Request ? input.method : "GET")
      ).toUpperCase();

      if (url.includes("/admin/settings/") && method === "PATCH") {
        return jsonResponse({ detail: "Invalid setting value" }, 422);
      }
      return jsonResponse(sampleSettings);
    });

    renderSettingsTab();
    await screen.findByText("batch_size_min");

    // Search filter narrows rows cleanly
    fireEvent.change(screen.getByPlaceholderText(/filter settings/i), {
      target: { value: "batch_size" },
    });
    expect(screen.getByText("2 settings")).toBeInTheDocument();
    expect(screen.queryByText("dg_spawn_chance")).not.toBeInTheDocument();

    const input = screen.getByLabelText(/value for batch_size_min/i);
    fireEvent.change(input, { target: { value: "99" } });
    fireEvent.click(
      screen.getByRole("button", { name: /save batch_size_min/i }),
    );

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        /invalid setting value/i,
      );
    });
  });
});
