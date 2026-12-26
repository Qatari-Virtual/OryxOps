import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { configureStore } from "@reduxjs/toolkit";
import { Provider } from "react-redux";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import authReducer from "@/store/slices/authSlice";
import { oryxOpsApi } from "@/store/api/oryxOpsApi";
import type { CargoFleetOut, CargoPalletOut } from "@/types/cargo";
import CargoWarehouse from "../CargoWarehouse";

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function getRequestUrl(input: RequestInfo | URL): string {
  return typeof input === "string"
    ? input
    : input instanceof URL
      ? input.toString()
      : input.url;
}

function getRequestMethod(input: RequestInfo | URL, init?: RequestInit): string {
  if (init?.method) return init.method.toUpperCase();
  if (typeof Request !== "undefined" && input instanceof Request) {
    return input.method.toUpperCase();
  }
  return "GET";
}

function renderCargoWarehouse() {
  const store = configureStore({
    reducer: {
      auth: authReducer,
      [oryxOpsApi.reducerPath]: oryxOpsApi.reducer,
    },
    preloadedState: {
      auth: {
        user: {
          id: 42,
          username: "QRV003",
          callsign: "QRV003",
          has_pilot_access: true,
        } as never,
        token: "pilot-token",
        loading: false,
        error: null,
      },
    },
    middleware: (getDefaultMiddleware) =>
      getDefaultMiddleware().concat(oryxOpsApi.middleware),
  });

  return render(
    <Provider store={store}>
      <MemoryRouter initialEntries={["/cargo/warehouse"]}>
        <Routes>
          <Route path="/cargo/warehouse" element={<CargoWarehouse />} />
          <Route
            path="/cargo/dispatch/:fleetId"
            element={<div data-testid="dispatch-route">Dispatch Screen</div>}
          />
          <Route
            path="/cargo"
            element={<div data-testid="fleet-route">Cargo Fleet</div>}
          />
        </Routes>
      </MemoryRouter>
    </Provider>,
  );
}

const sampleFleet: CargoFleetOut[] = [
  {
    id: 1,
    registration: "A7-BFA",
    type_icao: "B77F",
    mode: "LIVE",
    live_aircraft_id: "uuid-1",
    current_icao: "OTHH",
    status: "READY",
    claimed_by_pilot_id: null,
    claimed_by_copilot_id: null,
    claimed_at: null,
    claim_expires_at: null,
    profile: null,
    live_status: null,
  },
  {
    id: 2,
    registration: "A7-VFB",
    type_icao: "B77F",
    mode: "VIRTUAL",
    live_aircraft_id: null,
    current_icao: "EBLG",
    status: "READY",
    claimed_by_pilot_id: null,
    claimed_by_copilot_id: null,
    claimed_at: null,
    claim_expires_at: null,
    profile: null,
    live_status: null,
  },
];

function makeInitialPallets(): CargoPalletOut[] {
  return [
    {
      pallet_id: "QRLV-1001",
      product_id: 9,
      tier_name: "QR Live",
      id_prefix: "Qrlive",
      template_id: 17,
      display_name: "Racehorse Air Stall",
      image_id: "qr_live_01",
      origin_icao: "OTHH",
      current_icao: "OTHH",
      current_fleet_id: null,
      current_slot_code: null,
      destination_icao: "EBLG",
      weight_kg: 3200,
      slots_required: 2,
      effective_deck_rule: "MAIN_ONLY",
      notoc_code: "AVI",
      is_q_prime: true,
      is_dangerous_goods: false,
      status: "OPEN",
      reserved_by_pilot_id: null,
      reserved_expires_at: null,
      current_manifest_id: null,
      expires_at: "2026-12-30T12:00:00Z",
      delivered_at: null,
      created_at: "2026-12-26T00:00:00Z",
      updated_at: "2026-12-26T00:00:00Z",
    },
    {
      pallet_id: "QRLV-1002",
      product_id: 9,
      tier_name: "QR Live",
      id_prefix: "Qrlive",
      template_id: 17,
      display_name: "Racehorse Air Stall",
      image_id: "qr_live_01",
      origin_icao: "OTHH",
      current_icao: "OTHH",
      current_fleet_id: null,
      current_slot_code: null,
      destination_icao: "EBLG",
      weight_kg: 3150,
      slots_required: 2,
      effective_deck_rule: "MAIN_ONLY",
      notoc_code: "AVI",
      is_q_prime: true,
      is_dangerous_goods: false,
      status: "RESERVED",
      reserved_by_pilot_id: 42,
      reserved_expires_at: "2027-01-02T00:00:00Z",
      current_manifest_id: null,
      expires_at: "2026-12-30T12:00:00Z",
      delivered_at: null,
      created_at: "2026-12-26T00:05:00Z",
      updated_at: "2026-12-26T00:05:00Z",
    },
    {
      pallet_id: "QRDR-2001",
      product_id: 12,
      tier_name: "QR Drive",
      id_prefix: "Qrdrive",
      template_id: 23,
      display_name: "Supercar Air Deck Rack",
      image_id: "qr_drive_01",
      origin_icao: "EBLG",
      current_icao: "EBLG",
      current_fleet_id: null,
      current_slot_code: null,
      destination_icao: "OTHH",
      weight_kg: 2600,
      slots_required: 1,
      effective_deck_rule: "ANY",
      notoc_code: null,
      is_q_prime: false,
      is_dangerous_goods: true,
      status: "OPEN",
      reserved_by_pilot_id: null,
      reserved_expires_at: null,
      current_manifest_id: null,
      expires_at: "2026-12-31T12:00:00Z",
      delivered_at: null,
      created_at: "2026-12-26T01:00:00Z",
      updated_at: "2026-12-26T01:00:00Z",
    },
  ];
}

