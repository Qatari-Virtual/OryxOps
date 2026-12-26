import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import CargoFleet from "../CargoFleet";
import type { CargoFleetOut } from "@/types/cargo";

const mockNavigate = vi.fn();
const mockClaim = vi.fn();

const SAMPLE_FLEET: CargoFleetOut[] = [
  {
    id: 1,
    registration: "A7-BFA",
    type_icao: "B77F",
    mode: "LIVE",
    live_aircraft_id: "3fde48c3-14ee-440a-ade7-224b44c1ec83",
    current_icao: "OTHH",
    status: "READY",
    claimed_by_pilot_id: null,
    claimed_by_copilot_id: null,
    claimed_at: null,
    claim_expires_at: null,
    profile: {
      type_icao: "B77F",
      display_name: "Boeing 777F",
      main_deck_slots: 27,
      lower_deck_slots: 10,
      max_payload_kg: 102000,
      max_range_nm: 4970,
      is_active: true,
    },
    live_status: {
      state: "ON_GROUND",
      is_on_ground: true,
      is_stopped: false,
      is_actively_flying: false,
      pilot_username: null,
      callsign: null,
      session_name: null,
      schedule_id: null,
      schedule_origin: null,
      schedule_destination: null,
    },
  },
  {
    id: 2,
    registration: "A7-VFA",
    type_icao: "B77F",
    mode: "VIRTUAL",
    live_aircraft_id: null,
    current_icao: "EGLL",
    status: "CLAIMED",
    claimed_by_pilot_id: 42,
    claimed_by_copilot_id: null,
    claimed_at: "2026-12-26T06:00:00Z",
    claim_expires_at: "2026-12-26T18:00:00Z",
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
];

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return { ...actual, useNavigate: () => mockNavigate };
});

vi.mock("@/store/hooks", () => ({
  useAppSelector: (selector: (s: unknown) => unknown) =>
    selector({ auth: { user: { id: 42 } } }),
}));

vi.mock("@/store/api/cargoApi", () => ({
  useListCargoFleetQuery: () => ({
    data: SAMPLE_FLEET,
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useClaimCargoFleetMutation: () => [
    (arg: unknown) => ({ unwrap: () => mockClaim(arg) }),
    { isLoading: false },
  ],
}));

describe("CargoFleet (TASK-C4.1)", () => {
  it("renders LIVE and VIRTUAL freighters with OryxGate status and filters by tab", () => {
    render(
      <MemoryRouter>
        <CargoFleet />
      </MemoryRouter>,
    );

    expect(screen.getByText("A7-BFA")).toBeInTheDocument();
    expect(screen.getByText("A7-VFA")).toBeInTheDocument();
    expect(screen.getByText(/Gate: ON_GROUND/i)).toBeInTheDocument();

    const liveTab = screen.getByRole("tab", { name: "LIVE" });
    fireEvent.mouseDown(liveTab, { button: 0 });
    fireEvent.click(liveTab);
    expect(screen.getByText("A7-BFA")).toBeInTheDocument();
    expect(screen.queryByText("A7-VFA")).not.toBeInTheDocument();
  });

  it("claims a READY frame and navigates to its dispatch page", async () => {
    mockClaim.mockResolvedValueOnce(SAMPLE_FLEET[0]);
    render(
      <MemoryRouter>
        <CargoFleet />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: /claim & load/i }));
    await waitFor(() => {
      expect(mockClaim).toHaveBeenCalledWith({ fleetId: 1 });
      expect(mockNavigate).toHaveBeenCalledWith("/cargo/dispatch/1");
    });
  });

  it("shows Open Deck for a frame claimed by the current pilot", () => {
    render(
      <MemoryRouter>
        <CargoFleet />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: /open deck/i }));
    expect(mockNavigate).toHaveBeenCalledWith("/cargo/dispatch/2");
  });
});
