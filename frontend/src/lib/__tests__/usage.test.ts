import { describe, expect, it } from "vitest";

import { buckets, idleAircraft, typeShares } from "@/lib/usage";

const NOW = new Date("2026-12-09T12:00:00Z");
const plane = (registration: string, days: [string, number | null][], type = "A359") => ({
  registration,
  aircraft_type_id: 1,
  aircraft_type_name: type,
  days: days.map(([date, block_hours]) => ({ date, block_hours, flights: block_hours === null ? null : block_hours > 0 ? 1 : 0 })),
});

describe("buckets", () => {
  it("splits each day into flying and ground, counting today only so far", () => {
    const rows = buckets([plane("A7-A", [["2026-12-08", 6], ["2026-12-09", 3]])], "day", NOW);
    expect(rows.map((r) => [r.key, r.flying, r.ground])).toEqual([["2026-12-08", 6, 18], ["2026-12-09", 3, 9]]);
  });

  it("leaves unknown aircraft-days out instead of calling them idle", () => {
    const [row] = buckets([plane("A7-A", [["2026-12-08", 6]]), plane("A7-B", [["2026-12-08", null]])], "day", NOW);
    expect([row.flying, row.ground, row.aircraftDays]).toEqual([6, 18, 1]);
  });

  it("groups by week from Monday and by month", () => {
    const fleet = [plane("A7-A", [["2026-11-30", 2], ["2026-12-06", 4], ["2026-12-07", 8]])];
    expect(buckets(fleet, "week", NOW).map((r) => [r.key, r.flying])).toEqual([["2026-11-30", 6], ["2026-12-07", 8]]);
    expect(buckets(fleet, "month", NOW).map((r) => [r.key, r.flying, r.ground])).toEqual([["2026-11", 2, 22], ["2026-12", 12, 36]]);
  });

  it("caps a long flight at the time available and skips days to come", () => {
    const rows = buckets([plane("A7-A", [["2026-12-08", 30], ["2026-12-10", 1]])], "day", NOW);
    expect(rows.map((r) => [r.flying, r.ground])).toEqual([[24, 0]]);
  });
});

describe("where to improve", () => {
  const fleet = [
    plane("A7-BUSY", [["2026-12-08", 12]]),
    plane("A7-IDLE", [["2026-12-08", 0]], "B77W"),
    plane("A7-LOST", [["2026-12-08", null]], "B77W"),
  ];

  it("names only aircraft known to have not flown", () => {
    expect(idleAircraft(fleet)).toEqual(["A7-IDLE"]);
  });

  it("orders types from the least used", () => {
    expect(typeShares(fleet, NOW).map((t) => [t.name, t.share])).toEqual([["B77W", 0], ["A359", 50]]);
  });
});
