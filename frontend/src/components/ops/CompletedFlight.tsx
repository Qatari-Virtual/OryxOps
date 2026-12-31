import * as React from "react";
import { RiAlertLine, RiArrowRightLine, RiCheckLine, RiCloseLine, RiDeleteBinLine, RiFileList3Line } from "@remixicon/react";

import { Airport } from "@/components/ops/Airport";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useFilePirepMutation, useGetPirepFlightsQuery, type PirepFlight, type PirepPilot, type PirepResult } from "@/store/api/fleetApi";
import { cn } from "@/lib/utils";
import { useAppSelector } from "@/store/hooks";

const WARNING = "text-amber-700 dark:text-amber-400";
const DONE = "text-emerald-700 dark:text-emerald-400";

const MULTIPLIERS: Record<string, string> = { "200000": "2x", "150000": "1.5x" };
const BLOCKERS = {
  no_route: "The flight log has no route. Ask staff to add this PIREP.",
  no_flight_time: "The flight log has no flight time. Ask staff to add this PIREP.",
};
const RESULTS: Record<PirepResult["status"], string> = {
  filed: "Filed",
  already_filed: "Already filed",
  not_linked: "Not linked, not filed",
  failed: "Failed",
};

const nameOf = (pilot: PirepPilot) => [pilot.callsign, pilot.name].filter(Boolean).join(" ") || "Unlinked pilot";

const day = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

// The gateway keeps the flight log for five minutes.
const LOG_POLL = { pollingInterval: 300_000, refetchOnMountOrArgChange: true };

export const canFile = (flight: PirepFlight) => !flight.blocker && flight.pilots.some((pilot) => pilot.status === "ready");

// A sideways drag this far, in pixels, throws a card away.
const SWIPE_AWAY = 100;

function readHidden(key: string): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

/** The completed flights this pilot has put away, kept in the browser. */
function useHiddenFlights() {
  const pilotId = useAppSelector((state) => state.auth.user?.id);
  const key = `hidden_flights_${pilotId}`;
  const [hidden, setHidden] = React.useState(() => readHidden(key));
  const [undoable, setUndoable] = React.useState<PirepFlight | null>(null);
  const save = (ids: string[]) => {
    setHidden(ids);
    localStorage.setItem(key, JSON.stringify(ids));
  };
  const dismiss = React.useCallback(() => setUndoable(null), []);
  return {
    hidden,
    undoable,
    dismiss,
    // The log only goes back three days, so a short tail of IDs is plenty.
    hide: (flight: PirepFlight) => {
      save([...hidden, flight.flightId].slice(-100));
      setUndoable(flight);
    },
    undo: () => {
      save(hidden.filter((id) => id !== undoable?.flightId));
      setUndoable(null);
    },
  };
}

/** The pilot's completed flights that are not hidden, those still to file first. */
export function useCompletedFlights() {
  const query = useGetPirepFlightsQuery(undefined, LOG_POLL);
  const { hidden, undoable, hide, undo, dismiss } = useHiddenFlights();
  const all = (query.data ?? []).filter((flight) => !hidden.includes(flight.flightId));
  const waiting = all.filter(canFile);
  return {
    flights: [...waiting, ...all.filter((flight) => !canFile(flight))],
    hide,
    undoable,
    undo,
    dismiss,
    toFile: waiting.length,
    isLoading: query.isLoading,
    isError: query.isError,
    refetch: query.refetch,
  };
}

export function CompletedFlightsError({ onRetry, className }: { onRetry: () => void; className?: string }) {
  return (
    <div className={cn("flex items-center justify-between gap-2 p-3", className)}>
      <p className="text-xs font-semibold text-muted-foreground">Completed flights could not be loaded.</p>
      <Button variant="outline" size="sm" onClick={onRetry}>
        Retry
      </Button>
    </div>
  );
}

export function HiddenFlightUndo({
  flight,
  onUndo,
  onDismiss,
  className,
}: {
  flight: PirepFlight;
  onUndo: () => void;
  onDismiss: () => void;
  className?: string;
}) {
  React.useEffect(() => {
    const timer = window.setTimeout(onDismiss, UNDO_MS);
    return () => window.clearTimeout(timer);
  }, [flight, onDismiss]);
  return (
    <div role="status" className={cn("flex items-center justify-between gap-2 p-3", className)}>
      <p className="text-xs font-semibold text-muted-foreground">{flight.registration} hidden.</p>
      <Button variant="outline" size="sm" onClick={onUndo}>
        Undo
      </Button>
    </div>
  );
}

// How long a card takes to fly off or slide back; matches `duration-200`.
const SLIDE_MS = 200;
// How long Undo stays.
const UNDO_MS = 8000;
// Space between a swiped card and the one following it in, in pixels.
const SWIPE_GAP = 8;
const SLIDE = "transition-transform duration-200 ease-out motion-reduce:transition-none";

