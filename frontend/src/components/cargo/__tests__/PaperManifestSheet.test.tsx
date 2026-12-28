import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CargoDeckOut, CargoPalletOut } from "@/types/cargo";
import PaperManifestSheet from "../PaperManifestSheet";

function makePallet(overrides: Partial<CargoPalletOut>): CargoPalletOut {
  return {
    pallet_id: "Qrgen100001",
    product_id: 1,
    tier_name: "QR GENERAL",
    id_prefix: "Qrgen",
    template_id: 1,
    display_name: "Retail Goods Crate",
    image_id: "qr_general_01",
    origin_icao: "OTHH",
    current_icao: null,
    current_fleet_id: 1,
    current_slot_code: "MD-01",
    destination_icao: "LOWW",
    weight_kg: 1500,
    slots_required: 1,
    effective_deck_rule: "ANY",
    notoc_code: null,
    max_landing_fpm: null,
    is_q_prime: false,
    is_dangerous_goods: false,
    status: "IN_PLANE",
    reserved_by_pilot_id: 42,
    reserved_expires_at: null,
    current_manifest_id: 10,
    expires_at: null,
    delivered_at: null,
    created_at: "2026-12-28T08:00:00Z",
    updated_at: "2026-12-28T08:00:00Z",
    ...overrides,
  };
}

function makeDeck(pallets: CargoPalletOut[]): CargoDeckOut {
  const totalKg = pallets.reduce((s, p) => s + p.weight_kg, 0);
  return {
    fleet: {
      id: 1,
      registration: "A7-BFA",
      type_icao: "B77F",
      mode: "LIVE",
      live_aircraft_id: "uuid-1",
      current_icao: "OTHH",
      status: "IN_FLIGHT",
      claimed_by_pilot_id: 42,
      claimed_by_copilot_id: null,
      claimed_at: "2026-12-28T07:00:00Z",
      claim_expires_at: "2026-12-28T19:00:00Z",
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
    },
    manifest: {
      id: 10,
      schedule_id: "uuid-sched",
      fleet_id: 1,
      mode: "LIVE",
      departure_pilot_id: 42,
      arrival_pilot_id: 42,
      origin_icao: "OTHH",
      destination_icao: "LOWW",
      status: "IN_FLIGHT",
      total_pallets: pallets.length,
      total_weight_kg: totalKg,
      has_notoc: pallets.some((p) => p.is_dangerous_goods || Boolean(p.notoc_code)),
      landing_fpm: null,
      departure_pirep_id: null,
      arrival_pirep_id: null,
      departed_at: "2026-12-28T08:15:00Z",
      arrived_at: null,
      created_at: "2026-12-28T08:00:00Z",
      updated_at: "2026-12-28T08:15:00Z",
    },
    main_deck_slots: Array.from({ length: 27 }, (_, i) => `MD-${String(i + 1).padStart(2, "0")}`),
    lower_deck_slots: Array.from({ length: 10 }, (_, i) => `LD-${String(i + 1).padStart(2, "0")}`),
    loaded_pallets: pallets,
    total_weight_kg: totalKg,
    total_weight_lbs: Math.round(totalKg * 2.20462),
    max_payload_kg: 102000,
    has_notoc: pallets.some((p) => p.is_dangerous_goods || Boolean(p.notoc_code)),
  };
}

