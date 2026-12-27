import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import WarehouseBayGrid from "../WarehouseBayGrid";
import type { CargoPalletOut } from "@/types/cargo";

vi.mock("@/store/api/cargoApi", () => ({
  getCargoAssetUrl: (imageId: string) => `/api/cargo/assets/${encodeURIComponent(imageId)}`,
}));

function makePallet(overrides: Partial<CargoPalletOut> = {}): CargoPalletOut {
  return {
    pallet_id: "Qrlive1000001",
    product_id: 9,
    tier_name: "QR Live",
    id_prefix: "Qrlive",
    template_id: 17,
    display_name: "Racehorse Air Stall",
    image_id: "qr_live_01.webp",
    origin_icao: "KJFK",
    current_icao: "KJFK",
    current_fleet_id: null,
    current_slot_code: null,
    destination_icao: "OTHH",
    weight_kg: 3200,
    slots_required: 1,
    effective_deck_rule: "MAIN_ONLY",
    notoc_code: "AVI",
    is_q_prime: true,
    is_dangerous_goods: false,
    status: "OPEN",
    reserved_by_pilot_id: null,
    reserved_expires_at: null,
    current_manifest_id: null,
    expires_at: null,
    delivered_at: null,
    created_at: "2026-12-26T08:00:00Z",
    updated_at: "2026-12-26T08:00:00Z",
    ...overrides,
  };
}

describe("WarehouseBayGrid (TASK-C4.4)", () => {
  it("renders pallet metadata badges and falls back gracefully on image 404", () => {
    const pallets = [
      makePallet(),
      makePallet({
        pallet_id: "Qraerospace3002",
        tier_name: "QR Aerospace",
        id_prefix: "Qraerospace",
        display_name: "Turbofan Engine",
        image_id: "qr_aerospace_01.webp",
        weight_kg: 4200,
        destination_icao: "EBLG",
        effective_deck_rule: "MAIN_ONLY",
        is_q_prime: false,
        is_dangerous_goods: true,
        status: "RESERVED",
      }),
    ];

    render(<WarehouseBayGrid pallets={pallets} airportIcao="KJFK" />);

    expect(screen.getByText(/KJFK Warehouse — Staging Area/i)).toBeInTheDocument();
    expect(screen.getByText("Qrlive1000001")).toBeInTheDocument();
    expect(screen.getByText("3,200 kg")).toBeInTheDocument();
    expect(screen.getByText("Q-Prime")).toBeInTheDocument();
    expect(screen.getByText("RESERVED")).toBeInTheDocument();
    expect(screen.getByText("DG")).toBeInTheDocument();

    const img = screen.getByAltText("Racehorse Air Stall");
    fireEvent.error(img);
    expect(screen.getByTestId("bay-image-fallback-Qrlive1000001")).toBeInTheDocument();
  });

  it("calls onSelectPallet when clicking a card", () => {
    const onSelectPallet = vi.fn();
    const p1 = makePallet();
    const p2 = makePallet({
      pallet_id: "Qrpharma200014",
      tier_name: "QR Pharma",
      id_prefix: "Qrpharma",
      display_name: "Vaccines",
      image_id: "qr_pharma_01.webp",
      weight_kg: 2400,
      effective_deck_rule: "ANY",
      is_q_prime: false,
    });

    render(
      <WarehouseBayGrid
        pallets={[p1, p2]}
        selectedPalletId="Qrlive1000001"
        onSelectPallet={onSelectPallet}
      />,
    );

    expect(screen.getByText("SELECTED")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("warehouse-bay-Qrpharma200014"));
    expect(onSelectPallet).toHaveBeenCalledTimes(1);
    expect(onSelectPallet).toHaveBeenCalledWith(p2);
  });

  it("supports multi-select checkboxes and passes exact selected IDs to Auto-Pack Selected", () => {
    const onAutoPack = vi.fn();
    const pallets = [
      makePallet({ pallet_id: "Qrlive1000001" }),
      makePallet({ pallet_id: "Qrpharma200014", display_name: "Vaccines", id_prefix: "Qrpharma" }),
      makePallet({ pallet_id: "Qrfresh500021", display_name: "Perishables", id_prefix: "Qrfresh" }),
    ];

    render(<WarehouseBayGrid pallets={pallets} onAutoPack={onAutoPack} />);

    const autoPackBtn = screen.getByRole("button", { name: /auto-pack selected/i });
    expect(autoPackBtn).toBeDisabled();

    fireEvent.click(screen.getByLabelText("Select Qrlive1000001 for Auto-Pack"));
    fireEvent.click(screen.getByLabelText("Select Qrfresh500021 for Auto-Pack"));

    expect(autoPackBtn).toBeEnabled();
    fireEvent.click(autoPackBtn);
    expect(onAutoPack).toHaveBeenCalledTimes(1);
    expect(onAutoPack).toHaveBeenCalledWith(["Qrlive1000001", "Qrfresh500021"]);
  });

  it("supports dragging a card and fires drag lifecycle callbacks cleanly", () => {
    const onDragStartPallet = vi.fn();
    const onDragEndPallet = vi.fn();
    const pallet = makePallet();

    render(
      <WarehouseBayGrid
        pallets={[pallet]}
        onDragStartPallet={onDragStartPallet}
        onDragEndPallet={onDragEndPallet}
      />,
    );

    const card = screen.getByTestId("warehouse-bay-Qrlive1000001");
    fireEvent.dragStart(card);
    expect(onDragStartPallet).toHaveBeenCalledWith(pallet);

    fireEvent.dragEnd(card);
    expect(onDragEndPallet).toHaveBeenCalledTimes(1);
  });

  it("renders a clean empty state when no staged pallets exist", () => {
    render(<WarehouseBayGrid pallets={[]} airportIcao="OTHH" />);
    expect(screen.getByText(/no staged pallets available at OTHH/i)).toBeInTheDocument();
  });
});
