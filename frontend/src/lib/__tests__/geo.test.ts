import { describe, expect, it } from "vitest";

import { greatCircle, remaining, unwrap } from "../geo";

describe("geo", () => {
  it("draws a great circle between its ends", () => {
    const line = greatCircle([51.6, 25.3], [-0.5, 51.5]);
    expect(line[0]).toEqual([51.6, 25.3]);
    expect(line[line.length - 1][0]).toBeCloseTo(-0.5);
    expect(line.length).toBeGreaterThan(10);
  });

  it("goes the short way over the 180th meridian", () => {
    expect(unwrap([[179, 0], [-179, 0]])).toEqual([[179, 0], [181, 0]]);
    const line = greatCircle([175, -37], [-118, 34]);
    expect(line.every(([lon], index) => index === 0 || Math.abs(lon - line[index - 1][0]) < 180)).toBe(true);
  });

  it("keeps only the part of a plan still to fly", () => {
    const plan: [number, number][] = [[0, 0], [10, 0], [20, 0], [30, 0]];
    expect(remaining(plan, [14, 1])).toEqual([[14, 1], [20, 0], [30, 0]]);
  });
});
