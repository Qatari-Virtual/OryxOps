import * as React from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { RiAlertLine, RiArrowRightLine } from "@remixicon/react";

import { PilotAvatar } from "@/components/ops/PilotAvatar";
import { ShimmerInput } from "@/components/kokonut/shimmer-input";
import { Departure } from "@/components/ops/Departure";
import { Airport } from "@/components/ops/Airport";
import { LandingTimeline, aircraftPhoto, formatDuration } from "@/components/ops/FlightAssignment";
import { Page } from "@/components/layout/Page";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  useClaimAirframeMutation,
  openAircraft,
  useGetBookingLimitQuery,
  useGetLiveFleetQuery,
  useTakeOverFlightMutation,
  type OpenAircraft,
  type OpenTrip,
} from "@/store/api/fleetApi";

const FILTERS = ["All", "Available", "Queued", "Stopped"] as const;
type Filter = (typeof FILTERS)[number];

/** Queued: every trip on it starts after other pilots' flights. */
function stateOf(item: OpenAircraft): Exclude<Filter, "All"> {
  if (item.isStopped) return "Stopped";
  return item.trips.length > 0 && item.trips.every((trip) => trip.flightsAhead > 0) ? "Queued" : "Available";
}

function matches(item: OpenAircraft, needle: string): boolean {
  return [
    item.registration,
    item.aircraftIcao,
    item.aircraftName,
    ...item.trips.flatMap((trip) =>
      trip.legs.flatMap((leg) => [
        leg.departure,
        leg.arrival,
        leg.departureCity,
        leg.arrivalCity,
        leg.flightNumber,
      ]),
    ),
  ].some((value) => value?.toLowerCase().includes(needle));
}

/** The far airport: the turnaround of a rotation that comes back, else where it ends. */
function farCode({ legs }: OpenTrip): string {
  const last = legs[legs.length - 1];
  const comesBack = legs.length > 1 && last.arrival === legs[0].departure;
  return comesBack ? legs[Math.floor(legs.length / 2) - 1].arrival : last.arrival;
}

const tripId = (trip: OpenTrip) => trip.legs.map((leg) => leg.scheduleId).join("+");

/** The far airport, plus the flight number when two trips go to the same place. */
function tripLabel(trip: OpenTrip, trips: OpenTrip[]): string {
  const code = farCode(trip);
  const repeated = trips.filter((other) => farCode(other) === code).length > 1;
  return repeated ? `${code} ${trip.legs[0].flightNumber ?? ""}` : code;
}

/** More trips than this do not fit as tabs beside the picture. */
const MAX_TABS = 3;

/** How the server's refusal starts when the pilot holds too many aircraft (`LIMIT_REACHED`). */
const LIMIT_REACHED = "Booking limit reached";

function claimError(error: unknown, takeover: boolean): string {
  const { status, data } = error as { status?: unknown; data?: { detail?: unknown } };
  const detail = typeof data?.detail === "string" ? data.detail : "Try again shortly.";
  if (detail.startsWith(LIMIT_REACHED)) return detail;
  if (status === 409 && !takeover) return "Another pilot claimed it first.";
  return `It could not be claimed. ${detail}`;
}

/** The piece of the bracket beside one row: its stub, and its part of the line down the group. */
/** How long an aircraft has been stopped, in whole hours. */
function stoppedLabel(since: string | null, now: number): string {
  if (!since) return "Stopped";
  const hours = Math.floor((now - Date.parse(since)) / 3_600_000);
  return `Stopped ${hours < 1 ? "<1" : hours}h ago`;
}

function spine(index: number, count: number): string {
  const stub = "sm:after:absolute sm:after:left-full sm:after:top-1/2 sm:after:w-4 sm:after:border-t-2 sm:after:border-primary/40";
  if (count === 1) return "";
  const reach = index === 0 ? "sm:before:top-1/2 sm:before:bottom-0" : index === count - 1 ? "sm:before:top-0 sm:before:bottom-[calc(50%-2px)]" : "sm:before:inset-y-0";
  return `${stub} sm:before:absolute sm:before:left-[calc(100%+1rem)] sm:before:border-l-2 sm:before:border-primary/40 ${reach}`;
}

