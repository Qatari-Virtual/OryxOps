import * as React from "react";
import {
  RiAlertLine,
  RiArrowRightDownLine,
  RiArrowRightLine,
  RiArrowRightUpLine,
  RiExternalLinkLine,
  RiFlightLandLine,
  RiFlightTakeoffLine,
  RiPlaneFill,
} from "@remixicon/react";

import type { FlightStatus } from "@/components/ui/status-pill";
import { Departure } from "@/components/ops/Departure";
import { Airport } from "@/components/ops/Airport";
import type { FleetAircraft } from "@/store/api/fleetApi";
import type { AssignedLeg, CurrentAssignment } from "@/types/ops";

const PHOTOS = import.meta.glob<string>("../../assets/aircraft-photos/*.webp", {
  eager: true,
  query: "?url",
  import: "default",
});

/** Side views. Most are Qatar paint, so other airlines get none. */
export function aircraftPhoto(
  type: string | null,
  livery: string | null,
  name?: string | null
): string | undefined {
  // Crew Center's newer 787-9 entries are told apart by name, so the name decides.
  if (name?.includes("787-9")) type = "B789";
  if (!type) return undefined;
  if (type !== "CL35" && livery && !/generic|qatar|amiri|retro/i.test(livery))
    return undefined;

  const retro = type === "B77W" && /retro/i.test(livery ?? "");
  const freighter =
    type === "A33F" ||
    type === "A332F" ||
    (type === "A332" && /cargo/i.test(livery ?? ""));
  const file = retro ? "B77W-retro" : freighter ? "A332F" : type;
  return PHOTOS[`../../assets/aircraft-photos/${file}.webp`];
}

export interface LegStatus {
  status: FlightStatus;
  statusLabel: string;
  /** Percent of the route flown, when airborne and known. */
  progress?: number | null;
}

export interface FlightAssignmentProps {
  assignment: CurrentAssignment;
  /** Same order as `assignment.legs`. */
  statuses: LegStatus[];
  /** Pre-filled into SimBrief. */
  callsign: string;
  /** Fly the aircraft in from the right when it mounts. */
  flyIn?: boolean;
}

export function formatDuration(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(
    2,
    "0"
  )}m`;
}

/** Estimates from the route time alone; see docs/design-system-spec.md §4.4. */
export function flightPhases(seconds: number) {
  const total = Math.round(seconds / 60);
  const climb = Math.min(25, Math.round(total * 0.25));
  const descent = Math.min(30, Math.round(total * 0.3));
  return {
    climb,
    autopilot: total - climb - descent,
    topOfDescent: total - descent,
  };
}

function shortDuration(minutes: number): string {
  return minutes < 60 ? `${minutes}m` : formatDuration(minutes * 60);
}

/** Crew Center's route search, with only the two airports filled in. */
function crewRouteUrl(leg: AssignedLeg): string {
  const params = new URLSearchParams({
    dep: leg.departure,
    arr: leg.arrival,
    fltnum: "",
    aircraft: "",
    duration: "",
    sortby: "fltnum_asc",
  });
  return `https://crew.qatarivirtual.com/routes/search?${params}`;
}

/** The same URLs Oryxie sends (services/simbrief_service.py). */
function simbriefUrl(leg: AssignedLeg, type: string, callsign: string): string {
  const params = new URLSearchParams({
    orig: leg.departure,
    dest: leg.arrival,
    type,
    callsign: callsign.toUpperCase(),
    airline: "QRV",
  });
  return `https://www.simbrief.com/system/dispatch.php?${params}`;
}

function flightAwareUrl(leg: AssignedLeg): string {
  const params = new URLSearchParams({
    origin: leg.departure,
    destination: leg.arrival,
  });
  return `https://www.flightaware.com/live/findflight?${params}`;
}

const clock = (ms: number) => `${new Date(ms).toISOString().slice(11, 16)}z`;

