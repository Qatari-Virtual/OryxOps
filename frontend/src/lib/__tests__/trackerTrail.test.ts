import { describe, expect, it } from "vitest";

import { lines } from "@/lib/tracker";
import type { FleetAircraft, Point } from "@/store/api/fleetApi";

const flying = { registration: "A7-ANG", state: "flying", latitude: 0, longitude: 29, flights: [], trips: [] } as unknown as FleetAircraft;
const flown: Point[] = Array.from({ length: 30 }, (_, index) => [index, 0]);

describe("flown trail", () => {
  it("is one line up to the aircraft, so that it can fade without joints", () => {
    const trail = lines([flying], [{ registration: "A7-ANG", plan: [], flown }], "all").filter((line) => line.kind === "flown");

    expect(trail).toHaveLength(1);
    // About 1000 NM, at 60 NM to a degree.
    expect(trail[0].points).toEqual(flown.slice(13));
  });

  it("is the whole flight, solid, for the aircraft pointed at", () => {
    const drawn = lines([flying], [{ registration: "A7-ANG", plan: [], flown }], "all", "A7-ANG");

    expect(drawn.filter((line) => line.kind === "flown")).toEqual([]);
    expect(drawn.find((line) => line.kind === "track")?.points).toEqual(flown);
  });

  it("is not drawn for an aircraft that is not flying", () => {
    const stopped = { ...flying, state: "stopped" } as FleetAircraft;
    expect(lines([stopped], [{ registration: "A7-ANG", plan: [], flown }], "all").filter((line) => line.kind === "flown")).toEqual([]);
  });
});