/** Follows a sideways finger, and calls `onAway` once a card thrown far enough has left. */
function useSwipeAway(onAway: () => void) {
  const start = React.useRef<{ x: number; y: number } | null>(null);
  // Also read on release, which can come before the last move has rendered.
  const distance = React.useRef(0);
  const leaving = React.useRef<number | undefined>(undefined);
  const [offset, setOffset] = React.useState(0);
  const [dragging, setDragging] = React.useState(false);
  // Which way the card last went: -1 left, 1 right, 0 at rest.
  const [side, setSide] = React.useState(0);
  React.useEffect(() => () => window.clearTimeout(leaving.current), []);

  const move = (x: number) => {
    distance.current = x;
    setOffset(x);
    if (x) setSide(Math.sign(x));
  };
  const release = () => {
    start.current = null;
    setDragging(false);
  };
  const cancel = () => {
    release();
    move(0);
  };
  return {
    offset,
    side,
    slide: dragging ? undefined : SLIDE,
    onSettled: () => {
      if (!offset) setSide(0);
    },
    handlers: {
      onTouchStart: (event: React.TouchEvent) => {
        const { clientX, clientY } = event.touches[0];
        start.current = event.touches.length === 1 ? { x: clientX, y: clientY } : null;
        setDragging(true);
      },
      onTouchMove: (event: React.TouchEvent) => {
        if (!start.current) return;
        const x = event.touches[0].clientX - start.current.x;
        const y = event.touches[0].clientY - start.current.y;
        // Mostly vertical is the page scrolling.
        move(Math.abs(x) > Math.abs(y) ? x : 0);
      },
      onTouchEnd: (event: React.TouchEvent<HTMLElement>) => {
        if (Math.abs(distance.current) < SWIPE_AWAY) return cancel();
        release();
        move(Math.sign(distance.current) * (event.currentTarget.offsetWidth || window.innerWidth));
        leaving.current = window.setTimeout(onAway, SLIDE_MS);
      },
      onTouchCancel: cancel,
    },
  };
}

