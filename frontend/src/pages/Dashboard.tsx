import * as React from "react";
import { Link } from "react-router-dom";
import { RiArrowRightLine } from "@remixicon/react";

import { CompletedFlight, CompletedFlightsError, HiddenFlightUndo, useCompletedFlights } from "@/components/ops/CompletedFlight";
import { FlightAssignment } from "@/components/ops/FlightAssignment";
import { SadOryx } from "@/components/ops/SadOryx";
import { ReleaseButton, TakeoffTimer } from "@/components/ops/TakeoffRelease";
import { Page } from "@/components/layout/Page";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useGetMyAssignmentQuery } from "@/store/api/fleetApi";
import { useGetGuardAlertsQuery } from "@/store/api/guardsApi";
import { useGetLiveTelemetryQuery, type NetworkFlight } from "@/store/api/telemetryApi";
import { useAppSelector } from "@/store/hooks";
import type { AssignedLeg, CurrentAssignment, GuardAlert } from "@/types/ops";

const POLL_MS = 30_000;
/** Shaped like leg panels: hairlines on phones, cards from md up. */
const PANEL = "border-t border-border px-1 md:rounded-2xl md:border md:bg-card md:px-3";

/** The guard alerts about this pilot, or about an aircraft they have booked. */
function pilotAlerts(alerts: GuardAlert[], pilotId: number, registrations: string[]): GuardAlert[] {
  return alerts.filter(
    (alert) =>
      (alert.type === "stopped_at_tod" || alert.type === "takeoff_deadline_expired") &&
      (alert.pilotId === pilotId ||
        (alert.pilotId === null && registrations.includes(alert.registration))),
  );
}

function getLegStatus(
  leg: AssignedLeg,
  index: number,
  current: CurrentAssignment,
  alert: GuardAlert | undefined,
  flights: NetworkFlight[],
) {
  const alerted =
    index === 0 && alert?.type === "stopped_at_tod" && alert.registration === current.registration;
  if (leg.stopped || alerted) {
    return { status: "stopped" as const, statusLabel: "Stopped at TOD" };
  }
  const flying = flights.find(
    (flight) =>
      flight.isActivelyFlying &&
      flight.registration === current.registration &&
      flight.destinationIcao === leg.arrival,
  );
  return flying
    ? {
        status: "airborne" as const,
        statusLabel: "Airborne",
        progress: flying.routeProgressPercent,
      }
    : { status: "parked" as const, statusLabel: "Scheduled" };
}

export default function Dashboard() {
  const user = useAppSelector((state) => state.auth.user);
  const pilotId: number = user?.id ?? 0;
  const options = { skip: !pilotId, refetchOnMountOrArgChange: true };

  const mine = useGetMyAssignmentQuery(pilotId, { ...options, pollingInterval: POLL_MS });
  // Only a first load flies the aircraft in; cached data and refetches do not.
  const [flyIn] = React.useState(() => mine.data === undefined);
  const network = useGetLiveTelemetryQuery(undefined, { pollingInterval: POLL_MS });
  const guards = useGetGuardAlertsQuery(undefined, { pollingInterval: POLL_MS });

  const completed = useCompletedFlights();
  const assignments = mine.data?.assignments ?? [];
  const alerts = pilotAlerts(
    guards.data ?? [],
    pilotId,
    assignments.map((item) => item.registration),
  );
  const booked = assignments.map((current) => {
    const alert = alerts.find((item) => item.registration === current.registration);
    const statuses = current.legs.map((leg, index) =>
      getLegStatus(leg, index, current, alert, network.data?.flights ?? []),
    );
    // Neither a countdown nor a release makes sense in flight.
    const airborne = statuses.some((leg) => leg.status === "airborne");
    // Stopped has taken off, but can still be released.
    const stopped = statuses.some((leg) => leg.status === "stopped");
    return { current, statuses, airborne, stopped };
  });

  return (
    <Page title="My Scheduled Flights">
      {(completed.flights.length > 0 || completed.undoable || completed.isError) && (
        <div className="mb-10 grid md:grid-cols-2 md:gap-3">
          {completed.flights.map((flight) => (
            <CompletedFlight key={flight.flightId} flight={flight} onHide={completed.hide} className={PANEL} />
          ))}
          {completed.undoable && <HiddenFlightUndo flight={completed.undoable} onUndo={completed.undo} className={PANEL} />}
          {completed.isError && <CompletedFlightsError className={PANEL} onRetry={completed.refetch} />}
        </div>
      )}
      {mine.data?.linked === false ? (
        <Card className="p-6 text-center">
          <p className="text-sm font-semibold text-foreground">
            Your account is not linked to Infinite Flight.
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Contact Qatari Virtual staff to link it, then your assignment will show here.
          </p>
        </Card>
      ) : mine.data !== undefined ? (
        booked.length > 0 ? (
          <div className="space-y-10">
            {booked.map(({ current, statuses, airborne, stopped }, index) => (
              <div key={current.registration} className="space-y-4">
                {current.takeoffDeadlineAt && current.legs.length >= 2 && !airborne && !stopped && (
                  <TakeoffTimer deadline={current.takeoffDeadlineAt} />
                )}
                <FlightAssignment
                  flyIn={flyIn}
                  assignment={current}
                  statuses={statuses}
                  callsign={user?.callsign ?? ""}
                />
                {/* Shaped like leg panels: hairlines on phones, cards from md up. */}
                <div className="grid md:grid-cols-[minmax(0,1fr)_auto] md:gap-3">
                  {index === booked.length - 1 && (
                    <Link
                      to="/fleet"
                      className="group flex items-center justify-between border-t border-border px-1 py-4 font-bold text-foreground transition-colors hover:text-primary md:rounded-2xl md:border md:bg-card md:px-3"
                    >
                      Book more flights
                      <RiArrowRightLine
                        className="size-5 text-primary transition-transform group-hover:translate-x-1"
                        aria-hidden="true"
                      />
                    </Link>
                  )}
                  {!airborne && <ReleaseButton registration={current.registration} pilotId={pilotId} />}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <Card className="flex flex-col items-center gap-3 p-8 text-center">
            <SadOryx />
            <p className="text-sm font-semibold text-foreground">No flights booked? Our oryx is heartbroken.</p>
            <Link to="/fleet" className={buttonVariants()}>
              Find Available Aircraft
            </Link>
          </Card>
        )
      ) : mine.isError ? (
        <Card className="space-y-3 p-6 text-center">
          <p className="text-sm font-semibold text-foreground">Your assignment could not be loaded.</p>
          <Button variant="outline" onClick={() => mine.refetch()}>
            Retry
          </Button>
        </Card>
      ) : (
        <Skeleton className="h-80 w-full rounded-2xl" />
      )}
    </Page>
  );
}
