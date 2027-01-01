/** Flying against ground time, from the aircraft-by-day figures (docs/staff-operations-spec.md 6.4). */
import { hoursOf, type AircraftDays } from "@/store/api/analyticsApi";

export type Unit = "day" | "week" | "month";

export interface UsageBucket {
  key: string;
  flying: number;
  ground: number;
  /** Aircraft-days behind the figures; a long flight can fill no more than these allow. */
  aircraftDays: number;
  /** Percent of the time flying. */
  share: number;
}

const round = (value: number) => Math.round(value * 10) / 10;

/** The Monday of the week, the month, or the day itself. */
function keyOf(date: string, unit: Unit): string {
  if (unit === "day") return date;
  if (unit === "month") return date.slice(0, 7);
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  return day.toISOString().slice(0, 10);
}

/** Hours of the date that have happened: 24, fewer today, none for days to come. */
function elapsed(date: string, now: Date): number {
  const hours = (now.getTime() - Date.parse(`${date}T00:00:00Z`)) / 3_600_000;
  return Math.min(24, Math.max(0, hours));
}

/** Flying and available hours per bucket for one aircraft, over the days that are known. */
function aircraftHours(aircraft: AircraftDays, unit: Unit | "period", now: Date) {
  const found = new Map<string, { flying: number; available: number; days: number }>();
  for (const day of aircraft.days ?? []) {
    const hours = hoursOf(day);
    const available = elapsed(day.date, now);
    if (hours === null || available === 0) continue;
    const key = unit === "period" ? unit : keyOf(day.date, unit);
    const sum = found.get(key) ?? { flying: 0, available: 0, days: 0 };
    found.set(key, { flying: sum.flying + hours, available: sum.available + available, days: sum.days + 1 });
  }
  // A flight counts on the day it took off, so it can run past that day's hours.
  for (const sum of found.values()) sum.flying = Math.min(sum.flying, sum.available);
  return found;
}

export function buckets(fleet: AircraftDays[], unit: Unit | "period", now: Date): UsageBucket[] {
  const total = new Map<string, { flying: number; available: number; days: number }>();
  for (const aircraft of fleet) {
    for (const [key, part] of aircraftHours(aircraft, unit, now)) {
      const sum = total.get(key) ?? { flying: 0, available: 0, days: 0 };
      total.set(key, {
        flying: sum.flying + part.flying,
        available: sum.available + part.available,
        days: sum.days + part.days,
      });
    }
  }
  return [...total]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, { flying, available, days }]) => ({
      key,
      flying: round(flying),
      ground: round(available - flying),
      aircraftDays: days,
      share: Math.round((flying / available) * 100),
    }));
}

/** Aircraft whose every day is known and empty. */
export function idleAircraft(fleet: AircraftDays[]): string[] {
  return fleet
    .filter((aircraft) => aircraft.days?.length && aircraft.days.every((day) => day.flights === 0))
    .map((aircraft) => aircraft.registration);
}

/** Share of time flying per aircraft type, the least used first. */
export function typeShares(fleet: AircraftDays[], now: Date) {
  const types = new Map<string, AircraftDays[]>();
  for (const aircraft of fleet) {
    const name = aircraft.aircraft_type_name ?? "Unknown type";
    types.set(name, [...(types.get(name) ?? []), aircraft]);
  }
  return [...types]
    .flatMap(([name, list]) => buckets(list, "period", now).map((total) => ({ name, share: total.share })))
    .sort((a, b) => a.share - b.share || a.name.localeCompare(b.name));
}
