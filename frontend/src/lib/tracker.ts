import { greatCircle, nauticalMiles, remaining, unwrap } from "@/lib/geo";
import type { FleetAircraft, FleetFlight, FlightPath, Point } from "@/store/api/fleetApi";

export type AircraftState = "stopped" | "flying" | "waiting" | "available" | "parked";

export const STATES: Record<AircraftState, string> = {
  flying: "Flying",
  stopped: "Stopped",
  waiting: "Waiting",
  available: "Available",
  parked: "Parked",
};

/** The longer wording, where there is room. */
export const DESCRIPTIONS: Record<AircraftState, string> = {
  flying: "Flying",
  stopped: "Stopped at TOD",
  waiting: "Claimed, waiting to take off",
  available: "On ground, available",
  parked: "On ground, no open flight",
};

export type View = "mine" | "all" | "available";

export const VIEWS: Record<View, string> = { mine: "My Flights", all: "All Fleet", available: "Available" };

export function stateOf(item: FleetAircraft): AircraftState {
  if (item.state !== "ground") return item.state;
  if (item.claimedSince || item.flights[0]?.pilots.length) return "waiting";
  return item.trips.length ? "available" : "parked";
}

export const isMine = (flight: FleetFlight) => flight.pilots.some((pilot) => pilot.isYou);

export const positionOf = (item: FleetAircraft): Point | null =>
  item.latitude != null && item.longitude != null ? [item.longitude, item.latitude] : null;

/** Where the pilot stands on one aircraft. */
export interface Booking {
  item: FleetAircraft;
  /** Flights to be flown before the pilot's first. */
  ahead: FleetFlight[];
  mine: FleetFlight[];
  /** The pilot's flight is the one in the air. */
  airborne: boolean;
  /** Where the aircraft will be, when that is not where the pilot's flight leaves from. */
  mismatch: { arrives: string; leaves: string } | null;
}

/** The flight in the air first, then by how soon the pilot's turn comes. */
export function bookings(fleet: FleetAircraft[]): Booking[] {
  const found: Booking[] = [];
  for (const item of fleet) {
    const first = item.flights.findIndex(isMine);
    if (first < 0) continue;
    const ahead = item.flights.slice(0, first);
    const next = item.flights[first];
    const airborne = next.current && item.state !== "ground";
    const arrives = ahead.length ? ahead[ahead.length - 1].arrival : item.airport?.code;
    found.push({
      item,
      ahead,
      mine: item.flights.filter(isMine),
      airborne,
      mismatch: !airborne && arrives && arrives !== next.departure ? { arrives, leaves: next.departure } : null,
    });
  }
  return found.sort(
    (a, b) =>
      Number(b.airborne) - Number(a.airborne) ||
      a.ahead.length - b.ahead.length ||
      a.item.registration.localeCompare(b.item.registration),
  );
}

export function inView(fleet: FleetAircraft[], view: View): FleetAircraft[] {
  if (view === "all") return fleet;
  return fleet.filter((item) => (view === "mine" ? item.flights.some(isMine) : item.trips.length > 0));
}

export interface Line {
  registration: string;
  state: AircraftState;
  kind: "ahead" | "queued" | "flown" | "track";
  points: Point[];
}

const TRAIL_NM = 1000;

/** The end of a line, about this long. */
function lastMiles(line: Point[], miles: number): Point[] {
  let start = line.length - 1;
  for (let length = 0; start > 0; start -= 1) {
    length += nauticalMiles(line[start - 1], line[start]);
    if (length > miles) break;
  }
  return line.slice(start);
}

/** Where the flight in the air has been: the latest part, or all of it for the one pointed at. */
function flownLines(item: FleetAircraft, path: FlightPath | undefined, whole: boolean): Line[] {
  const flown = unwrap(path?.flown ?? []);
  const points = whole ? flown : lastMiles(flown, TRAIL_NM);
  if (item.state !== "flying" || points.length < 2) return [];
  return [{ registration: item.registration, state: stateOf(item), kind: whole ? "track" : "flown", points }];
}

