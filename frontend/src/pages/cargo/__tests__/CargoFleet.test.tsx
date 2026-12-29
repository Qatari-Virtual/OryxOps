import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import CargoFleet from "../CargoFleet";
import type { CargoFleetOut } from "@/types/cargo";

const mockNavigate = vi.fn();
const mockClaim = vi.fn();
const mockGetDeck = vi.fn();
const mockClaimLeg = vi.fn();
const mockOpenLegs = vi.fn();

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
  useListOpenCargoLegsQuery: () =>
    mockOpenLegs() ?? {
      data: [],
      refetch: vi.fn(),
    },
  useGetCargoDeckQuery: (fleetId: number) => mockGetDeck(fleetId) ?? {
    data: undefined,
    isLoading: false,
  },
  useGetCargoReputationQuery: () => ({
    data: {
      airline_reputation: 4.68,
      avg_time_score: 2.3,
      avg_landing_score: 2.38,
      completed_manifests: 12,
      scored_manifests: 10,
      qprime_sla_days: 3,
      standard_sla_days: 7,
      recent_manifests: [],
    },
    isLoading: false,
  }),
  useClaimCargoFleetMutation: () => [
    (arg: unknown) => ({ unwrap: () => mockClaim(arg) }),
    { isLoading: false },
  ],
  useClaimOpenCargoLegMutation: () => [
    (arg: unknown) => ({ unwrap: () => mockClaimLeg(arg) }),
    { isLoading: false },
  ],
}));

describe("CargoFleet (TASK-C4.1)", () => {
  it("renders separated LIVE and VIRTUAL sections and filters by search", () => {
    render(
      <MemoryRouter>
        <CargoFleet />
      </MemoryRouter>,
    );

    expect(screen.getAllByText("A7-BFA").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("A7-VFA").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/LIVE Fleet/i)).toBeInTheDocument();
    expect(screen.getByText(/VIRTUAL POOL/i)).toBeInTheDocument();
    // On the ground is the normal state, so it is not labelled.
    expect(screen.queryByText(/on ground/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/ACARS/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Gate:/i)).not.toBeInTheDocument();

    const search = screen.getByLabelText("Search cargo fleet");
    fireEvent.change(search, { target: { value: "A7-BFA" } });
    expect(screen.getByTestId("fleet-row-A7-BFA")).toBeInTheDocument();
    expect(screen.queryByTestId("fleet-row-A7-VFA")).not.toBeInTheDocument();
  });

  it("draws the reputation scores as rings (TASK-7.19)", () => {
    render(
      <MemoryRouter>
        <CargoFleet />
      </MemoryRouter>,
    );

    expect(screen.getByRole("progressbar", { name: "Reputation" })).toHaveAttribute("aria-valuenow", "4.68");
    expect(screen.getByRole("progressbar", { name: "Landing rate" })).toHaveAttribute("aria-valuenow", "2.38");
    expect(screen.getByRole("progressbar", { name: "On time" })).toHaveAttribute("aria-valuenow", "2.3");
  });

  it("claims a READY frame and navigates to its dispatch page", async () => {
    mockClaim.mockResolvedValueOnce(SAMPLE_FLEET[0]);
    render(
      <MemoryRouter>
        <CargoFleet />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getAllByRole("button", { name: /claim & load/i })[0]);
    await waitFor(() => {
      expect(mockClaim).toHaveBeenCalledWith({ fleetId: 1 });
      expect(mockNavigate).toHaveBeenCalledWith("/cargo/dispatch/1");
    });
  });

  it("shows Open Deck for a frame claimed by the current pilot", () => {
    mockGetDeck.mockReturnValue(undefined);
    render(
      <MemoryRouter>
        <CargoFleet />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getAllByRole("button", { name: /open deck/i })[0]);
    expect(mockNavigate).toHaveBeenCalledWith("/cargo/dispatch/2");
  });

  it("renders Open Multi-Leg Handoffs and claims an open handoff leg", async () => {
    mockOpenLegs.mockReturnValue({
      data: [
        {
          manifest_id: 55,
          chain_id: "chain-1",
          leg_number: 2,
          fleet_id: 2,
          registration: "A7-VFA",
          type_icao: "B77F",
          mode: "VIRTUAL",
          origin_icao: "EBLG",
          destination_icao: "VABB",
          status: "PLANNED",
          schedule_id: "v-sch-55",
        },
      ],
      refetch: vi.fn(),
    });
    mockClaimLeg.mockResolvedValueOnce({ id: 55 });

    render(
      <MemoryRouter>
        <CargoFleet />
      </MemoryRouter>,
    );

    expect(await screen.findByText(/EBLG → VABB/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Claim Leg/i }));
    await waitFor(() => {
      expect(mockClaimLeg).toHaveBeenCalledWith(55);
      expect(mockNavigate).toHaveBeenCalledWith("/cargo/flights/55");
    });
  });

  it("renders My Active Cargo Flights strip with OTHH -> TBD and Dispatch Center link", () => {
    mockGetDeck.mockImplementation((fleetId: number) =>
      fleetId === 2
        ? {
            data: {
              fleet: SAMPLE_FLEET[1],
              manifest: {
                id: 88,
                schedule_id: "QR8199",
                fleet_id: 2,
                mode: "VIRTUAL",
                departure_pilot_id: 42,
                arrival_pilot_id: 42,
                origin_icao: "OTHH",
                destination_icao: "OTHH",
                status: "LOADING",
                total_pallets: 0,
                total_weight_kg: 0,
                has_notoc: false,
                landing_fpm: null,
                departure_pirep_id: null,
                arrival_pirep_id: null,
                departed_at: null,
                arrived_at: null,
                created_at: "2026-12-27T06:00:00Z",
                updated_at: "2026-12-27T06:00:00Z",
              },
              main_deck_slots: [],
              lower_deck_slots: [],
              loaded_pallets: [{ pallet_id: "P1" }, { pallet_id: "P2" }],
              total_weight_kg: 5200,
              total_weight_lbs: 11464,
              max_payload_kg: 102000,
              has_notoc: false,
            },
            isLoading: false,
          }
        : { data: undefined, isLoading: false },
    );

    render(
      <MemoryRouter>
        <CargoFleet />
      </MemoryRouter>,
    );

    expect(screen.getByText(/My Active Cargo Flight/i)).toBeInTheDocument();
    expect(screen.getByText(/OTHH → TBD/i)).toBeInTheDocument();
    expect(screen.getByText(/2 pallets · 5,200 kg/i)).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /Open Dispatch Center/i });
    expect(link).toHaveAttribute("href", "/cargo/flights/88");
  });
});
