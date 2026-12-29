import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { groupPalletsIntoBatches } from "@/lib/cargoBatches";
import type { CargoPalletOut } from "@/types/cargo";
import CargoWarehouseMap from "../CargoWarehouseMap";
import type { AirportSummary } from "../useWarehouse";

// MapLibre needs WebGL, which jsdom lacks: only the markers and the hover card are rendered.
vi.mock("@/components/ops/TrackerMap", () => ({
  TrackerMap: ({ pins, hover }: { pins: { id: string; content: React.ReactNode }[]; hover: { content: React.ReactNode } | null }) => (
    <div>
      {pins.map((pin) => <div key={pin.id}>{pin.content}</div>)}
      {hover?.content}
    </div>
  ),
}));

const airport = (icao: string, city: string, palletCount: number): AirportSummary => ({
  icao, city, palletCount, tier: "MAJOR", readyFleet: [], lat: 25, lon: 51,
});

const pallet = (id: string, to: string, name: string) =>
  ({ pallet_id: id, display_name: name, origin_icao: "OTHH", current_icao: "OTHH", destination_icao: to, template_id: 1, weight_kg: 1000, status: "OPEN" }) as CargoPalletOut;

const batches = groupPalletsIntoBatches([pallet("A", "EGLL", "Horses"), pallet("B", "EBLG", "Cars")]);
const airports = [airport("OTHH", "Doha", 2), airport("EGLL", "London", 0), airport("EBLG", "Liege", 0)];

function renderMap(selectedAirport: string, onSelectAirport = vi.fn()) {
  render(
    <CargoWarehouseMap
      airports={airports}
      selectedAirport={selectedAirport}
      batches={selectedAirport === "ALL" ? [] : batches}
      renderBatches={(list) => list.map((batch) => <p key={batch.key}>{batch.displayName}</p>)}
      onSelectAirport={onSelectAirport}
    />,
  );
  return onSelectAirport;
}

describe("CargoWarehouseMap (TASK-7.20)", () => {
  it("previews an airport on hover and picks it on click", () => {
    const onSelect = renderMap("ALL");
    const marker = screen.getByRole("button", { name: /OTHH, Doha/ });
    expect(screen.getByRole("region", { name: "Airports with pallets" })).toHaveTextContent("OTHH Doha2 pallets");
    fireEvent.pointerEnter(marker);
    expect(screen.getByRole("status")).toHaveTextContent("2 pallets");
    fireEvent.click(marker);
    expect(onSelect).toHaveBeenCalledWith("OTHH");
  });

  it("lists the picked airport's batches and narrows them to a clicked destination", () => {
    const onSelect = renderMap("OTHH");
    expect(screen.getByRole("region", { name: "OTHH pallets" })).toBeInTheDocument();
    expect(screen.getByText("Horses")).toBeInTheDocument();
    expect(screen.getByText("Cars")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /EGLL, London/ }));
    expect(screen.getByText("Horses")).toBeInTheDocument();
    expect(screen.queryByText("Cars")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "All destinations" }));
    expect(screen.getByText("Cars")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Close airport" }));
    expect(onSelect).toHaveBeenCalledWith("ALL");
  });
});
