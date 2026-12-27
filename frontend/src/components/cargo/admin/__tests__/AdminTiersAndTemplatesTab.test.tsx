import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { configureStore } from "@reduxjs/toolkit";
import { Provider } from "react-redux";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import authReducer from "@/store/slices/authSlice";
import { oryxOpsApi } from "@/store/api/oryxOpsApi";
import type { CargoPalletTemplateOut, CargoProductTierOut } from "@/types/cargo";
import AdminTiersAndTemplatesTab from "../AdminTiersAndTemplatesTab";

function jsonResponse(data: unknown, status = 200): Response {
  if (status === 204) return new Response(null, { status: 204 });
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

function renderTab() {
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
      <AdminTiersAndTemplatesTab />
    </Provider>,
  );
}

const sampleTiers: CargoProductTierOut[] = [
  {
    id: 1,
    id_prefix: "Qrgeneral",
    name: "QR General",
    next_seq: 1000001,
    asset_key: "qr_general",
    deck_rule: "ANY",
    slots_required: 1,
    min_weight_kg: 1500,
    max_weight_kg: 3500,
    export_icaos: null,
    expiry_days: null,
    max_landing_fpm: null,
    notoc_code: null,
    spawn_weight: 30,
    is_active: true,
  },
  {
    id: 2,
    id_prefix: "Qrfresh",
    name: "QR Fresh",
    next_seq: 1000001,
    asset_key: "qr_fresh",
    deck_rule: "ANY",
    slots_required: 1,
    min_weight_kg: 1200,
    max_weight_kg: 2800,
    export_icaos: null,
    expiry_days: 7,
    max_landing_fpm: null,
    notoc_code: "PER",
    spawn_weight: 10,
    is_active: true,
  },
];

const sampleTemplates: CargoPalletTemplateOut[] = [
  {
    id: 10,
    product_id: 1,
    display_name: "General Freight Pallet",
    image_id: "qr_general_01",
    deck_rule: null,
    slots_required: null,
    min_weight_kg: null,
    max_weight_kg: null,
    export_icaos: null,
    is_active: true,
  },
  {
    id: 11,
    product_id: 2,
    display_name: "Dutch Cut Flowers",
    image_id: "qr_fresh_01",
    deck_rule: "ANY",
    slots_required: 1,
    min_weight_kg: 900,
    max_weight_kg: 1800,
    export_icaos: ["EHAM"],
    is_active: true,
  },
];

