import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { configureStore } from "@reduxjs/toolkit";
import { Provider } from "react-redux";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import authReducer from "@/store/slices/authSlice";
import { oryxOpsApi } from "@/store/api/oryxOpsApi";
import type { CargoPalletEventOut, CargoPalletOut } from "@/types/cargo";
import AdminPalletsTab from "../AdminPalletsTab";

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

async function readJsonBody(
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

function renderPalletsTab() {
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
      <AdminPalletsTab />
    </Provider>,
  );
}

const samplePallets: CargoPalletOut[] = [
  {
    pallet_id: "QPHM-1042",
    product_id: 2,
    tier_name: "Pharma Cold-Chain",
    id_prefix: "QPHM",
    template_id: 5,
    display_name: "Cryogenic Biologics",
    image_id: "pharma-cryo",
    origin_icao: "OTHH",
    current_icao: "OTHH",
    current_fleet_id: null,
    current_slot_code: null,
    destination_icao: "EGLL",
    weight_kg: 2140,
    slots_required: 1,
    effective_deck_rule: "MAIN_ONLY",
    notoc_code: "RLM",
    is_q_prime: true,
    is_dangerous_goods: false,
    status: "OPEN",
    reserved_by_pilot_id: null,
    reserved_expires_at: null,
    current_manifest_id: null,
    expires_at: "2026-12-28T00:00:00Z",
    delivered_at: null,
    created_at: "2026-12-25T18:10:00Z",
    updated_at: "2026-12-25T18:10:00Z",
  },
  {
    pallet_id: "QDGR-0891",
    product_id: 3,
    tier_name: "Dangerous Goods",
    id_prefix: "QDGR",
    template_id: 8,
    display_name: "Lithium Power Units",
    image_id: "dg-lithium",
    origin_icao: "OTHH",
    current_icao: null,
    current_fleet_id: 1,
    current_slot_code: "M2L",
    destination_icao: "EDDF",
    weight_kg: 4650,
    slots_required: 2,
    effective_deck_rule: "MAIN_ONLY",
    notoc_code: "ELI",
    is_q_prime: false,
    is_dangerous_goods: true,
    status: "IN_PLANE",
    reserved_by_pilot_id: 104,
    reserved_expires_at: null,
    current_manifest_id: 78,
    expires_at: null,
    delivered_at: null,
    created_at: "2026-12-25T16:00:00Z",
    updated_at: "2026-12-25T18:05:00Z",
  },
];

const sampleEvents: CargoPalletEventOut[] = [
  {
    id: 1,
    pallet_id: "QPHM-1042",
    event_type: "GENERATED",
    actor_pilot_id: null,
    manifest_id: null,
    from_location: null,
    to_location: "OTHH",
    note: "Generated in OTHH batch #412",
    created_at: "2026-12-25T18:10:00Z",
  },
  {
    id: 2,
    pallet_id: "QPHM-1042",
    event_type: "RESERVED",
    actor_pilot_id: 108,
    manifest_id: null,
    from_location: "OTHH",
    to_location: "Pilot #108",
    note: "Reserved for dispatch window",
    created_at: "2026-12-25T19:00:00Z",
  },
];

