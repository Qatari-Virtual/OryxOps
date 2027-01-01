import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CABIN_LAYOUTS, countCabinSeats, countZoneSeats } from "@/config/cabinLayouts";
import { PaxCabinMap } from "../PaxCabinMap";

describe("A21N cabinLayouts & PaxCabinMap", () => {
  it("matches exact QR A321 12J / 165Y (177 total) seat math", () => {
    const layout = CABIN_LAYOUTS.A21N;
    const jZone = layout.zones.find((z) => z.cabin === "BUSINESS")!;
    const yZone = layout.zones.find((z) => z.cabin === "ECONOMY")!;
    expect(countZoneSeats(jZone)).toBe(12);
    expect(countZoneSeats(yZone)).toBe(165);
    expect(countCabinSeats(layout)).toBe(177);
  });

  it("renders empty seats when 0 pax are boarded and occupied seats with pax silhouettes when boarded", () => {
    const layout = CABIN_LAYOUTS.A21N;
    const { rerender } = render(
      <PaxCabinMap layout={layout} boardedByCabin={{ BUSINESS: 0, ECONOMY: 0 }} />,
    );
    expect(within(screen.getByTestId("cabin-zone-BUSINESS")).queryAllByTestId("pax-silhouette")).toHaveLength(0);
    expect(within(screen.getByTestId("cabin-zone-ECONOMY")).queryAllByTestId("pax-silhouette")).toHaveLength(0);
    expect(screen.getByText("Cabin 0/177")).toBeInTheDocument();

    rerender(
      <PaxCabinMap layout={layout} boardedByCabin={{ BUSINESS: 4, ECONOMY: 10 }} />,
    );
    expect(within(screen.getByTestId("cabin-zone-BUSINESS")).getAllByTestId("pax-silhouette")).toHaveLength(4);
    expect(within(screen.getByTestId("cabin-zone-ECONOMY")).getAllByTestId("pax-silhouette")).toHaveLength(10);
    expect(screen.getByText("Cabin 14/177")).toBeInTheDocument();
  });

  it("auto-locks Lower Deck BAG slots proportionally on the Belly tab", () => {
    const layout = CABIN_LAYOUTS.A21N;
    render(
      <PaxCabinMap
        layout={layout}
        defaultTab="BELLY"
        boardedByCabin={{ BUSINESS: 10, ECONOMY: 95 }}
      />,
    );
    // 105 pax / 35 bagsPerSlot = 3 locked BAG slots
    expect(screen.getByTestId("belly-slot-BF-1")).toHaveAttribute("data-slot-state", "BAG");
    expect(screen.getByTestId("belly-slot-BF-2")).toHaveAttribute("data-slot-state", "BAG");
    expect(screen.getByTestId("belly-slot-BF-3")).toHaveAttribute("data-slot-state", "BAG");
    expect(screen.getByTestId("belly-slot-BF-4")).toHaveAttribute("data-slot-state", "OPEN");
    expect(screen.getByText(/3 BAG locked/)).toBeInTheDocument();
  });

  it("toggles cleanly from Cabin to Lower Deck tab", () => {
    const layout = CABIN_LAYOUTS.A21N;
    render(<PaxCabinMap layout={layout} boardedByCabin={{ BUSINESS: 2, ECONOMY: 30 }} />);
    const bellyTab = screen.getByRole("tab", { name: /Lower Deck/i });
    fireEvent.mouseDown(bellyTab);
    fireEvent.click(bellyTab);
    expect(screen.getByTestId("a21n-lower-hull")).toBeInTheDocument();
  });
});
