import { describe, expect, it } from "vitest";

import { calendar, streaks, weekdayTotals } from "../activity";

// Wednesday 2026-12-30 to Tuesday 2027-01-05.
const days = ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03", "2027-01-04", "2027-01-05"].map(
  (date, i) => ({ date, flights: [1, 2, 0, 1, 1, 1, 0][i], hours: 1 }),
);

describe("activity", () => {
  it("lays days out by week and weekday, blank outside the period", () => {
    const { columns, rows } = calendar(days);
    expect(columns).toEqual(["Jan", ""]);
    expect(rows[0].cells.map((cell) => cell?.date ?? null)).toEqual([null, "2027-01-04"]);
    expect(rows[2].cells.map((cell) => cell?.date ?? null)).toEqual(["2026-12-30", null]);
  });

  it("counts active days, the longest streak and weekdays", () => {
    expect(streaks(days)).toEqual({ active: 5, longest: 3 });
    expect(weekdayTotals(days).map((d) => d.value)).toEqual([1, 0, 1, 2, 0, 1, 1]);
  });
});
