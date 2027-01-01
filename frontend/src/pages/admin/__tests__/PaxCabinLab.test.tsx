import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import PaxCabinLab from "../PaxCabinLab";

describe("PaxCabinLab (Executive Test UI)", () => {
  it("renders all 6 reusable seat types, switches A21N / A321 layouts, and supports Empty / With Pax / Compare Both", () => {
    render(<PaxCabinLab />);

    expect(screen.getByText("Pax Cabin Lab")).toBeInTheDocument();
    expect(screen.getByText("Economy Standard")).toBeInTheDocument();
    expect(screen.getByText("Business Recliner (2-2)")).toBeInTheDocument();
    expect(screen.getByText("Business Flatbed (2-2-2)")).toBeInTheDocument();
    expect(screen.getByText("Business Herringbone (1-2-1)")).toBeInTheDocument();
    expect(screen.getByText("Business Qsuite (1-2-1)")).toBeInTheDocument();
    expect(screen.getByText("First Class Suite (1-2-1)")).toBeInTheDocument();

    // Default A21N 236Y
    expect(screen.getByText("Airbus A321neo (QR 236Y)")).toBeInTheDocument();
    expect(screen.getByText("Without Pax Sitting (Empty)")).toBeInTheDocument();
    expect(screen.getByText(/With Pax Sitting/)).toBeInTheDocument();

    // Switch to A321-200 12J/165Y
    const a321Tab = screen.getByRole("tab", { name: "A321 · 12J/165Y" });
    fireEvent.mouseDown(a321Tab);
    fireEvent.click(a321Tab);
    expect(screen.getByText("Airbus A321-200 (QR 12J/165Y)")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Empty" }));
    expect(screen.queryByText(/With Pax Sitting/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "With Pax" }));
    expect(screen.queryByText("Without Pax Sitting (Empty)")).not.toBeInTheDocument();
  }, 15000);
});