/** Milliseconds to the current flight's top of descent and arrival, both estimated as on the timeline. */
export function timeAhead(item: FleetAircraft): { tod: number; arrival: number } | null {
  const flight = item.state === "flying" ? item.flights.find((option) => option.current) : undefined;
  if (!flight || flight.durationSeconds === null || flight.progressPercent === null) return null;
  const flown = (flight.progressPercent / 100) * flight.durationSeconds;
  return {
    tod: (flightPhases(flight.durationSeconds).topOfDescent * 60 - flown) * 1000,
    arrival: (flight.durationSeconds - flown) * 1000,
  };
}

/** Re-renders the in-flight times as the clock moves. */
export function useNow() {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(interval);
  }, []);
  return now;
}

/** See docs/design-system-spec.md §4.4, "In flight". Null when nothing anchors the clock. */
function flightClock(
  seconds: number,
  now: number,
  takeoffAt?: string | null,
  progress?: number | null,
) {
  const real = takeoffAt ? Date.parse(takeoffAt) : NaN;
  const estimated = Number.isNaN(real);
  if (estimated && progress == null) return null;

  const departure = estimated ? now - ((progress as number) / 100) * seconds * 1000 : real;
  const arrival = departure + seconds * 1000;
  return {
    departure,
    topOfDescent: departure + flightPhases(seconds).topOfDescent * 60_000,
    arrival,
    minutesLeft: Math.max(0, Math.round((arrival - now) / 60_000)),
  };
}

/** Distance flown, drawn on the time bar, so it is an approximation of the time position. */
function ProgressMarker({ percent }: { percent: number }) {
  const clamped = Math.min(100, Math.max(0, percent));
  return (
    <span
      role="img"
      aria-label={`${Math.round(clamped)}% of the route flown`}
      className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-card p-0.5 text-emerald-600 shadow ring-1 ring-emerald-500 dark:text-emerald-400"
      style={{ left: `${clamped}%` }}
    >
      <RiPlaneFill className="size-4 rotate-90" aria-hidden="true" />
    </span>
  );
}

/** The same bar for a flight left at its top of descent: only the landing is still to fly. */
export function LandingTimeline({ seconds }: { seconds: number }) {
  const { topOfDescent } = flightPhases(seconds);
  const toLand = shortDuration(Math.round(seconds / 60) - topOfDescent);

  return (
    <div className="min-w-0 space-y-2 pt-2 text-center">
      {/* Not to scale: a long flight's descent would be too short to see. */}
      <div className="relative flex h-1.5 gap-0.5" aria-hidden="true">
        <span className="basis-0 grow-[7] rounded-full bg-muted-foreground/25" />
        <span className="basis-0 grow-[3] rounded-full bg-amber-500" />
        <span className="absolute left-[70%] top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-card p-0.5 text-amber-600 shadow ring-1 ring-amber-500">
          <RiPlaneFill className="size-4 rotate-90" />
        </span>
      </div>
      <p className="flex items-center justify-center gap-0.5 whitespace-nowrap text-xs font-semibold tabular-nums text-amber-600 sm:justify-end sm:gap-1 dark:text-amber-400">
        <RiArrowRightDownLine className="size-4" aria-hidden="true" />
        {toLand} to land
      </p>
    </div>
  );
}

