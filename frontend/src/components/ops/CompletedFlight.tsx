import * as React from "react";
import { RiAlertLine, RiArrowRightLine, RiCheckLine, RiFileList3Line } from "@remixicon/react";

import { Airport } from "@/components/ops/Airport";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useFilePirepMutation, useGetPirepFlightsQuery, type PirepFlight, type PirepPilot, type PirepResult } from "@/store/api/fleetApi";
import { cn } from "@/lib/utils";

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

const canFile = (flight: PirepFlight) => !flight.blocker && flight.pilots.some((pilot) => pilot.status === "ready");

/** The pilot's completed flights, those still to file first. */
export function useCompletedFlights() {
  const query = useGetPirepFlightsQuery(undefined, LOG_POLL);
  const all = query.data ?? [];
  const waiting = all.filter(canFile);
  return {
    flights: [...waiting, ...all.filter((flight) => !canFile(flight))],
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

/** A finished flight, with its PIREP button between the airports. */
export function CompletedFlight({ flight, className }: { flight: PirepFlight; className?: string }) {
  // The flight as it was when opened: filing refreshes the list behind the dialog.
  const [open, setOpen] = React.useState<PirepFlight | null>(null);
  const ready = flight.pilots.some((pilot) => pilot.status === "ready");
  const partner = flight.pilots.find((pilot) => !pilot.isYou);
  const label = `${flight.registration} ${flight.departure ?? "----"} to ${flight.arrival ?? "----"}`;

  return (
    <article aria-label={`Completed flight ${label}`} className={cn("p-3", className)}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="whitespace-nowrap text-xl font-black leading-none tracking-tight">{flight.registration}</span>
        <span className={cn("flex items-center gap-1 text-xs font-semibold", DONE)}>
          <RiCheckLine className="size-3.5" aria-hidden="true" />
          Completed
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
      <p className="mt-2 text-xs text-muted-foreground tabular-nums">
        {day(flight.date)} · {flight.totalTime}
        {partner && ` · with ${nameOf(partner)}`}
      </p>
      {flight.blocker && <p className={cn("mt-1 text-xs font-semibold", WARNING)}>{BLOCKERS[flight.blocker]}</p>}
      {open && <PirepDialog flight={open} onClose={() => setOpen(null)} />}
    </article>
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
