import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CABIN_LAYOUTS, countCabinSeats, countZoneSeats } from "@/config/cabinLayouts";
import { PaxCabinMap } from "../PaxCabinMap";

describe("cabinLayouts & PaxCabinMap (Airbus blueprint + cabin-colored seats)", () => {
  it("matches exact QR A21N 236Y and A321 12J/165Y (177 total) seat math and section coverage", () => {
    for (const icao of ["A21N", "A321"] as const) {
      const layout = CABIN_LAYOUTS[icao];
      layout.zones.forEach((zone, zoneIdx) => {
        const mappedRows = layout.sections
          .filter((s) => s.zoneIndex === zoneIdx)
          .flatMap((s) => s.rows);
        expect(mappedRows).toEqual(zone.rows);
      });
    }

    expect(countCabinSeats(CABIN_LAYOUTS.A21N)).toBe(236);
    expect(countZoneSeats(CABIN_LAYOUTS.A21N.zones[0])).toBe(236);

    const a321 = CABIN_LAYOUTS.A321;
    expect(countZoneSeats(a321.zones.find((z) => z.cabin === "BUSINESS")!)).toBe(12);
    expect(countZoneSeats(a321.zones.find((z) => z.cabin === "ECONOMY")!)).toBe(165);
    expect(countCabinSeats(a321)).toBe(177);
  });

  it("renders real Airbus cabin blueprint and overlays fixed-color pax icons without clutter markings", () => {
    const layout = CABIN_LAYOUTS.A21N;
    const { container, rerender } = render(
      <PaxCabinMap layout={layout} boardedByCabin={{ ECONOMY: 0 }} />,
    );

    expect(screen.getByTestId("cabin-blueprint-A21N")).toBeInTheDocument();
    expect(screen.queryByText("EXIT")).not.toBeInTheDocument();
    expect(screen.queryByText("Extra legroom")).not.toBeInTheDocument();

    const emptySeats = container.querySelectorAll('[data-seat-state="empty"]');
    // 236 seats inside blueprint + 1 legend swatch
    expect(emptySeats.length).toBe(237);
    // Economy seats always carry their dedicated cabin color variable and face LEFT inside the horizontal blueprint
    expect(emptySeats[emptySeats.length - 1]).toHaveAttribute("data-seat-color", "var(--pax-seat-economy)");
    expect(emptySeats[emptySeats.length - 1]).toHaveAttribute("data-seat-facing", "left");

    rerender(<PaxCabinMap layout={layout} boardedByCabin={{ ECONOMY: 18 }} />);
    const occupiedSeats = container.querySelectorAll('[data-seat-state="occupied"]');
    // 18 occupied seats inside blueprint + 1 legend swatch
    expect(occupiedSeats.length).toBe(19);
    // Occupied seats retain the EXACT same cabin color token (not replaced by a flat tile)
    expect(occupiedSeats[occupiedSeats.length - 1]).toHaveAttribute("data-seat-color", "var(--pax-seat-economy)");
    expect(screen.getByText("Cabin 18/236")).toBeInTheDocument();
  });

  it("renders A321 Business and Economy zones with distinct cabin color tokens inside the A321-200 blueprint", () => {
    const layout = CABIN_LAYOUTS.A321;
    const { container } = render(
      <PaxCabinMap layout={layout} boardedByCabin={{ BUSINESS: 4, ECONOMY: 10 }} />,
    );

    expect(screen.getByTestId("cabin-blueprint-A321")).toBeInTheDocument();
    const businessSections = container.querySelectorAll('[data-cabin-zone="BUSINESS"]');
    const economySections = container.querySelectorAll('[data-cabin-zone="ECONOMY"]');

    const jPax = Array.from(businessSections).reduce(
      (sum, el) => sum + el.querySelectorAll('[data-testid="pax-silhouette"]').length,
      0,
    );
    const yPax = Array.from(economySections).reduce(
      (sum, el) => sum + el.querySelectorAll('[data-testid="pax-silhouette"]').length,
      0,
    );

    expect(jPax).toBe(4);
    expect(yPax).toBe(10);

    // Verify distinct Business vs Economy colors
    const firstJSeat = businessSections[0].querySelector("[data-seat-color]");
    const firstYSeat = economySections[0].querySelector("[data-seat-color]");
    expect(firstJSeat).toHaveAttribute("data-seat-color", "var(--pax-seat-business)");
    expect(firstYSeat).toHaveAttribute("data-seat-color", "var(--pax-seat-economy)");
    expect(screen.getByText("Cabin 14/177")).toBeInTheDocument();
  });

  it("auto-locks Lower Deck BAG slots proportionally on the Belly tab", () => {
    const layout = CABIN_LAYOUTS.A321;
    render(
      <PaxCabinMap
        layout={layout}
        defaultTab="BELLY"
        boardedByCabin={{ BUSINESS: 10, ECONOMY: 95 }}
      />,
    );
    expect(screen.getByTestId("belly-slot-BF-1")).toHaveAttribute("data-slot-state", "BAG");
    expect(screen.getByTestId("belly-slot-BF-2")).toHaveAttribute("data-slot-state", "BAG");
    expect(screen.getByTestId("belly-slot-BF-3")).toHaveAttribute("data-slot-state", "BAG");
    expect(screen.getByTestId("belly-slot-BF-4")).toHaveAttribute("data-slot-state", "OPEN");
    expect(screen.getByText(/3 BAG locked/)).toBeInTheDocument();
  });

  it("toggles cleanly from Cabin to Lower Deck tab", () => {
    const layout = CABIN_LAYOUTS.A21N;
    render(<PaxCabinMap layout={layout} boardedByCabin={{ ECONOMY: 50 }} />);
    const bellyTab = screen.getByRole("tab", { name: /Lower Deck/i });
    fireEvent.mouseDown(bellyTab);
    fireEvent.click(bellyTab);
    expect(screen.getByTestId("a21n-lower-hull")).toBeInTheDocument();
  });
});
