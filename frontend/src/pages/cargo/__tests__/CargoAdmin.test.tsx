import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import CargoAdmin from "../CargoAdmin";

const TAB_LABELS = [
  "Overview",
  "Settings",
  "Airports",
  "Tiers & Templates",
  "Fleet",
  "Pallets & Events",
  "Manifests",
];

describe("CargoAdmin shell", () => {
  it("renders the page header and all 7 admin tabs", () => {
    render(<CargoAdmin />);

    expect(screen.getByRole("heading", { name: /cargo admin/i })).toBeInTheDocument();
    expect(screen.getByRole("tablist")).toBeInTheDocument();

    for (const label of TAB_LABELS) {
      expect(screen.getByRole("tab", { name: label })).toBeInTheDocument();
    }

    expect(screen.getByRole("tab", { name: "Overview" })).toHaveAttribute(
      "data-state",
      "active",
    );
  });

  it("switches active tab panel on click and keyboard arrow navigation", async () => {
    const user = userEvent.setup();
    render(<CargoAdmin />);

    const overviewTab = screen.getByRole("tab", { name: "Overview" });
    overviewTab.focus();
    await user.keyboard("{ArrowRight}");

    expect(screen.getByRole("tab", { name: "Settings" })).toHaveAttribute(
      "data-state",
      "active",
    );
    expect(screen.getByText(/TASK-C3\.3/i)).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Fleet" }));
    expect(screen.getByRole("tab", { name: "Fleet" })).toHaveAttribute(
      "data-state",
      "active",
    );
    expect(screen.getByText(/TASK-C3\.6/i)).toBeInTheDocument();
  });
});