/** What is left of the flight in the air: along the plan, else a great circle. */
function aheadLines(item: FleetAircraft, path: FlightPath | undefined): Line[] {
  const position = positionOf(item);
  if (item.state === "ground" || !position) return [];
  const to = item.flights.find((option) => option.current)?.arrivalPosition;
  const base = { registration: item.registration, state: stateOf(item), kind: "ahead" as const };
  if (path?.plan.length) {
    const plan = to ? [...path.plan, to] : path.plan;
    return [{ ...base, points: unwrap(remaining(plan, position)) }];
  }
  return to ? [{ ...base, points: greatCircle(position, to) }] : [];
}

/** Legs up to the pilot's last. */
function queuedLines(item: FleetAircraft): Line[] {
  const last = item.flights.reduce((found, flight, index) => (isMine(flight) ? index : found), -1);
  return item.flights
    .slice(0, last + 1)
    .filter((flight) => !(flight.current && item.state !== "ground"))
    .flatMap((flight) =>
      flight.departurePosition && flight.arrivalPosition
        ? [
            {
              registration: item.registration,
              state: stateOf(item),
              kind: "queued" as const,
              points: greatCircle(flight.departurePosition, flight.arrivalPosition),
            },
          ]
        : [],
    );
}

export function lines(
  fleet: FleetAircraft[],
  paths: FlightPath[],
  view: View,
  highlight: string | null = null,
): Line[] {
  return fleet.flatMap((item) => {
    const path = paths.find((option) => option.registration === item.registration);
    return [...flownLines(item, path, item.registration === highlight), ...aheadLines(item, path), ...(view === "mine" ? queuedLines(item) : [])];
  });
}

/** Where the flights in the air are going, plus both ends of the pilot's legs. */
export function airports(fleet: FleetAircraft[], view: View): { code: string; position: Point }[] {
  const found = new Map<string, Point>();
  for (const item of fleet) {
    for (const flight of item.flights) {
      const booked = view === "mine" && isMine(flight);
      if (!booked && !(flight.current && item.state !== "ground")) continue;
      if (booked && flight.departurePosition) found.set(flight.departure, flight.departurePosition);
      if (flight.arrivalPosition) found.set(flight.arrival, flight.arrivalPosition);
    }
  }
  return [...found].map(([code, position]) => ({ code, position }));
}

/** One marker: an aircraft, or all those parked at one airport. */
export interface Spot {
  id: string;
  position: Point;
  items: FleetAircraft[];
}

export function spots(fleet: FleetAircraft[]): Spot[] {
  const found = new Map<string, Spot>();
  for (const item of fleet) {
    const position = positionOf(item);
    if (!position) continue;
    const id = item.state === "ground" && item.airport ? item.airport.code : item.registration;
    const spot = found.get(id);
    if (spot) spot.items.push(item);
    else found.set(id, { id, position, items: [item] });
  }
  return [...found.values()];
}

export function route(item: FleetAircraft): string {
  if (item.state === "ground") return item.airport?.code ?? (item.isHangared ? "Virtual hangar" : "Location unknown");
  const flight = item.flights.find((option) => option.current);
  return flight ? `${flight.departure} to ${flight.arrival}` : "In the air";
}

export const HUB = { code: "OTHH", city: "Doha", country: "QA", position: [51.608, 25.273] as Point };

/** How close a stopped aircraft has to be to count as the hub's. */
const NEARBY_NM = 300;

/** What is on the ground at the hub, and what has stopped near it. */
export function hubTraffic(fleet: FleetAircraft[]) {
  const ground = fleet.filter((item) => item.state === "ground" && item.airport?.code === HUB.code);
  const stopped = fleet.filter((item) => {
    const position = positionOf(item);
    return item.state === "stopped" && position !== null && nauticalMiles(position, HUB.position) <= NEARBY_NM;
  });
  return { ground, stopped };
}
