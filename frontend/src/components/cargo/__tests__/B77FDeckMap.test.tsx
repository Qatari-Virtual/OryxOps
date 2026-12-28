import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import B77FDeckMap from "../B77FDeckMap";
import type { CargoDeckOut, CargoPalletOut } from "@/types/cargo";

const MAIN_SLOTS = Array.from(
  { length: 27 },
  (_, idx) => `MD-${String(idx + 1).padStart(2, "0")}`,
);
const LOWER_SLOTS = Array.from(
  { length: 10 },
  (_, idx) => `LD-${String(idx + 1).padStart(2, "0")}`,
);

function makePallet(overrides: Partial<CargoPalletOut> = {}): CargoPalletOut {
  return {
    pallet_id: "Qrgeneral400012",
    product_id: 1,
    tier_name: "QR General",
    id_prefix: "Qrgeneral",
    template_id: 1,
    display_name: "General Air Freight",
    image_id: "qr_general_01.webp",
    origin_icao: "KJFK",
    current_icao: null,
    current_fleet_id: 7,
    current_slot_code: "MD-01",
    destination_icao: "OTHH",
    weight_kg: 3100,
    slots_required: 1,
    effective_deck_rule: "ANY",
    notoc_code: null,
    is_q_prime: false,
    is_dangerous_goods: false,
    status: "IN_PLANE",
    reserved_by_pilot_id: null,
    reserved_expires_at: null,
    current_manifest_id: 101,
    expires_at: null,
    delivered_at: null,
    created_at: "2026-12-26T08:00:00Z",
    updated_at: "2026-12-26T08:00:00Z",
    ...overrides,
  };
}

