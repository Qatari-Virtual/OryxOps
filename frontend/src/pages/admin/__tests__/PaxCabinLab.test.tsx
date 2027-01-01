import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import PaxCabinLab from "../PaxCabinLab";

describe("PaxCabinLab (Executive Test UI)", () => {
  it("renders all 6 reusable seat types and supports Empty / With Pax / Compare Both toggles", () => {
    render(<PaxCabinLab />);

    expect(screen.getByText("Pax Cabin Lab")).toBeInTheDocument();
    expect(screen.getByText("Economy Standard")).toBeInTheDocument();
    expect(screen.getByText("Business Recliner (2-2)")).toBeInTheDocument();
    expect(screen.getByText("Business Flatbed (2-2-2)")).toBeInTheDocument();
    expect(screen.getByText("Business Herringbone (1-2-1)")).toBeInTheDocument();
    expect(screen.getByText("Business Qsuite (1-2-1)")).toBeInTheDocument();
    expect(screen.getByText("First Class Suite (1-2-1)")).toBeInTheDocument();

    // Default Compare Both shows empty & occupied previews
    expect(screen.getByText("Without Pax Sitting (Empty)")).toBeInTheDocument();
    expect(screen.getByText(/With Pax Sitting/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Empty" }));
    expect(screen.queryByText(/With Pax Sitting/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "With Pax" }));
    expect(screen.queryByText("Without Pax Sitting (Empty)")).not.toBeInTheDocument();
  });
});
