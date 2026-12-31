import { describe, expect, it } from "vitest";

import { chainWarnings } from "@/lib/planner";

const leg = { key: 1, routeId: 1, callsign: "QTR1", departure: "OTHH", arrival: "OTHH", duration: 3600 };
const queued = [{ from: "2027-01-01T10:00:00Z", to: "2027-01-01T12:00:00Z" }];

describe("chainWarnings", () => {
  it("warns about a leg that overlaps a queued one, and only then", () => {
    const overlapping = chainWarnings([{ ...leg, time: "2027-01-01T11:00" }], null, ["OTHH"], queued);
    expect(overlapping).toEqual(["QTR1 overlaps a leg already in the queue."]);
    expect(chainWarnings([{ ...leg, time: "2027-01-01T12:00" }], null, ["OTHH"], queued)).toEqual([]);
  });
});