describe("PaperManifestSheet", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders paper manifest grouped by cargo type with compact slots, no destination column, and no raw pallet IDs", () => {
    const pallets: CargoPalletOut[] = [
      makePallet({
        pallet_id: "Qrlive100001",
        product_id: 9,
        tier_name: "QR LIVE",
        display_name: "Racehorse Air Stall",
        current_slot_code: "MD-01",
        destination_icao: "EDDF",
        weight_kg: 3200,
        notoc_code: "AVI",
        max_landing_fpm: 200,
      }),
      makePallet({
        pallet_id: "Qrlive100002",
        product_id: 9,
        tier_name: "QR LIVE",
        display_name: "Racehorse Air Stall",
        current_slot_code: "MD-02",
        destination_icao: "LOWW",
        weight_kg: 3200,
        notoc_code: "AVI",
        max_landing_fpm: 200,
      }),
      makePallet({
        pallet_id: "Qrpharma100001",
        product_id: 2,
        tier_name: "QR PHARMA",
        display_name: "Temperature-Controlled Medicine",
        current_slot_code: "LD-01",
        destination_icao: "KJFK",
        weight_kg: 1450,
        notoc_code: "PIL",
        max_landing_fpm: 300,
      }),
      makePallet({
        pallet_id: "Qrpharma100002",
        product_id: 2,
        tier_name: "QR PHARMA",
        display_name: "Temperature-Controlled Medicine",
        current_slot_code: "LD-02",
        destination_icao: "KJFK",
        weight_kg: 1550,
        notoc_code: "PIL",
        max_landing_fpm: 300,
      }),
      makePallet({
        pallet_id: "Qrgen100009",
        product_id: 1,
        tier_name: "QR GENERAL",
        display_name: "Retail Goods Crate",
        current_slot_code: "MD-11",
        destination_icao: "LOWW",
        weight_kg: 2100,
      }),
    ];

    render(<PaperManifestSheet deck={makeDeck(pallets)} />);

    // Header info
    expect(screen.getByText(/AIR CARGO MANIFEST/i)).toBeInTheDocument();
    expect(screen.getByText("QTR8010")).toBeInTheDocument();
    expect(screen.getAllByText("#0010").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/A7-BFA/i)).toBeInTheDocument();
    expect(screen.getByText("OTHH")).toBeInTheDocument();
    expect(screen.getByText("LOWW")).toBeInTheDocument();
    expect(screen.getByText("28-DEC-2026 / 08:15Z")).toBeInTheDocument();

    // Loadsheet grouped by cargo type (no destination column, no raw pallet IDs)
    const loadsheet = screen.getByTestId("paper-loadsheet-table");
    expect(within(loadsheet).queryByText(/Dest/i)).not.toBeInTheDocument();
    expect(within(loadsheet).queryByText("Qrlive100001")).not.toBeInTheDocument();
    expect(within(loadsheet).queryByText("Qrpharma100001")).not.toBeInTheDocument();
    expect(within(loadsheet).queryByText("EDDF")).not.toBeInTheDocument();
    expect(within(loadsheet).queryByText("KJFK")).not.toBeInTheDocument();

    expect(within(loadsheet).getAllByText("2×")).toHaveLength(2);
    expect(within(loadsheet).getByText("Racehorse Air Stall")).toBeInTheDocument();
    expect(within(loadsheet).getByText("MD 1–2")).toBeInTheDocument();
    expect(within(loadsheet).getByText("6,400 kg")).toBeInTheDocument();
    expect(within(loadsheet).getByText("AVI")).toBeInTheDocument();

    expect(within(loadsheet).getByText("Temperature-Controlled Medicine")).toBeInTheDocument();
    expect(within(loadsheet).getByText("LD L1–L2")).toBeInTheDocument();
    expect(within(loadsheet).getByText("3,000 kg")).toBeInTheDocument();
    expect(within(loadsheet).getByText("PIL")).toBeInTheDocument();

    expect(within(loadsheet).getByText("Retail Goods Crate")).toBeInTheDocument();
    expect(within(loadsheet).getByText("MD 11")).toBeInTheDocument();

    // NOTOC with strictest governing max landing rate (-200 fpm)
    const notoc = screen.getByTestId("paper-notoc-section");
    expect(within(notoc).getAllByText(/-200 fpm/)).toHaveLength(2);
    expect(within(notoc).getByText(/MAX LANDING RATE: -200 fpm/i)).toBeInTheDocument();
    expect(within(notoc).getByText(/-300 fpm/)).toBeInTheDocument();
  });

  it("hides NOTOC section when no special loads or landing limits are onboard", () => {
    const pallets = [
      makePallet({ pallet_id: "Qrgen100001", weight_kg: 1800, current_slot_code: "MD-01" }),
    ];
    render(<PaperManifestSheet deck={makeDeck(pallets)} />);
    expect(screen.queryByTestId("paper-notoc-section")).not.toBeInTheDocument();
  });

  it("copies payload summary and triggers print cleanly", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => undefined);

    const pallets = [
      makePallet({
        pallet_id: "Qrlive100001",
        tier_name: "QR LIVE",
        display_name: "Racehorse Air Stall",
        weight_kg: 3200,
        notoc_code: "AVI",
        max_landing_fpm: 250,
      }),
    ];
    render(<PaperManifestSheet deck={makeDeck(pallets)} />);

    fireEvent.click(screen.getByRole("button", { name: /Copy Payload/i }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(expect.stringContaining("3,200 kg"));
      expect(writeText).toHaveBeenCalledWith(expect.stringContaining("QTR8010"));
    });

    fireEvent.click(screen.getByRole("button", { name: /Print Sheet/i }));
    expect(printSpy).toHaveBeenCalledTimes(1);
  });
});
