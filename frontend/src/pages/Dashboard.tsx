import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  RiAddLine,
  RiAlertLine,
  RiArrowRightLine,
  RiFlightTakeoffLine,
  RiLockUnlockLine,
  RiPlaneLine,
  RiTimeLine,
} from "@remixicon/react";
import { BentoCard, BentoGrid } from "@/components/kokonut/bento-grid";
import { HoldToConfirmButton } from "@/components/kokonut/hold-to-confirm";
import { OperationalGuardBanner } from "@/components/ops/OperationalGuardBanner";
import {
  SelfAssignmentCard,
  type SelfAssignment,
  type SelfAssignmentLeg,
} from "@/components/ops/SelfAssignmentCard";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { FlightStatus } from "@/components/ui/status-pill";
import { cn } from "@/lib/utils";
import type { ActiveBooking, GuardAlert, LegStatus, RouteLeg } from "@/types/ops";
import { useGetPilotBookingsQuery } from "../store/api/bookingsApi";
import {
  useGetAirframesQuery,
  useGetAvailableFleetCountQuery,
  useReleaseAirframeMutation,
} from "../store/api/fleetApi";
import { useGetGuardAlertsQuery } from "../store/api/guardsApi";
import { useGetActiveFlightCountQuery } from "../store/api/telemetryApi";
import { useAppSelector } from "../store/hooks";

const LIVE = { pollingInterval: 60_000, refetchOnMountOrArgChange: true };
// Slower: every GET /bookings also reconciles payouts for the whole airline.
const BOOKINGS = { pollingInterval: 300_000, refetchOnMountOrArgChange: true };

const UTC_FORMAT = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "UTC",
});

const LEG_STATUS: Record<LegStatus, { status: FlightStatus; statusLabel: string }> = {
  booked: { status: "parked", statusLabel: "Booked" },
  dispatched: { status: "radar", statusLabel: "Dispatched" },
  airborne: { status: "airborne", statusLabel: "Airborne" },
  arrived: { status: "parked", statusLabel: "Arrived" },
};

function getRank(grade: number | null | undefined): string {
  if (grade == null) return "Pilot";
  if (grade >= 4) return "Captain";
  if (grade >= 2) return "First Officer";
  return "Pilot";
}

function formatUtc(iso: string | null): string {
  return iso ? `${UTC_FORMAT.format(new Date(iso))} UTC` : "—";
}

function toCardLeg(leg: RouteLeg): SelfAssignmentLeg {
  return {
    flightNumber: leg.flightNumber,
    departure: leg.departure,
    arrival: leg.arrival,
    std: formatUtc(leg.scheduledDeparture),
    sta: formatUtc(leg.scheduledArrival),
    ...LEG_STATUS[leg.status ?? "booked"],
  };
}

/** OryxGate may format registrations without the dash. */
function sameRegistration(a: string, b: string): boolean {
  const normalize = (value: string) => value.replace(/[^a-z0-9]/gi, "").toUpperCase();
  return normalize(a) === normalize(b);
}

function isAwaitingTakeoff(booking: ActiveBooking): boolean {
  return booking.legs.every((leg) => leg.status === "booked");
}

function getReleaseError(error: unknown): string {
  const detail = (error as { data?: { detail?: unknown } } | undefined)?.data?.detail;
  const message = "The aircraft could not be released.";
  return typeof detail === "string" ? `${message} ${detail}` : `${message} Try again shortly.`;
}

function findGuardAlert(
  alerts: GuardAlert[],
  registration: string,
  pilotId: number | undefined,
  booking: ActiveBooking | null,
): GuardAlert | undefined {
  const own = alerts.filter(
    (alert) =>
      sameRegistration(alert.registration, registration) &&
      (alert.pilotId === null || alert.pilotId === pilotId),
  );
  // The takeoff alert opens at booking time and is not closed by the takeoff itself.
  const awaitingTakeoff = booking !== null && isAwaitingTakeoff(booking);
  return (
    own.find((alert) => alert.type === "stopped_at_tod") ??
    (awaitingTakeoff
      ? own.find((alert) => alert.type === "takeoff_deadline_expired")
      : undefined)
  );
}

function ActionLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className={cn(buttonVariants(), "h-11 w-full sm:w-auto")}>
      {children}
    </Link>
  );
}

interface SummaryQuery {
  data?: number;
  isError: boolean;
}

function SummaryValue({ data, isError }: SummaryQuery) {
  if (data !== undefined) return data.toLocaleString("en-US");
  return isError ? "—" : <Skeleton className="h-8 w-16" />;
}

