import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { configureStore } from "@reduxjs/toolkit";
import { Provider } from "react-redux";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import authReducer from "@/store/slices/authSlice";
import { oryxOpsApi } from "@/store/api/oryxOpsApi";
import type {
  CargoFleetOut,
  CargoManifestDetailOut,
  CargoManifestOut,
} from "@/types/cargo";
import AdminManifestsTab from "../AdminManifestsTab";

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

function renderManifestsTab() {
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
      <AdminManifestsTab />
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
    status: "IN_FLIGHT",
    claimed_by_pilot_id: 104,
    claimed_by_copilot_id: null,
    claimed_at: "2026-12-25T17:00:00Z",
    claim_expires_at: null,
    profile: null,
  },
];

const sampleManifests: CargoManifestOut[] = [
  {
    id: 78,
    schedule_id: "QR8902",
    fleet_id: 1,
    mode: "LIVE",
    departure_pilot_id: 104,
    arrival_pilot_id: 104,
    origin_icao: "OTHH",
    destination_icao: "EDDF",
    status: "COMPLETED",
    total_pallets: 14,
    total_weight_kg: 48200,
    has_notoc: true,
    landing_fpm: -118,
    departure_pirep_id: 9012,
    arrival_pirep_id: 9018,
    departed_at: "2026-12-25T18:05:00Z",
    arrived_at: "2026-12-25T23:55:00Z",
    created_at: "2026-12-25T17:40:00Z",
    updated_at: "2026-12-25T23:55:00Z",
  },
];

const sampleManifestDetail: CargoManifestDetailOut = {
  ...sampleManifests[0],
  total_weight_lbs: 106263,
  items: [
    {
      id: 11,
      manifest_id: 78,
      pallet_id: "QDGR-0891",
      slot_code: "M2L",
      slots_required: 2,
      unloaded_action: "DELIVERED",
      landing_check: "PASS",
      created_at: "2026-12-25T17:42:00Z",
    },
    {
      id: 12,
      manifest_id: 78,
      pallet_id: "QPHM-1019",
      slot_code: "M3R",
      slots_required: 1,
      unloaded_action: "DELIVERED",
      landing_check: "PASS",
      created_at: "2026-12-25T17:45:00Z",
    },
  ],
  notoc_items: [
    {
      id: 11,
      manifest_id: 78,
      pallet_id: "QDGR-0891",
      slot_code: "M2L",
      slots_required: 2,
      unloaded_action: "DELIVERED",
      landing_check: "PASS",
      created_at: "2026-12-25T17:42:00Z",
    },
  ],
};

describe("AdminManifestsTab (TASK-C3.7)", () => {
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

  it("renders manifest summary columns and inspects manifest & NOTOC items in a Sheet", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = getRequestUrl(input);
      if (url.includes("/cargo/admin/fleet")) {
        return jsonResponse(sampleFleet);
      }
      if (url.includes("/cargo/manifests/78")) {
        return jsonResponse(sampleManifestDetail);
      }
      if (url.includes("/cargo/admin/manifests")) {
        return jsonResponse(sampleManifests);
      }
      return jsonResponse([]);
    });

    renderManifestsTab();

    expect(await screen.findByText(/QR8902/)).toBeInTheDocument();
    expect(screen.getByText(/A7-BFA/)).toBeInTheDocument();
    expect(screen.getByText(/48,200 kg/i)).toBeInTheDocument();
    expect(screen.getByText(/-118 fpm/i)).toBeInTheDocument();
    expect(screen.getByText(/9012/)).toBeInTheDocument();
    expect(screen.getByText(/9018/)).toBeInTheDocument();

    const row = screen.getByText(/QR8902/).closest("tr");
    expect(row).not.toBeNull();
    fireEvent.click(row!);

    await waitFor(() => {
      expect(screen.getByText("QPHM-1019")).toBeInTheDocument();
    });
    expect(screen.getAllByText("QDGR-0891").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/NOTOC Items \(1\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Manifest Items \(2\)/i)).toBeInTheDocument();
  });
});