describe("CargoWarehouse Page (TASK-C4.2)", () => {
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

  it("calls GET /api/cargo/warehouse with matching filter query params", async () => {
    const pallets = makeInitialPallets();

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url = getRequestUrl(input);
        if (url.includes("/cargo/fleet")) {
          return jsonResponse(sampleFleet);
        }
        const parsed = new URL(url, "http://localhost");
        let filtered = pallets;
        const currentIcao = parsed.searchParams.get("current_icao");
        const deckRule = parsed.searchParams.get("deck_rule");
        const isQPrime = parsed.searchParams.get("is_q_prime");
        const isDg = parsed.searchParams.get("is_dangerous_goods");
        const reservedByMe = parsed.searchParams.get("reserved_by_me");
        const destIcao = parsed.searchParams.get("destination_icao");
        const originIcao = parsed.searchParams.get("origin_icao");
        const search = parsed.searchParams.get("search");

        if (currentIcao) {
          filtered = filtered.filter((p) => p.current_icao === currentIcao);
        }
        if (deckRule) {
          filtered = filtered.filter((p) => p.effective_deck_rule === deckRule);
        }
        if (isQPrime === "true") {
          filtered = filtered.filter((p) => p.is_q_prime);
        }
        if (isDg === "true") {
          filtered = filtered.filter((p) => p.is_dangerous_goods);
        }
        if (reservedByMe === "true") {
          filtered = filtered.filter((p) => p.reserved_by_pilot_id === 42);
        }
        if (destIcao) {
          filtered = filtered.filter((p) => p.destination_icao === destIcao);
        }
        if (originIcao) {
          filtered = filtered.filter((p) => p.origin_icao === originIcao);
        }
        if (search) {
          const term = search.toLowerCase();
          filtered = filtered.filter(
            (p) =>
              p.pallet_id.toLowerCase().includes(term) ||
              p.destination_icao.toLowerCase().includes(term),
          );
        }

        return jsonResponse({
          items: filtered,
          total: filtered.length,
          page: 1,
          page_size: 100,
        });
      });

    renderCargoWarehouse();

    expect(await screen.findByText(/Racehorse Air Stall/i)).toBeInTheDocument();
    expect(screen.getByText(/My Reservations: 1 \/ 60 Pallets/i)).toBeInTheDocument();

    // Select EBLG airport from the left sidebar
    const eblgCard = screen.getByRole("button", { name: /EBLG/i });
    fireEvent.click(eblgCard);
    await waitFor(() => {
      expect(
        fetchSpy.mock.calls.some(([u]) =>
          getRequestUrl(u).includes("current_icao=EBLG"),
        ),
      ).toBe(true);
    });

    // Click Q-Prime modifier chip
    fireEvent.click(screen.getByRole("button", { name: /^Q-Prime$/i }));
    await waitFor(() => {
      expect(
        fetchSpy.mock.calls.some(([u]) =>
          getRequestUrl(u).includes("is_q_prime=true"),
        ),
      ).toBe(true);
    });

    // Click DG (CAO) modifier chip
    fireEvent.click(screen.getByRole("button", { name: /^DG \(CAO\)$/i }));
    await waitFor(() => {
      expect(
        fetchSpy.mock.calls.some(([u]) =>
          getRequestUrl(u).includes("is_dangerous_goods=true"),
        ),
      ).toBe(true);
    });

    // Filter by destination ICAO & search
    fireEvent.change(screen.getByLabelText(/destination icao/i), {
      target: { value: "othh" },
    });
    await waitFor(() => {
      expect(
        fetchSpy.mock.calls.some(([u]) =>
          getRequestUrl(u).includes("destination_icao=OTHH"),
        ),
      ).toBe(true);
    });

    fireEvent.change(screen.getByLabelText(/search pallets or routes/i), {
      target: { value: "QRDR" },
    });
    await waitFor(() => {
      expect(
        fetchSpy.mock.calls.some(([u]) =>
          getRequestUrl(u).includes("search=QRDR"),
        ),
      ).toBe(true);
    });
  });

  it("reserves and unreserves pallets with immediate UI cache updates and supports Map View & Claim CTA", async () => {
    let pallets = makeInitialPallets();

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = getRequestUrl(input);
        const method = getRequestMethod(input, init);
        if (url.includes("/cargo/fleet/1/claim") && method === "POST") {
          return jsonResponse({
            ...sampleFleet[0],
            status: "CLAIMED",
            claimed_by_pilot_id: 42,
          });
        }
        if (url.includes("/cargo/fleet")) {
          return jsonResponse(sampleFleet);
        }
        const reserveMatch = url.match(/\/cargo\/pallets\/([^/]+)\/reserve$/);
        if (reserveMatch && method === "POST") {
          const pid = decodeURIComponent(reserveMatch[1]);
          pallets = pallets.map((p) =>
            p.pallet_id === pid
              ? { ...p, status: "RESERVED", reserved_by_pilot_id: 42 }
              : p,
          );
          return jsonResponse(pallets.find((p) => p.pallet_id === pid));
        }
        const unreserveMatch = url.match(/\/cargo\/pallets\/([^/]+)\/unreserve$/);
        if (unreserveMatch && method === "POST") {
          const pid = decodeURIComponent(unreserveMatch[1]);
          pallets = pallets.map((p) =>
            p.pallet_id === pid
              ? { ...p, status: "OPEN", reserved_by_pilot_id: null }
              : p,
          );
          return jsonResponse(pallets.find((p) => p.pallet_id === pid));
        }
        const parsed = new URL(url, "http://localhost");
        const reservedByMe = parsed.searchParams.get("reserved_by_me");
        const currentIcao = parsed.searchParams.get("current_icao");
        let filtered = pallets;
        if (reservedByMe === "true") {
          filtered = filtered.filter((p) => p.reserved_by_pilot_id === 42);
        } else if (currentIcao) {
          filtered = filtered.filter((p) => p.current_icao === currentIcao);
        }
        return jsonResponse({
          items: filtered,
          total: filtered.length,
          page: 1,
          page_size: 100,
        });
      });

    renderCargoWarehouse();

    expect(await screen.findByText(/Racehorse Air Stall/i)).toBeInTheDocument();
    expect(screen.getByText(/My Reservations: 1 \/ 60 Pallets/i)).toBeInTheDocument();

    // Expand Racehorse Air Stall AWB batch to pick individual pallets
    const pickButtons = screen.getAllByRole("button", { name: /pick single/i });
    fireEvent.click(pickButtons[0]);

    expect(await screen.findByText(/QRLV-1001/i)).toBeInTheDocument();

    // Reserve QRLV-1001
    fireEvent.click(
      screen.getByRole("button", { name: /reserve QRLV-1001/i }),
    );
    await waitFor(() => {
      expect(
        screen.getByText(/My Reservations: 2 \/ 60 Pallets/i),
      ).toBeInTheDocument();
    });

    // Unreserve QRLV-1002
    fireEvent.click(
      screen.getByRole("button", { name: /unreserve QRLV-1002/i }),
    );
    await waitFor(() => {
      expect(
        screen.getByText(/My Reservations: 1 \/ 60 Pallets/i),
      ).toBeInTheDocument();
    });

    // Switch to Map View and verify airport markers render
    fireEvent.click(screen.getByRole("button", { name: /^Map View$/i }));
    expect(
      await screen.findByTestId("warehouse-map-panel"),
    ).toBeInTheDocument();

    // Claim ready aircraft at selected airport from sticky bottom bar
    const claimCta = screen.getByRole("button", {
      name: /Claim A7-BFA & Load at OTHH/i,
    });
    fireEvent.click(claimCta);

    await waitFor(() => {
      expect(screen.getByTestId("dispatch-route")).toBeInTheDocument();
    });
    expect(
      fetchSpy.mock.calls.some(([u]) =>
        getRequestUrl(u).includes("/cargo/fleet/1/claim"),
      ),
    ).toBe(true);
  });
});
