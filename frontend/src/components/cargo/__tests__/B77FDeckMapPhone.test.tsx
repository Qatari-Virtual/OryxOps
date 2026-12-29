import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";
import type { CargoDeckOut } from "@/types/cargo";
import B77FDeckMap from "../B77FDeckMap";

const deck = {
  fleet: { registration: "A7-BFA", type_icao: "B77F", mode: "LIVE", status: "CLAIMED", current_icao: "OTHH" },
  manifest: null,
  main_deck_slots: [],
  lower_deck_slots: [],
  loaded_pallets: [
    { pallet_id: "P1", current_slot_code: "MD-01", slots_required: 1, destination_icao: "EBLG", image_id: "a", tier_name: "QR Live", weight_kg: 1000, status: "IN_PLANE" },
  ],
  total_weight_kg: 1000,
  total_weight_lbs: 2205,
  max_payload_kg: 102000,
} as unknown as CargoDeckOut;

describe("B77FDeckMap on a phone (TASK-7.21)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("shows the zoomed aircraft lying flat, whose slots open their pallet", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    const onSelect = vi.fn();
    render(
      <TooltipProvider>
        <B77FDeckMap compact deck={deck} onSelectPallet={onSelect} />
      </TooltipProvider>,
    );
    expect(screen.getByTestId("b77f-main-deck-hull")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /MD-01 loaded with P1/ }));
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ pallet_id: "P1" }));
    expect(screen.getByRole("button", { name: "MD-02 empty slot" })).toBeInTheDocument();
  });
});
