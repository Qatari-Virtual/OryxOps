import { configureStore } from "@reduxjs/toolkit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import authReducer from "../../slices/authSlice";
import { store as appStore } from "../../store";
import { oryxOpsApi } from "../oryxOpsApi";
import { cargoApi, getCargoAssetUrl } from "../cargoApi";
import { cargoAdminApi } from "../cargoAdminApi";
import type {
  CargoAdminOverviewOut,
  CargoDeckOut,
  CargoFleetOut,
  CargoManifestDetailOut,
  CargoManifestOut,
  CargoPalletEventOut,
  CargoPalletOut,
  CargoWarehouseResponse,
} from "../../../types/cargo";

function jsonResponse(data: unknown, status = 200): Response {
  if (status === 204) {
    return new Response(null, { status: 204 });
  }
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function createTestStore(token: string | null = "test-jwt-token") {
  return configureStore({
    reducer: {
      auth: authReducer,
      [oryxOpsApi.reducerPath]: oryxOpsApi.reducer,
    },
    preloadedState: {
      auth: {
        user: null,
        token,
        loading: false,
        error: null,
      },
    },
    middleware: (getDefaultMiddleware) =>
      getDefaultMiddleware().concat(oryxOpsApi.middleware),
  });
}

function getRequestedUrl(call: [RequestInfo | URL, RequestInit?]): string {
  const [input] = call;
  const raw =
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;
  const parsed = new URL(raw, "http://localhost");
  return `${parsed.pathname}${parsed.search}`;
}

function getRequestMethod(call: [RequestInfo | URL, RequestInit?]): string {
  const [input, init] = call;
  if (init?.method) return init.method.toUpperCase();
  if (typeof Request !== "undefined" && input instanceof Request) {
    return input.method.toUpperCase();
  }
  return "GET";
}

function getRequestHeader(
  call: [RequestInfo | URL, RequestInit?],
  name: string,
): string | null {
  const [input, init] = call;
  if (init?.headers) {
    return new Headers(init.headers).get(name);
  }
  if (typeof Request !== "undefined" && input instanceof Request) {
    return input.headers.get(name);
  }
  return null;
}

async function getRequestJsonBody(
  call: [RequestInfo | URL, RequestInit?],
): Promise<unknown> {
  const [input, init] = call;
  if (typeof init?.body === "string") {
    return JSON.parse(init.body);
  }
  if (typeof Request !== "undefined" && input instanceof Request) {
    const text = await input.clone().text();
    return text ? JSON.parse(text) : undefined;
  }
  return undefined;
}

const samplePallet: CargoPalletOut = {
  pallet_id: "Qrlive1000001",
  product_id: 9,
  tier_name: "QR Live",
  id_prefix: "Qrlive",
  template_id: 1,
  display_name: "Thoroughbred Racehorse",
  image_id: "qrlive_horse",
  origin_icao: "OTHH",
  current_icao: "OTHH",
  current_fleet_id: null,
  current_slot_code: null,
  destination_icao: "EGLL",
  weight_kg: 1850,
  slots_required: 1,
  effective_deck_rule: "MAIN_ONLY",
  notoc_code: "AVI",
  is_q_prime: false,
  is_dangerous_goods: false,
  status: "OPEN",
  reserved_by_pilot_id: null,
  reserved_expires_at: null,
  current_manifest_id: null,
  expires_at: null,
  delivered_at: null,
  created_at: "2026-12-25T08:00:00Z",
  updated_at: "2026-12-25T08:00:00Z",
};

const sampleFleet: CargoFleetOut = {
  id: 1,
  registration: "A7-BFA",
  type_icao: "B77F",
  mode: "LIVE",
  live_aircraft_id: "if-uuid-1",
  current_icao: "OTHH",
  status: "READY",
  claimed_by_pilot_id: null,
  claimed_by_copilot_id: null,
  claimed_at: null,
  claim_expires_at: null,
  profile: {
    type_icao: "B77F",
    display_name: "Boeing 777F",
    main_deck_slots: 27,
    lower_deck_slots: 10,
    max_payload_kg: 102000,
    max_range_nm: 4970,
    is_active: true,
  },
};

const sampleManifest: CargoManifestOut = {
  id: 10,
  schedule_id: "v-sch-00001",
  fleet_id: 1,
  mode: "LIVE",
  departure_pilot_id: 42,
  arrival_pilot_id: 42,
  origin_icao: "OTHH",
  destination_icao: "EGLL",
  status: "LOADING",
  total_pallets: 1,
  total_weight_kg: 1850,
  has_notoc: true,
  landing_fpm: null,
  departure_pirep_id: null,
  arrival_pirep_id: null,
  departed_at: null,
  arrived_at: null,
  created_at: "2026-12-25T08:10:00Z",
  updated_at: "2026-12-25T08:10:00Z",
};

const sampleDeck: CargoDeckOut = {
  fleet: sampleFleet,
  manifest: sampleManifest,
  main_deck_slots: ["MD-01", "MD-02"],
  lower_deck_slots: ["LD-01", "LD-02"],
  loaded_pallets: [
    {
      ...samplePallet,
      status: "IN_PLANE",
      current_icao: null,
      current_fleet_id: 1,
      current_slot_code: "MD-01",
      current_manifest_id: 10,
    },
  ],
  total_weight_kg: 1850,
  total_weight_lbs: 4079,
  max_payload_kg: 102000,
  has_notoc: true,
};

describe("TASK-C0: Cargo RTK Query API slices & shared types", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("attaches Bearer token from Redux auth state and skips undefined localStorage strings", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => jsonResponse([sampleFleet]));

    const storeWithToken = createTestStore("redux-token-123");
    await storeWithToken.dispatch(cargoApi.endpoints.listCargoFleet.initiate());

    expect(getRequestedUrl(fetchSpy.mock.calls[0])).toBe("/api/cargo/fleet");
    expect(getRequestHeader(fetchSpy.mock.calls[0], "Authorization")).toBe(
      "Bearer redux-token-123",
    );

    localStorage.setItem("token", "null");
    const storeWithoutToken = createTestStore(null);
    await storeWithoutToken.dispatch(cargoApi.endpoints.listCargoFleet.initiate());

    expect(getRequestHeader(fetchSpy.mock.calls[1], "Authorization")).toBeNull();
  });

  it("registers oryxOpsApi reducer and middleware in the app Redux store", () => {
    const state = appStore.getState();
    expect(state).toHaveProperty(oryxOpsApi.reducerPath);
  });

  it("builds cargo asset URLs cleanly", () => {
    expect(getCargoAssetUrl("qrlive_horse")).toBe("/api/cargo/assets/qrlive_horse");
    expect(getCargoAssetUrl("a b")).toBe("/api/cargo/assets/a%20b");
  });

  it("queries warehouse with clean query parameters and invalidates cache on reserve/unreserve", async () => {
    const warehousePayload: CargoWarehouseResponse = {
      items: [samplePallet],
      total: 1,
      page: 1,
      page_size: 30,
    };
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse(warehousePayload))
      .mockResolvedValueOnce(
        jsonResponse({ ...samplePallet, status: "RESERVED", reserved_by_pilot_id: 42 }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          ...warehousePayload,
          items: [{ ...samplePallet, status: "RESERVED", reserved_by_pilot_id: 42 }],
        }),
      )
      .mockResolvedValueOnce(jsonResponse(samplePallet))
      .mockResolvedValueOnce(jsonResponse(warehousePayload));

    const store = createTestStore();

    const sub = store.dispatch(
      cargoApi.endpoints.listWarehousePallets.initiate({
        current_icao: "OTHH",
        deck_rule: "MAIN_ONLY",
        is_q_prime: false,
        page: 1,
        page_size: 30,
        search: undefined,
      }),
    );
    await sub;

    const firstUrl = getRequestedUrl(fetchSpy.mock.calls[0]);
    expect(firstUrl).toContain("/api/cargo/warehouse?");
    expect(firstUrl).toContain("current_icao=OTHH");
    expect(firstUrl).toContain("deck_rule=MAIN_ONLY");
    expect(firstUrl).toContain("is_q_prime=false");
    expect(firstUrl).not.toContain("search=");

    await store.dispatch(cargoApi.endpoints.reservePallet.initiate("Qrlive1000001"));
    expect(getRequestMethod(fetchSpy.mock.calls[1])).toBe("POST");
    expect(getRequestedUrl(fetchSpy.mock.calls[1])).toBe(
      "/api/cargo/pallets/Qrlive1000001/reserve",
    );

    // Wait a tick for tag-triggered refetch of the subscribed warehouse query
    await vi.waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(3);
    });

    await store.dispatch(cargoApi.endpoints.unreservePallet.initiate("Qrlive1000001"));
    expect(getRequestMethod(fetchSpy.mock.calls[3])).toBe("POST");
    expect(getRequestedUrl(fetchSpy.mock.calls[3])).toBe(
      "/api/cargo/pallets/Qrlive1000001/unreserve",
    );
    await vi.waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(5);
    });

    sub.unsubscribe();
  });

  it("calls all remaining Pilot endpoints with matching paths, methods, and payloads", async () => {
    const events: CargoPalletEventOut[] = [
      {
        id: 1,
        pallet_id: "Qrlive1000001",
        event_type: "GENERATED",
        actor_pilot_id: null,
        manifest_id: null,
        from_location: null,
        to_location: "OTHH",
        note: null,
        created_at: "2026-12-25T08:00:00Z",
      },
    ];
    const manifestDetail: CargoManifestDetailOut = {
      ...sampleManifest,
      items: [],
      notoc_items: [],
      total_weight_lbs: 4079,
    };

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith("/events")) return jsonResponse(events);
      if (url.endsWith("/deck")) return jsonResponse(sampleDeck);
      if (url.endsWith("/load")) return jsonResponse(sampleDeck);
      if (url.endsWith("/move-slot")) return jsonResponse(sampleDeck);
      if (url.endsWith("/unload-to-warehouse")) return jsonResponse(sampleDeck);
      if (url.endsWith("/depart")) return jsonResponse({ ...sampleManifest, status: "IN_FLIGHT" });
      if (url.endsWith("/complete")) return jsonResponse({ ...sampleManifest, status: "COMPLETED" });
      if (url.includes("/manifests/10")) return jsonResponse(manifestDetail);
      return jsonResponse({ ...sampleFleet, status: "CLAIMED" });
    });

    const store = createTestStore();

    await store.dispatch(cargoApi.endpoints.getPalletEvents.initiate("Qrlive1000001"));
    await store.dispatch(
      cargoApi.endpoints.claimCargoFleet.initiate({ fleetId: 1, copilot_pilot_id: 77 }),
    );
    await store.dispatch(cargoApi.endpoints.releaseCargoFleet.initiate(1));
    await store.dispatch(cargoApi.endpoints.getCargoDeck.initiate(1));
    await store.dispatch(
      cargoApi.endpoints.loadCargoOntoDeck.initiate({
        fleetId: 1,
        items: [{ pallet_id: "Qrlive1000001", slot_code: "MD-01" }],
        auto_pack: false,
      }),
    );
    await store.dispatch(
      cargoApi.endpoints.moveCargoSlot.initiate({
        fleetId: 1,
        pallet_id: "Qrlive1000001",
        to_slot_code: "MD-02",
      }),
    );
    await store.dispatch(
      cargoApi.endpoints.unloadCargoToWarehouse.initiate({
        fleetId: 1,
        pallet_ids: ["Qrlive1000001"],
      }),
    );
    await store.dispatch(
      cargoApi.endpoints.departCargoManifest.initiate({
        manifestId: 10,
        destination_icao: "EGLL",
        arrival_pilot_id: 77,
      }),
    );
    await store.dispatch(
      cargoApi.endpoints.completeCargoManifest.initiate({
        manifestId: 10,
        arrival_icao: "EGLL",
        landing_fpm: 145,
        carry_over_pallet_ids: [],
      }),
    );
    await store.dispatch(cargoApi.endpoints.getCargoManifestDetail.initiate(10));

    expect(getRequestedUrl(fetchSpy.mock.calls[0])).toBe(
      "/api/cargo/pallets/Qrlive1000001/events",
    );
    expect(getRequestedUrl(fetchSpy.mock.calls[1])).toBe("/api/cargo/fleet/1/claim");
    expect(await getRequestJsonBody(fetchSpy.mock.calls[1])).toEqual({
      copilot_pilot_id: 77,
    });
    const called = fetchSpy.mock.calls.map(
      (c) => `${getRequestMethod(c)} ${getRequestedUrl(c)}`,
    );
    expect(called).toContain("POST /api/cargo/fleet/1/release");
    expect(called).toContain("GET /api/cargo/fleet/1/deck");
    expect(called).toContain("POST /api/cargo/fleet/1/load");
    expect(called).toContain("POST /api/cargo/fleet/1/move-slot");
    expect(called).toContain("POST /api/cargo/fleet/1/unload-to-warehouse");
    expect(called).toContain("POST /api/cargo/manifests/10/depart");
    expect(called).toContain("POST /api/cargo/manifests/10/complete");
    expect(called).toContain("GET /api/cargo/manifests/10");
  });

  it("calls all Admin endpoints and invalidates CargoAdmin + CargoFleet caches", async () => {
    const overview: CargoAdminOverviewOut = {
      generation_enabled: true,
      active_pallets: 12,
      global_active_pallet_cap: 1000,
      open_pallets: 10,
      reserved_pallets: 1,
      in_plane_pallets: 1,
      delivered_pallets: 0,
      expired_pallets: 0,
      ready_fleet: 5,
      claimed_fleet: 1,
      in_flight_fleet: 0,
      active_airports: 59,
      active_tiers: 12,
      active_templates: 24,
    };

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
      if (url.endsWith("/admin/overview")) return jsonResponse(overview);
      if (url.endsWith("/admin/generator/run")) {
        return jsonResponse({
          batches_created: 1,
          pallets_created: 6,
          skipped_reason: null,
          pallet_ids: ["Qrlive1000001"],
        });
      }
      if (url.endsWith("/admin/cleanup/run")) {
        return jsonResponse({
          reservations_released: 0,
          pallets_expired: 0,
          claims_auto_released: 0,
          old_pallets_deleted: 0,
        });
      }
      if (url.includes("/admin/settings")) {
        return jsonResponse(
          method === "GET"
            ? [
                {
                  setting_key: "generation_enabled",
                  setting_value: "1",
                  description: "Global toggle",
                  updated_by_pilot_id: 1,
                  updated_at: "2026-12-25T08:00:00Z",
                },
              ]
            : {
                setting_key: "generation_enabled",
                setting_value: "0",
                description: "Global toggle",
                updated_by_pilot_id: 1,
                updated_at: "2026-12-25T08:05:00Z",
              },
        );
      }
      if (url.includes("/admin/airports")) {
        const ap = {
          icao: "OTHH",
          tier: "HUB",
          pallet_capacity: 200,
          is_active: true,
          created_at: "2026-12-25T08:00:00Z",
          updated_at: "2026-12-25T08:00:00Z",
        };
        return jsonResponse(method === "GET" ? [ap] : ap, method === "POST" ? 201 : 200);
      }
      if (url.includes("/admin/product-tiers")) {
        const tier = {
          id: 1,
          id_prefix: "Qrgeneral",
          name: "QR General",
          next_seq: 1000001,
          asset_key: "qrgeneral",
          deck_rule: "ANY",
          slots_required: 1,
          min_weight_kg: 500,
          max_weight_kg: 3000,
          export_icaos: null,
          expiry_days: null,
          max_landing_fpm: null,
          notoc_code: null,
          spawn_weight: 20,
          is_active: true,
        };
        return jsonResponse(method === "GET" ? [tier] : tier);
      }
      if (url.includes("/admin/templates")) {
        if (method === "DELETE") return jsonResponse(null, 204);
        const tpl = {
          id: 1,
          product_id: 1,
          display_name: "General Freight",
          image_id: "qrgeneral_box",
          deck_rule: null,
          slots_required: null,
          min_weight_kg: null,
          max_weight_kg: null,
          export_icaos: null,
          is_active: true,
        };
        return jsonResponse(method === "GET" ? [tpl] : tpl, method === "POST" ? 201 : 200);
      }
      if (url.includes("/admin/fleet")) {
        return jsonResponse(method === "GET" ? [sampleFleet] : sampleFleet, method === "POST" ? 201 : 200);
      }
      if (url.includes("/admin/pallets")) {
        if (method === "DELETE") return jsonResponse(null, 204);
        return jsonResponse(
          method === "GET"
            ? { items: [samplePallet], total: 1, page: 1, page_size: 50 }
            : samplePallet,
        );
      }
      if (url.includes("/admin/manifests")) {
        return jsonResponse([sampleManifest]);
      }
      return jsonResponse([sampleFleet]);
    });

    const store = createTestStore();

    const fleetSub = store.dispatch(cargoApi.endpoints.listCargoFleet.initiate());
    await fleetSub;

    await store.dispatch(cargoAdminApi.endpoints.getCargoAdminOverview.initiate());
    await store.dispatch(
      cargoAdminApi.endpoints.runCargoGenerator.initiate({
        origin_icao: "OTHH",
        batches: 2,
        ignore_paused: true,
      }),
    );
    await store.dispatch(cargoAdminApi.endpoints.runCargoCleanup.initiate());
    await store.dispatch(cargoAdminApi.endpoints.listCargoSettings.initiate());
    await store.dispatch(
      cargoAdminApi.endpoints.updateCargoSetting.initiate({
        settingKey: "generation_enabled",
        setting_value: "0",
      }),
    );
    await store.dispatch(cargoAdminApi.endpoints.listCargoAirports.initiate());
    await store.dispatch(
      cargoAdminApi.endpoints.createCargoAirport.initiate({
        icao: "EDDF",
        tier: "MAJOR",
        pallet_capacity: 100,
      }),
    );
    await store.dispatch(
      cargoAdminApi.endpoints.updateCargoAirport.initiate({
        icao: "EDDF",
        pallet_capacity: 120,
      }),
    );
    await store.dispatch(cargoAdminApi.endpoints.listCargoProductTiers.initiate());
    await store.dispatch(
      cargoAdminApi.endpoints.updateCargoProductTier.initiate({
        tierId: 1,
        spawn_weight: 25,
      }),
    );
    await store.dispatch(
      cargoAdminApi.endpoints.listCargoTemplates.initiate({ product_id: 1 }),
    );
    await store.dispatch(
      cargoAdminApi.endpoints.createCargoTemplate.initiate({
        product_id: 1,
        display_name: "New Item",
        image_id: "qrgeneral_box",
      }),
    );
    await store.dispatch(
      cargoAdminApi.endpoints.updateCargoTemplate.initiate({
        templateId: 1,
        is_active: false,
      }),
    );
    await store.dispatch(cargoAdminApi.endpoints.deleteCargoTemplate.initiate(1));
    await store.dispatch(cargoAdminApi.endpoints.listAdminCargoFleet.initiate());
    await store.dispatch(
      cargoAdminApi.endpoints.createAdminCargoFleet.initiate({
        registration: "A7-VFA",
        mode: "VIRTUAL",
      }),
    );
    await store.dispatch(
      cargoAdminApi.endpoints.updateAdminCargoFleet.initiate({
        fleetId: 1,
        status: "MAINTENANCE",
      }),
    );
    await store.dispatch(cargoAdminApi.endpoints.forceReleaseAdminCargoFleet.initiate(1));
    await store.dispatch(
      cargoAdminApi.endpoints.listAdminCargoPallets.initiate({
        status: "OPEN",
        page: 1,
        page_size: 50,
      }),
    );
    await store.dispatch(
      cargoAdminApi.endpoints.updateAdminCargoPallet.initiate({
        palletId: "Qrlive1000001",
        current_icao: "EGLL",
      }),
    );
    await store.dispatch(
      cargoAdminApi.endpoints.deleteAdminCargoPallet.initiate("Qrlive1000001"),
    );
    await store.dispatch(
      cargoAdminApi.endpoints.listAdminCargoManifests.initiate({
        status: "LOADING",
        limit: 25,
      }),
    );

    const calledUrls = fetchSpy.mock.calls.map((c) => `${getRequestMethod(c)} ${getRequestedUrl(c)}`);
    expect(calledUrls).toContain("GET /api/cargo/admin/overview");
    expect(calledUrls).toContain("POST /api/cargo/admin/generator/run");
    expect(calledUrls).toContain("POST /api/cargo/admin/cleanup/run");
    expect(calledUrls).toContain("GET /api/cargo/admin/settings");
    expect(calledUrls).toContain("PATCH /api/cargo/admin/settings/generation_enabled");
    expect(calledUrls).toContain("GET /api/cargo/admin/airports");
    expect(calledUrls).toContain("POST /api/cargo/admin/airports");
    expect(calledUrls).toContain("PATCH /api/cargo/admin/airports/EDDF");
    expect(calledUrls).toContain("GET /api/cargo/admin/product-tiers");
    expect(calledUrls).toContain("PATCH /api/cargo/admin/product-tiers/1");
    expect(calledUrls).toContain("GET /api/cargo/admin/templates?product_id=1");
    expect(calledUrls).toContain("POST /api/cargo/admin/templates");
    expect(calledUrls).toContain("PATCH /api/cargo/admin/templates/1");
    expect(calledUrls).toContain("DELETE /api/cargo/admin/templates/1");
    expect(calledUrls).toContain("GET /api/cargo/admin/fleet");
    expect(calledUrls).toContain("POST /api/cargo/admin/fleet");
    expect(calledUrls).toContain("PATCH /api/cargo/admin/fleet/1");
    expect(calledUrls).toContain("POST /api/cargo/admin/fleet/1/force-release");
    expect(calledUrls).toContain("GET /api/cargo/admin/pallets?status=OPEN&page=1&page_size=50");
    expect(calledUrls).toContain("PATCH /api/cargo/admin/pallets/Qrlive1000001");
    expect(calledUrls).toContain("DELETE /api/cargo/admin/pallets/Qrlive1000001");
    expect(calledUrls).toContain("GET /api/cargo/admin/manifests?status=LOADING&limit=25");

    // Admin fleet mutations invalidate the Pilot CargoFleet cache too
    await vi.waitFor(() => {
      const pilotFleetGets = fetchSpy.mock.calls.filter(
        (c) => `${getRequestMethod(c)} ${getRequestedUrl(c)}` === "GET /api/cargo/fleet",
      );
      expect(pilotFleetGets.length).toBeGreaterThanOrEqual(2);
    });

    fleetSub.unsubscribe();
  });
});
