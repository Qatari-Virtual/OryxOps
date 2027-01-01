import { describe, expect, it } from "vitest";
import {
  formatExpiryCountdown,
  getBatchOwnershipCounts,
  getLoadableBatchPallets,
  groupPalletsIntoBatches,
  isPalletReservedByPilot,
} from "../cargoBatches";
import type { CargoPalletOut } from "@/types/cargo";

function makePallet(overrides: Partial<CargoPalletOut> = {}): CargoPalletOut {
  return {
    pallet_id: "Qrpharma100001",
    product_id: 3,
    tier_name: "QR Pharma",
    id_prefix: "Qrpharma",
    template_id: 5,
    display_name: "Cold Chain Vaccines",
    image_id: "qr_pharma_01",
    origin_icao: "OTHH",
    current_icao: "OTHH",
    current_fleet_id: null,
    current_slot_code: null,
    destination_icao: "EGLL",
    weight_kg: 2000,
    slots_required: 1,
    effective_deck_rule: "ANY",
    notoc_code: null,
    is_q_prime: false,
    is_dangerous_goods: false,
    status: "OPEN",
    reserved_by_pilot_id: null,
    reserved_expires_at: null,
    current_manifest_id: null,
    expires_at: null,
    delivered_at: null,
    created_at: "2026-12-26T08:00:00Z",
    updated_at: "2026-12-26T08:00:00Z",
    ...overrides,
  };
}

describe("cargoBatches", () => {
  it("groups matching pallets and aggregates totalWeightKg and earliestExpiry", () => {
    const p1 = makePallet({
      pallet_id: "P1",
      weight_kg: 2100,
      expires_at: "2027-01-10T00:00:00Z",
    });
    const p2 = makePallet({
      pallet_id: "P2",
      weight_kg: 1900,
      expires_at: "2027-01-05T00:00:00Z",
    });
    const p3 = makePallet({
      pallet_id: "P3",
      destination_icao: "EDDF",
      weight_kg: 3000,
    });

    const batches = groupPalletsIntoBatches([p1, p2, p3]);
    expect(batches).toHaveLength(2);
    expect(batches[0].pallets.map((p) => p.pallet_id)).toEqual(["P1", "P2"]);
    expect(batches[0].totalWeightKg).toBe(4000);
    expect(batches[0].earliestExpiry).toBe("2027-01-05T00:00:00Z");
    expect(batches[1].destinationIcao).toBe("EDDF");
  });

  it("never treats reserved pallets as owned when currentPilotId is undefined", () => {
    const reserved = makePallet({
      status: "RESERVED",
      reserved_by_pilot_id: 99,
    });
    expect(isPalletReservedByPilot(reserved, undefined)).toBe(false);
    expect(isPalletReservedByPilot(reserved, 42)).toBe(false);
    expect(isPalletReservedByPilot(reserved, 99)).toBe(true);
  });

  it("counts ownership accurately and prioritizes pilot-reserved pallets before open", () => {
    const open = makePallet({ pallet_id: "OPEN-1", status: "OPEN" });
    const other = makePallet({
      pallet_id: "OTHER-1",
      status: "RESERVED",
      reserved_by_pilot_id: 77,
    });
    const mine = makePallet({
      pallet_id: "MINE-1",
      status: "RESERVED",
      reserved_by_pilot_id: 42,
    });

    const [batch] = groupPalletsIntoBatches([open, other, mine]);
    expect(getBatchOwnershipCounts(batch, 42)).toEqual({
      reservedByMe: 1,
      open: 1,
      reservedByOther: 1,
    });
    expect(getLoadableBatchPallets(batch, 42).map((p) => p.pallet_id)).toEqual([
      "MINE-1",
      "OPEN-1",
    ]);
    expect(getLoadableBatchPallets(batch, undefined).map((p) => p.pallet_id)).toEqual([
      "OPEN-1",
    ]);
  });

  it("formats expiry countdown labels", () => {
    expect(formatExpiryCountdown(null)).toBeNull();
    expect(formatExpiryCountdown("2020-01-01T00:00:00Z")).toBe("Expiring");
    const inFiveHours = new Date(Date.now() + 5 * 3600000 + 60000).toISOString();
    expect(formatExpiryCountdown(inFiveHours)).toBe("Exp: 5h");
    const inTwoDays = new Date(Date.now() + 52 * 3600000).toISOString();
    expect(formatExpiryCountdown(inTwoDays)).toBe("Exp: 2d 4h");
  });
});
