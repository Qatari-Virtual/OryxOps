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

describe("WarehouseBayGrid (Minimal Repo-Native Cards)", () => {
  it("groups matching pallets into clean minimal cards without duplicate BAY/Open clutter", () => {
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

    // Defaults to Reserved tab when pilot has reserved cargo
    expect(screen.getByRole("tab", { name: /Reserved \(1\)/i })).toHaveAttribute("aria-selected", "true");
    const availTab = screen.getByRole("tab", { name: /Available \(3\)/i });
    fireEvent.mouseDown(availTab);
    fireEvent.click(availTab);

    // Decorative BAY labels and redundant buttons are gone
    expect(screen.queryByText(/BAY 01/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Place Next/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Pick Single/i })).not.toBeInTheDocument();

    const liveTitle = screen.getByRole("heading", { name: /Racehorse Air Stall/i });
    const liveCard = liveTitle.closest("[data-testid^='staging-batch-']") as HTMLElement;
    expect(within(liveCard).getByTestId("batch-count-badge")).toHaveTextContent("3×");
    expect(within(liveCard).queryByText(/9,000 kg/i)).not.toBeInTheDocument();
    expect(within(liveCard).getByText("OTHH")).toBeInTheDocument();
    expect(within(liveCard).getByText(/1 Yours/i)).toBeInTheDocument();
    expect(within(liveCard).getByText(/1 Held/i)).toBeInTheDocument();
    expect(within(liveCard).getByText("Q-Prime")).toBeInTheDocument();
    expect(screen.getByText("DG")).toBeInTheDocument();

    const img = screen.getByAltText("Racehorse Air Stall");
    fireEvent.error(img);
    expect(screen.getByTestId("batch-image-fallback-qr_live_01.webp")).toBeInTheDocument();
  });

  it("supports quantity stepper Load prioritizing pilot-reserved pallets and All shortcut", () => {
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

    const availTab = screen.getByRole("tab", { name: /Available \(3\)/i });
    fireEvent.mouseDown(availTab);
    fireEvent.click(availTab);

    fireEvent.click(screen.getByRole("button", { name: /Increase load quantity/i }));
    fireEvent.click(screen.getByRole("button", { name: /^Load$/i }));
    expect(onAutoPack).toHaveBeenCalledWith(["MINE-1", "OPEN-1"]);

    fireEvent.click(screen.getByRole("button", { name: /^All \(3\)$/i }));
    expect(onAutoPack).toHaveBeenLastCalledWith(["MINE-1", "OPEN-1", "OPEN-2"]);
  });

  it("opens batch inspection on click and supports drag-and-drop lifecycle", () => {
    const onSelectBatch = vi.fn();
    const onDragStartPallet = vi.fn();
    const onDragEndPallet = vi.fn();
    const p1 = makePallet({ pallet_id: "Qrlive1000001", status: "OPEN" });

    render(
      <WarehouseBayGrid
        pallets={[p1]}
        currentPilotId={42}
        onSelectBatch={onSelectBatch}
        onDragStartPallet={onDragStartPallet}
        onDragEndPallet={onDragEndPallet}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Inspect Racehorse Air Stall to OTHH/i }));
    expect(onSelectBatch).toHaveBeenCalledTimes(1);

    const card = screen.getByTestId(/staging-batch-/);
    const setDragImage = vi.fn();
    fireEvent.dragStart(card, {
      dataTransfer: {
        setData: vi.fn(),
        setDragImage,
        effectAllowed: "move",
      },
    });
    expect(onDragStartPallet).toHaveBeenCalledWith(p1);
    expect(setDragImage).toHaveBeenCalledTimes(1);
    fireEvent.dragEnd(card);
    expect(onDragEndPallet).toHaveBeenCalledTimes(1);
  });

  it("filters by controlled destination chip from deck hold and clears it cleanly", () => {
    const onAutoPack = vi.fn();
    const onDestinationFilterChange = vi.fn();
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
        activeDestinationFilter="EGLL"
        onDestinationFilterChange={onDestinationFilterChange}
        onAutoPack={onAutoPack}
      />,
    );

    // Search/deck/sort/permanent chip rows are removed
    expect(screen.queryByLabelText(/Search staged cargo/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Deck rule filter/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Sort batches/i)).not.toBeInTheDocument();

    expect(screen.getByRole("heading", { name: /^Vaccines$/i })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /Racehorse Air Stall/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Auto-Pack$/i }));
    expect(onAutoPack).toHaveBeenCalledWith(["PHARMA-EGLL"]);

    fireEvent.click(screen.getByRole("button", { name: /^EGLL$/i }));
    expect(onDestinationFilterChange).toHaveBeenCalledWith(null);
  });

  it("renders a clean empty state when no cargo exists", () => {
    render(<WarehouseBayGrid pallets={[]} airportIcao="OTHH" currentPilotId={42} />);
    expect(screen.getByText(/No cargo waiting at OTHH/i)).toBeInTheDocument();
  });

  it("displays highlighted airport badge and HELD pilot avatar ribbon", () => {
    const heldPallet = makePallet({
      pallet_id: "HELD-QRV005",
      status: "RESERVED",
      reserved_by_pilot_id: 1064,
      reserved_by_callsign: "QRV005",
      reserved_by_avatar: "https://example.com/qrv005.png",
    });

    render(
      <WarehouseBayGrid
        pallets={[heldPallet]}
        airportIcao="OTHH"
        currentPilotId={42}
      />,
    );

    expect(screen.getByTestId("toolbar-airport-badge")).toHaveTextContent("Doha");
    expect(screen.getByTestId("toolbar-airport-badge")).toHaveTextContent("OTHH");
    const ribbon = screen.getByTestId("pilot-ribbon-held");
    expect(ribbon).toHaveTextContent("HELD · QRV005");
    expect(within(ribbon).getByRole("img", { name: "QRV005" })).toHaveAttribute(
      "src",
      "https://example.com/qrv005.png",
    );
  });
});
