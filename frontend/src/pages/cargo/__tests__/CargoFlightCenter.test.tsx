import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { configureStore } from "@reduxjs/toolkit";
import { Provider } from "react-redux";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import authReducer from "@/store/slices/authSlice";
import { oryxOpsApi } from "@/store/api/oryxOpsApi";
import type {
  CargoDeckOut,
  CargoFleetOut,
  CargoManifestDetailOut,
  CargoManifestRouteOptionsOut,
  CargoPalletOut,
} from "@/types/cargo";
import CargoFlightCenter from "../CargoFlightCenter";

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

async function getRequestBody(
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

const SAMPLE_PALLETS: CargoPalletOut[] = [
  {
    pallet_id: "Qrpharma200014",
    product_id: 2,
    tier_name: "QR PHARMA",
    id_prefix: "Qrpharma",
    template_id: 2,
    display_name: "Cold Chain Vaccines",
    image_id: "qr_pharma_01",
    origin_icao: "OTHH",
    current_icao: null,
    current_fleet_id: 1,
    current_slot_code: "MD-01",
    destination_icao: "EBLG",
    weight_kg: 2400,
    slots_required: 1,
    effective_deck_rule: "ANY",
    notoc_code: null,
    is_q_prime: true,
    is_dangerous_goods: false,
    status: "IN_PLANE",
    reserved_by_pilot_id: 42,
    reserved_expires_at: null,
    current_manifest_id: 10,
    expires_at: "2026-12-28T12:00:00Z",
    delivered_at: null,
    created_at: "2026-12-26T09:00:00Z",
    updated_at: "2026-12-26T09:00:00Z",
  },
  {
    pallet_id: "Qrlive1000001",
    product_id: 9,
    tier_name: "QR LIVE",
    id_prefix: "Qrlive",
    template_id: 1,
    display_name: "Equine Air Stall",
    image_id: "qr_live_01",
    origin_icao: "OTHH",
    current_icao: null,
    current_fleet_id: 1,
    current_slot_code: "MD-03",
    destination_icao: "KJFK",
    weight_kg: 3200,
    slots_required: 1,
    effective_deck_rule: "MAIN_ONLY",
    notoc_code: "AVI",
    is_q_prime: false,
    is_dangerous_goods: false,
    status: "IN_PLANE",
    reserved_by_pilot_id: 42,
    reserved_expires_at: null,
    current_manifest_id: 10,
    expires_at: null,
    delivered_at: null,
    created_at: "2026-12-26T09:00:00Z",
    updated_at: "2026-12-26T09:00:00Z",
  },
];

function makeInitialState() {
  const fleet: CargoFleetOut = {
    id: 1,
    registration: "A7-BFA",
    type_icao: "B77F",
    mode: "LIVE",
    live_aircraft_id: "uuid-1",
    current_icao: "OTHH",
    status: "CLAIMED",
    claimed_by_pilot_id: 42,
    claimed_by_copilot_id: null,
    claimed_at: "2026-12-26T10:00:00Z",
    claim_expires_at: "2099-12-26T22:00:00Z",
    profile: {
      type_icao: "B77F",
      display_name: "Boeing 777F",
      main_deck_slots: 27,
      lower_deck_slots: 10,
      max_payload_kg: 102000,
      max_range_nm: 4970,
      is_active: true,
    },
    live_status: {
      state: "AIRBORNE",
      is_on_ground: false,
      is_stopped: false,
      is_actively_flying: true,
      pilot_username: "QRV003",
      callsign: "QTR8102",
      session_name: "Expert Server",
      schedule_id: "QR8102",
      schedule_origin: "OTHH",
      schedule_destination: "EBLG",
    },
  };

  let manifest: CargoManifestDetailOut = {
    id: 10,
    schedule_id: "QR8102",
    fleet_id: 1,
    mode: "LIVE",
    departure_pilot_id: 42,
    arrival_pilot_id: 42,
    origin_icao: "OTHH",
    destination_icao: "OTHH",
    status: "LOADING",
    total_pallets: 2,
    total_weight_kg: 5600,
    total_weight_lbs: 12346,
    has_notoc: true,
    landing_fpm: null,
    departure_pirep_id: null,
    arrival_pirep_id: null,
    departed_at: null,
    arrived_at: null,
    created_at: "2026-12-26T10:00:00Z",
    updated_at: "2026-12-26T10:00:00Z",
    items: [
      {
        id: 1,
        manifest_id: 10,
        pallet_id: "Qrpharma200014",
        slot_code: "MD-01",
        slots_required: 1,
        unloaded_action: "ONBOARD",
        landing_check: "PENDING",
        created_at: "2026-12-26T10:00:00Z",
      },
      {
        id: 2,
        manifest_id: 10,
        pallet_id: "Qrlive1000001",
        slot_code: "MD-03",
        slots_required: 1,
        unloaded_action: "ONBOARD",
        landing_check: "PENDING",
        created_at: "2026-12-26T10:00:00Z",
      },
    ],
    notoc_items: [
      {
        id: 2,
        manifest_id: 10,
        pallet_id: "Qrlive1000001",
        slot_code: "MD-03",
        slots_required: 1,
        unloaded_action: "ONBOARD",
        landing_check: "PENDING",
        created_at: "2026-12-26T10:00:00Z",
      },
    ],
  };

  const routeOptions: CargoManifestRouteOptionsOut = {
    manifest_id: 10,
    origin_icao: "OTHH",
    max_range_nm: 4970,
    recommended: [
      {
        icao: "EBLG",
        tier: "MAJOR",
        pallet_count: 1,
        total_weight_kg: 2400,
        distance_nm: 2630,
        max_range_nm: 4970,
        in_range: true,
        has_q_prime: true,
        earliest_expiry: "2026-12-28T12:00:00Z",
        reason: null,
      },
    ],
    hub_stops: [
      {
        icao: "EDDF",
        tier: "MAJOR",
        pallet_count: 0,
        total_weight_kg: 0,
        distance_nm: 2475,
        max_range_nm: 4970,
        in_range: true,
        has_q_prime: false,
        earliest_expiry: null,
        reason: null,
      },
    ],
    out_of_range: [
      {
        icao: "KJFK",
        tier: "MAJOR",
        pallet_count: 1,
        total_weight_kg: 3200,
        distance_nm: 5820,
        max_range_nm: 4970,
        in_range: false,
        has_q_prime: false,
        earliest_expiry: null,
        reason: "Out of range (5,820 nm > 4,970 nm max)",
      },
    ],
  };

  const getDeck = (): CargoDeckOut => ({
    fleet,
    manifest,
    main_deck_slots: Array.from({ length: 27 }, (_, i) => `MD-${String(i + 1).padStart(2, "0")}`),
    lower_deck_slots: Array.from({ length: 10 }, (_, i) => `LD-${String(i + 1).padStart(2, "0")}`),
    loaded_pallets: SAMPLE_PALLETS,
    total_weight_kg: 5600,
    total_weight_lbs: 12346,
    max_payload_kg: 102000,
    has_notoc: true,
  });

  return {
    fleet,
    getManifest: () => manifest,
    setManifest: (next: CargoManifestDetailOut) => {
      manifest = next;
    },
    routeOptions,
    getDeck,
  };
}

function renderFlightCenter(userId = 42, manifestId = "10") {
  const store = configureStore({
    reducer: {
      auth: authReducer,
      [oryxOpsApi.reducerPath]: oryxOpsApi.reducer,
    },
    preloadedState: {
      auth: {
        user: {
          id: userId,
          username: userId === 42 ? "QRV003" : "QRV099",
          callsign: userId === 42 ? "QRV003" : "QRV099",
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
      <MemoryRouter initialEntries={[`/cargo/flights/${manifestId}`]}>
        <Routes>
          <Route path="/cargo/flights/:manifestId" element={<CargoFlightCenter />} />
          <Route
            path="/cargo/dispatch/:fleetId"
            element={<div data-testid="dispatch-route">Load Bay</div>}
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

describe("CargoFlightCenter (TASK-C5.3)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("blocks out-of-range destinations and completes full LOADING -> IN_FLIGHT -> COMPLETED lifecycle", async () => {
    const state = makeInitialState();
    const fetchCalls: Array<{ method: string; url: string; body: Record<string, unknown> }> = [];

    const writeTextMock = vi
      .fn()
      .mockRejectedValueOnce(new Error("Clipboard permission denied"))
      .mockResolvedValueOnce(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextMock },
      configurable: true,
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);
      const method = getRequestMethod(input, init);
      const body = await getRequestBody(input, init);
      fetchCalls.push({ method, url, body });

      if (url.endsWith("/api/cargo/manifests/10") && method === "GET") {
        return jsonResponse(state.getManifest());
      }
      if (url.endsWith("/api/cargo/fleet/1/deck") && method === "GET") {
        return jsonResponse(state.getDeck());
      }
      if (url.endsWith("/api/cargo/manifests/10/chain") && method === "GET") {
        return jsonResponse([state.getManifest()]);
      }
      if (url.endsWith("/api/cargo/manifests/10/route-options") && method === "GET") {
        return jsonResponse(state.routeOptions);
      }
      if (url.endsWith("/api/cargo/manifests/10/depart") && method === "POST") {
        const nextManifest: CargoManifestDetailOut = {
          ...state.getManifest(),
          destination_icao: String(body.destination_icao ?? "EBLG"),
          arrival_pilot_id:
            typeof body.arrival_pilot_id === "number" ? body.arrival_pilot_id : 42,
          status: "IN_FLIGHT",
          departed_at: "2026-12-27T07:00:00Z",
          briefing: "QRV CARGO DISPATCH\nMANIFEST #10\nOTHH -> EBLG",
          simbrief_url: "https://dispatch.simbrief.com/options/custom?orig=OTHH&dest=EBLG",
          flightaware_url: "https://www.flightaware.com/live/findflight?origin=OTHH&destination=EBLG",
        };
        state.setManifest(nextManifest);
        state.fleet.status = "IN_FLIGHT";
        return jsonResponse(nextManifest);
      }
      if (url.endsWith("/api/cargo/manifests/10/complete") && method === "POST") {
        const arr = String(body.arrival_icao ?? "EBLG");
        const fpm = typeof body.landing_fpm === "number" ? Math.abs(body.landing_fpm) : null;
        const carryIds = (body.carry_over_pallet_ids as string[]) ?? [];
        const completed: CargoManifestDetailOut = {
          ...state.getManifest(),
          destination_icao: arr,
          landing_fpm: fpm,
          departure_pirep_id:
            typeof body.departure_pirep_id === "number" ? body.departure_pirep_id : null,
          status: "COMPLETED",
          arrived_at: "2026-12-27T13:15:00Z",
          items: state.getManifest().items.map((item) => ({
            ...item,
            unloaded_action: carryIds.includes(item.pallet_id)
              ? "CARRIED_OVER"
              : "DELIVERED",
            landing_check: item.pallet_id === "Qrlive1000001" ? "FAIL" : "PASS",
          })),
        };
        state.setManifest(completed);
        state.fleet.status = "READY";
        state.fleet.current_icao = arr;
        return jsonResponse(completed);
      }
      return jsonResponse({ detail: `Unhandled ${method} ${url}` }, 404);
    });

    renderFlightCenter(42, "10");

    // 1. LOADING: Smart Route Selector + out-of-range lock + map arc + outcome preview
    expect((await screen.findAllByText(/OTHH/i)).length).toBeGreaterThanOrEqual(1);
    const kjfkBtn = await screen.findByTestId("route-option-KJFK");
    expect(kjfkBtn).toBeDisabled();
    expect(kjfkBtn).toHaveTextContent(/Out of range \(5,820 nm > 4,970 nm max\)/i);

    const eblgBtn = screen.getByTestId("route-option-EBLG");
    expect(eblgBtn).toBeEnabled();
    expect(screen.getByTestId("route-great-circle-arc")).toBeInTheDocument();

    const outcome = screen.getByTestId("outcome-preview");
    expect(within(outcome).getByText("1 deliver")).toBeInTheDocument();
    expect(within(outcome).getByText("1 stay onboard / drop open")).toBeInTheDocument();

    // 2. Paper Manifest Copy Payload real error handling + retry success with plural "2 pallets"
    const copyBtn = screen.getByRole("button", { name: /Copy Payload/i });
    fireEvent.click(copyBtn);
    expect(await screen.findByText(/Could not copy automatically/i)).toBeInTheDocument();

    fireEvent.click(copyBtn);
    await waitFor(() => {
      expect(writeTextMock).toHaveBeenLastCalledWith(
        expect.stringContaining("2 pallets"),
      );
      expect(screen.getByText(/Copied Payload/i)).toBeInTheDocument();
    });

    // 3. Verify manual UUID input is gone and Callsign input is present; depart with LIVE co-pilot ID
    expect(screen.queryByPlaceholderText(/IF v3 Schedule UUID/i)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Flight Callsign/i), {
      target: { value: "QTR8010" },
    });
    fireEvent.change(screen.getByLabelText(/Arrival Co-Pilot ID/i), {
      target: { value: "99" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Confirm Dispatch & Depart/i }));

    await waitFor(() => {
      const departCall = fetchCalls.find((c) => c.url.endsWith("/depart"));
      expect(departCall?.body).toMatchObject({
        destination_icao: "EBLG",
        callsign: "QTR8010",
        arrival_pilot_id: 99,
      });
    });

    // 4. IN_FLIGHT: Single clean hero header (no Route Chain, no FlightAware, no Copy Briefing, exactly 1 File PIREP button)
    expect(await screen.findByTestId("live-status-badge")).toHaveTextContent(
      /AIRBORNE · QTR8102/i,
    );
    expect(screen.queryByText(/OryxGate:/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/DB:/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Schedule ID:/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Route Chain/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Plan Next Leg/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /FlightAware/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Copy Briefing/i })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Open in SimBrief/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Confirm Arrival/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Open Unload Bay/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Keep Onboard for Next Leg/i)).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /File PIREP/i })).toHaveLength(1);
  });

  it("hides Confirm Dispatch & Depart button when viewed by co-pilot instead of departure pilot", async () => {
    const state = makeInitialState();
    state.setManifest({
      ...state.getManifest(),
      arrival_pilot_id: 99,
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = getRequestUrl(input);
      if (url.endsWith("/api/cargo/manifests/10")) {
        return jsonResponse(state.getManifest());
      }
      if (url.endsWith("/api/cargo/fleet/1/deck")) {
        return jsonResponse(state.getDeck());
      }
      if (url.endsWith("/api/cargo/manifests/10/route-options")) {
        return jsonResponse(state.routeOptions);
      }
      return jsonResponse({}, 404);
    });

    renderFlightCenter(99, "10");

    expect(await screen.findByText(/Signed in as co-pilot \/ observer/i)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Confirm Dispatch & Depart/i }),
    ).not.toBeInTheDocument();
  });

  it("hides Complete Flight & Unload form and Load Bay back button for unassigned observers", async () => {
    const state = makeInitialState();
    state.setManifest({
      ...state.getManifest(),
      destination_icao: "EBLG",
      status: "IN_FLIGHT",
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = getRequestUrl(input);
      if (url.endsWith("/api/cargo/manifests/10")) {
        return jsonResponse(state.getManifest());
      }
      if (url.endsWith("/api/cargo/fleet/1/deck")) {
        return jsonResponse(state.getDeck());
      }
      return jsonResponse({}, 404);
    });

    renderFlightCenter(999, "10");

    expect(await screen.findByText(/Read-only view/i)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Confirm Arrival/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Load Bay/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Cargo Fleet/i })).toBeInTheDocument();
  });

  it("hides Open Load / Unload Bay when COMPLETED manifest PIREP is not APPROVED", async () => {
    const state = makeInitialState();
    state.setManifest({
      ...state.getManifest(),
      destination_icao: "EBLG",
      status: "COMPLETED",
      departure_pirep_id: 39799,
      departure_pirep_status: "PENDING",
      arrived_at: "2026-12-29T10:01:11Z",
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = getRequestUrl(input);
      if (url.endsWith("/api/cargo/manifests/10")) {
        return jsonResponse(state.getManifest());
      }
      if (url.endsWith("/api/cargo/fleet/1/deck")) {
        return jsonResponse(state.getDeck());
      }
      if (url.endsWith("/api/cargo/manifests/10/chain")) {
        return jsonResponse([state.getManifest()]);
      }
      return jsonResponse({}, 404);
    });

    renderFlightCenter(42, "10");

    expect(await screen.findByTestId("post-flight-summary")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Open Load \/ Unload Bay/i }),
    ).not.toBeInTheDocument();

    // Opening Flight Result dialog must also hide Go to Unload Bay while PENDING
    fireEvent.click(screen.getByTestId("view-flight-result-btn"));
    expect(await screen.findByText(/Awaiting Approval/i)).toBeInTheDocument();
    expect(screen.queryByTestId("goto-unload-bay-btn")).not.toBeInTheDocument();
  });

  it("shows Open Load / Unload Bay when COMPLETED manifest PIREP is APPROVED", async () => {
    const state = makeInitialState();
    state.setManifest({
      ...state.getManifest(),
      destination_icao: "EBLG",
      status: "COMPLETED",
      departure_pirep_id: 39798,
      departure_pirep_status: "APPROVED",
      arrived_at: "2026-12-29T10:00:06Z",
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = getRequestUrl(input);
      if (url.endsWith("/api/cargo/manifests/10")) {
        return jsonResponse(state.getManifest());
      }
      if (url.endsWith("/api/cargo/fleet/1/deck")) {
        return jsonResponse(state.getDeck());
      }
      if (url.endsWith("/api/cargo/manifests/10/chain")) {
        return jsonResponse([state.getManifest()]);
      }
      return jsonResponse({}, 404);
    });

    renderFlightCenter(42, "10");

    expect(
      await screen.findByRole("button", { name: /Open Load \/ Unload Bay/i }),
    ).toBeInTheDocument();
  });
});