export default function Dashboard() {
  const user = useAppSelector((state) => state.auth.user);

  const bookings = useGetPilotBookingsQuery(user?.id ?? 0, { ...BOOKINGS, skip: !user });
  const airframes = useGetAirframesQuery(undefined, { refetchOnMountOrArgChange: true });
  const guardAlerts = useGetGuardAlertsQuery(undefined, LIVE);
  const activeFlights = useGetActiveFlightCountQuery(undefined, LIVE);
  const availableFleet = useGetAvailableFleetCountQuery(undefined, LIVE);
  const [releaseAirframe, release] = useReleaseAirframeMutation();

  const booking = bookings.data?.activeBooking ?? null;
  const airframe = airframes.data?.find((candidate) =>
    booking
      ? candidate.registration === booking.registration
      : candidate.currentPilotId != null && candidate.currentPilotId === user?.id,
  );
  const registration = booking?.registration ?? airframe?.registration;

  const assignment: SelfAssignment | null = registration
    ? {
        registration,
        aircraft: airframe?.aircraftName ?? booking?.aircraftName ?? "Unknown type",
        homeBase: airframe?.homeBase ?? null,
        legs: booking?.legs.map(toCardLeg) ?? [],
        takeoffDeadlineAt:
          booking?.legs.length === 2 && isAwaitingTakeoff(booking)
            ? booking.takeoffDeadlineAt
            : null,
      }
    : null;

  // Without a booking, only the airframe list can tell "claimed" from "unassigned".
  const failed =
    (bookings.isError && !bookings.data) ||
    (!booking && airframes.isError && !airframes.data);
  const loading = !bookings.data || (!booking && !airframes.data);

  const alert =
    registration && guardAlerts.data
      ? findGuardAlert(guardAlerts.data, registration, user?.id, booking)
      : undefined;

  const retry = () => {
    void bookings.refetch();
    void airframes.refetch();
  };

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 px-4 py-6 text-foreground sm:px-6 sm:py-8">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">My Flight</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Your aircraft, your next departure and anything that needs attention.
        </p>
      </div>

      {alert && (
        <OperationalGuardBanner
          key={alert.alertId}
          alertType={
            alert.type === "takeoff_deadline_expired" ? alert.type : "stopped_at_tod"
          }
          aircraftRegistration={alert.registration}
          stoppedMinutes={null}
          escalationSecondsRemaining={alert.secondsRemaining}
        />
      )}

      {failed ? (
        <Card className="flex flex-col items-center gap-3 px-4 py-10 text-center">
          <RiAlertLine className="size-6 text-muted-foreground" aria-hidden="true" />
          <p className="text-sm font-semibold">Your assignment could not be loaded</p>
          <Button
            variant="outline"
            onClick={retry}
            loading={bookings.isFetching || airframes.isFetching}
          >
            Try Again
          </Button>
        </Card>
      ) : loading ? (
        <div role="status" aria-label="Loading your assignment">
          <Skeleton className="h-96 w-full rounded-2xl" />
        </div>
      ) : (
        <SelfAssignmentCard
          pilot={{
            callsign: user?.callsign ?? "",
            rank: getRank(user?.grade),
            totalFlightHours: `${bookings.data?.flightHours.toLocaleString("en-US")} hours`,
            status: undefined,
          }}
          assignment={assignment}
          actions={
            !assignment || !user ? (
              <ActionLink to="/fleet">
                Find Available Aircraft
                <RiArrowRightLine aria-hidden="true" />
              </ActionLink>
            ) : (
              <>
                <ActionLink to="/bookings">
                  {booking ? (
                    <>
                      View Booking
                      <RiArrowRightLine aria-hidden="true" />
                    </>
                  ) : (
                    <>
                      <RiAddLine aria-hidden="true" />
                      Book Route
                    </>
                  )}
                </ActionLink>
                <HoldToConfirmButton
                  duration={1500}
                  disabled={release.isLoading}
                  onConfirm={() =>
                    void releaseAirframe({
                      registration: assignment.registration,
                      pilotId: user.id,
                    })
                  }
                  className="w-full border-destructive/40 text-destructive hover:bg-destructive/5 sm:w-auto"
                >
                  <span className="inline-flex items-center gap-2">
                    <RiLockUnlockLine className="size-4" aria-hidden="true" />
                    {release.isLoading ? "Releasing..." : "Hold to Release Airframe"}
                  </span>
                </HoldToConfirmButton>
                {release.isError && (
                  <p role="alert" className="w-full text-sm font-medium text-destructive">
                    {getReleaseError(release.error)}
                  </p>
                )}
              </>
            )
          }
        />
      )}

      <section aria-label="Operational summary">
        <BentoGrid cols={3}>
          <BentoCard
            title="Flight hours"
            icon={<RiTimeLine size={18} aria-hidden="true" />}
            value={
              <SummaryValue data={bookings.data?.flightHours} isError={bookings.isError} />
            }
            description="From your completed flights"
          />
          <BentoCard
            title="Active flights"
            icon={<RiFlightTakeoffLine size={18} aria-hidden="true" />}
            value={<SummaryValue {...activeFlights} />}
            description="Qatari Virtual aircraft flying now"
          />
          <BentoCard
            title="Available fleet"
            icon={<RiPlaneLine size={18} aria-hidden="true" />}
            value={<SummaryValue {...availableFleet} />}
            description="Aircraft ready to claim"
          />
        </BentoGrid>
      </section>
    </div>
  );
}
