import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import ManifestNotocSheet from "../ManifestNotocSheet";
import type { CargoDeckOut } from "@/types/cargo";

const SAMPLE_DECK: CargoDeckOut = {
  fleet: {
    id: 1,
    registration: "A7-BFA",
    type_icao: "B77F",
    mode: "LIVE",
    live_aircraft_id: "3fde48c3-14ee-440a-ade7-224b44c1ec83",
    current_icao: "KJFK",
    status: "CLAIMED",
    claimed_by_pilot_id: 42,
    claimed_by_copilot_id: null,
    claimed_at: "2026-12-26T12:00:00Z",
    claim_expires_at: "2026-12-26T24:00:00Z",
    profile: {
      type_icao: "B77F",
      display_name: "Boeing 777F",
      main_deck_slots: 27,
      lower_deck_slots: 10,
      max_payload_kg: 102000,
      max_range_nm: 4970,
      is_active: true,
    },
  },
  manifest: {
    id: 10,
    schedule_id: "v-sch-00042",
    fleet_id: 1,
    mode: "LIVE",
    departure_pilot_id: 42,
    arrival_pilot_id: 42,
    origin_icao: "KJFK",
    destination_icao: "OTHH",
    status: "LOADING",
    total_pallets: 3,
    total_weight_kg: 7700,
    has_notoc: true,
    landing_fpm: null,
    departure_pirep_id: null,
    arrival_pirep_id: null,
    departed_at: null,
    arrived_at: null,
    created_at: "2026-12-26T14:30:00Z",
    updated_at: "2026-12-26T14:30:00Z",
  },
  main_deck_slots: ["MD-01", "MD-02"],
  lower_deck_slots: ["LD-01"],
  loaded_pallets: [
    {
      pallet_id: "Qrlive1000001",
      product_id: 9,
      tier_name: "QR Live",
      id_prefix: "Qrlive",
      template_id: 17,
      display_name: "Racehorse Stall",
      image_id: "qr_live_01.webp",
      origin_icao: "KJFK",
      current_icao: null,
      current_fleet_id: 1,
      current_slot_code: "MD-01",
      destination_icao: "OTHH",
      weight_kg: 3200,
      slots_required: 1,
      effective_deck_rule: "MAIN_ONLY",
      notoc_code: "AVI",
      is_q_prime: false,
      is_dangerous_goods: false,
      status: "IN_PLANE",
      reserved_by_pilot_id: null,
      reserved_expires_at: null,
      current_manifest_id: 10,
      expires_at: null,
      delivered_at: null,
      created_at: "2026-12-26T08:00:00Z",
      updated_at: "2026-12-26T14:00:00Z",
    },
    {
      pallet_id: "Qrdrive300008",
      product_id: 12,
      tier_name: "QR Drive",
      id_prefix: "Qrdrive",
      template_id: 23,
      display_name: "Sports Car Deck",
      image_id: "qr_drive_01.webp",
      origin_icao: "KJFK",
      current_icao: null,
      current_fleet_id: 1,
      current_slot_code: "MD-02",
      destination_icao: "EBLG",
      weight_kg: 2100,
      slots_required: 1,
      effective_deck_rule: "MAIN_ONLY",
      notoc_code: null,
      is_q_prime: false,
      is_dangerous_goods: false,
      status: "IN_PLANE",
      reserved_by_pilot_id: null,
      reserved_expires_at: null,
      current_manifest_id: 10,
      expires_at: null,
      delivered_at: null,
      created_at: "2026-12-26T08:00:00Z",
      updated_at: "2026-12-26T14:00:00Z",
    },
    {
      pallet_id: "Qrpharma200014",
      product_id: 3,
      tier_name: "QR Pharma",
      id_prefix: "Qrpharma",
      template_id: 5,
      display_name: "Vaccines (+4C)",
      image_id: "qr_pharma_01.webp",
      origin_icao: "KJFK",
      current_icao: null,
      current_fleet_id: 1,
      current_slot_code: "LD-01",
      destination_icao: "OTHH",
      weight_kg: 2400,
      slots_required: 1,
      effective_deck_rule: "ANY",
      notoc_code: "PIL",
      is_q_prime: false,
      is_dangerous_goods: false,
      status: "IN_PLANE",
      reserved_by_pilot_id: null,
      reserved_expires_at: null,
      current_manifest_id: 10,
      expires_at: null,
      delivered_at: null,
      created_at: "2026-12-26T08:00:00Z",
      updated_at: "2026-12-26T14:00:00Z",
    },
  ],
  total_weight_kg: 7700,
  total_weight_lbs: 16976,
  max_payload_kg: 102000,
  has_notoc: true,
};

describe("ManifestNotocSheet (TASK-C4.6)", () => {
  it("renders ICAO Annex 9 manifest summary, NOTOC banner, and through-cargo count", () => {
    render(
      <ManifestNotocSheet
        open
        onOpenChange={vi.fn()}
        deck={SAMPLE_DECK}
        captainCallsign="QRV-4821"
      />,
    );

    expect(screen.getByText(/Air Cargo Manifest & NOTOC/i)).toBeInTheDocument();
    expect(screen.getByText("ICAO ANNEX 9")).toBeInTheDocument();
    expect(screen.getByText("v-sch-00042")).toBeInTheDocument();
    expect(screen.getByText(/NOTOC Attached/i)).toBeInTheDocument();
    expect(screen.getByText(/2 items: AVI, PIL/i)).toBeInTheDocument();
    expect(
      screen.getByText(/GRAND TOTAL: 3 PALLETS \(2 MAIN \/ 1 LOWER\)/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/THROUGH-CARGO \(STAYS ONBOARD AT OTHH\): 1 PALLET \(EBLG/i),
    ).toBeInTheDocument();
  });

  it("copies payload in kg and lbs for SimBrief", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(
      <ManifestNotocSheet open onOpenChange={vi.fn()} deck={SAMPLE_DECK} />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: /copy payload for simbrief/i }),
    );
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(
        "Payload: 7,700 kg (16,976 lbs) — 3 pallets (A7-BFA)",
      );
      expect(screen.getByText(/Copied Payload for SimBrief/i)).toBeInTheDocument();
    });
  });

  it("submits Confirm Load / Depart with destination and optional LIVE arrival pilot", async () => {
    const onDepart = vi.fn().mockResolvedValue(undefined);

    render(
      <ManifestNotocSheet
        open
        onOpenChange={vi.fn()}
        deck={SAMPLE_DECK}
        onDepart={onDepart}
      />,
    );

    fireEvent.change(screen.getByLabelText(/arrival pilot id/i), {
      target: { value: "99" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /confirm load \/ depart/i }),
    );

    await waitFor(() => {
      expect(onDepart).toHaveBeenCalledWith({
        destination_icao: "OTHH",
        arrival_pilot_id: 99,
      });
    });
  });
});
