import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Page, Section, Stat } from "../Page";

describe("Page layout pieces (TASK-7.19)", () => {
  it("gives a page its title and actions", () => {
    render(
      <Page title="Cargo Fleet" actions={<button>Warehouse</button>}>
        body
      </Page>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "Cargo Fleet" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Warehouse" })).toBeInTheDocument();
  });

  it("names a section by its heading", () => {
    render(
      <Section title="LIVE Fleet" note="2 aircraft">
        rows
      </Section>,
    );
    expect(screen.getByRole("region", { name: "LIVE Fleet" })).toHaveTextContent("2 aircraft");
  });

  it("shows a labelled number", () => {
    render(<Stat label="Reputation" value="4.68" note="of 5" />);
    expect(screen.getByText("4.68")).toBeInTheDocument();
    expect(screen.getByText("of 5")).toBeInTheDocument();
  });
});