/** A finished flight, under its aircraft, with its PIREP button between the airports. */
export function CompletedFlight({
  flight,
  onHide,
  className,
}: {
  flight: PirepFlight;
  onHide: (flight: PirepFlight) => void;
  className?: string;
}) {
  const swipe = useSwipeAway(() => onHide(flight));
  // The flight as it was when opened: filing refreshes the list behind the dialog.
  const [open, setOpen] = React.useState<PirepFlight | null>(null);
  const ready = flight.pilots.some((pilot) => pilot.status === "ready");
  const partner = flight.pilots.find((pilot) => !pilot.isYou);
  const label = `${flight.registration} ${flight.departure ?? "----"} to ${flight.arrival ?? "----"}`;

  return (
    <>
      <div className={cn("relative", swipe.side !== 0 && "overflow-hidden rounded-2xl")}>
        {/* Follows the card in from the side it is leaving behind. */}
        {swipe.side !== 0 && (
          <div
            aria-hidden="true"
            className={cn(
              "absolute inset-0 flex items-center rounded-2xl bg-destructive/15 text-destructive",
              swipe.side < 0 ? "justify-start" : "justify-end",
              swipe.slide,
            )}
            style={{ transform: `translateX(calc(${swipe.side * -100}% + ${swipe.offset - swipe.side * SWIPE_GAP}px))` }}
          >
            <span className="flex w-28 flex-col items-center gap-1 text-center text-xs font-semibold">
              <RiDeleteBinLine className="size-5" />
              Swipe to hide
            </span>
          </div>
        )}
        <article
          aria-label={`Completed flight ${label}`}
          className={cn("touch-pan-y p-3", swipe.slide, className)}
          style={swipe.offset ? { transform: `translateX(${swipe.offset}px)` } : undefined}
          onTransitionEnd={swipe.onSettled}
          {...swipe.handlers}
        >
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-sm font-bold tabular-nums">
              {day(flight.date)} · {flight.totalTime}
            </span>
            <span className={cn("flex items-center gap-1 text-xs font-semibold", DONE)}>
              <RiCheckLine className="size-3.5" aria-hidden="true" />
              Completed
              {/* Touch screens swipe instead; the button stays for screen readers and keyboards. */}
              <Button
                variant="ghost"
                size="icon"
                className="-my-1 size-6 text-muted-foreground pointer-coarse:sr-only"
                aria-label={`Hide ${flight.registration}`}
                title="Hide"
                onClick={() => onHide(flight)}
              >
                <RiCloseLine aria-hidden="true" />
              </Button>
            </span>
          </div>
          <div className="mt-2 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
            <Airport size="compact" code={flight.departure ?? "----"} city={flight.departureCity} country={flight.departureCountry} />
            {flight.blocker ? (
              <RiArrowRightLine className="size-4 text-muted-foreground" aria-hidden="true" />
            ) : ready ? (
              <Button size="sm" className="h-auto px-2.5 py-1.5" aria-label={`PIREP ${label}`} onClick={() => setOpen(flight)}>
                <span className="flex flex-col items-center text-xs">
                  <RiFileList3Line aria-hidden="true" />
                  PIREP
                </span>
              </Button>
            ) : (
              <span className="text-xs font-semibold text-muted-foreground">Filed</span>
            )}
            <Airport size="compact" arrival code={flight.arrival ?? "----"} city={flight.arrivalCity} country={flight.arrivalCountry} />
          </div>
          {partner && <p className="mt-2 text-xs text-muted-foreground">With {nameOf(partner)}</p>}
          {flight.blocker && <p className={cn("mt-1 text-xs font-semibold", WARNING)}>{BLOCKERS[flight.blocker]}</p>}
        </article>
      </div>
      {/* Outside the card, so a swipe on the dialog does not move it. */}
      {open && <PirepDialog flight={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function Warning({ children }: { children: React.ReactNode }) {
  return (
    <p className={cn("flex items-start gap-1.5 text-xs font-semibold", WARNING)}>
      <RiAlertLine className="size-4 shrink-0" aria-hidden="true" />
      {children}
    </p>
  );
}

/** What will be filed, and the one button that files it. */
function PirepDialog({ flight, onClose }: { flight: PirepFlight; onClose: () => void }) {
  const [file, { data: results, isLoading, error }] = useFilePirepMutation();
  const ready = flight.pilots.filter((pilot) => pilot.status === "ready").length;
  const detail = (error as { data?: { detail?: unknown } } | undefined)?.data?.detail;
  const rows: [string, string][] = [
    ["Flight number", flight.registration],
    ["Route", `${flight.departure} to ${flight.arrival}`],
    ["Date (UTC)", day(flight.date)],
    ["Flight time", flight.totalTime],
  ];

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      {/* The map behind closes its cards on any click; keep these to the dialog. */}
      <DialogContent data-card onClick={(event) => event.stopPropagation()}>
        <DialogHeader>
          <DialogTitle>PIREP {flight.registration}</DialogTitle>
          <DialogDescription className="sr-only">What will be filed for this flight</DialogDescription>
        </DialogHeader>

        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm tabular-nums">
          {rows.map(([term, value]) => (
            <React.Fragment key={term}>
              <dt className="text-muted-foreground">{term}</dt>
              <dd className="text-right font-semibold">{value}</dd>
            </React.Fragment>
          ))}
        </dl>

        <ul aria-label="Pilots" className="divide-y divide-border border-y border-border">
          {flight.pilots.map((pilot, index) => (
            <li key={index} className="flex items-baseline justify-between gap-3 py-2 text-sm">
              <span className="min-w-0 truncate font-semibold">
                {nameOf(pilot)}
                {pilot.isYou && <span className="text-muted-foreground"> (you)</span>}
              </span>
              <span className="shrink-0 tabular-nums">
                {pilot.status === "ready" ? (
                  <>
                    <span className="font-black">{pilot.flightTime}</span> at {MULTIPLIERS[pilot.multiplier] ?? pilot.multiplier}
                  </>
                ) : (
                  <span className="text-muted-foreground">
                    {pilot.status === "filed" ? "Already filed" : "Not linked, not filed"}
                  </span>
                )}
              </span>
            </li>
          ))}
        </ul>

        {!flight.liftCheckOk && <Warning>Lifts could not be checked, so the multiplier is 1.5x.</Warning>}
        {flight.pilots.some((pilot) => pilot.similarPirep) && (
          <Warning>A PIREP with this route and date already exists under another flight number.</Warning>
        )}
        {error && <Warning>{typeof detail === "string" ? detail : "The PIREP could not be filed."}</Warning>}

        {results && (
          <ul role="status" className="space-y-1 text-sm">
            {results.map((result, index) => (
              <li key={index} className={cn("font-semibold", result.status === "failed" ? WARNING : DONE)}>
                {result.callsign ?? "Unlinked pilot"}: {RESULTS[result.status]}
                {result.status === "failed" && result.message && ` (${result.message})`}
              </li>
            ))}
          </ul>
        )}

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose}>
            {results ? "Close" : "Cancel"}
          </Button>
          {(!results || results.some((result) => result.status === "failed")) && (
            <Button disabled={isLoading} onClick={() => file({ aircraftId: flight.aircraftId, flightId: flight.flightId })}>
              {isLoading ? "Filing" : results ? "Retry" : ready > 1 ? `File ${ready} PIREPs` : "File PIREP"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
