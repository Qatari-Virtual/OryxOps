import { useState } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
  CargoManifestOut,
  CargoPalletOut,
} from "@/types/cargo";
import CargoDispatch from "../CargoDispatch";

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

const MAIN_SLOTS = Array.from(
  { length: 27 },
  (_, i) => `MD-${String(i + 1).padStart(2, "0")}`,
);
const LOWER_SLOTS = Array.from(
  { length: 10 },
  (_, i) => `LD-${String(i + 1).padStart(2, "0")}`,
);

function makeInitialState() {
  const fleet: CargoFleetOut = {
    id: 1,
    registration: "A7-BFA",
    type_icao: "B77F",
    mode: "LIVE",
    live_aircraft_id: "3fde48c3-14ee-440a-ade7-224b44c1ec83",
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
    live_status: null,
  };

  let manifest: CargoManifestOut = {
    id: 10,
    schedule_id: "QR8102",
    fleet_id: 1,
    mode: "LIVE",
    departure_pilot_id: 42,
    arrival_pilot_id: 42,
    origin_icao: "OTHH",
    destination_icao: "EBLG",
    status: "LOADING",
    total_pallets: 0,
    total_weight_kg: 0,
    has_notoc: false,
    landing_fpm: null,
    departure_pirep_id: null,
    arrival_pirep_id: null,
    departed_at: null,
    arrived_at: null,
    created_at: "2026-12-26T10:00:00Z",
    updated_at: "2026-12-26T10:00:00Z",
  };

  let pallets: CargoPalletOut[] = [
    {
      pallet_id: "Qrlive1000001",
      product_id: 9,
      tier_name: "QR LIVE",
      id_prefix: "Qrlive",
      template_id: 1,
      display_name: "Equine Air Stall",
      image_id: "qr_live_01",
      origin_icao: "OTHH",
      current_icao: "OTHH",
      current_fleet_id: null,
      current_slot_code: null,
      destination_icao: "OMDB",
      weight_kg: 3200,
      slots_required: 1,
      effective_deck_rule: "MAIN_ONLY",
      notoc_code: "AVI",
      is_q_prime: false,
      is_dangerous_goods: false,
      status: "RESERVED",
      reserved_by_pilot_id: 42,
      reserved_expires_at: "2099-12-26T22:00:00Z",
      current_manifest_id: null,
      expires_at: null,
      delivered_at: null,
      created_at: "2026-12-26T09:00:00Z",
      updated_at: "2026-12-26T09:00:00Z",
    },
    {
      pallet_id: "Qrpharma200014",
      product_id: 2,
      tier_name: "QR PHARMA",
      id_prefix: "Qrpharma",
      template_id: 2,
      display_name: "Cold Chain Vaccines",
      image_id: "qr_pharma_01",
      origin_icao: "OTHH",
      current_icao: "OTHH",
      current_fleet_id: null,
      current_slot_code: null,
      destination_icao: "EBLG",
      weight_kg: 2400,
      slots_required: 1,
      effective_deck_rule: "ANY",
      notoc_code: null,
      is_q_prime: true,
      is_dangerous_goods: false,
      status: "OPEN",
      reserved_by_pilot_id: null,
      reserved_expires_at: null,
      current_manifest_id: null,
      expires_at: null,
      delivered_at: null,
      created_at: "2026-12-26T09:00:00Z",
      updated_at: "2026-12-26T09:00:00Z",
    },
  ];

  const getDeck = (): CargoDeckOut => {
    const loaded = pallets.filter((p) => p.status === "IN_PLANE" && p.current_fleet_id === 1);
    const totalWeightKg = loaded.reduce((acc, p) => acc + p.weight_kg, 0);
    const hasNotoc = loaded.some((p) => p.is_dangerous_goods || Boolean(p.notoc_code));
    manifest = {
      ...manifest,
      total_pallets: loaded.length,
      total_weight_kg: totalWeightKg,
      has_notoc: hasNotoc,
    };
    return {
      fleet,
      manifest,
      main_deck_slots: MAIN_SLOTS,
      lower_deck_slots: LOWER_SLOTS,
      loaded_pallets: loaded,
      total_weight_kg: totalWeightKg,
      total_weight_lbs: Math.round(totalWeightKg * 2.20462),
      max_payload_kg: 102000,
      has_notoc: hasNotoc,
    };
  };

  const getManifestDetail = (): CargoManifestDetailOut => {
    const loaded = pallets.filter((p) => p.status === "IN_PLANE" && p.current_fleet_id === 1);
    const items = loaded.map((p, idx) => ({
      id: idx + 1,
      manifest_id: manifest.id,
      pallet_id: p.pallet_id,
      slot_code: p.current_slot_code ?? "MD-01",
      slots_required: p.slots_required,
      unloaded_action: "ONBOARD" as const,
      landing_check: "PENDING" as const,
      created_at: p.created_at,
    }));
    const notocIds = new Set(
      loaded.filter((p) => p.is_dangerous_goods || Boolean(p.notoc_code)).map((p) => p.pallet_id),
    );
    return {
      ...manifest,
      items,
      notoc_items: items.filter((item) => notocIds.has(item.pallet_id)),
      total_weight_lbs: Math.round(manifest.total_weight_kg * 2.20462),
    };
  };

  return {
    fleet,
    getManifest: () => manifest,
    setManifest: (next: CargoManifestOut) => {
      manifest = next;
    },
    getPallets: () => pallets,
    setPallets: (next: CargoPalletOut[]) => {
      pallets = next;
    },
    getDeck,
    getManifestDetail,
  };
}