describe("AdminTiersAndTemplatesTab (TASK-C3.5)", () => {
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

  it("recalculates live spawn % share when spawn_weight or is_active changes and saves via PATCH", async () => {
    let tiers = sampleTiers.map((t) => ({ ...t }));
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

        if (url.includes("/admin/product-tiers/2") && method === "PATCH") {
          const body = await readJsonBody(input, init);
          tiers = tiers.map((t) => (t.id === 2 ? { ...t, ...body } : t));
          return jsonResponse(tiers.find((t) => t.id === 2));
        }
        if (url.includes("/admin/templates")) return jsonResponse(sampleTemplates);
        return jsonResponse(tiers);
      });

    renderTab();

    // Initially: 30 / 40 = 75.0%, 10 / 40 = 25.0%
    expect(await screen.findByText("75.0%")).toBeInTheDocument();
    expect(screen.getByText("25.0%")).toBeInTheDocument();

    // Change QR Fresh spawn_weight from 10 -> 30 => both become 50.0%
    const freshWeightInput = screen.getByLabelText(/spawn weight for Qrfresh/i);
    fireEvent.change(freshWeightInput, { target: { value: "30" } });

    expect(screen.getAllByText("50.0%")).toHaveLength(2);

    // Save QR Fresh
    fireEvent.click(screen.getByRole("button", { name: /save Qrfresh/i }));
    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(/saved QR Fresh/i);
    });

    // Pause QR Fresh -> QR General becomes 100.0%, QR Fresh becomes 0.0%
    fireEvent.click(screen.getByRole("button", { name: /toggle status for Qrfresh/i }));
    await waitFor(() => {
      expect(screen.getByText("100.0%")).toBeInTheDocument();
      expect(screen.getByText("0.0%")).toBeInTheDocument();
    });

    expect(
      fetchSpy.mock.calls.some(([u, init]) => {
        const url = typeof u === "string" ? u : u instanceof URL ? u.toString() : u.url;
        const m = (
          init?.method ?? (u instanceof Request ? u.method : "GET")
        ).toUpperCase();
        return url.includes("/api/cargo/admin/product-tiers/2") && m === "PATCH";
      }),
    ).toBe(true);
  });

  it("renders Pallet Templates, shows Inherit for null overrides, sends null on blank create fields, and deletes with confirmation", async () => {
    let templates = [...sampleTemplates];
    let createdBody: Record<string, unknown> | null = null;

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

        if (url.includes("/admin/product-tiers")) return jsonResponse(sampleTiers);
        if (url.endsWith("/admin/templates") && method === "POST") {
          createdBody = await readJsonBody(input, init);
          const created: CargoPalletTemplateOut = {
            id: 12,
            product_id: Number(createdBody?.product_id ?? 1),
            display_name: String(createdBody?.display_name ?? ""),
            image_id: String(createdBody?.image_id ?? ""),
            deck_rule: (createdBody?.deck_rule as CargoPalletTemplateOut["deck_rule"]) ?? null,
            slots_required: (createdBody?.slots_required as number | null) ?? null,
            min_weight_kg: (createdBody?.min_weight_kg as number | null) ?? null,
            max_weight_kg: (createdBody?.max_weight_kg as number | null) ?? null,
            export_icaos: (createdBody?.export_icaos as string[] | null) ?? null,
            is_active: true,
          };
          templates = [...templates, created];
          return jsonResponse(created, 201);
        }
        if (url.includes("/admin/templates/10") && method === "DELETE") {
          templates = templates.filter((t) => t.id !== 10);
          return jsonResponse(null, 204);
        }
        return jsonResponse(templates);
      });

    renderTab();
    await screen.findByText("QR General");

    // Switch to Pallet Templates inner tab
    const templatesTab = screen.getByRole("tab", { name: /pallet templates/i });
    act(() => {
      fireEvent.mouseDown(templatesTab, { button: 0 });
      fireEvent.click(templatesTab);
    });

    expect(await screen.findByText("General Freight Pallet")).toBeInTheDocument();
    expect(screen.getByText("Dutch Cut Flowers")).toBeInTheDocument();
    expect(screen.getAllByText("Inherit").length).toBeGreaterThanOrEqual(3);

    // Thumbnail src uses /api/cargo/assets/{image_id}
    const thumb = screen.getByAltText("General Freight Pallet") as HTMLImageElement;
    expect(thumb.src).toContain("/api/cargo/assets/qr_general_01");

    // Open Add Template modal with blank optional overrides
    fireEvent.click(screen.getByRole("button", { name: /add template/i }));
    fireEvent.change(screen.getByLabelText(/display name/i), {
      target: { value: "Retail Cargo Box" },
    });
    fireEvent.change(screen.getByLabelText(/image id/i), {
      target: { value: "qr_general_02" },
    });
    fireEvent.click(screen.getByRole("button", { name: /create template/i }));

    await waitFor(() => {
      expect(screen.getByText("Retail Cargo Box")).toBeInTheDocument();
    });

    // Verify blank optional overrides were sent as null
    expect(createdBody).toMatchObject({
      display_name: "Retail Cargo Box",
      image_id: "qr_general_02",
      deck_rule: null,
      slots_required: null,
      min_weight_kg: null,
      max_weight_kg: null,
      export_icaos: null,
    });

    // Delete template 10 with confirmation modal
    fireEvent.click(
      screen.getByRole("button", { name: /delete General Freight Pallet/i }),
    );
    fireEvent.click(screen.getByRole("button", { name: /confirm delete/i }));

    await waitFor(() => {
      expect(screen.queryByText("General Freight Pallet")).not.toBeInTheDocument();
    });
    expect(
      fetchSpy.mock.calls.some(([u, init]) => {
        const url = typeof u === "string" ? u : u instanceof URL ? u.toString() : u.url;
        const m = (
          init?.method ?? (u instanceof Request ? u.method : "GET")
        ).toUpperCase();
        return url.includes("/api/cargo/admin/templates/10") && m === "DELETE";
      }),
    ).toBe(true);
  });
});
