import * as React from "react";
import { Link } from "react-router-dom";
import { RiAlertLine, RiArrowRightLine, RiCalendarScheduleLine } from "@remixicon/react";

import { ShimmerInput } from "@/components/kokonut/shimmer-input";
import { Airport } from "@/components/ops/Airport";
import { Page, Section, Stat } from "@/components/layout/Page";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import {
  STAFF_FLAGS,
  useGetStaffOperationsQuery,
  type StaffAircraft,
  type StaffFlag,
  type StaffLeg,
  type StaffTodayLeg,
} from "@/store/api/staffOpsApi";

const AMBER = "text-amber-600 dark:text-amber-400";
const EMERALD = "text-emerald-700 dark:text-emerald-400";

const FLAG_LABELS: Record<StaffFlag, string> = {
  stopped: "Stopped",
  chain_broken: "Chain broken",
  no_routes: "No routes",
  needs_bookings: "Needs bookings",
  few_routes: "Few routes",
};

const CATEGORIES = ["Widebody", "Narrowbody", "Cargo"] as const;

const UNKNOWN_TYPE = "Unknown type";

const typeOf = (item: StaffAircraft) => item.aircraftName ?? item.aircraftIcao ?? UNKNOWN_TYPE;

/** `14:05` from an ISO 8601 UTC instant. */
function utcClock(iso: string): string {
  const time = new Date(iso);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(time.getUTCHours())}:${pad(time.getUTCMinutes())}`;
}

const unique = (values: (string | null)[]) => [...new Set(values.filter((value): value is string => !!value))].sort();

/** The flags of one row: colored text with an icon, never a badge. */
function Flags({ item }: { item: StaffAircraft }) {
  return (
    <>
      {item.flags.map((flag) => {
        if (flag === "stopped") {
          return (
            <Link
              key={flag}
              to="/admin/track"
              className={cn("inline-flex items-center gap-1 font-semibold", AMBER)}
            >
              <RiAlertLine className="size-4 shrink-0" aria-hidden="true" />
              Guard Console
            </Link>
          );
        }
        const attention = flag !== "few_routes";
        return (
          <span
            key={flag}
            className={cn(
              "inline-flex items-center gap-1 font-semibold",
              attention ? AMBER : "text-muted-foreground",
            )}
          >
            {attention ? (
              <RiAlertLine className="size-4 shrink-0" aria-hidden="true" />
            ) : (
              <RiCalendarScheduleLine className="size-4 shrink-0" aria-hidden="true" />
            )}
            {FLAG_LABELS[flag]}
          </span>
        );
      })}
    </>
  );
}

/** Only the states a staff member acts on are labelled. */
function StateLine({ item }: { item: StaffAircraft }) {
  if (item.state === "stopped") {
    return (
      <span className={cn("inline-flex items-center gap-1 font-semibold", AMBER)}>
        <RiAlertLine className="size-4 shrink-0" aria-hidden="true" />
        Stopped
      </span>
    );
  }
  if (item.state === "flying") return <span className={cn("inline-flex items-center gap-1 font-semibold", EMERALD)}>Enroute</span>;
  return null;
}

/** A route as Airport headers: departure left, arrival right and mirrored. */
function Route({ leg }: { leg: StaffLeg }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <Airport size="compact" code={leg.departure} city={leg.departureCity} country={leg.departureCountry} />
      <RiArrowRightLine className="size-4 shrink-0 text-muted-foreground" aria-label="to" />
      <Airport
        size="compact"
        arrival
        code={leg.arrival}
        city={leg.arrivalCity}
        country={leg.arrivalCountry}
      />
    </span>
  );
}

function where(item: StaffAircraft) {
  if (item.state !== "ground") return null;
  if (item.airport) {
    return <Airport size="compact" code={item.airport.code} city={item.airport.city} country={item.airport.country} />;
  }
  return (
    <span className="text-muted-foreground">{item.isHangared ? "Virtual hangar" : "Location unknown"}</span>
  );
}

function Row({ item }: { item: StaffAircraft }) {
  const next = item.nextLeg;
  return (
    <article
      aria-label={item.registration}
      className="border-t border-border py-3 md:rounded-2xl md:border-x md:border-b md:bg-card md:px-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <div className="min-w-0 flex-1">
          <p className="whitespace-nowrap text-2xl font-black leading-none tracking-tight text-foreground sm:text-3xl">
            {item.registration}
          </p>
          <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm">
            <span className="font-bold text-foreground">{typeOf(item)}</span>
            {where(item)}
            <StateLine item={item} />
          </p>
          {item.flags.length > 0 && (
            <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm">
              <Flags item={item} />
            </p>
          )}
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm font-semibold text-foreground">
            <span className="tabular-nums">{item.openLegs} open</span>
            <span className="tabular-nums">{item.claimedLegs} claimed</span>
            {item.daysSinceLastPirep !== null && (
              <span className="tabular-nums font-normal text-muted-foreground">
                {item.daysSinceLastPirep} days since last PIREP
              </span>
            )}
          </p>
          {next && (
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
              <span className="font-bold text-foreground">{next.flightNumber}</span>
              <Route leg={next} />
              {next.scheduledDeparture && (
                <span className="font-semibold tabular-nums text-muted-foreground">
                  {utcClock(next.scheduledDeparture)} UTC
                </span>
              )}
            </p>
          )}
          {item.crew.length > 0 && (
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm font-semibold text-foreground">
              {item.crew.map((callsign) => (
                <span key={callsign}>{callsign}</span>
              ))}
            </p>
          )}
        </div>
        {item.category !== "Cargo" && (
          <Link
            to={`/staff/planner?aircraft=${encodeURIComponent(item.registration)}`}
            className={cn(buttonVariants({ variant: "outline", size: "sm" }), "max-sm:w-full")}
          >
            Plan routes
          </Link>
        )}
        <Link
          to={`/live-fleet?aircraft=${encodeURIComponent(item.registration)}`}
          className={cn(buttonVariants({ variant: "outline", size: "sm" }), "gap-1.5 max-sm:w-full")}
        >
          Open
          <RiArrowRightLine size={15} aria-hidden="true" />
        </Link>
      </div>
    </article>
  );
}

function TodayLine({ leg }: { leg: StaffTodayLeg }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-3">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5">
        <span className="text-lg font-bold tabular-nums text-foreground">{utcClock(leg.scheduledDeparture)}</span>
        <span className="text-xs font-semibold text-muted-foreground">UTC</span>
        <span className="font-bold text-foreground">{leg.flightNumber}</span>
        <span className="text-sm font-semibold text-muted-foreground">{leg.registration}</span>
        <Route leg={leg} />
      </div>
      <span className="flex items-center gap-2 text-sm">
        {leg.needsBookings && (
          <span className={cn("inline-flex items-center gap-1 font-semibold", AMBER)}>
            <RiAlertLine className="size-4 shrink-0" aria-hidden="true" />
            Needs bookings
          </span>
        )}
        {leg.crew.length > 0 ? (
          leg.crew.map((callsign) => (
            <span key={callsign} className="font-semibold text-foreground">
              {callsign}
            </span>
          ))
        ) : (
          <span className="font-semibold text-muted-foreground">Unclaimed</span>
        )}
      </span>
    </li>
  );
}

function Filter({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: [value: string, label: string][];
  onChange: (value: string) => void;
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label} className="h-9 min-w-0 px-2 text-xs font-semibold sm:px-3 sm:text-sm">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map(([key, text]) => (
          <SelectItem key={key} value={key}>
            {text}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export default function OperationsBoard() {
  // One poll per minute: no faster than OryxGate's cache.
  const board = useGetStaffOperationsQuery(undefined, {
    pollingInterval: 60_000,
    refetchOnMountOrArgChange: true,
  });
  const [flag, setFlag] = React.useState<StaffFlag | "all">("all");
  const [type, setType] = React.useState("all");
  const [category, setCategory] = React.useState("all");
  const [search, setSearch] = React.useState("");

  const all = board.data?.aircraft ?? [];
  const needle = search.trim().toLowerCase();
  const shown = all.filter(
    (item) =>
      (flag === "all" || item.flags.includes(flag)) &&
      (type === "all" || typeOf(item) === type) &&
      (category === "all" || item.category === category) &&
      (!needle || item.registration.toLowerCase().includes(needle)),
  );
  const today = React.useMemo(
    () =>
      [...(board.data?.todayLegs ?? [])].sort((a, b) =>
        a.scheduledDeparture.localeCompare(b.scheduledDeparture),
      ),
    [board.data?.todayLegs],
  );

  return (
    <Page title="Operations Board" className="max-w-6xl space-y-4">
      {board.isError ? (
        <div className="space-y-3 py-8 text-center">
          <p className="text-sm font-semibold text-foreground">The board could not be loaded.</p>
          <Button variant="outline" size="sm" onClick={() => void board.refetch()}>
            Retry
          </Button>
        </div>
      ) : !board.data ? (
        <div className="space-y-3">
          <Skeleton className="h-28 w-full rounded-2xl" />
          <Skeleton className="h-80 w-full rounded-2xl" />
        </div>
      ) : (
        <>
          <section aria-label="Summary">
            <Card className="grid grid-cols-2 gap-x-4 gap-y-3 p-4 sm:grid-cols-4 sm:px-6 lg:grid-cols-7">
              <Stat label="Aircraft" value={board.data.summary.aircraftTotal} />
              <Stat label="Available" value={board.data.summary.available} />
              <Stat label="Flying" value={board.data.summary.flying} />
              <Stat label="Stopped" value={board.data.summary.stopped} />
              <Stat label="Without routes" value={board.data.summary.withoutRoutes} />
              <Stat label="Open legs" value={board.data.summary.openLegs} />
              <Stat label="Claimed legs" value={board.data.summary.claimedLegs} />
            </Card>
          </section>

          <div className="space-y-2">
            <ShimmerInput
              aria-label="Search registration"
              placeholder="Search registration"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onClear={() => setSearch("")}
            />
            <div className="grid grid-cols-3 gap-2">
              <Filter
                label="Flag"
                value={flag}
                options={[
                  ["all", "All flags"],
                  ...STAFF_FLAGS.map((key): [string, string] => [key, FLAG_LABELS[key]]),
                ]}
                onChange={(value) => setFlag(value as StaffFlag | "all")}
              />
              <Filter
                label="Aircraft type"
                value={type}
                options={[["all", "All types"], ...unique(all.map(typeOf)).map((name): [string, string] => [name, name])]}
                onChange={setType}
              />
              <Filter
                label="Category"
                value={category}
                options={[
                  ["all", "All categories"],
                  ...CATEGORIES.map((name): [string, string] => [name, name]),
                ]}
                onChange={setCategory}
              />
            </div>
          </div>

          {shown.length > 0 ? (
            <div className="md:space-y-3">
              {shown.map((item) => (
                <Row key={item.registration} item={item} />
              ))}
            </div>
          ) : (
            <p className="py-10 text-center text-sm font-semibold text-muted-foreground">
              {all.length === 0 ? "No aircraft" : "No aircraft match"}
            </p>
          )}

          {today.length > 0 && (
            <Section title="Today" note={`${today.length} timed`}>
              <Card className="px-4">
                <ul className="divide-y divide-border">
                  {today.map((leg, index) => (
                    <TodayLine key={leg.scheduleId ?? `${leg.registration}-${index}`} leg={leg} />
                  ))}
                </ul>
              </Card>
            </Section>
          )}
        </>
      )}
    </Page>
  );
}
