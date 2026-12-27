import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import PalletInspector from "../PalletInspector";
import type { CargoPalletEventOut, CargoPalletOut } from "@/types/cargo";

const SAMPLE_PALLET: CargoPalletOut = {
  pallet_id: "Qrlive1000001",
  product_id: 9,
  tier_name: "QR Live",
  id_prefix: "Qrlive",
  template_id: 17,
  display_name: "Racehorse Air Stall",
  image_id: "qr_live_01.webp",
  origin_icao: "KJFK",
  current_icao: "KJFK",
  current_fleet_id: null,
  current_slot_code: null,
  destination_icao: "OTHH",
  weight_kg: 3200,
  slots_required: 1,
  effective_deck_rule: "MAIN_ONLY",
  notoc_code: "AVI",
  is_q_prime: true,
  is_dangerous_goods: false,
  status: "OPEN",
  reserved_by_pilot_id: null,
  reserved_expires_at: null,
  current_manifest_id: null,
  expires_at: null,
  delivered_at: null,
  created_at: "2026-12-26T08:00:00Z",
  updated_at: "2026-12-26T08:00:00Z",
};

const SAMPLE_EVENTS: CargoPalletEventOut[] = [
  {
    id: 1,
    pallet_id: "Qrlive1000001",
    event_type: "GENERATED",
    actor_pilot_id: null,
    manifest_id: null,
    from_location: null,
    to_location: "KJFK",
    note: "Batch spawn KJFK -> OTHH",
    created_at: "2026-12-26T08:00:00Z",
  },
  {
    id: 2,
    pallet_id: "Qrlive1000001",
    event_type: "RESERVED",
    actor_pilot_id: 42,
    manifest_id: null,
    from_location: "KJFK",
    to_location: "KJFK",
    note: "Reserved for 7 days",
    created_at: "2026-12-26T09:15:00Z",
  },
];

vi.mock("@/store/api/cargoApi", () => ({
  getCargoAssetUrl: (id: string) => `/api/cargo/assets/${encodeURIComponent(id)}`,
  useGetPalletEventsQuery: (_id: string, options?: { skip?: boolean }) => ({
    data: options?.skip ? [] : SAMPLE_EVENTS,
    isLoading: false,
    isError: false,
  }),
}));

describe("PalletInspector (TASK-C4.5)", () => {
  it("renders a clean empty state when no pallet is selected", () => {
    render(<PalletInspector pallet={null} />);
    expect(screen.getByText(/no pallet selected/i)).toBeInTheDocument();
  });

  it("displays full pallet metadata and falls back gracefully when the image fails", () => {
    render(<PalletInspector pallet={SAMPLE_PALLET} />);

    expect(screen.getByText("Qrlive1000001")).toBeInTheDocument();
    expect(screen.getByText(/QR Live · Racehorse Air Stall/i)).toBeInTheDocument();
    expect(screen.getByText("MAIN_ONLY")).toBeInTheDocument();
    expect(screen.getByText(/3,200 kg/i)).toBeInTheDocument();
    expect(screen.getByText("KJFK")).toBeInTheDocument();
    expect(screen.getByText("OTHH")).toBeInTheDocument();
    expect(screen.getByText(/AVI · Q-Prime \(VIC\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Never expires/i)).toBeInTheDocument();

    const img = screen.getByAltText("Racehorse Air Stall");
    fireEvent.error(img);
    expect(screen.getByTestId("pallet-image-fallback")).toBeInTheDocument();
  });

  it("expands and renders chronological VerticalTimeline events", () => {
    render(<PalletInspector pallet={SAMPLE_PALLET} />);

    const toggle = screen.getByRole("button", { name: /event timeline/i });
    expect(toggle).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Generated")).toBeInTheDocument();
    expect(screen.getByText("Reserved")).toBeInTheDocument();
    expect(screen.getByText(/Reserved for 7 days/i)).toBeInTheDocument();
  });
});