export function Timeline({
  seconds,
  progress,
  airborne,
  takeoffAt,
}: {
  seconds: number | null;
  progress?: number | null;
  airborne: boolean;
  takeoffAt?: string | null;
}) {
  const now = useNow();
  if (seconds === null) {
    return (
      <RiArrowRightLine
        className="mx-auto size-6 text-primary"
        aria-hidden="true"
      />
    );
  }

  const { climb, autopilot, topOfDescent } = flightPhases(seconds);
  const total = Math.round(seconds / 60);
  const phases = [
    {
      name: "Climb",
      value: shortDuration(climb),
      minutes: climb,
      bar: "bg-primary/30",
      text: "text-foreground",
      Icon: RiArrowRightUpLine,
    },
    {
      name: "AP+",
      value: shortDuration(autopilot),
      minutes: autopilot,
      bar: "bg-primary",
      text: "text-foreground",
      Icon: null,
    },
    {
      name: "TOD",
      value: `at ${shortDuration(topOfDescent)}`,
      minutes: total - topOfDescent,
      bar: "bg-amber-500",
      text: "text-amber-600 dark:text-amber-400",
      Icon: RiArrowRightDownLine,
    },
  ];

  const live = airborne ? flightClock(seconds, now, takeoffAt, progress) : null;
  const times = live && [
    { name: "Departed", at: live.departure, Icon: RiFlightTakeoffLine, text: "text-foreground" },
    {
      name: "TOD",
      at: live.topOfDescent,
      Icon: RiArrowRightDownLine,
      text: "text-amber-600 dark:text-amber-400",
    },
    { name: "Arrival", at: live.arrival, Icon: RiFlightLandLine, text: "text-foreground" },
  ];

  return (
    <div className="min-w-0 space-y-1">
      <p className="text-center text-base font-semibold leading-6 tabular-nums text-foreground">
        {live ? (
          <>
            Now {clock(now)}
            <span className="ml-2 font-normal text-muted-foreground">
              {shortDuration(live.minutesLeft)} left
            </span>
          </>
        ) : (
          <>
            <span className="sr-only">Route duration</span>
            {formatDuration(seconds)}
          </>
        )}
      </p>

      {/* Segment widths are proportional to their time. */}
      <div className="relative">
        <div
          data-testid="timeline-bar"
          className="flex h-1.5 gap-0.5"
          aria-hidden="true"
        >
          {phases.map((phase) => (
            <span
              key={phase.name}
              data-phase={phase.name}
              className={`min-w-1.5 basis-0 rounded-full ${phase.bar}`}
              style={{ flexGrow: phase.minutes }}
            />
          ))}
        </div>
        {progress != null && (
          <>
            <span
              data-testid="timeline-flown"
              aria-hidden="true"
              className="absolute inset-y-0 left-0 rounded-full bg-emerald-500"
              style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
            />
            <ProgressMarker percent={progress} />
          </>
        )}
      </div>

      {times ? (
        <ol aria-label="Flight times" className="flex justify-between gap-x-2 text-xs tabular-nums">
          {times.map((time) => (
            <li key={time.name} className={`flex items-center gap-1 ${time.text}`}>
              <time.Icon className="size-4" aria-hidden="true" />
              <span className="sr-only">{time.name}</span>
              <span className="whitespace-nowrap font-semibold">
                {clock(time.at)}
              </span>
            </li>
          ))}
        </ol>
      ) : (
      <ol
        aria-label="Flight timeline"
        className="flex flex-wrap justify-between gap-x-2 text-xs tabular-nums"
      >
        {/* Climb and descent are arrows; their names stay for screen readers. */}
        {phases.map((phase) => (
          <li key={phase.name} className="flex items-center gap-1">
            {phase.Icon ? (
              <>
                <phase.Icon
                  className={`size-4 ${phase.text}`}
                  aria-hidden="true"
                />
                <span className="sr-only">{phase.name}</span>
              </>
            ) : (
              <span className="text-muted-foreground">{phase.name}</span>
            )}
            <span className={`whitespace-nowrap font-semibold ${phase.text}`}>
              {phase.value}
            </span>
          </li>
        ))}
      </ol>
      )}
    </div>
  );
}

/** Nothing while a leg is merely scheduled; plain text once something is happening. */
function LegState({ status, statusLabel }: LegStatus) {
  if (status === "parked") return null;

  const stopped = status === "stopped";
  const Icon = stopped ? RiAlertLine : RiFlightTakeoffLine;

  return (
    <p
      role="status"
      aria-label={statusLabel}
      className={`flex items-center gap-1.5 text-sm font-semibold ${
        stopped ? "text-destructive" : "text-primary"
      }`}
    >
      <Icon className="size-4" aria-hidden="true" />
      {/* Icon only on phones for Airborne: the plane on the timeline says it too. */}
      <span className={stopped ? undefined : "sr-only sm:not-sr-only"}>{statusLabel}</span>
    </p>
  );
}

function ExternalLink({
  href,
  children,
}: {
  href: string;
  children: React.ReactNode;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1.5 rounded-sm text-sm font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {children}
      <RiExternalLinkLine className="size-3.5" aria-hidden="true" />
    </a>
  );
}

