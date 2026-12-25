import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { configureStore } from "@reduxjs/toolkit";
import { Provider } from "react-redux";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import authReducer from "@/store/slices/authSlice";
import { oryxOpsApi } from "@/store/api/oryxOpsApi";
import type { CargoAirportOut } from "@/types/cargo";
import AdminAirportsTab from "../AdminAirportsTab";

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function renderAirportsTab() {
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
      <AdminAirportsTab />
    </Provider>,
  );
}

const sampleAirports: CargoAirportOut[] = [
  {
    icao: "OTHH",
    tier: "HUB",
    pallet_capacity: 200,
    is_active: true,
    created_at: "2026-12-25T08:00:00Z",
    updated_at: "2026-12-25T08:00:00Z",
  },
  {
    icao: "EGLL",
    tier: "MAJOR",
    pallet_capacity: 100,
    is_active: true,
    created_at: "2026-12-25T08:00:00Z",
    updated_at: "2026-12-25T08:00:00Z",
  },
  {
    icao: "HKJK",
    tier: "SPOKE",
    pallet_capacity: 50,
    is_active: false,
    created_at: "2026-12-25T08:00:00Z",
    updated_at: "2026-12-25T08:00:00Z",
  },
];

describe("AdminAirportsTab (TASK-C3.4)", () => {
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
    vi.restoreAllMocks();
  });

  it("renders airports, filters by ShimmerInput search and tier Select", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      jsonResponse(sampleAirports),
    );

    renderAirportsTab();

    expect(await screen.findByText("OTHH")).toBeInTheDocument();
    expect(screen.getByText("EGLL")).toBeInTheDocument();
    expect(screen.getByText("HKJK")).toBeInTheDocument();
    expect(screen.getByText("3 airports")).toBeInTheDocument();

    // Search via ShimmerInput
    const searchInput = screen.getByPlaceholderText(/search icao/i);
    fireEvent.change(searchInput, { target: { value: "egll" } });
    expect(screen.getByText("EGLL")).toBeInTheDocument();
    expect(screen.queryByText("OTHH")).not.toBeInTheDocument();
    expect(screen.getByText("1 airport")).toBeInTheDocument();

    // Clear search
    fireEvent.click(screen.getByRole("button", { name: /clear input/i }));
    expect(screen.getByText("3 airports")).toBeInTheDocument();

    // Filter by tier using Select
    const tierFilterTrigger = screen.getByRole("combobox", {
      name: /filter by tier/i,
    });
    fireEvent.keyDown(tierFilterTrigger, { key: "ArrowDown" });
    const hubOption = await screen.findByRole("option", { name: "HUB" });
    fireEvent.click(hubOption);

    expect(screen.getByText("OTHH")).toBeInTheDocument();
    expect(screen.queryByText("EGLL")).not.toBeInTheDocument();
    expect(screen.queryByText("HKJK")).not.toBeInTheDocument();
  });

  it("validates Add Airport modal and creates a new airport via POST", async () => {
    let airports = [...sampleAirports];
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

        if (url.endsWith("/admin/airports") && method === "POST") {
          const created: CargoAirportOut = {
            icao: "EDDF",
            tier: "SPOKE",
            pallet_capacity: 80,
            is_active: true,
            created_at: "2026-12-26T00:55:00Z",
            updated_at: "2026-12-26T00:55:00Z",
          };
          airports = [...airports, created];
          return jsonResponse(created, 201);
        }
        return jsonResponse(airports);
      });

    renderAirportsTab();
    await screen.findByText("OTHH");

    fireEvent.click(screen.getByRole("button", { name: /add airport/i }));

    // Invalid ICAO should show validation error without calling POST
    fireEvent.change(screen.getByLabelText(/icao code/i), {
      target: { value: "12" },
    });
    fireEvent.click(screen.getByRole("button", { name: /create airport/i }));
    expect(screen.getByRole("alert")).toHaveTextContent(/4-letter/i);

    // Negative capacity should show validation error
    fireEvent.change(screen.getByLabelText(/icao code/i), {
      target: { value: "eddf" },
    });
    fireEvent.change(screen.getByLabelText(/pallet capacity/i), {
      target: { value: "-5" },
    });
    fireEvent.click(screen.getByRole("button", { name: /create airport/i }));
    expect(screen.getByRole("alert")).toHaveTextContent(/non-negative|between 0/i);

    // Valid submit
    fireEvent.change(screen.getByLabelText(/pallet capacity/i), {
      target: { value: "80" },
    });
    fireEvent.click(screen.getByRole("button", { name: /create airport/i }));

    await waitFor(() => {
      expect(screen.getByText("EDDF")).toBeInTheDocument();
    });

    const postCall = fetchSpy.mock.calls.find(([inputArg, initArg]) => {
      const url =
        typeof inputArg === "string"
          ? inputArg
          : inputArg instanceof URL
            ? inputArg.toString()
            : inputArg.url;
      const method = (
        initArg?.method ?? (inputArg instanceof Request ? inputArg.method : "GET")
      ).toUpperCase();
      return url.endsWith("/api/cargo/admin/airports") && method === "POST";
    });
    expect(postCall).toBeDefined();
  });

  it("supports inline capacity/tier edit and active toggle via PATCH", async () => {
    let airports = sampleAirports.map((a) => ({ ...a }));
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

        if (url.includes("/admin/airports/EGLL") && method === "PATCH") {
          const updated: CargoAirportOut = {
            ...airports[1],
            pallet_capacity: 150,
            updated_at: "2026-12-26T00:56:00Z",
          };
          airports = airports.map((a) => (a.icao === "EGLL" ? updated : a));
          return jsonResponse(updated);
        }
        if (url.includes("/admin/airports/HKJK") && method === "PATCH") {
          const updated: CargoAirportOut = {
            ...airports[2],
            is_active: true,
            updated_at: "2026-12-26T00:56:00Z",
          };
          airports = airports.map((a) => (a.icao === "HKJK" ? updated : a));
          return jsonResponse(updated);
        }
        return jsonResponse(airports);
      });

    renderAirportsTab();
    await screen.findByText("EGLL");

    const capInput = screen.getByLabelText(/capacity for EGLL/i);
    fireEvent.change(capInput, { target: { value: "150" } });

    const saveBtn = screen.getByRole("button", { name: /save EGLL/i });
    expect(saveBtn).toBeEnabled();
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(/saved EGLL/i);
    });

    const toggleHkjk = screen.getByRole("button", {
      name: /toggle status for HKJK/i,
    });
    expect(toggleHkjk).toHaveTextContent("Paused");
    fireEvent.click(toggleHkjk);

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /toggle status for HKJK/i }),
      ).toHaveTextContent("Active");
    });

    const patchCalls = fetchSpy.mock.calls.filter(([inputArg, initArg]) => {
      const url =
        typeof inputArg === "string"
          ? inputArg
          : inputArg instanceof URL
            ? inputArg.toString()
            : inputArg.url;
      const method = (
        initArg?.method ?? (inputArg instanceof Request ? inputArg.method : "GET")
      ).toUpperCase();
      return url.includes("/api/cargo/admin/airports/") && method === "PATCH";
    });
    expect(patchCalls.length).toBeGreaterThanOrEqual(2);
  });
});
