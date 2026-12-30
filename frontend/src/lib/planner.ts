/** Timing and warnings for a chain of new legs (docs/staff-operations-spec.md section 5.2). */

export interface ChainLeg {
  key: number;
  routeId: number;
  callsign: string;
  departure: string;
  arrival: string;
  /** Seconds. */
  duration: number;
  /** `YYYY-MM-DDTHH:MM` in UTC, or empty for a timeless leg. */
  time: string;
}

export const toInstant = (time: string) => (time ? `${time}:00Z` : null);

const toInput = (ms: number) => new Date(ms).toISOString().slice(0, 16);

export function arrivalOf(leg: ChainLeg): string {
  return leg.time ? toInput(Date.parse(`${leg.time}:00Z`) + leg.duration * 1000) : "";
}

/** Times every leg after the first timed one, leaving `turnaround` minutes on the ground. */
export function spaceLegs(chain: ChainLeg[], turnaround: number): ChainLeg[] {
  let free: number | null = null;
  return chain.map((leg) => {
    const time: string = free === null ? leg.time : toInput(free);
    if (time) free = Date.parse(`${time}:00Z`) + (leg.duration + turnaround * 60) * 1000;
    return { ...leg, time };
  });
}

/** A timed leg already in the queue. */
export interface Booked {
  from: string;
  to: string;
}

export function chainWarnings(
  chain: ChainLeg[],
  start: string | null,
  hubs: string[],
  queued: Booked[] = [],
): string[] {
  const warnings: string[] = [];
  let at = start;
  let busyUntil = "";
  for (const leg of chain) {
    if (at && leg.departure !== at) warnings.push(`${leg.departure}-${leg.arrival} does not start at ${at}.`);
    at = leg.arrival;
    if (leg.time) {
      if (busyUntil && leg.time < busyUntil) {
        warnings.push(`${leg.callsign} departs before the previous leg arrives.`);
      }
      busyUntil = arrivalOf(leg);
      const from = Date.parse(`${leg.time}:00Z`);
      const to = from + leg.duration * 1000;
      if (queued.some((other) => from < Date.parse(other.to) && to > Date.parse(other.from))) {
        warnings.push(`${leg.callsign} overlaps a leg already in the queue.`);
      }
    }
  }
  const last = chain[chain.length - 1];
  if (last && !hubs.includes(last.arrival)) {
    warnings.push("The chain does not end at a hub, so pilots may not be offered it.");
  }
  return warnings;
}