function makeDeck(loaded: CargoPalletOut[] = []): CargoDeckOut {
  const totalKg = loaded.reduce((acc, p) => acc + p.weight_kg, 0);
  return {
    fleet: {
      id: 7,
      registration: "A7-BFA",
      type_icao: "B77F",
      mode: "LIVE",
      live_aircraft_id: "if-live-1",
      current_icao: "KJFK",
      status: "CLAIMED",
      claimed_by_pilot_id: 42,
      claimed_by_copilot_id: null,
      claimed_at: "2026-12-26T08:00:00Z",
      claim_expires_at: "2026-12-26T20:00:00Z",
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
    manifest: null,
    main_deck_slots: MAIN_SLOTS,
    lower_deck_slots: LOWER_SLOTS,
    loaded_pallets: loaded,
    total_weight_kg: totalKg,
    total_weight_lbs: Math.round(totalKg * 2.2046226218),
    max_payload_kg: 102000,
    has_notoc: loaded.some((p) => Boolean(p.notoc_code) || p.is_dangerous_goods),
  };
}

describe("B77FDeckMap (TASK-C4.3)", () => {
  it("renders all 27 Main Deck + 10 Lower Deck slots and payload utilization readouts", () => {
    const loaded = [
      makePallet({ pallet_id: "Qrgeneral400012", current_slot_code: "MD-01", weight_kg: 50000, destination_icao: "OTHH" }),
      makePallet({ pallet_id: "Qrpharma200004", id_prefix: "Qrpharma", tier_name: "QR Pharma", current_slot_code: "LD-02", weight_kg: 4200, destination_icao: "EBLG" }),
    ];
    render(<B77FDeckMap deck={makeDeck(loaded)} />);

    expect(screen.getByText(/Aircraft Load Bay — Boeing 777F \(A7-BFA\)/i)).toBeInTheDocument();
    expect(screen.getByTestId("payload-kg-readout")).toHaveTextContent("54,200 / 102,000 kg");
    expect(screen.getByTestId("payload-lbs-readout")).toHaveTextContent("119,491 lbs");
    expect(screen.getByTestId("payload-percent-readout")).toHaveTextContent("53%");
    expect(screen.getByTestId("slots-loaded-readout")).toHaveTextContent("2 / 37 Slots Loaded (5%)");
    expect(screen.getByText(/OTHH \(1\) · EBLG \(1\)/)).toBeInTheDocument();

    for (const code of [...MAIN_SLOTS, ...LOWER_SLOTS]) {
      expect(screen.getByTestId(`deck-slot-${code}`)).toBeInTheDocument();
    }
  });

  it("calls onSelectPallet when clicking a loaded slot", () => {
    const onSelectPallet = vi.fn();
    const pallet = makePallet({ pallet_id: "Qrlive1000005", tier_name: "QR Live", id_prefix: "Qrlive", current_slot_code: "MD-10", effective_deck_rule: "MAIN_ONLY" });
    render(<B77FDeckMap deck={makeDeck([pallet])} onSelectPallet={onSelectPallet} />);

    fireEvent.click(screen.getByTestId("deck-slot-MD-10"));
    expect(onSelectPallet).toHaveBeenCalledTimes(1);
    expect(onSelectPallet).toHaveBeenCalledWith(pallet);
  });

  it("visually blocks MAIN_ONLY and DG pallets from LD-* slots while allowing MD-* drops", () => {
    const onLoadPallet = vi.fn();
    const mainOnlyPallet = makePallet({
      pallet_id: "Qrlive1000001",
      tier_name: "QR Live",
      id_prefix: "Qrlive",
      current_slot_code: null,
      status: "RESERVED",
      effective_deck_rule: "MAIN_ONLY",
    });

    const { rerender } = render(
      <B77FDeckMap
        deck={makeDeck([])}
        activeDragPallet={mainOnlyPallet}
        onLoadPallet={onLoadPallet}
      />,
    );

    expect(screen.getByTestId("lower-deck-guard-badge")).toHaveTextContent("Locked for MAIN_ONLY");
    const ld01 = screen.getByTestId("deck-slot-LD-01");
    expect(ld01).toHaveAttribute("data-blocked", "true");
    expect(ld01).toHaveAttribute("aria-disabled", "true");

    fireEvent.drop(ld01);
    expect(onLoadPallet).not.toHaveBeenCalled();

    const md15 = screen.getByTestId("deck-slot-MD-15");
    expect(md15).toHaveAttribute("data-blocked", "false");
    fireEvent.drop(md15);
    expect(onLoadPallet).toHaveBeenCalledWith("Qrlive1000001", "MD-15");

    // Dangerous goods pallet even with ANY rule is still blocked in lower deck
    const dgPallet = makePallet({
      pallet_id: "Qraerospace3002",
      id_prefix: "Qraerospace",
      current_slot_code: null,
      effective_deck_rule: "ANY",
      is_dangerous_goods: true,
    });
    rerender(
      <B77FDeckMap
        deck={makeDeck([])}
        activeDragPallet={dgPallet}
        onLoadPallet={onLoadPallet}
      />,
    );
    expect(screen.getByTestId("lower-deck-guard-badge")).toHaveTextContent("Locked for MAIN_ONLY");
    expect(screen.getByTestId("deck-slot-LD-05")).toHaveAttribute("data-blocked", "true");
  });

  it("allows ANY pallets onto Lower Deck slots and supports dragging loaded pallets between slots (onMoveSlot)", () => {
    const onLoadPallet = vi.fn();
    const onMoveSlot = vi.fn();
    const loadedGeneral = makePallet({ pallet_id: "Qrgeneral400012", current_slot_code: "MD-01" });
    const stagedPharma = makePallet({
      pallet_id: "Qrpharma200014",
      id_prefix: "Qrpharma",
      tier_name: "QR Pharma",
      current_slot_code: null,
      status: "RESERVED",
      effective_deck_rule: "ANY",
    });

    const { rerender } = render(
      <B77FDeckMap
        deck={makeDeck([loadedGeneral])}
        activeDragPallet={stagedPharma}
        onLoadPallet={onLoadPallet}
        onMoveSlot={onMoveSlot}
      />,
    );

    expect(screen.getByTestId("lower-deck-guard-badge")).toHaveTextContent("Available for ANY_DECK");
    const ld03 = screen.getByTestId("deck-slot-LD-03");
    expect(ld03).toHaveAttribute("data-blocked", "false");
    fireEvent.drop(ld03);
    expect(onLoadPallet).toHaveBeenCalledWith("Qrpharma200014", "LD-03");

    // Drag loaded MD-01 pallet to MD-18
    rerender(
      <B77FDeckMap
        deck={makeDeck([loadedGeneral])}
        onLoadPallet={onLoadPallet}
        onMoveSlot={onMoveSlot}
      />,
    );
    fireEvent.dragStart(screen.getByTestId("deck-slot-MD-01"));
    fireEvent.drop(screen.getByTestId("deck-slot-MD-18"));
    expect(onMoveSlot).toHaveBeenCalledWith("Qrgeneral400012", "MD-18");
  });

  it("triggers Auto-Pack and Clear Deck controls when provided", () => {
    const onAutoPack = vi.fn();
    const onClearDeck = vi.fn();
    const loaded = [makePallet()];

    render(
      <B77FDeckMap
        deck={makeDeck(loaded)}
        onAutoPack={onAutoPack}
        onClearDeck={onClearDeck}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /auto-pack/i }));
    fireEvent.click(screen.getByRole("button", { name: /clear deck/i }));
    expect(onAutoPack).toHaveBeenCalledTimes(1);
    expect(onClearDeck).toHaveBeenCalledTimes(1);
  });

  it("renders even oversized pallets as one merged spanning tile and blocks adjacent collisions", () => {
    const oversized = makePallet({
      pallet_id: "Qrenergylift5001",
      id_prefix: "Qrenergylift",
      tier_name: "QR EnergyLift",
      current_slot_code: "MD-01",
      slots_required: 4,
      effective_deck_rule: "MAIN_ONLY",
    });
    const dragging2 = makePallet({
      pallet_id: "Qraerospace5002",
      id_prefix: "Qraerospace",
      current_slot_code: null,
      slots_required: 2,
      effective_deck_rule: "MAIN_ONLY",
    });

    render(<B77FDeckMap deck={makeDeck([oversized])} activeDragPallet={dragging2} />);

    const merged = screen.getByTestId("deck-slot-MD-01");
    expect(merged).toHaveAttribute("data-slot-span", "4");
    expect(merged).toHaveTextContent("1–4");
    expect(merged).toHaveTextContent("4 slots");
    expect(screen.queryByTestId("deck-slot-MD-02")).not.toBeInTheDocument();
    expect(screen.queryByTestId("deck-slot-MD-03")).not.toBeInTheDocument();
    expect(screen.queryByTestId("deck-slot-MD-04")).not.toBeInTheDocument();
    // MD-05..MD-06 is clear for a 2-slot pallet; MD-27 is out of bounds
    expect(screen.getByTestId("deck-slot-MD-05")).toHaveAttribute("data-blocked", "false");
    expect(screen.getByTestId("deck-slot-MD-27")).toHaveAttribute("data-blocked", "true");
  });

  it("supports armedPallet click-to-place with deck guard and cancel action", () => {
    const onLoadPallet = vi.fn();
    const onClearArmedPallet = vi.fn();
    const armed = makePallet({
      pallet_id: "Qrlive1000099",
      id_prefix: "Qrlive",
      tier_name: "QR Live",
      current_slot_code: null,
      status: "RESERVED",
      effective_deck_rule: "MAIN_ONLY",
    });

    render(
      <B77FDeckMap
        deck={makeDeck([])}
        armedPallet={armed}
        onLoadPallet={onLoadPallet}
        onClearArmedPallet={onClearArmedPallet}
      />,
    );

    expect(screen.getByText(/Click an empty highlighted slot/i)).toBeInTheDocument();
    expect(screen.getByTestId("deck-slot-LD-01")).toHaveAttribute("data-blocked", "true");

    fireEvent.click(screen.getByTestId("deck-slot-LD-01"));
    expect(onLoadPallet).not.toHaveBeenCalled();

    // Hovering a valid empty slot while armed shows the DROP callout pill
    const md12 = screen.getByTestId("deck-slot-MD-12");
    fireEvent.mouseEnter(md12);
    expect(screen.getByText(/DROP · 12/i)).toBeInTheDocument();

    fireEvent.click(md12);
    expect(onLoadPallet).toHaveBeenCalledWith("Qrlive1000099", "MD-12");

    fireEvent.click(screen.getByRole("button", { name: /Cancel placement/i }));
    expect(onClearArmedPallet).toHaveBeenCalledTimes(1);
  });

  it("turns In Hold destination counts into clickable filter chips and shows custom autoPackLabel", () => {
    const onClickDestination = vi.fn();
    const loaded = [
      makePallet({ pallet_id: "P1", current_slot_code: "MD-01", destination_icao: "OTHH" }),
      makePallet({ pallet_id: "P2", current_slot_code: "MD-02", destination_icao: "EBLG" }),
    ];

    render(
      <B77FDeckMap
        deck={makeDeck(loaded)}
        activeDestinationFilter="EBLG"
        onClickDestination={onClickDestination}
        onAutoPack={vi.fn()}
        autoPackLabel="Auto-Pack Reserved (4)"
      />,
    );

    expect(screen.getByRole("button", { name: /Auto-Pack Reserved \(4\)/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /OTHH \(1\)/i }));
    expect(onClickDestination).toHaveBeenCalledWith("OTHH");
  });

  it("switches between Split, Enlarged (zoom), and Vertical Preview modes cleanly", () => {
    const onSelectPallet = vi.fn();
    const loaded = [
      makePallet({
        pallet_id: "Qrgeneral400012",
        current_slot_code: "MD-01",
        destination_icao: "OTHH",
        weight_kg: 3100,
      }),
    ];

    render(
      <B77FDeckMap
        deck={makeDeck(loaded)}
        compact
        onSelectPallet={onSelectPallet}
      />,
    );

    // Compact Split mode fits whole nose-to-tail plane without horizontal scroll (stripped QR prefix)
    expect(screen.getByTestId("deck-slot-MD-01")).toHaveTextContent("General");

    // Enlarged Zoom mode scrolls inside the same box height and shows full tier, destination, and weight
    fireEvent.click(screen.getByRole("button", { name: /Zoom/i }));
    expect(screen.getByTestId("deck-slot-MD-01")).toHaveTextContent("QR General");
    expect(screen.getByTestId("deck-slot-MD-01")).toHaveTextContent("OTHH");
    expect(screen.getByTestId("deck-slot-MD-01")).toHaveTextContent("3.1t");

    // Vertical plane-only preview renders full pallet details & artwork
    fireEvent.click(screen.getByRole("button", { name: /Preview/i }));
    expect(screen.getByTestId("vertical-deck-preview")).toBeInTheDocument();
    expect(screen.getByText(/General Air Freight/i)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("deck-slot-MD-01"));
    expect(onSelectPallet).toHaveBeenCalledWith(loaded[0]);
  });

  it("renders custom B777F Main & Lower Deck SVG hulls with cargo doors and center wingbox gap", () => {
    render(<B77FDeckMap deck={makeDeck([])} compact />);

    expect(screen.getByTestId("b77f-main-deck-hull")).toBeInTheDocument();
    expect(screen.getByTestId("b77f-main-cargo-door")).toBeInTheDocument();
    expect(screen.getByTestId("b77f-lower-deck-hull")).toBeInTheDocument();
    expect(screen.getByTestId("b77f-lower-wingbox-gap")).toBeInTheDocument();
    expect(screen.getByTestId("b77f-lower-cargo-door-fwd")).toBeInTheDocument();
    expect(screen.getByTestId("b77f-lower-cargo-door-aft")).toBeInTheDocument();
  });

  it("highlights onboard pallets matching current airport destination with data-due=true", () => {
    const duePallet = makePallet({
      pallet_id: "Qrcourier100010",
      id_prefix: "Qrcourier",
      tier_name: "QR Courier",
      current_slot_code: "MD-01",
      destination_icao: "KJFK", // matches makeDeck().fleet.current_icao
    });
    const thruPallet = makePallet({
      pallet_id: "Qrpharma100011",
      id_prefix: "Qrpharma",
      tier_name: "QR Pharma",
      current_slot_code: "MD-02",
      destination_icao: "EDDF",
    });

    render(
      <B77FDeckMap
        deck={makeDeck([duePallet, thruPallet])}
        compact
        highlightDueForIcao="KJFK"
      />,
    );

    expect(screen.getByTestId("deck-slot-MD-01")).toHaveAttribute("data-due", "true");
    expect(screen.getByTestId("deck-slot-MD-02")).toHaveAttribute("data-due", "false");
  });
});
