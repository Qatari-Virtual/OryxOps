import { fireEvent, render, screen, within } from "@testing-library/react";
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

describe("WarehouseBayGrid (Batch Staging)", () => {
  it("groups matching pallets into one batch card with metadata, ownership pills, and image fallback", () => {
    const pallets = [
      makePallet({ pallet_id: "Qrlive1000001", weight_kg: 3200, status: "OPEN" }),
      makePallet({
        pallet_id: "Qrlive1000002",
        weight_kg: 2800,
        status: "RESERVED",
        reserved_by_pilot_id: 42,
      }),
      makePallet({
        pallet_id: "Qrlive1000003",
        weight_kg: 3000,
        status: "RESERVED",
        reserved_by_pilot_id: 99,
      }),
      makePallet({
        pallet_id: "Qraerospace3002",
        product_id: 10,
        template_id: 19,
        tier_name: "QR Aerospace",
        id_prefix: "Qraerospace",
        display_name: "Turbofan Engine",
        image_id: "qr_aerospace_01.webp",
        weight_kg: 4200,
        destination_icao: "EBLG",
        effective_deck_rule: "MAIN_ONLY",
        is_q_prime: false,
        is_dangerous_goods: true,
        status: "OPEN",
      }),
    ];

    render(
      <WarehouseBayGrid
        pallets={pallets}
        airportIcao="KJFK"
        currentPilotId={42}
      />,
    );

    // Defaults to My Reserved when the pilot has reserved cargo here
    expect(screen.getByText(/KJFK Staging/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /My Reserved \(1\)/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /All Available \(3\)/i })).toBeInTheDocument();

    // Switch to All Available to see both batches
    fireEvent.click(screen.getByRole("button", { name: /All Available \(3\)/i }));

    const liveTitle = screen.getByText(/QR Live · Racehorse Air Stall/i);
    const liveCard = liveTitle.closest("[data-testid^='staging-batch-']") as HTMLElement;
    expect(liveCard).not.toBeNull();
    expect(within(liveCard).getByText(/3 Pallets · 9,000 kg/i)).toBeInTheDocument();
    expect(within(liveCard).getByText(/1 Yours/i)).toBeInTheDocument();
    expect(within(liveCard).getByText(/1 Open/i)).toBeInTheDocument();
    expect(within(liveCard).getByText(/1 Held/i)).toBeInTheDocument();
    expect(within(liveCard).getByText("Q-Prime")).toBeInTheDocument();
    expect(screen.getByText("DG")).toBeInTheDocument();

    const img = screen.getByAltText("Racehorse Air Stall");
    fireEvent.error(img);
    expect(screen.getByTestId("batch-image-fallback-qr_live_01.webp")).toBeInTheDocument();
  });

  it("supports batch quantity stepper Load (qty) prioritizing pilot-reserved pallets and Load All", () => {
    const onAutoPack = vi.fn();
    const pallets = [
      makePallet({ pallet_id: "OPEN-1", status: "OPEN" }),
      makePallet({ pallet_id: "HELD-1", status: "RESERVED", reserved_by_pilot_id: 99 }),
      makePallet({ pallet_id: "MINE-1", status: "RESERVED", reserved_by_pilot_id: 42 }),
      makePallet({ pallet_id: "OPEN-2", status: "OPEN" }),
    ];

    render(
      <WarehouseBayGrid
        pallets={pallets}
        currentPilotId={42}
        onAutoPack={onAutoPack}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /All Available \(3\)/i }));

    // Stepper defaults to 1, increment to 2 -> should load MINE-1 then OPEN-1 (never HELD-1)
    fireEvent.click(screen.getByRole("button", { name: /Increase load quantity/i }));
    fireEvent.click(screen.getByRole("button", { name: /^Load \(2\)$/i }));
    expect(onAutoPack).toHaveBeenCalledWith(["MINE-1", "OPEN-1"]);

    // Load All sends all 3 loadable IDs (excluding HELD-1)
    fireEvent.click(screen.getByRole("button", { name: /^Load All \(3\)$/i }));
    expect(onAutoPack).toHaveBeenLastCalledWith(["MINE-1", "OPEN-1", "OPEN-2"]);
  });

  it("expands Pick Single drawer for inspection, arming click-to-place, and drag lifecycle", () => {
    const onSelectPallet = vi.fn();
    const onArmPallet = vi.fn();
    const onDragStartPallet = vi.fn();
    const onDragEndPallet = vi.fn();

    const p1 = makePallet({ pallet_id: "Qrlive1000001", status: "OPEN" });
    const p2 = makePallet({
      pallet_id: "Qrlive1000002",
      status: "RESERVED",
      reserved_by_pilot_id: 99,
    });

    render(
      <WarehouseBayGrid
        pallets={[p1, p2]}
        currentPilotId={42}
        selectedPalletId="Qrlive1000001"
        onSelectPallet={onSelectPallet}
        onArmPallet={onArmPallet}
        onDragStartPallet={onDragStartPallet}
        onDragEndPallet={onDragEndPallet}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Pick Single \(2\)/i }));

    const row1 = screen.getByTestId("warehouse-pallet-Qrlive1000001");
    expect(within(row1).getByText("Qrlive1000001")).toBeInTheDocument();
    fireEvent.click(row1);
    expect(onSelectPallet).toHaveBeenCalledWith(p1);

    fireEvent.click(within(row1).getByRole("button", { name: /Place Qrlive1000001/i }));
    expect(onArmPallet).toHaveBeenCalledWith(p1);

    fireEvent.dragStart(row1);
    expect(onDragStartPallet).toHaveBeenCalledWith(p1);
    fireEvent.dragEnd(row1);
    expect(onDragEndPallet).toHaveBeenCalledTimes(1);

    // Held-by-other pallet cannot be armed/placed
    const row2 = screen.getByTestId("warehouse-pallet-Qrlive1000002");
    expect(within(row2).getByText("Held")).toBeInTheDocument();
    expect(within(row2).queryByRole("button", { name: /Place/i })).not.toBeInTheDocument();
  });

  it("filters by destination chip, deck rule pill, and search, and supports Auto-Pack Filtered", () => {
    const onAutoPack = vi.fn();
    const pallets = [
      makePallet({
        pallet_id: "LIVE-OMDB",
        destination_icao: "OMDB",
        effective_deck_rule: "MAIN_ONLY",
        status: "OPEN",
      }),
      makePallet({
        pallet_id: "PHARMA-EGLL",
        product_id: 3,
        template_id: 5,
        tier_name: "QR Pharma",
        id_prefix: "Qrpharma",
        display_name: "Vaccines",
        destination_icao: "EGLL",
        effective_deck_rule: "ANY",
        is_q_prime: false,
        status: "OPEN",
      }),
    ];

    render(
      <WarehouseBayGrid
        pallets={pallets}
        currentPilotId={42}
        onAutoPack={onAutoPack}
      />,
    );

    // Filter by destination chip EGLL
    fireEvent.click(screen.getByRole("button", { name: /^EGLL \(1\)$/i }));
    expect(screen.getByText(/QR Pharma · Vaccines/i)).toBeInTheDocument();
    expect(screen.queryByText(/QR Live · Racehorse Air Stall/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Auto-Pack Filtered \(1\)/i }));
    expect(onAutoPack).toHaveBeenCalledWith(["PHARMA-EGLL"]);

    // Reset destination and filter by MAIN_ONLY deck rule
    const destGroup = screen.getByRole("group", { name: /Destination filter/i });
    const ruleGroup = screen.getByRole("group", { name: /Deck rule filter/i });
    fireEvent.click(within(destGroup).getByRole("button", { name: /^All$/i }));
    fireEvent.click(within(ruleGroup).getByRole("button", { name: /^MAIN_ONLY$/i }));
    expect(screen.getByText(/QR Live · Racehorse Air Stall/i)).toBeInTheDocument();
    expect(screen.queryByText(/QR Pharma · Vaccines/i)).not.toBeInTheDocument();

    // Search filters to no results
    fireEvent.change(screen.getByLabelText(/Search staged cargo/i), {
      target: { value: "NONEXISTENT" },
    });
    expect(screen.getByText(/No batches match the active filters/i)).toBeInTheDocument();
  });

  it("renders a clean empty state when no staged pallets exist", () => {
    render(<WarehouseBayGrid pallets={[]} airportIcao="OTHH" currentPilotId={42} />);
    expect(screen.getByText(/No staged pallets available at OTHH/i)).toBeInTheDocument();
  });
});
