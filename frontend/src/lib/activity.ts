/** Days of flying arranged for the My Statistics charts. All dates are UTC. */

export interface ActivityDay {
  date: string;
  flights: number;
  hours: number;
}

export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const weekday = (date: string) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;

const month = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" });

/** One column per week, one row per weekday; null outside the period. `days` has no gaps. */
export function calendar(days: ActivityDay[]) {
  if (days.length === 0) return { columns: [], rows: [] };
  const offset = weekday(days[0].date);
  const weeks = Math.ceil((offset + days.length) / 7);
  // A month is named over the week its first day is in.
  const columns = Array.from({ length: weeks }, (_, week) => {
    const inWeek = days.slice(Math.max(0, week * 7 - offset), (week + 1) * 7 - offset);
    const first = inWeek.find((day) => day.date.endsWith("-01"));
    return first ? month(first.date) : "";
  });
  const rows = WEEKDAYS.map((label, row) => ({
    label,
    cells: columns.map((_, week) => days[week * 7 + row - offset] ?? null),
  }));
  return { columns, rows };
}

export function weekdayTotals(days: ActivityDay[]) {
  const totals = WEEKDAYS.map((label) => ({ label, value: 0 }));
  for (const day of days) totals[weekday(day.date)].value += day.flights;
  return totals;
}

export function streaks(days: ActivityDay[]) {
  let active = 0;
  let longest = 0;
  let run = 0;
  for (const day of days) {
    run = day.flights > 0 ? run + 1 : 0;
    if (day.flights > 0) active += 1;
    longest = Math.max(longest, run);
  }
  return { active, longest };
}