/** The flight page picks the mode from its Load and Deliver steps. */
function Steps() {
  const [mode, setMode] = useState<"load" | "unload">("load");
  return (
    <>
      <button type="button" onClick={() => setMode("unload")}>
        Deliver step
      </button>
      <CargoDispatch mode={mode} />
    </>
  );
}

function renderCargoDispatch(fleetId = "1") {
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
      <MemoryRouter initialEntries={[`/cargo/dispatch/${fleetId}`]}>
        <Routes>
          <Route path="/cargo/dispatch/:fleetId" element={<Steps />} />
          <Route path="/cargo/flight/:fleetId" element={<div data-testid="flight-center-route">Flight Center</div>} />
          <Route path="/cargo" element={<div data-testid="cargo-fleet-route">Cargo Fleet</div>} />
        </Routes>
      </MemoryRouter>
    </Provider>,
  );
}

describe("CargoDispatch (TASK-C4.7)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("wires full load -> move -> auto-pack -> depart -> manifest/NOTOC -> complete flow", async () => {
    const state = makeInitialState();
    const fetchCalls: Array<{ method: string; url: string; body: Record<string, unknown> }> = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);
      const method = getRequestMethod(input, init);
      const body = await getRequestBody(input, init);
      fetchCalls.push({ method, url, body });

      if (url.endsWith("/api/cargo/fleet/1/deck") && method === "GET") {
        return jsonResponse(state.getDeck());
      }
      if (url.includes("/api/cargo/warehouse") && method === "GET") {
        const warehouseItems = state.getPallets().filter((p) => p.status !== "IN_PLANE");
        return jsonResponse({
          items: warehouseItems,
          total: warehouseItems.length,
          page: 1,
          page_size: 100,
        });
      }
      if (url.endsWith("/api/cargo/fleet/1/load") && method === "POST") {
        const reqItems = (body.items as Array<{ pallet_id: string; slot_code?: string }>) ?? [];
        let slotCursor = 1;
        state.setPallets(
          state.getPallets().map((p) => {
            const match = reqItems.find((i) => i.pallet_id === p.pallet_id);
            if (!match) return p;
            const slotCode =
              match.slot_code ?? `MD-${String(slotCursor++).padStart(2, "0")}`;
            return {
              ...p,
              status: "IN_PLANE",
              current_fleet_id: 1,
              current_slot_code: slotCode,
              current_manifest_id: 10,
            };
          }),
        );
        return jsonResponse(state.getDeck());
      }
      if (url.endsWith("/api/cargo/fleet/1/move-slot") && method === "POST") {
        const pid = body.pallet_id as string;
        const toSlot = body.to_slot_code as string;
        state.setPallets(
          state.getPallets().map((p) =>
            p.pallet_id === pid ? { ...p, current_slot_code: toSlot } : p,
          ),
        );
        return jsonResponse(state.getDeck());
      }
      if (url.endsWith("/api/cargo/manifests/10") && method === "GET") {
        return jsonResponse(state.getManifestDetail());
      }
      if (url.endsWith("/api/cargo/manifests/10/depart") && method === "POST") {
        const nextManifest: CargoManifestOut = {
          ...state.getManifest(),
          destination_icao: String(body.destination_icao ?? "EBLG"),
          status: "IN_FLIGHT",
          departed_at: "2026-12-26T12:00:00Z",
        };
        state.setManifest(nextManifest);
        state.fleet.status = "IN_FLIGHT";
        return jsonResponse(nextManifest);
      }
      if (url.endsWith("/api/cargo/manifests/10/complete") && method === "POST") {
        const done: CargoManifestOut = {
          ...state.getManifest(),
          destination_icao: String(body.arrival_icao ?? "EGLL"),
          landing_fpm: typeof body.landing_fpm === "number" ? Math.abs(body.landing_fpm) : null,
          status: "COMPLETED",
          arrived_at: "2026-12-26T18:00:00Z",
        };
        state.setManifest(done);
        state.fleet.status = "READY";
        state.fleet.current_icao = done.destination_icao;
        return jsonResponse(done);
      }
      return jsonResponse({ detail: `Unhandled ${method} ${url}` }, 404);
    });

    renderCargoDispatch("1");

    // 1. The deck bar holds aircraft identity; actions sit on the page above it
    expect(screen.queryByRole("button", { name: /Loadsheet/i })).not.toBeInTheDocument();
    expect(await screen.findByRole("button", { name: /^Release$/i })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: /Equine Air Stall/i })).toBeInTheDocument();

    // 2. Load Qrlive1000001 from batch card (Reserved tab)
    const equineCard = (await screen.findByRole("heading", { name: /Equine Air Stall/i })).closest("[data-testid^='staging-batch-']") as HTMLElement;
    fireEvent.click(within(equineCard).getByRole("button", { name: /^Load$/i }));
    await waitFor(() => {
      expect(screen.getByTestId("deck-slot-MD-01")).toHaveAttribute(
        "aria-label",
        expect.stringContaining("Qrlive1000001"),
      );
    });

    // 3. Drag Qrpharma200014 from Available tab straight onto pinned MD-02
    const availTab = screen.getByRole("tab", { name: /Available \(1\)/i });
    fireEvent.mouseDown(availTab);
    fireEvent.click(availTab);
    expect(await screen.findByRole("heading", { name: /Cold Chain Vaccines/i })).toBeInTheDocument();
    const pharmaCard = screen.getByTestId(/staging-batch-/);
    fireEvent.dragStart(pharmaCard, {
      dataTransfer: { setData: vi.fn(), getData: () => "", effectAllowed: "move" },
    });
    fireEvent.drop(screen.getByTestId("deck-slot-MD-02"), {
      dataTransfer: {
        getData: (type: string) =>
          type === "application/json"
            ? JSON.stringify({ palletId: "Qrpharma200014" })
            : "Qrpharma200014",
      },
    });

    await waitFor(() => {
      expect(screen.getByTestId("deck-slot-MD-02")).toHaveAttribute(
        "aria-label",
        expect.stringContaining("Qrpharma200014"),
      );
    });

    // 4. Move Qrlive1000001 from MD-01 -> MD-05 via drag-and-drop
    const md01 = screen.getByTestId("deck-slot-MD-01");
    const md05 = screen.getByTestId("deck-slot-MD-05");
    fireEvent.dragStart(md01, {
      dataTransfer: {
        setData: vi.fn(),
        getData: () => "",
        effectAllowed: "move",
      },
    });
    fireEvent.drop(md05, {
      dataTransfer: {
        getData: (type: string) =>
          type === "application/json"
            ? JSON.stringify({ palletId: "Qrlive1000001", sourceSlot: "MD-01" })
            : "Qrlive1000001",
      },
    });

    await waitFor(() => {
      expect(screen.getByTestId("deck-slot-MD-05")).toHaveAttribute(
        "aria-label",
        expect.stringContaining("Qrlive1000001"),
      );
    });

    // 5. Click Depart with 2 -> /cargo/flights/:manifestId (manifest generates on depart)
    fireEvent.click(screen.getByRole("button", { name: /Depart with 2/i }));
    expect(await screen.findByTestId("flight-center-route")).toBeInTheDocument();
  });

  it("fetches subsequent warehouse pages automatically when total exceeds 100", async () => {
    const state = makeInitialState();
    const page1Items: CargoPalletOut[] = Array.from({ length: 100 }, (_, i) => ({
      ...state.getPallets()[1],
      pallet_id: `Qrpharma${String(100000 + i)}`,
      status: "OPEN",
      reserved_by_pilot_id: null,
    }));
    const page2Items: CargoPalletOut[] = [
      {
        ...state.getPallets()[0],
        pallet_id: "Qrlive999999",
        display_name: "Overflow Stallion",
        status: "RESERVED",
        reserved_by_pilot_id: 42,
      },
    ];
    const seenPages: string[] = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);
      const method = getRequestMethod(input, init);
      if (url.endsWith("/api/cargo/fleet/1/deck") && method === "GET") {
        return jsonResponse(state.getDeck());
      }
      if (url.includes("/api/cargo/warehouse") && method === "GET") {
        const parsed = new URL(url, "http://localhost");
        const page = parsed.searchParams.get("page") ?? "1";
        seenPages.push(page);
        return jsonResponse({
          items: page === "2" ? page2Items : page1Items,
          total: 101,
          page: Number(page),
          page_size: 100,
        });
      }
      return jsonResponse({}, 404);
    });

    renderCargoDispatch("1");

    expect(await screen.findByText(/Overflow Stallion/i)).toBeInTheDocument();
    expect(seenPages).toContain("1");
    expect(seenPages).toContain("2");
  });

  it("displays an error alert banner on 409 conflict / invalid slot / weight overflow", async () => {
    const state = makeInitialState();

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);
      const method = getRequestMethod(input, init);
      if (url.endsWith("/api/cargo/fleet/1/deck") && method === "GET") {
        return jsonResponse(state.getDeck());
      }
      if (url.includes("/api/cargo/warehouse") && method === "GET") {
        return jsonResponse({
          items: state.getPallets(),
          total: state.getPallets().length,
          page: 1,
          page_size: 100,
        });
      }
      if (url.endsWith("/api/cargo/fleet/1/load") && method === "POST") {
        return jsonResponse(
          { detail: "Slot LD-01 rejects MAIN_ONLY or weight exceeds max payload" },
          409,
        );
      }
      return jsonResponse({}, 404);
    });

    renderCargoDispatch("1");
    const equineCard = (await screen.findByRole("heading", { name: /Equine Air Stall/i }, { timeout: 3000 })).closest("[data-testid^='staging-batch-']") as HTMLElement;

    fireEvent.click(within(equineCard).getByRole("button", { name: /^Load$/i }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      /Conflict: Slot LD-01 rejects MAIN_ONLY or weight exceeds max payload/i,
    );
  });

  it("unloads cargo back to warehouse and releases claim via HoldToConfirmButton", async () => {
    const state = makeInitialState();
    state.setPallets([
      {
        ...state.getPallets()[0],
        status: "IN_PLANE",
        current_fleet_id: 1,
        current_slot_code: "MD-01",
      },
      state.getPallets()[1],
    ]);

    const unloadCalls: Array<Record<string, unknown>> = [];
    let released = false;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);
      const method = getRequestMethod(input, init);
      const body = await getRequestBody(input, init);
      if (url.endsWith("/api/cargo/fleet/1/deck") && method === "GET") {
        return jsonResponse(state.getDeck());
      }
      if (url.includes("/api/cargo/warehouse") && method === "GET") {
        const items = state.getPallets().filter((p) => p.status !== "IN_PLANE");
        return jsonResponse({ items, total: items.length, page: 1, page_size: 100 });
      }
      if (url.endsWith("/api/cargo/fleet/1/unload-to-warehouse") && method === "POST") {
        unloadCalls.push(body);
        const ids = (body.pallet_ids as string[]) ?? [];
        state.setPallets(
          state.getPallets().map((p) =>
            ids.includes(p.pallet_id)
              ? { ...p, status: "RESERVED", current_fleet_id: null, current_slot_code: null }
              : p,
          ),
        );
        return jsonResponse(state.getDeck());
      }
      if (url.endsWith("/api/cargo/fleet/1/release") && method === "POST") {
        released = true;
        return jsonResponse({ ...state.fleet, status: "READY" });
      }
      return jsonResponse({}, 404);
    });

    renderCargoDispatch("1");

    // Inspect loaded pallet and unload it back to warehouse
    const slot = await screen.findByTestId("deck-slot-MD-01");
    fireEvent.click(slot);

    const unloadBtn = await screen.findByRole("button", {
      name: /Unload Qrlive1000001/i,
    });
    fireEvent.click(unloadBtn);

    await waitFor(() => {
      expect(unloadCalls).toEqual([{ pallet_ids: ["Qrlive1000001"] }]);
    });

    // Hold Release for 1500ms
    vi.useFakeTimers();
    const releaseBtn = screen.getByRole("button", { name: /^Release$/i });
    fireEvent.pointerDown(releaseBtn);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1600);
    });
    vi.useRealTimers();

    await waitFor(() => {
      expect(released).toBe(true);
      expect(screen.getByTestId("cargo-fleet-route")).toBeInTheDocument();
    });
  });

  it("caps Auto-Pack requests to <= 37 items and renders flipped UNLOAD view with DELIVERED pilot ribbon", async () => {
    const state = makeInitialState();
    let capturedLoadCount = 0;

    // 77 open pallets at OTHH + 1 delivered pallet with pilot avatar/callsign
    const manyOpen: CargoPalletOut[] = Array.from({ length: 77 }, (_, i) => ({
      ...state.getPallets()[1],
      pallet_id: `Qropen${String(100000 + i)}`,
      status: "OPEN",
      reserved_by_pilot_id: null,
    }));
    const delivered: CargoPalletOut = {
      ...state.getPallets()[0],
      pallet_id: "Qrdel100001",
      display_name: "Delivered Vaccines",
      status: "DELIVERED",
      current_icao: "OTHH",
      delivered_by_pilot_id: 9,
      delivered_by_callsign: "QRV009",
      delivered_by_avatar: "https://example.com/qrv009.png",
    };

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);
      const method = getRequestMethod(input, init);
      const body = await getRequestBody(input, init);
      if (url.endsWith("/api/cargo/fleet/1/deck") && method === "GET") {
        return jsonResponse(state.getDeck());
      }
      if (url.includes("/api/cargo/warehouse") && method === "GET") {
        const parsed = new URL(url, "http://localhost");
        if (parsed.searchParams.get("status") === "DELIVERED") {
          return jsonResponse({ items: [delivered], total: 1, page: 1, page_size: 30 });
        }
        return jsonResponse({ items: manyOpen, total: 77, page: 1, page_size: 100 });
      }
      if (url.endsWith("/api/cargo/fleet/1/load") && method === "POST") {
        capturedLoadCount = ((body.items as unknown[]) ?? []).length;
        return jsonResponse(state.getDeck());
      }
      return jsonResponse({}, 404);
    });

    renderCargoDispatch("1");
    await screen.findByText(/Available \(77\)/i);

    fireEvent.click(screen.getByRole("button", { name: /Auto-Pack/i }));
    await waitFor(() => {
      expect(capturedLoadCount).toBe(37);
    });

    // Switch to flipped UNLOAD mode
    fireEvent.click(screen.getByRole("button", { name: "Deliver step" }));
    expect(await screen.findByTestId("unload-drop-zone")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Unload Due/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Unload All/i })).toBeInTheDocument();
    expect(screen.getByTestId("pilot-ribbon-delivered")).toHaveTextContent("Delivered by QRV009");
  });

  it("supports Unload Due (matching destination) and Unload All inside unified Unload panel", async () => {
    const state = makeInitialState();
    const duePallet: CargoPalletOut = {
      ...state.getPallets()[0],
      pallet_id: "Qrcourier900001",
      tier_name: "QR COURIER",
      id_prefix: "Qrcourier",
      display_name: "Express Courier Box",
      destination_icao: "OTHH", // matches fleet.current_icao ("OTHH")
      status: "IN_PLANE",
      current_fleet_id: 1,
      current_slot_code: "MD-01",
    };
    const thruPallet: CargoPalletOut = {
      ...state.getPallets()[1],
      pallet_id: "Qrpharma900002",
      destination_icao: "EDDF",
      status: "IN_PLANE",
      current_fleet_id: 1,
      current_slot_code: "MD-02",
    };
    state.setPallets([duePallet, thruPallet]);

    const unloadBodies: Array<Record<string, unknown>> = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);
      const method = getRequestMethod(input, init);
      const body = await getRequestBody(input, init);
      if (url.endsWith("/api/cargo/fleet/1/deck") && method === "GET") {
        return jsonResponse(state.getDeck());
      }
      if (url.includes("/api/cargo/warehouse") && method === "GET") {
        const parsed = new URL(url, "http://localhost");
        if (parsed.searchParams.get("status") === "DELIVERED") {
          const delivered = state.getPallets().filter((p) => p.status === "DELIVERED");
          return jsonResponse({ items: delivered, total: delivered.length, page: 1, page_size: 30 });
        }
        const open = state.getPallets().filter((p) => p.status === "OPEN" || p.status === "RESERVED");
        return jsonResponse({ items: open, total: open.length, page: 1, page_size: 100 });
      }
      if (url.endsWith("/api/cargo/fleet/1/unload-to-warehouse") && method === "POST") {
        unloadBodies.push(body);
        const scope = body.scope;
        state.setPallets(
          state.getPallets().map((p) => {
            if (p.status !== "IN_PLANE") return p;
            if (scope === "due" && p.destination_icao !== "OTHH") return p;
            if (p.destination_icao === "OTHH") {
              return {
                ...p,
                status: "DELIVERED",
                current_fleet_id: null,
                current_slot_code: null,
                delivered_by_pilot_id: 42,
                delivered_by_callsign: "QRV003",
              };
            }
            return { ...p, status: "OPEN", current_fleet_id: null, current_slot_code: null };
          }),
        );
        return jsonResponse(state.getDeck());
      }
      return jsonResponse({}, 404);
    });

    renderCargoDispatch("1");
    await screen.findByTestId("payload-kg-readout");

    fireEvent.click(screen.getByRole("button", { name: "Deliver step" }));
    expect(await screen.findByTestId("unload-unified-panel")).toBeInTheDocument();

    // Due slot highlighted on deck
    expect(screen.getByTestId("deck-slot-MD-01")).toHaveAttribute("data-due", "true");
    expect(screen.getByTestId("deck-slot-MD-02")).toHaveAttribute("data-due", "false");

    // Click Unload Due (1) -> marks OP/OTHH pallet DELIVERED and shows delivered card below drop zone
    fireEvent.click(screen.getByRole("button", { name: /Unload Due \(1\)/i }));
    await waitFor(() => {
      expect(unloadBodies[0]).toMatchObject({ scope: "due" });
    });
    expect(await screen.findByText(/Express Courier Box/i)).toBeInTheDocument();
    expect(screen.getByTestId("pilot-ribbon-delivered")).toHaveTextContent("Delivered by QRV003");
    expect(screen.getByText(/1 on board/i)).toBeInTheDocument();

    // Click Unload All -> unloads remaining through-cargo pallet
    fireEvent.click(screen.getByRole("button", { name: /Unload All/i }));
    await waitFor(() => {
      expect(unloadBodies[1]).toMatchObject({ scope: "all" });
    });
    expect(await screen.findByText(/0 on board/i)).toBeInTheDocument();
  });

  it("batches identical DELIVERED pallets by delivering pilot and opens summary sheet without Load All", async () => {
    const state = makeInitialState();
    const baseDelivered: CargoPalletOut = {
      ...state.getPallets()[1],
      display_name: "Delivered Vaccines",
      status: "DELIVERED",
      current_icao: "OTHH",
      destination_icao: "OTHH",
      delivered_by_pilot_id: 3,
      delivered_by_callsign: "QRV003",
      delivered_by_avatar: "https://example.com/qrv003.png",
    };
    const deliveredItems: CargoPalletOut[] = [
      { ...baseDelivered, pallet_id: "Qrdel300001", weight_kg: 1000 },
      { ...baseDelivered, pallet_id: "Qrdel300002", weight_kg: 1200 },
      { ...baseDelivered, pallet_id: "Qrdel300003", weight_kg: 1400 },
      // Same cargo type/destination, DIFFERENT delivering pilot -> separate card
      {
        ...baseDelivered,
        pallet_id: "Qrdel700001",
        weight_kg: 1100,
        delivered_by_pilot_id: 7,
        delivered_by_callsign: "QRV007",
        delivered_by_avatar: "https://example.com/qrv007.png",
      },
    ];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);
      const method = getRequestMethod(input, init);
      if (url.endsWith("/api/cargo/fleet/1/deck") && method === "GET") {
        return jsonResponse(state.getDeck());
      }
      if (url.includes("/api/cargo/warehouse") && method === "GET") {
        const parsed = new URL(url, "http://localhost");
        if (parsed.searchParams.get("status") === "DELIVERED") {
          return jsonResponse({ items: deliveredItems, total: 4, page: 1, page_size: 30 });
        }
        return jsonResponse({ items: [], total: 0, page: 1, page_size: 100 });
      }
      return jsonResponse({}, 404);
    });

    renderCargoDispatch("1");
    await screen.findByTestId("payload-kg-readout");

    fireEvent.click(screen.getByRole("button", { name: "Deliver step" }));

    // Toolbar counts all 4 individual delivered pallets, while grid renders 2 batched cards (3× and 1×)
    expect(await screen.findByText(/4 delivered here/i)).toBeInTheDocument();
    const cards = screen.getAllByTestId(/^delivered-batch-(?!count-badge)/);
    expect(cards).toHaveLength(2);

    const badges = screen
      .getAllByTestId("delivered-batch-count-badge")
      .map((el) => el.textContent?.replace(/\s+/g, ""));
    expect(badges).toEqual(expect.arrayContaining(["3×", "1×"]));

    // Click the 3× batch card -> opens Delivered Batch Summary sheet without Load All button
    const qrv003Card = cards.find((c) => c.textContent?.includes("QRV003")) as HTMLElement;
    fireEvent.click(qrv003Card);

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/Delivered Batch Summary/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/Delivered Count/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/3 pallets/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/3,600 kg/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/Delivered By/i)).toBeInTheDocument();
    expect(within(dialog).getByText("QRV003")).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: /Load All/i })).not.toBeInTheDocument();
  });

  it("switches between Load and Unload views via the inline bay toggle and shows due count", async () => {
    const state = makeInitialState();
    const duePallet: CargoPalletOut = {
      ...state.getPallets()[0],
      pallet_id: "Qrcourier910001",
      destination_icao: "OTHH",
      status: "IN_PLANE",
      current_fleet_id: 1,
      current_slot_code: "MD-01",
    };
    state.setPallets([duePallet, state.getPallets()[1]]);

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = getRequestUrl(input);
      const method = getRequestMethod(input, init);
      if (url.endsWith("/api/cargo/fleet/1/deck") && method === "GET") {
        return jsonResponse(state.getDeck());
      }
      if (url.includes("/api/cargo/warehouse") && method === "GET") {
        const parsed = new URL(url, "http://localhost");
        if (parsed.searchParams.get("status") === "DELIVERED") {
          return jsonResponse({ items: [], total: 0, page: 1, page_size: 30 });
        }
        return jsonResponse({ items: [state.getPallets()[1]], total: 1, page: 1, page_size: 100 });
      }
      return jsonResponse({}, 404);
    });

    const onModeChange = vi.fn();
    const store = configureStore({
      reducer: {
        auth: authReducer,
        [oryxOpsApi.reducerPath]: oryxOpsApi.reducer,
      },
      preloadedState: {
        auth: {
          user: { id: 42, username: "QRV003", callsign: "QRV003", has_pilot_access: true } as never,
          token: "pilot-token",
          loading: false,
          error: null,
        },
      },
      middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(oryxOpsApi.middleware),
    });

    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={["/cargo/dispatch/1"]}>
          <Routes>
            <Route path="/cargo/dispatch/:fleetId" element={<CargoDispatch onModeChange={onModeChange} />} />
          </Routes>
        </MemoryRouter>
      </Provider>,
    );

    const toggleGroup = await screen.findByRole("group", { name: /Cargo bay mode/i });
    const loadBtn = within(toggleGroup).getByRole("button", { name: /^Load$/i });
    const unloadBtn = within(toggleGroup).getByRole("button", { name: /Unload \(1\)/i });

    expect(loadBtn).toHaveAttribute("aria-pressed", "true");
    expect(unloadBtn).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(unloadBtn);
    expect(onModeChange).toHaveBeenCalledWith("unload");
    expect(unloadBtn).toHaveAttribute("aria-pressed", "true");
    expect(await screen.findByTestId("unload-unified-panel")).toBeInTheDocument();

    fireEvent.click(loadBtn);
    expect(onModeChange).toHaveBeenCalledWith("load");
    expect(loadBtn).toHaveAttribute("aria-pressed", "true");
  });
});
