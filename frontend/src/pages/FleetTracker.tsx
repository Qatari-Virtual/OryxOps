import * as React from "react";
import { AnimatePresence } from "framer-motion";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { QA } from "country-flag-icons/react/3x2";
import {
  RiAddLine,
  RiAlertLine,
  RiArrowDownSLine,
  RiArrowRightUpLine,
  RiArrowRightLine,
  RiArrowUpSLine,
  RiCheckLine,
  RiCloseLine,
  RiLink,
  RiMapPin2Line,
  RiParkingBoxFill,
  RiPlaneFill,
  RiSpam2Fill,
} from "@remixicon/react";

import { AircraftGlyph, KIND_SIZE, aircraftKind } from "@/components/ops/AircraftGlyph";
import { Airport } from "@/components/ops/Airport";
import { byAircraft, CompletedAircraft, CompletedRows } from "@/components/ops/CompletedAircraft";
import { canFile, CompletedFlightsError, HiddenFlightUndo, useCompletedFlights } from "@/components/ops/CompletedFlight";
import { aircraftPhoto, formatDuration, timeAhead, useNow } from "@/components/ops/FlightAssignment";
import { PilotAvatar } from "@/components/ops/PilotAvatar";
import { TrackerMap, type Focus, type Pin } from "@/components/ops/TrackerMap";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DESCRIPTIONS,
  HUB,
  STATES,
  VIEWS,
  airports,
  bookings,
  hubTraffic,
  inView,
  lines,
  positionOf,
  route,
  spots,
  stateOf,
  type AircraftState,
  type Booking,
  type View,
} from "@/lib/tracker";
import { cn } from "@/lib/utils";
import {
  useGetFleetPathsQuery,
  useGetLiveFleetQuery,
  type FleetAircraft,
  type FleetFlight,
} from "@/store/api/fleetApi";

const ICONS: Record<AircraftState, typeof RiPlaneFill> = {
  flying: RiPlaneFill,
  stopped: RiSpam2Fill,
  waiting: RiArrowRightUpLine,
  available: RiAddLine,
  parked: RiParkingBoxFill,
};

const SURFACE = "rounded-2xl bg-card/90 backdrop-blur-md";
const POLL = { pollingInterval: 60_000, refetchOnMountOrArgChange: true };

const typeOf = (item: FleetAircraft) => item.aircraftName ?? item.aircraftIcao ?? "Unknown type";
const liveFleet = (registration: string) => `/live-fleet?aircraft=${encodeURIComponent(registration)}`;
const summary = (item: FleetAircraft) =>
  [item.registration, typeOf(item), DESCRIPTIONS[stateOf(item)], route(item)].join(", ");

function StateIcon({ state, className }: { state: AircraftState; className?: string }) {
  const Icon = ICONS[state];
  return <Icon className={cn("shrink-0", className)} style={{ color: `var(--state-${state})` }} aria-hidden="true" />;
}

function Marker({
  item,
  mine,
  onOpen,
  onPreview,
}: {
  item: FleetAircraft;
  mine: boolean;
  onOpen: () => void;
  onPreview: (registration: string | null) => void;
}) {
  const state = stateOf(item);
  const kind = aircraftKind(item.aircraftIcao);
  const Icon = ICONS[state];
  return (
    <button
      type="button"
      aria-label={summary(item)}
      onClick={onOpen}
      // Not for a finger: iOS Safari swallows a tap that changes the page on hover.
      onPointerEnter={(event) => event.pointerType !== "touch" && onPreview(item.registration)}
      onPointerLeave={() => onPreview(null)}
      onFocus={(event) => event.currentTarget.matches(":focus-visible") && onPreview(item.registration)}
      onBlur={() => onPreview(null)}
      className={cn("tracker-pin", `tracker-pin--${state}`, mine && "tracker-pin--mine")}
      style={{ "--pin": `var(--state-${state})` } as React.CSSProperties}
    >
      {state === "flying" ? (
        <AircraftGlyph kind={kind} size={KIND_SIZE[kind]} turn={item.heading ?? 0} />
      ) : (
        <>
          <AircraftGlyph kind={kind} size={KIND_SIZE[kind]} turn={item.heading ?? 0} />
          <Icon className="tracker-pin-sign" aria-hidden="true" />
        </>
      )}
    </button>
  );
}