/** Every flight the claim takes, one under the other, all joined to the button. */
function TripRoute({
  trip,
  stopped,
  claiming,
  onClaim,
}: {
  trip: OpenTrip;
  stopped: boolean;
  claiming: boolean;
  onClaim: (scheduleIds: string[]) => void;
}) {
  const ids = trip.legs.flatMap((leg) => (leg.scheduleId ? [leg.scheduleId] : []));

  return (
    <div className="mt-1 flex flex-col pb-1 sm:flex-row sm:items-center md:pb-2">
      <ul aria-label="Legs" className={`min-w-0 flex-1 ${trip.legs.length > 1 ? "sm:mr-4" : "sm:mr-2"}`}>
        {trip.legs.map((leg, index) => (
          <li
            key={leg.scheduleId ?? index}
            // Phones: flight number and length sit between the airports.
            className={`relative grid grid-cols-[minmax(0,1fr)_5rem_minmax(0,1fr)] items-start gap-x-1.5 py-1.5 sm:items-center tabular-nums sm:grid-cols-[5rem_minmax(0,1fr)_auto_minmax(0,1fr)] sm:gap-x-4 sm:py-1 sm:pr-3 ${spine(index, trip.legs.length)}`}
          >
            <span className="col-start-2 row-start-1 text-center text-sm font-bold leading-[18px] text-foreground sm:col-start-1 sm:text-left sm:text-lg">
              {leg.flightNumber}
              <Departure at={leg.scheduledDeparture} className="block" />
            </span>
            <div className="col-start-1 row-span-2 row-start-1 min-w-0 sm:col-start-2 sm:row-span-1">
              <Airport size="compact" code={leg.departure} city={leg.departureCity} country={leg.departureCountry} />
            </div>
            {/* A stopped flight's route time would read as time left, so it is not shown. */}
            {stopped && leg.durationSeconds !== null ? (
              <span className="col-start-2 row-start-2 justify-self-center self-start sm:col-start-3 sm:row-start-1 sm:self-center w-20 sm:w-32">
                <LandingTimeline seconds={leg.durationSeconds} />
              </span>
            ) : (
              <span className="col-start-2 row-start-2 flex h-5 w-20 items-center justify-center gap-1 justify-self-center text-muted-foreground sm:col-start-3 sm:row-start-1 sm:h-auto sm:flex-col sm:gap-0">
                {!stopped && leg.durationSeconds !== null && (
                  <span className="whitespace-nowrap text-xs font-semibold sm:text-sm">
                    {formatDuration(leg.durationSeconds)}
                  </span>
                )}
                <RiArrowRightLine className="size-4" aria-label="to" />
              </span>
            )}
            <div className="col-start-3 row-span-2 row-start-1 flex min-w-0 justify-end sm:col-start-4 sm:row-span-1">
              <Airport size="compact" arrival code={leg.arrival} city={leg.arrivalCity} country={leg.arrivalCountry} />
            </div>
          </li>
        ))}
      </ul>
      {ids.length === trip.legs.length && (
        <div className="mt-1 flex shrink-0 items-center sm:mt-0 sm:self-center">
          {trip.legs.length > 1 && (
            <span className="hidden w-4 border-t-2 border-primary/40 sm:block" aria-hidden="true" />
          )}
          <Button size="sm" className="max-sm:w-full" disabled={claiming} onClick={() => onClaim(ids)}>
            {claiming ? "Claiming..." : "Claim"}
          </Button>
        </div>
      )}
    </div>
  );
}