export function FlightAssignment({
  assignment,
  statuses,
  callsign,
  flyIn = false,
}: FlightAssignmentProps) {
  const { registration, aircraftIcao, aircraftName, liveryName, legs } =
    assignment;
  const type = aircraftIcao && aircraftIcao !== "XXXX" ? aircraftIcao : null;
  const photo = aircraftPhoto(type, liveryName, aircraftName);
  const airborne = statuses.some((leg) => leg.status === "airborne");

  return (
    <section aria-label="Current assignment" className="-mt-3 space-y-4">
      {/* Not a <header>: style.css paints every header as a card. */}
      {/* overflow-x-clip keeps the fly-in from adding a horizontal scrollbar. */}
      <div className="flex flex-col overflow-x-clip px-1 sm:gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div className="shrink-0">
          <h2 className="whitespace-nowrap text-center text-[23.5vw] font-black leading-none tracking-tight text-foreground sm:text-left sm:text-5xl sm:tracking-wider lg:text-7xl">
            {registration}
          </h2>
        </div>
        {photo && (
          <div
            className={`relative isolate w-full min-w-0 max-w-md -mt-[14vw] sm:mt-0 lg:-mt-10 ${
              flyIn ? "animate-fly-in" : ""
            }`}
          >
            {/* Behind the picture, from under the wing towards the tail. */}
            {airborne && (
              <div
                data-testid="contrails"
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 -z-10 text-sky-400"
              >
                <span className="contrail top-[74%] left-[44%] w-[66%]" />
                <span className="contrail top-[86%] left-[38%] w-[58%] [animation-delay:-0.7s]" />
              </div>
            )}
            <img
              src={photo}
              alt={aircraftName ?? type ?? ""}
              className="w-full drop-shadow-lg"
            />
          </div>
        )}
      </div>

      {legs.map((leg, index) => (
        <div
          key={leg.scheduleId ?? index}
          role="group"
          aria-label={`Leg ${index + 1}`}
          className="relative border-t border-border py-3 md:rounded-2xl md:border-x md:bg-card md:px-3 md:pb-2 md:pt-1.5"
        >
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <a
              href={crewRouteUrl(leg)}
              target="_blank"
              rel="noreferrer"
              title="Find this route in Crew Center"
              className="inline-flex items-center gap-1.5 rounded-sm text-lg font-bold tracking-tight text-foreground hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {leg.callsign}
              <RiExternalLinkLine
                className="size-4 text-muted-foreground"
                aria-hidden="true"
              />
            </a>
            {statuses[index] && <LegState {...statuses[index]} />}
            <Departure at={leg.scheduledDeparture} />
            <div className="ml-auto flex gap-x-4">
              {type && (
                <ExternalLink href={simbriefUrl(leg, type, callsign)}>
                  SimBrief
                </ExternalLink>
              )}
              <ExternalLink href={flightAwareUrl(leg)}>
                FlightAware
              </ExternalLink>
            </div>
          </div>

          <div className="mt-2 grid grid-cols-2 items-center gap-x-3 md:mt-1.5 md:grid-cols-[auto_minmax(0,1fr)_auto] md:items-end md:gap-6">
            <Airport
              code={leg.departure}
              city={leg.departureCity}
              country={leg.departureCountry}
            />
            {/* Below both airports on phones, between them from md up. */}
            <div className="order-last col-span-2 -mt-2 min-w-0 md:mt-0 md:order-none md:col-span-1 md:pb-2">
              {statuses[index]?.status === "stopped" && leg.durationSeconds !== null ? (
                <LandingTimeline seconds={leg.durationSeconds} />
              ) : (
                <Timeline
                  seconds={leg.durationSeconds}
                  progress={statuses[index]?.progress}
                  airborne={statuses[index]?.status === "airborne"}
                  takeoffAt={leg.takeoffAt}
                />
              )}
            </div>
            <Airport
              code={leg.arrival}
              city={leg.arrivalCity}
              country={leg.arrivalCountry}
              arrival
            />
          </div>
        </div>
      ))}
    </section>
  );
}