function Route({ item }: { item: FleetAircraft }) {
  const flight = item.state === "ground" ? undefined : item.flights.find((option) => option.current);
  if (!flight) {
    const at = item.state === "ground" ? item.airport : null;
    return at ? (
      <div className="mt-1.5">
        <Airport size="compact" code={at.code} city={at.city} country={at.country} />
      </div>
    ) : null;
  }
  return (
    <div className="mt-1.5 flex items-start justify-between gap-6">
      <Airport size="compact" code={flight.departure} city={flight.departureCity} country={flight.departureCountry} />
      <Airport size="compact" arrival code={flight.arrival} city={flight.arrivalCity} country={flight.arrivalCountry} />
    </div>
  );
}

function who(flight: FleetFlight): string {
  const pilot = flight.pilots[0];
  if (!pilot) return "Open";
  return [pilot.callsign, pilot.name].filter((value, index, all) => value && all.indexOf(value) === index).join(" ") || "Booked";
}

/** A stop on the line that leads to the pilot's flight. */
function Step({ mine, children }: { mine?: boolean; children: React.ReactNode }) {
  return (
    <li className="relative pb-3 pl-5 last:pb-0 before:absolute before:bottom-0 before:left-[4px] before:top-3 before:w-px before:bg-border last:before:hidden">
      <span
        aria-hidden="true"
        className={cn("absolute left-0 top-[5px] size-[9px] rounded-full", mine ? "bg-primary ring-4 ring-primary/20" : "bg-muted-foreground/50")}
      />
      {children}
    </li>
  );
}

/** Someone else's flight, to be flown first. */
function AheadStep({ flight }: { flight: FleetFlight }) {
  return (
    <Step>
      <div className="flex items-center gap-2 text-xs">
        <span className="font-black">{flight.flightNumber}</span>
        <span className="whitespace-nowrap font-semibold text-muted-foreground">
          {flight.departure} <RiArrowRightLine className="inline size-3" aria-label="to" /> {flight.arrival}
        </span>
        <span className="ml-auto flex min-w-0 items-center gap-1.5 text-muted-foreground">
          {flight.pilots[0] && <PilotAvatar url={flight.pilots[0].avatarUrl} />}
          <span className="truncate">{flight.current ? `${who(flight)}, in the air` : who(flight)}</span>
        </span>
      </div>
    </Step>
  );
}

/** The pilot's own, shown the way the dashboard shows a route. */
function OwnStep({ flight }: { flight: FleetFlight }) {
  return (
    <Step mine>
      <p className="flex items-baseline gap-2 text-xs font-bold text-primary">
        Your flight
        <span className="text-sm font-black text-foreground">{flight.flightNumber}</span>
        {flight.durationSeconds !== null && (
          <span className="ml-auto font-semibold tabular-nums text-muted-foreground">{formatDuration(flight.durationSeconds)}</span>
        )}
      </p>
      <div className="mt-1 flex items-start justify-between gap-3">
        <Airport size="compact" code={flight.departure} city={flight.departureCity} country={flight.departureCountry} />
        <Airport size="compact" arrival code={flight.arrival} city={flight.arrivalCity} country={flight.arrivalCountry} />
      </div>
    </Step>
  );
}

/** Keyboard users start at the card, without a ring around any one button. */
const focusCard = (element: HTMLDivElement | null) => element?.focus({ preventScroll: true });

/** Phones: the sheet follows the finger down, and closes if let go far enough. */
function useSwipeDown(onClose: () => void) {
  const [drag, setDrag] = React.useState(0);
  const start = React.useRef<number | null>(null);
  const end = () => {
    if (start.current === null) return;
    start.current = null;
    if (drag > 80) onClose();
    else setDrag(0);
  };
  return {
    style: drag ? { transform: `translate3d(0, ${drag}px, 0)` } : undefined,
    handle: {
      onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
        if (window.innerWidth >= 768 || (event.target as Element).closest("button, a")) return;
        start.current = event.clientY;
        event.currentTarget.setPointerCapture?.(event.pointerId);
      },
      onPointerMove: (event: React.PointerEvent) => {
        if (start.current !== null) setDrag(Math.max(0, event.clientY - start.current));
      },
      onPointerUp: end,
      onPointerCancel: end,
    },
  };
}

