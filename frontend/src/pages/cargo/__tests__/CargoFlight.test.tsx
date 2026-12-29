import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import CargoFlight, { CargoDispatchRedirect } from "../CargoFlight";

const deck = vi.fn();
vi.mock("@/store/api/cargoApi", () => ({
  useGetCargoDeckQuery: () => ({ data: deck() }),
  useOpenCargoManifestMutation: () => [vi.fn(), { isLoading: false }],
}));
// The load bay and the flight center have their own tests.
vi.mock("../CargoDispatch", () => ({ default: ({ mode }: { mode: string }) => <p>Load bay: {mode}</p> }));
vi.mock("../CargoFlightCenter", () => ({
  default: ({ manifestId }: { manifestId: number }) => <p>Manifest {manifestId}</p>,
}));

function Where() {
  const { pathname, search } = useLocation();
  return <output>{pathname + search}</output>;
}

const open = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/cargo/dispatch/:fleetId" element={<CargoDispatchRedirect />} />
        <Route path="/cargo/flight/:fleetId" element={<CargoFlight />} />
      </Routes>
      <Where />
    </MemoryRouter>,
  );

const flight = (status: string, manifest: { id: number; status: string } | null, destination = "EBLG") => ({
  fleet: { registration: "A7-BFA", status, current_icao: "OTHH" },
  manifest,
  loaded_pallets: [{ destination_icao: destination }],
});

describe("CargoFlight (TASK-7.21)", () => {
  beforeEach(() => deck.mockReturnValue(flight("CLAIMED", null)));

  it("starts on Load, keeps Fly shut on the ground and plans a departure", () => {
    open("/cargo/flight/1");
    expect(screen.getByRole("heading", { name: "A7-BFA" })).toBeInTheDocument();
    expect(screen.getByText("Load bay: load")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Fly/ })).toBeDisabled();
    fireEvent.mouseDown(screen.getByRole("tab", { name: /Depart/ }));
    expect(screen.getByRole("button", { name: "Plan departure" })).toBeInTheDocument();
  });

  it("opens on Fly in the air and on Deliver once cargo is due", () => {
    deck.mockReturnValue(flight("IN_FLIGHT", { id: 7, status: "IN_FLIGHT" }));
    const { unmount } = open("/cargo/flight/1");
    expect(screen.getByText("Manifest 7")).toBeInTheDocument();
    unmount();

    deck.mockReturnValue(flight("CLAIMED", null, "OTHH"));
    open("/cargo/flight/1");
    expect(screen.getByText("Load bay: unload")).toBeInTheDocument();
  });

  it("sends the old load bay address here", () => {
    open("/cargo/dispatch/1?step=deliver");
    expect(screen.getByRole("status")).toHaveTextContent("/cargo/flight/1?step=deliver");
  });
});