describe("AdminPalletsTab (TASK-C3.7)", () => {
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
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("filters pallets, paginates, and opens the VerticalTimeline Sheet on row click", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url = getRequestUrl(input);
        if (url.includes("/cargo/pallets/QPHM-1042/events")) {
          return jsonResponse(sampleEvents);
        }
        const parsed = new URL(url, "http://localhost");
        const status = parsed.searchParams.get("status");
        const currentIcao = parsed.searchParams.get("current_icao");
        const page = Number(parsed.searchParams.get("page") ?? "1");

        let filtered = samplePallets;
        if (status) {
          filtered = filtered.filter((p) => p.status === status);
        }
        if (currentIcao) {
          filtered = filtered.filter((p) => p.current_icao === currentIcao);
        }
        return jsonResponse({
          items: page === 2 ? [samplePallets[1]] : filtered,
          total: 25,
          page,
          page_size: 20,
        });
      });

    renderPalletsTab();

    expect(await screen.findByText("QPHM-1042")).toBeInTheDocument();
    expect(screen.getByText("QDGR-0891")).toBeInTheDocument();

    // Filter by ICAO
    fireEvent.change(screen.getByPlaceholderText(/current icao/i), {
      target: { value: "othh" },
    });
    await waitFor(() => {
      const hasIcaoQuery = fetchSpy.mock.calls.some(([u]) =>
        getRequestUrl(u).includes("current_icao=OTHH"),
      );
      expect(hasIcaoQuery).toBe(true);
    });

    // Advance page
    const nextBtn = screen.getByRole("button", { name: /next/i });
    fireEvent.click(nextBtn);
    await waitFor(() => {
      const hasPage2 = fetchSpy.mock.calls.some(([u]) =>
        getRequestUrl(u).includes("page=2"),
      );
      expect(hasPage2).toBe(true);
    });

    // Clear ICAO filter back so QPHM-1042 is visible, click row to open Sheet
    fireEvent.change(screen.getByPlaceholderText(/current icao/i), {
      target: { value: "" },
    });
    const palletRow = (await screen.findByText("QPHM-1042")).closest("tr");
    expect(palletRow).not.toBeNull();
    fireEvent.click(palletRow!);

    expect(
      await screen.findByText("Generated in OTHH batch #412"),
    ).toBeInTheDocument();
    expect(screen.getByText("Reserved for dispatch window")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "GENERATED" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "RESERVED" }),
    ).toBeInTheDocument();
  });

  it("edits pallet status/ICAO and guards deletion with HoldToConfirmButton", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    let pallets = samplePallets.map((p) => ({ ...p }));

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = getRequestUrl(input);
        const method = getRequestMethod(input, init);
        if (url.includes("/cargo/pallets/QPHM-1042/events")) {
          return jsonResponse(sampleEvents);
        }
        if (url.includes("/cargo/admin/pallets/QPHM-1042") && method === "PATCH") {
          const body = await readJsonBody(input, init);
          pallets = pallets.map((p) =>
            p.pallet_id === "QPHM-1042"
              ? {
                  ...p,
                  status: (body.status as CargoPalletOut["status"]) ?? p.status,
                  current_icao:
                    (body.current_icao as string | undefined) ?? p.current_icao,
                }
              : p,
          );
          return jsonResponse(pallets[0]);
        }
        if (url.includes("/cargo/admin/pallets/QPHM-1042") && method === "DELETE") {
          pallets = pallets.filter((p) => p.pallet_id !== "QPHM-1042");
          return new Response(null, { status: 204 });
        }
        return jsonResponse({
          items: pallets,
          total: pallets.length,
          page: 1,
          page_size: 20,
        });
      });

    renderPalletsTab();

    await act(async () => {
      await vi.runOnlyPendingTimersAsync();
    });

    const row = screen.getByText("QPHM-1042").closest("tr");
    fireEvent.click(row!);

    await act(async () => {
      await vi.runOnlyPendingTimersAsync();
    });

    // Update current_icao and save
    const icaoInput = screen.getByLabelText(/current airport icao/i);
    fireEvent.change(icaoInput, { target: { value: "egll" } });
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));

    await act(async () => {
      await vi.runOnlyPendingTimersAsync();
    });

    const patchCalls = fetchSpy.mock.calls.filter(
      ([u, i]) =>
        getRequestUrl(u).includes("/cargo/admin/pallets/QPHM-1042") &&
        getRequestMethod(u, i) === "PATCH",
    );
    expect(patchCalls).toHaveLength(1);

    // HoldToConfirmButton short press does not delete
    const deleteBtn = screen.getByRole("button", {
      name: /delete test pallet/i,
    });
    fireEvent.pointerDown(deleteBtn);
    act(() => {
      vi.advanceTimersByTime(500);
    });
    fireEvent.pointerUp(deleteBtn);

    const deletesBefore = fetchSpy.mock.calls.filter(
      ([u, i]) =>
        getRequestUrl(u).includes("/cargo/admin/pallets/QPHM-1042") &&
        getRequestMethod(u, i) === "DELETE",
    );
    expect(deletesBefore).toHaveLength(0);

    // Full 1500ms hold deletes pallet
    fireEvent.pointerDown(deleteBtn);
    await act(async () => {
      vi.advanceTimersByTime(1500);
    });
    await act(async () => {
      await vi.runOnlyPendingTimersAsync();
    });

    const deletesAfter = fetchSpy.mock.calls.filter(
      ([u, i]) =>
        getRequestUrl(u).includes("/cargo/admin/pallets/QPHM-1042") &&
        getRequestMethod(u, i) === "DELETE",
    );
    expect(deletesAfter).toHaveLength(1);
    expect(screen.queryByText("QPHM-1042")).not.toBeInTheDocument();
  });
});