/** A card over the map: a sheet on phones, bottom right on larger screens. */
function Sheet({ label, header, onClose, children }: { label: string; header: React.ReactNode; onClose: () => void; children: React.ReactNode }) {
  const swipe = useSwipeDown(onClose);
  return (
    <div data-card ref={focusCard} tabIndex={-1} role="dialog" aria-label={label} style={swipe.style} className={cn(SURFACE, "tracker-sheet outline-none absolute inset-x-2 bottom-2 z-20 max-h-[55%] overflow-y-auto [scrollbar-width:none] md:inset-x-auto md:bottom-10 md:right-7 md:max-h-[calc(100%-8.5rem)] md:w-80")}>
      <div className="p-3">
        <div className="touch-none md:touch-auto" data-testid="sheet-handle" {...swipe.handle}>
          <span aria-hidden="true" className="mx-auto mb-3 block h-1 w-10 rounded-full bg-muted-foreground/40 md:hidden" />
          <div className="flex items-start gap-2">
            {header}
            <Button variant="ghost" size="icon" aria-label="Close" onClick={onClose}>
              <RiCloseLine className="size-4" aria-hidden="true" />
            </Button>
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}

/** One aircraft of a list, with its type. */
function AircraftRow({ item, mine, note, onOpen }: { item: FleetAircraft; mine: boolean; note: string; onOpen: () => void }) {
  return (
    <li>
      <button
        type="button"
        aria-label={summary(item)}
        onClick={(event) => {
          // The list is gone before the click reaches the page, which would read it as clicking away.
          event.stopPropagation();
          onOpen();
        }}
        className="flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-ring"
      >
        <StateIcon state={stateOf(item)} className="size-4" />
        <span className="min-w-0 flex-1">
          <span className={cn("block text-sm font-black tracking-tight", mine && "text-primary")}>{item.registration}</span>
          <span className="block truncate text-xs text-muted-foreground">{typeOf(item)}</span>
        </span>
        <span className="shrink-0 text-xs font-semibold text-muted-foreground">{note}</span>
      </button>
    </li>
  );
}

/** The hub's marker: a circle whose ring is shared out by the states of the aircraft there and stopped nearby. */
function HubMarker({ counts, total, mine, onOpen }: { counts: [AircraftState, number, string][]; total: number; mine: boolean; onOpen: () => void }) {
  const sum = counts.reduce((found, [, count]) => found + count, 0);
  let from = 0;
  const ring = counts.map(([state, count]) => {
    const start = from;
    from += (count / sum) * 100;
    return `var(--state-${state}) ${start}% ${from}%`;
  });
  return (
    <button
      type="button"
      aria-label={[`${HUB.city} hub, ${total} aircraft on the ground`, ...counts.map(([, count, word]) => `${count} ${word}`)].join(", ")}
      aria-haspopup="dialog"
      onClick={onOpen}
      className={cn("tracker-pin tracker-hub", mine && "tracker-pin--mine")}
      style={{ background: `conic-gradient(${ring.join(", ")})` }}
    >
      <span>{total}</span>
    </button>
  );
}

function AircraftCard({ item, onClose }: { item: FleetAircraft; onClose: () => void }) {
  const photo = aircraftPhoto(item.aircraftIcao, item.liveryName, item.aircraftName);
  return (
    <Sheet
      label={item.registration}
      onClose={onClose}
      header={
        <>
          <div className="min-w-0 flex-1">
            <h2 className="text-xl font-black leading-none tracking-tight">
              <RegistrationLink registration={item.registration} />
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">{typeOf(item)}</p>
            <p className="mt-1 flex items-center gap-1 text-xs font-semibold">
              <StateIcon state={stateOf(item)} className="size-3.5" />
              {DESCRIPTIONS[stateOf(item)]} · {route(item)}
            </p>
          </div>
          {photo && <img src={photo} alt="" className="mt-2 w-24 shrink-0 drop-shadow-md" />}
        </>
      }
    >
        {item.flights.length === 0 ? (
          <p className="py-4 text-center text-sm font-semibold text-muted-foreground">No upcoming flights</p>
        ) : (
          <ol aria-label="Upcoming flights" className="mt-3 divide-y divide-border">
            {item.flights.map((flight, index) => {
              const own = flight.pilots.some((pilot) => pilot.isYou);
              return (
                <li key={flight.scheduleId ?? index} className="flex items-center gap-2.5 py-2">
                  <span className={cn("flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-black tabular-nums", own ? "bg-primary text-primary-foreground" : "bg-muted")}>
                    {index + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2 text-sm">
                      <span className="whitespace-nowrap font-black">
                        {flight.departure} <RiArrowRightLine className="inline size-3" aria-label="to" /> {flight.arrival}
                      </span>
                      <span className="text-xs font-semibold text-muted-foreground">{flight.flightNumber}</span>
                    </span>
                    <span className={cn("flex min-w-0 items-center gap-1.5 text-xs", own ? "font-bold text-primary" : "text-muted-foreground")}>
                      {flight.pilots[0] && <PilotAvatar url={flight.pilots[0].avatarUrl} />}
                      <span className="truncate">
                        {own ? "You" : who(flight)}
                        {flight.current && item.state !== "ground" && ", in the air"}
                      </span>
                    </span>
                  </span>
                </li>
              );
            })}
          </ol>
        )}
    </Sheet>
  );
}

function RegistrationLink({ registration }: { registration: string }) {
  return (
    <Link
      to={liveFleet(registration)}
      aria-label={`${registration}, open on Live Fleet`}
      className="inline-flex items-center gap-1.5 rounded-sm underline-offset-4 hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring"
    >
      {registration}
      <RiLink className="size-4 text-muted-foreground" aria-hidden="true" />
    </Link>
  );
}

/** What the pilot has to do about a booking now, if anything. */
function todo({ item, ahead, airborne }: Booking, now: number): { text: string; urgent: boolean } | null {
  if (airborne) {
    if (item.state === "stopped") return { text: "Stopped at TOD, rejoin to land", urgent: true };
    const tod = timeAhead(item)?.tod;
    if (tod === undefined) return null;
    return tod > 0
      ? { text: `Take control in ${formatDuration(tod / 1000)}`, urgent: tod <= TAKE_CONTROL_SOON }
      : { text: "At TOD, take control now", urgent: true };
  }
  if (ahead.length > 0 || item.state !== "ground" || !item.takeoffDeadlineAt) return null;
  const left = Date.parse(item.takeoffDeadlineAt) - now;
  return { text: left > 0 ? `Take off within ${formatDuration(left / 1000)}` : "Takeoff window over", urgent: true };
}

const WARNING = "text-amber-700 dark:text-amber-400";
const TAKE_CONTROL_SOON = 30 * 60_000;

function BookingCard({ booking, open, onToggle, onFocus }: { booking: Booking; open: boolean; onToggle: () => void; onFocus: () => void }) {
  const { item, ahead, mine, airborne, mismatch } = booking;
  const action = todo(booking, useNow());
  const toggle = (
    <button type="button" aria-expanded={open} aria-label={`${open ? "Collapse" : "Expand"} ${item.registration}`} onClick={onToggle} className="shrink-0 rounded-md p-1 text-muted-foreground hover:bg-muted/60 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">
      {open ? <RiArrowUpSLine className="size-4" aria-hidden="true" /> : <RiArrowDownSLine className="size-4" aria-hidden="true" />}
    </button>
  );
  if (!open) {
    return (
      <article aria-label={item.registration} className={cn(SURFACE, "flex items-center gap-2 py-1.5 pl-3 pr-1.5")}>
        <StateIcon state={stateOf(item)} className="size-4" />
        <span className="whitespace-nowrap text-sm font-black tracking-tight">
          <RegistrationLink registration={item.registration} />
        </span>
        <span className={cn("ml-auto text-right text-xs font-semibold", action?.urgent ? WARNING : "text-muted-foreground")}>
          {action?.text ?? STATES[stateOf(item)]}
        </span>
        {toggle}
      </article>
    );
  }
  const photo = aircraftPhoto(item.aircraftIcao, item.liveryName, item.aircraftName);
  return (
    <article aria-label={item.registration} className={cn(SURFACE, "p-3")}>
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <span className="block whitespace-nowrap text-xl font-black leading-none tracking-tight">
            <RegistrationLink registration={item.registration} />
          </span>
          <span className="mt-1 block truncate text-xs text-muted-foreground">{typeOf(item)}</span>
          <span className="mt-1 flex items-center gap-1 text-xs font-semibold text-muted-foreground">
            <StateIcon state={stateOf(item)} className="size-3.5" />
            {STATES[stateOf(item)]} · {route(item)}
          </span>
        </div>
        <button type="button" onClick={onFocus} aria-label={`Show ${item.registration} on the map`} title="Show on the map" className="shrink-0 rounded-lg focus-visible:outline-2 focus-visible:outline-ring">
          {photo ? <img src={photo} alt="" className="w-24 drop-shadow-md" /> : <RiMapPin2Line className="m-2 size-5" aria-hidden="true" />}
        </button>
        <span className="-mr-1.5 -mt-1 flex self-start">{toggle}</span>
      </div>
      <p className={cn("mb-2 mt-3 text-sm font-extrabold", action?.urgent && WARNING)}>
        {action?.text ??
          (airborne
            ? "You are flying now"
            : ahead.length === 0
              ? "Ready for you"
              : `${ahead.length} ${ahead.length === 1 ? "flight" : "flights"} before yours`)}
      </p>
      {mismatch && (
        <p className={cn("mb-2 text-xs font-semibold", WARNING)}>
          Aircraft will be at {mismatch.arrives}, your flight leaves {mismatch.leaves}
        </p>
      )}
      <ol>
        {ahead.map((flight, index) => (
          <AheadStep key={flight.scheduleId ?? index} flight={flight} />
        ))}
        {mine.map((flight, index) => (
          <OwnStep key={flight.scheduleId ?? index} flight={flight} />
        ))}
      </ol>
    </article>
  );
}

/** How far a finger may miss a marker, or its name below it, and still mean it. */
const REACH = 24;

function nearestPin(root: Element, x: number, y: number): HTMLElement | null {
  let best: HTMLElement | null = null;
  let reach = REACH;
  for (const pin of root.querySelectorAll<HTMLElement>(".tracker-pin")) {
    const box = pin.getBoundingClientRect();
    const centre = box.top + box.height / 2;
    const distance = Math.hypot(x - (box.left + box.width / 2), y - Math.min(Math.max(y, centre), centre + 20));
    if (distance <= reach) [best, reach] = [pin, distance];
  }
  return best;
}

export default function FleetTracker() {
  const fleet = useGetLiveFleetQuery(undefined, POLL);
  const paths = useGetFleetPathsQuery(undefined, POLL);
  const completed = useCompletedFlights();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [hidden, setHidden] = React.useState<Set<AircraftState>>(new Set());
  const [preview, setPreview] = React.useState<string | null>(null);
  // The aircraft clicked on.
  const [selected, setSelected] = React.useState<string | null>(null);
  const [group, setGroup] = React.useState<string | null>(null);
  const [picked, setPicked] = React.useState<string | null>(null);
  // My Flights cards the pilot has opened or closed.
  const [expanded, setExpanded] = React.useState<Record<string, boolean>>({});

  const data = fleet.data;
  const all = data ?? [];
  const booked = bookings(all);

  // Chosen once, after the first load: polling never switches the view.
  const fallback = React.useRef<View | null>(null);
  if (data && fallback.current === null) {
    // Without a booking, a flight still to file also opens My Flights.
    if (booked.length) fallback.current = "mine";
    else if (!completed.isLoading) fallback.current = completed.toFile ? "mine" : "all";
  }
  const asked = params.get("view");
  const chosen: View | null = asked && asked in VIEWS ? (asked as View) : fallback.current;
  // All Fleet stands in until that is known.
  const view: View | null = chosen ?? (data ? "all" : null);
  React.useEffect(() => {
    if (chosen && asked !== chosen) setParams({ view: chosen }, { replace: true });
  }, [chosen, asked, setParams]);

  const inside = view ? inView(all, view) : [];
  const visible = inside.filter((item) => !hidden.has(stateOf(item)));
  const places = spots(visible);
  const mine = new Set(booked.map((booking) => booking.item.registration));
  const find = (registration: string | null) => all.find((item) => item.registration === registration);

  // The aircraft a view opens on, fixed when the view is first shown.
  const opening = React.useRef<{ view: View; registration: string | null } | null>(null);
  if (data && view && opening.current?.view !== view) {
    opening.current = { view, registration: view === "mine" ? (booked[0]?.item.registration ?? null) : null };
  }
  const target = find(picked ?? opening.current?.registration ?? null);
  const focus: Focus | null = view
    ? {
        key: `${view}:${picked ?? ""}`,
        points: (target ? [target] : visible).flatMap((item) => [
          ...(positionOf(item) ? [positionOf(item)!] : []),
          ...(target
            ? item.flights
                .slice(0, 4)
                .flatMap((flight) => [flight.departurePosition, flight.arrivalPosition].filter((p) => !!p))
            : []),
        ]),
      }
    : null;

  const open = (registration: string) => {
    setGroup(null);
    setPreview(null);
    setSelected(registration);
  };
  const close = () => {
    setGroup(null);
    setSelected(null);
  };
  // Where a press started, so that dragging the map does not count as clicking away.
  const pressed = React.useRef({ x: 0, y: 0, touch: false });

  // The hub has a marker of its own, except among the pilot's flights.
  const traffic = view && view !== "mine" ? hubTraffic(visible) : null;
  const hub = traffic && traffic.ground.length + traffic.stopped.length > 0 ? traffic : null;
  const hubCounts: [AircraftState, number, string][] = hub
    ? (
        [
          ["stopped", hub.stopped.length, "stopped nearby"],
          ...(["available", "waiting", "parked"] as const).map((state) => [state, hub.ground.filter((item) => stateOf(item) === state).length, STATES[state].toLowerCase()]),
        ] as [AircraftState, number, string][]
      ).filter(([, count]) => count > 0)
    : [];

  const pins: Pin[] = places.filter((spot) => !(hub && spot.id === HUB.code)).map((spot) => {
    const [first] = spot.items;
    const own = spot.items.some((item) => mine.has(item.registration));
    return spot.items.length === 1
      ? {
          id: first.registration,
          position: spot.position,
          text: first.registration,
          priority: own,
          content: <Marker item={first} mine={own && view !== "mine"} onOpen={() => open(first.registration)} onPreview={setPreview} />,
        }
      : {
          id: spot.id,
          position: spot.position,
          text: spot.id,
          priority: own,
          content: (
            <button
              type="button"
              aria-label={`${spot.items.length} aircraft at ${spot.id}`}
              aria-haspopup="dialog"
              onClick={() => setGroup(spot.id)}
              className={cn("tracker-pin tracker-pin--group", own && view !== "mine" && "tracker-pin--mine")}
            >
              {spot.items.length}
            </button>
          ),
        };
  });

  if (hub) {
    const own = hub.ground.some((item) => mine.has(item.registration));
    pins.push({
      id: "hub",
      position: HUB.position,
      text: HUB.code,
      priority: true,
      content: <HubMarker counts={hubCounts} total={hub.ground.length} mine={own} onOpen={() => setGroup(HUB.code)} />,
    });
  }

  const flown = byAircraft(completed.flights);
  const flownOn = (registration: string) => flown.find((group) => group.registration === registration)?.flights ?? [];
  const unbooked = flown.filter((group) => !booked.some((booking) => booking.item.registration === group.registration));

  const bookingCards = (airborne: boolean) =>
    booked.map((booking, index) => {
      if (booking.airborne !== airborne) return null;
      const { registration } = booking.item;
      const open = expanded[registration] ?? index === 0;
      // A folded card still shows what has to be filed.
      const flights = flownOn(registration).filter((flight) => open || canFile(flight));
      return (
        <div key={registration}>
          <BookingCard
            booking={booking}
            open={open}
            onToggle={() => setExpanded((current) => ({ ...current, [registration]: !open }))}
            onFocus={() => setPicked(registration)}
          />
          <CompletedRows flights={flights} onHide={completed.hide} className="pt-1" rowClassName={SURFACE} />
        </div>
      );
    });

  const highlight = preview ?? selected;
  const drawn = view ? lines(visible, paths.data ?? [], view, highlight) : [];
  const opacity = React.useCallback(
    (registration: string) => (registration === highlight ? 1 : view === "mine" ? 0.7 : 0),
    [highlight, view],
  );
  // Codes only for the aircraft pointed at, and not where a parked group carries one.
  const labels = (view ? airports(visible.filter((item) => item.registration === highlight), view) : [])
    .filter(({ code }) => !places.some((spot) => spot.id === code))
    .map(({ code, position }) => ({ id: code, position, text: code, className: "tracker-label tracker-label--airport" }));

  const members = places.find((spot) => spot.id === group)?.items ?? [];
  const hubOpen = !!hub && group === HUB.code;
  const listOpen = hubOpen || members.length > 1;
  const card = find(selected);
  const hovered = preview === selected ? undefined : find(preview);

  return (
    <div
      className="relative h-(--page-height) overflow-hidden bg-background"
      onKeyDown={(event) => {
        if (event.key === "Escape") close();
      }}
      onPointerDown={(event) => {
        pressed.current = { x: event.clientX, y: event.clientY, touch: event.pointerType === "touch" };
      }}
      onClick={(event) => {
        const inside = (event.target as Element).closest("[data-card], .tracker-pin");
        const dragged = Math.hypot(event.clientX - pressed.current.x, event.clientY - pressed.current.y) > 6;
        if (inside || dragged) return;
        const target = event.target as Element;
        const near =
          pressed.current.touch && target.closest('[aria-label="Fleet map"]')
            ? nearestPin(event.currentTarget, event.clientX, event.clientY)
            : null;
        if (near) near.click();
        else close();
      }}
    >
      <TrackerMap pins={pins} labels={labels} lines={drawn} opacity={opacity} focus={focus} panel={view === "mine"}
        center={card ? positionOf(card) : null}
        hover={
          hovered && positionOf(hovered) && !card && !listOpen
            ? {
                id: hovered.registration,
                position: positionOf(hovered)!,
                content: (
                  <div role="status" aria-label={hovered.registration} className={cn(SURFACE, "pointer-events-none w-max max-w-xs px-4 py-2.5 max-md:hidden")}>
                    <p className="flex items-center gap-2">
                      <StateIcon state={stateOf(hovered)} className="size-4" />
                      <span className="text-lg font-black tracking-tight">{hovered.registration}</span>
                      <span className="text-xs text-muted-foreground">{typeOf(hovered)}</span>
                    </p>
                    <p className="text-xs font-semibold text-muted-foreground">{DESCRIPTIONS[stateOf(hovered)]}</p>
                    <Route item={hovered} />
                  </div>
                ),
              }
            : null
        }
      />

      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex flex-col items-start gap-3 bg-gradient-to-b from-background/90 to-transparent px-4 pb-10 pt-4 md:flex-row md:justify-between md:px-7 md:pt-6">
        <h1 className="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">Fleet Tracker</h1>
        <div role="group" aria-label="View" className={cn(SURFACE, "pointer-events-auto flex gap-1 !rounded-full p-1")}>
          {(Object.keys(VIEWS) as View[]).map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={view === key}
              onClick={() => {
                setPicked(null);
                close();
                setParams({ view: key });
              }}
              className="flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring aria-pressed:bg-primary aria-pressed:text-primary-foreground sm:text-sm"
            >
              {VIEWS[key]}
              <span className="tabular-nums opacity-60">{inView(all, key).length + (key === "mine" ? completed.toFile : 0)}</span>
            </button>
          ))}
        </div>
      </div>

      {data && (
        // The apron: every aircraft in the view lined up by state.
        <div
          role="group"
          aria-label="States"
          className={cn(
            "absolute inset-x-4 top-28 z-10 flex items-end gap-4 overflow-x-auto pb-1 [scrollbar-width:none] md:inset-x-auto md:bottom-7 md:left-7 md:top-auto md:gap-6",
            view === "mine" ? "md:max-w-[calc(100%-25rem)]" : "md:max-w-[calc(100%-3.5rem)]",
          )}
        >
          {(Object.keys(STATES) as AircraftState[]).map((state) => {
            const members = inside.filter((item) => stateOf(item) === state);
            if (members.length === 0) return null;
            return (
              <button
                key={state}
                type="button"
                aria-pressed={!hidden.has(state)}
                title={DESCRIPTIONS[state]}
                onClick={() =>
                  setHidden((current) => {
                    const next = new Set(current);
                    if (!next.delete(state)) next.add(state);
                    return next;
                  })
                }
                className="group flex shrink-0 flex-col items-start gap-1.5 rounded-lg text-left focus-visible:outline-2 focus-visible:outline-ring"
              >
                <span
                  aria-hidden="true"
                  className="grid grid-flow-col grid-rows-[repeat(3,auto)] gap-0.5 transition-opacity group-aria-[pressed=false]:opacity-20 group-aria-[pressed=false]:grayscale md:grid-rows-[repeat(4,auto)]"
                  style={{ color: `var(--state-${state})` }}
                >
                  {members.map((item) => (
                    <AircraftGlyph key={item.registration} kind={aircraftKind(item.aircraftIcao)} size={11} />
                  ))}
                </span>
                <span className="flex items-baseline gap-1 group-aria-[pressed=false]:opacity-50">
                  <span className="text-lg font-black tabular-nums leading-none text-foreground">{members.length}</span>
                  <span className="text-xs font-semibold text-muted-foreground">{STATES[state]}</span>
                </span>
              </button>
            );
          })}
        </div>
      )}

      {view === "mine" && data && !card && !listOpen && (
        <section
          aria-label="My flights"
          className="absolute inset-x-2 bottom-2 z-10 max-h-[36%] space-y-2 overflow-y-auto [scrollbar-width:none] md:inset-x-auto md:bottom-10 md:right-7 md:top-24 md:max-h-[calc(100%-8.5rem)] md:w-80"
        >
          {/* What is in the air comes first, then aircraft already flown and handed back. */}
          {bookingCards(true)}
          {/* Its own box: the gap between cards has to close along with the card. */}
          <div className="!mt-0">
            <AnimatePresence initial={false}>
              {unbooked.map(({ registration, flights }) => {
                const aircraft = data.find((item) => item.registration === registration);
                return (
                  <CompletedAircraft
                    key={registration}
                    registration={registration}
                    photo={aircraft && aircraftPhoto(aircraft.aircraftIcao, aircraft.liveryName, aircraft.aircraftName)}
                    compact
                    className={cn(SURFACE, "mt-2")}
                  >
                    <CompletedRows flights={flights} onHide={completed.hide} />
                  </CompletedAircraft>
                );
              })}
            </AnimatePresence>
          </div>
          {bookingCards(false)}
          {completed.undoable && <HiddenFlightUndo flight={completed.undoable} onUndo={completed.undo} onDismiss={completed.dismiss} className={SURFACE} />}
          {completed.isError && <CompletedFlightsError className={SURFACE} onRetry={completed.refetch} />}
          {!booked.length && !completed.flights.length && (
            <div className={cn(SURFACE, "space-y-3 p-4 text-center")}>
              <p className="text-sm font-semibold">No booked flights</p>
              <Link to="/fleet" className={buttonVariants({ size: "sm", variant: "outline" })}>
                Book a flight
              </Link>
            </div>
          )}
        </section>
      )}

      {data && view !== "mine" && inside.length === 0 && (
        <p role="status" className={cn(SURFACE, "absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2 px-5 py-3 text-sm font-semibold")}>
          {view === "available" ? "No aircraft available" : "No aircraft"}
        </p>
      )}

      {hubOpen && hub && (
        <Sheet
          label={`${HUB.city} hub`}
          onClose={close}
          header={
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <QA title="Qatar" className="h-8 w-12 shrink-0 rounded-[4px] ring-1 ring-foreground/20" preserveAspectRatio="xMidYMid slice" />
              <div>
                <h2 className="text-xl font-black leading-none tracking-tight">{HUB.code}</h2>
                <p className="mt-1 text-xs font-semibold text-muted-foreground">{HUB.city} hub</p>
              </div>
            </div>
          }
        >
          {[
            { title: "Stopped nearby", items: hub.stopped },
            ...(["available", "waiting", "parked"] as const).map((state) => ({ title: STATES[state], items: hub.ground.filter((item) => stateOf(item) === state) })),
          ]
            .filter((section) => section.items.length > 0)
            .map((section) => (
              <section key={section.title} aria-label={section.title} className="mt-3">
                <h3 className="px-2 text-xs font-extrabold">
                  {section.title} <span className="tabular-nums text-muted-foreground">{section.items.length}</span>
                </h3>
                <ul className="mt-1">
                  {section.items.map((item) => (
                    <AircraftRow
                      key={item.registration}
                      item={item}
                      mine={mine.has(item.registration)}
                      note={item.state === "ground" ? "" : `from ${item.flights.find((flight) => flight.current)?.departure ?? ""}`}
                      onOpen={() => open(item.registration)}
                    />
                  ))}
                </ul>
              </section>
            ))}
        </Sheet>
      )}

      {!hubOpen && members.length > 1 && (
        <Sheet label={group!} onClose={close} header={<h2 className="flex-1 py-1.5 text-lg font-black tracking-tight">{group}</h2>}>
          <ul className="mt-1">
            {members.map((item) => (
              <AircraftRow key={item.registration} item={item} mine={mine.has(item.registration)} note={STATES[stateOf(item)]} onOpen={() => open(item.registration)} />
            ))}
          </ul>
        </Sheet>
      )}

      {card && !listOpen && <AircraftCard key={card.registration} item={card} onClose={close} />}

      {!data &&
        (fleet.isError ? (
          <div className={cn(SURFACE, "absolute left-1/2 top-1/2 z-20 -translate-x-1/2 -translate-y-1/2 space-y-3 p-6 text-center")}>
            <p className="text-sm font-semibold">The fleet could not be loaded.</p>
            <Button variant="outline" onClick={() => fleet.refetch()}>
              Retry
            </Button>
          </div>
        ) : (
          <Skeleton className="absolute inset-x-4 bottom-4 h-16 rounded-2xl md:w-96" />
        ))}
    </div>
  );
}