function AircraftPanel({ item, target }: { item: OpenAircraft; target: boolean }) {
  const panel = React.useRef<HTMLElement>(null);
  React.useEffect(() => {
    if (!target) return;
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    panel.current?.scrollIntoView?.({ behavior: still ? "auto" : "smooth", block: "center" });
  }, [target]);
  const navigate = useNavigate();
  const [claim, claimState] = useClaimAirframeMutation();
  const [takeOver, takeOverState] = useTakeOverFlightMutation();
  const state = item.isStopped ? takeOverState : claimState;
  const [picked, setPicked] = React.useState("");
  const [now] = React.useState(Date.now);
  const photo = aircraftPhoto(item.aircraftIcao, item.liveryName, item.aircraftName);
  // A refresh can remove the picked trip.
  const trip = item.trips.find((option) => tripId(option) === picked) ?? item.trips[0];

  const handleClaim = async (scheduleIds: string[]) => {
    const result = item.isStopped
      ? await takeOver(item.registration)
      : await claim({ registration: item.registration, scheduleIds });
    if (!("error" in result)) navigate("/");
  };

  const type = item.aircraftName ?? item.aircraftIcao;
  const tabbed = item.trips.length > 1 && item.trips.length <= MAX_TABS;

  return (
    <article
      ref={panel}
      aria-label={item.registration}
      className={`relative border-t border-border py-4 md:rounded-2xl md:border-x md:bg-card md:px-3 md:pb-0 md:pt-2 ${target ? "rounded-2xl ring-2 ring-primary" : ""}`}
    >
      <Tabs variant="underline" value={tripId(trip)} onValueChange={setPicked}>
        <div className="flex items-stretch justify-between gap-3">
          <div className="flex min-w-0 flex-1 flex-col">
            <h2 className="whitespace-nowrap text-3xl font-black leading-none tracking-tight text-foreground sm:text-4xl">
              {item.registration}
            </h2>
            {item.isStopped && (
              <p className="mt-1.5 flex items-center gap-1 text-sm font-semibold text-amber-600 dark:text-amber-400">
                <RiAlertLine className="size-4" aria-hidden="true" />
                {stoppedLabel(item.stoppedSince, now)}
              </p>
            )}
            {item.lastPilot && (
              <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
                Last pilot
                <PilotAvatar url={item.lastPilotAvatarUrl} className="size-5" />
                <span className="min-w-0 truncate">{item.lastPilot}</span>
              </p>
            )}
            {trip.flightsAhead > 0 && (
              <p className="mt-1 text-sm font-semibold text-muted-foreground">
                {trip.flightsAhead === 1 ? "1 flight ahead" : `${trip.flightsAhead} flights ahead`}
              </p>
            )}
            {tabbed && (
              <TabsList aria-label="Trips" className="mt-auto h-8 max-w-full justify-start overflow-x-auto border-b-0">
                {item.trips.map((option) => (
                  <TabsTrigger key={tripId(option)} value={tripId(option)} className="px-1 py-1">
                    {tripLabel(option, item.trips)}
                  </TabsTrigger>
                ))}
              </TabsList>
            )}
          </div>
          {/* The type sits over the empty sky above the fuselage, so the picture can ride higher. */}
          <div className="relative w-1/2 shrink-0 sm:w-72">
            {type && (
              <p className={`text-sm font-semibold leading-tight text-muted-foreground ${photo ? "text-center sm:absolute sm:inset-x-0 sm:top-0 sm:z-10" : "text-right"}`}>
                {type}
              </p>
            )}
            {photo && (
              // The type is already written beside the picture.
              <img src={photo} alt="" loading="lazy" className="-mt-1 w-full drop-shadow-md" />
            )}
          </div>
        </div>

        {item.trips.length > MAX_TABS && (
          <Select value={tripId(trip)} onValueChange={setPicked}>
            <SelectTrigger aria-label="Route" className="mt-2 h-9 text-sm font-semibold sm:w-64">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {item.trips.map((option) => {
                const far = farCode(option);
                const city = option.legs.find((leg) => leg.arrival === far)?.arrivalCity;
                return (
                  <SelectItem key={tripId(option)} value={tripId(option)}>
                    {[tripLabel(option, item.trips), city].filter(Boolean).join(" \u00b7 ")}
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>
        )}

        {state.isError && (
          <p role="alert" className="mt-2 text-sm font-medium text-destructive">
            {claimError(state.error, item.isStopped)}
          </p>
        )}

        {!tabbed ? (
          <TripRoute trip={trip} stopped={item.isStopped} claiming={state.isLoading} onClaim={handleClaim} />
        ) : (
          <TabsContent value={tripId(trip)} className="mt-0">
            <TripRoute trip={trip} stopped={item.isStopped} claiming={state.isLoading} onClaim={handleClaim} />
          </TabsContent>
        )}
      </Tabs>
    </article>
  );
}

/** How many aircraft the pilot holds, and which once no more can be claimed. */
function BookingLimit() {
  const { data } = useGetBookingLimitQuery(undefined, {
    pollingInterval: 60_000,
    refetchOnMountOrArgChange: true,
  });
  // Only information: without it the page still works and the server still checks.
  if (!data) return null;
  const { limit, held } = data;
  if (held.length < limit) {
    return (
      <p className="text-sm font-semibold tabular-nums text-muted-foreground">
        {held.length} of {limit} aircraft booked
      </p>
    );
  }
  return (
    <p className="flex items-start gap-1 text-sm font-semibold tabular-nums text-amber-600 dark:text-amber-400">
      <RiAlertLine className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>
        {held.length} of {limit} aircraft booked: {held.join(", ")}. Fly or release one to claim another.
      </span>
    </p>
  );
}

export default function Fleet() {
  const fleet = useGetLiveFleetQuery(undefined, {
    pollingInterval: 60_000,
    refetchOnMountOrArgChange: true,
  });
  const [filter, setFilter] = React.useState<Filter>("All");
  const [search, setSearch] = React.useState("");
  // Set by Live Fleet's claim link.
  const [params] = useSearchParams();
  const wanted = params.get("aircraft");

  const all = React.useMemo(() => openAircraft(fleet.data ?? []), [fleet.data]);
  const inFilter = (item: OpenAircraft, key: Filter) => key === "All" || stateOf(item) === key;
  const needle = search.trim().toLowerCase();
  const shown = all.filter((item) => inFilter(item, filter) && (!needle || matches(item, needle)));

  return (
    <Page title="Available Fleet" className="space-y-4">
      <BookingLimit />

      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <Tabs variant="underline" value={filter} onValueChange={(value) => setFilter(value as Filter)} className="md:w-auto">
          <TabsList className="w-full justify-between md:w-auto md:justify-start">
            {FILTERS.map((key) => (
              <TabsTrigger key={key} value={key} className="gap-1 px-0 sm:gap-1.5 sm:px-1">
                {key}
                <span className="text-xs tabular-nums opacity-70">
                  {all.filter((item) => inFilter(item, key)).length}
                </span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <div className="md:w-72">
          <ShimmerInput
            aria-label="Search aircraft, airport or flight"
            placeholder="Search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onClear={() => setSearch("")}
          />
        </div>
      </div>

      {wanted && fleet.data && !fleet.isFetching && !all.some((item) => item.registration === wanted) && (
        <p role="status" className="text-sm font-semibold text-muted-foreground">
          {wanted} is no longer available
        </p>
      )}

      {fleet.data ? (
        shown.length > 0 ? (
          <div className="space-y-0 md:space-y-4">
            {shown.map((item) => (
              <AircraftPanel key={item.registration} item={item} target={item.registration === wanted} />
            ))}
          </div>
        ) : (
          <p className="py-10 text-center text-sm font-semibold text-muted-foreground">
            {all.length === 0 ? "No aircraft available" : "No aircraft match"}
          </p>
        )
      ) : fleet.isError ? (
        <Card className="space-y-3 p-6 text-center">
          <p className="text-sm font-semibold text-foreground">The fleet could not be loaded.</p>
          <Button variant="outline" onClick={() => fleet.refetch()}>
            Retry
          </Button>
        </Card>
      ) : (
        <Skeleton className="h-80 w-full rounded-2xl" />
      )}
    </Page>
  );
}
