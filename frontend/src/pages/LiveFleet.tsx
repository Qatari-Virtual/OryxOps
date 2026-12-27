import * as React from "react";
import { Link } from "react-router-dom";
import { RiAlertLine, RiArrowDownSLine, RiArrowRightLine, RiCalendarScheduleLine, RiRefreshLine, RiTimerLine, RiUserLine } from "@remixicon/react";

import { ShimmerInput } from "@/components/kokonut/shimmer-input";
import { Airport } from "@/components/ops/Airport";
import { LandingTimeline, Timeline, aircraftPhoto, flightPhases, formatDuration } from "@/components/ops/FlightAssignment";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  useGetLiveFleetQuery,
  useRefreshFleetMutation,
  type FleetAircraft,
  type FleetFlight,
  type FlightPilot,
} from "@/store/api/fleetApi";
import { cn } from "@/lib/utils";

const POSITIONS = {
  all: { label: "All", includes: null },
  hub: { label: "At hub", includes: ["hub"] },
  outbound: { label: "Outbound", includes: ["outbound"] },
  inbound: { label: "Inbound", includes: ["inbound"] },
  away: { label: "Away", includes: ["away", "enroute"] },
} as const;
type Position = keyof typeof POSITIONS;

const STATUSES = {
  any: { label: "Any status", test: () => true },
  flying: { label: "Enroute", test: (item: FleetAircraft) => item.state === "flying" },
  stopped: { label: "Stopped", test: (item: FleetAircraft) => item.state === "stopped" },
  ground: { label: "On ground", test: (item: FleetAircraft) => item.state === "ground" },
  waiting: { label: "Waiting to take off", test: (item: FleetAircraft) => item.claimedSince !== null },
  schedules: { label: "Needs schedules", test: (item: FleetAircraft) => (item.schedulesNeeded ?? 0) > 0 },
};
type Status = keyof typeof STATUSES;

/** The server's `_SCHEDULES_AHEAD`. */
const SCHEDULES_AHEAD = 6;
/** Choices about creating schedules, which only staff are told about. */
const STAFF_ONLY = new Set(["schedules", "scheduled"]);

/** Milliseconds to the current flight's top of descent and arrival, both estimated as on the timeline. */
function ahead(item: FleetAircraft): { tod: number; arrival: number } | null {
  const flight = item.state === "flying" ? item.flights.find((option) => option.current) : undefined;
  if (!flight || flight.durationSeconds === null || flight.progressPercent === null) return null;
  const flown = (flight.progressPercent / 100) * flight.durationSeconds;
  return {
    tod: (flightPhases(flight.durationSeconds).topOfDescent * 60 - flown) * 1000,
    arrival: (flight.durationSeconds - flown) * 1000,
  };
}

const timeOf = (iso: string | null) => (iso === null ? null : Date.parse(iso));

/** What each sort puts first: the lowest number. Null is for aircraft it does not apply to. */
const SORTS = {
  type: { label: "Group by type", value: null },
  tod: {
    label: "Closest to TOD",
    value: (item: FleetAircraft) => {
      const tod = ahead(item)?.tod;
      if (tod === undefined) return null;
      // Those past it come after every one still to reach it.
      return tod > 0 ? tod : Number.MAX_SAFE_INTEGER / 2 - tod;
    },
  },
  arrival: { label: "Landing soonest", value: (item: FleetAircraft) => ahead(item)?.arrival ?? null },
  ground: { label: "Longest on ground", value: (item: FleetAircraft) => timeOf(item.groundSince) },
  takeoff: { label: "Takeoff due soonest", value: (item: FleetAircraft) => timeOf(item.takeoffDeadlineAt) },
  stopped: { label: "Longest stopped", value: (item: FleetAircraft) => timeOf(item.stoppedSince) },
  scheduled: {
    label: "Fewest scheduled",
    value: (item: FleetAircraft) => (item.schedulesNeeded === null ? null : -item.schedulesNeeded),
  },
  registration: { label: "Registration", value: () => 0 },
};
type Sort = keyof typeof SORTS;

function sorted(items: FleetAircraft[], sort: Exclude<Sort, "type">): FleetAircraft[] {
  const rank = (item: FleetAircraft) => SORTS[sort].value(item) ?? Number.MAX_SAFE_INTEGER;
  return [...items].sort((a, b) => rank(a) - rank(b) || a.registration.localeCompare(b.registration));
}

const UNKNOWN_TYPE = "Unknown type";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const typeOf = (item: FleetAircraft) => item.aircraftName ?? item.aircraftIcao ?? UNKNOWN_TYPE;

/** `45m`, `3h 12m`, and `3d 4h` from two days. */
function span(milliseconds: number): string {
  const minutes = Math.max(0, Math.floor(milliseconds / 60_000));
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 48 * 60) return formatDuration(minutes * 60);
  return `${Math.floor(minutes / 1440)}d ${Math.floor((minutes % 1440) / 60)}h`;
}

function clock(iso: string): string {
  const time = new Date(iso);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${time.getUTCDate()} ${MONTHS[time.getUTCMonth()]} ${pad(time.getUTCHours())}:${pad(time.getUTCMinutes())} UTC`;
}

const since = (iso: string, now: number) => span(now - Date.parse(iso));

/** How long is left, or that nothing is. */
function deadline(iso: string, now: number): string {
  const left = Date.parse(iso) - now;
  return left > 0 ? `take off within ${span(left)}` : "takeoff window over";
}

/** The clock the durations are counted against. */
function useNow(): number {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

/** Their IFC profile picture, or an icon when there is none to show. */
function Avatar({ url }: { url: string | null }) {
  const [failed, setFailed] = React.useState<string | null>(null);
  const size = "size-6 shrink-0 rounded-full";
  return url && url !== failed ? (
    <img src={url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(url)} className={cn(size, "object-cover")} />
  ) : (
    <RiUserLine className={cn(size, "bg-muted p-1 text-muted-foreground")} aria-hidden="true" />
  );
}

/** Callsign, picture, name; the signed-in pilot is just "You". */
function PilotTag({ pilot }: { pilot: FlightPilot }) {
  const name = pilot.isYou ? "You" : (pilot.name ?? (pilot.callsign ? null : "Booked"));
  return (
    <span className={cn("flex min-w-0 items-center justify-center gap-1.5 sm:justify-end", pilot.isYou ? "text-primary" : "text-foreground")}>
      {!pilot.isYou && pilot.callsign && <span>{pilot.callsign}</span>}
      <Avatar url={pilot.avatarUrl} />
      {name && <span className="min-w-0 break-words">{name}</span>}
    </span>
  );
}

function claimant(item: FleetAircraft): string {
  const pilot = item.flights[0]?.pilots[0];
  if (!pilot) return "";
  return pilot.isYou ? "You" : (pilot.callsign ?? pilot.name ?? "");
}

function matches(item: FleetAircraft, needle: string): boolean {
  return [
    item.registration,
    item.aircraftIcao,
    item.aircraftName,
    item.manufacturer,
    item.airport?.code,
    item.airport?.city,
    ...item.flights.flatMap((flight) => [
      flight.flightNumber,
      flight.departure,
      flight.arrival,
      flight.departureCity,
      flight.arrivalCity,
      ...flight.pilots.flatMap((pilot) => [pilot.callsign, pilot.name]),
    ]),
  ].some((value) => value?.toLowerCase().includes(needle));
}

/** Stopped, waiting to take off, flying, then parked with the longest first. */
function order(a: FleetAircraft, b: FleetAircraft): number {
  const rank = (item: FleetAircraft) =>
    item.state === "stopped" ? 0 : item.claimedSince ? 1 : item.state === "flying" ? 2 : 3;
  const parked = (item: FleetAircraft) => (item.groundSince ? Date.parse(item.groundSince) : Infinity);
  return rank(a) - rank(b) || parked(a) - parked(b) || a.registration.localeCompare(b.registration);
}

/** Type groups, by manufacturer then type, unknown types last. */
function groupByType(items: FleetAircraft[]): [string, FleetAircraft[]][] {
  const groups = new Map<string, FleetAircraft[]>();
  for (const item of items) groups.set(typeOf(item), [...(groups.get(typeOf(item)) ?? []), item]);
  const key = ([type, [first]]: [string, FleetAircraft[]]) => `${first.manufacturer ?? ""} ${type}`;
  const unknown = ([type]: [string, FleetAircraft[]]) => Number(type === UNKNOWN_TYPE);
  return [...groups]
    .sort((a, b) => unknown(a) - unknown(b) || key(a).localeCompare(key(b)))
    .map(([type, list]) => [type, [...list].sort(order)]);
}

function where(item: FleetAircraft): string {
  if (item.state === "ground") {
    return item.airport ? [item.airport.code, item.airport.city].filter(Boolean).join(" ") : "Location unknown";
  }
  const flight = item.flights.find((option) => option.current);
  return flight ? `${flight.departure} to ${flight.arrival}` : "Location unknown";
}

/** The time the list is sorted by, where the row does not already show it. */
function coming(item: FleetAircraft, sort: Sort): string | null {
  const times = sort === "tod" || sort === "arrival" ? ahead(item) : null;
  if (!times) return null;
  if (sort === "arrival") return `Lands in ${span(times.arrival)}`;
  return times.tod > 0 ? `TOD in ${span(times.tod)}` : "Past TOD";
}

function StatusLine({ item, now }: { item: FleetAircraft; now: number }) {
  if (item.state === "stopped") {
    return (
      <span className="flex items-center gap-1 whitespace-nowrap font-semibold text-amber-600 dark:text-amber-400">
        <RiAlertLine className="size-4 shrink-0" aria-hidden="true" />
        {["Stopped at TOD", item.stoppedSince && since(item.stoppedSince, now)].filter(Boolean).join(" ")}
      </span>
    );
  }
  if (item.state === "flying") return <span className="font-semibold text-emerald-700 dark:text-emerald-400">Enroute</span>;
  return (
    <span className="text-muted-foreground">
      {["On ground", item.groundSince && since(item.groundSince, now)].filter(Boolean).join(" ")}
    </span>
  );
}

function Fact({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div>
      <dt className="text-xs font-semibold text-muted-foreground">{label}</dt>
      <dd className="tabular-nums">
        <span className="block text-sm font-bold text-foreground">{value}</span>
        <span className="block text-xs text-muted-foreground">{note}</span>
      </dd>
    </div>
  );
}

function FlightRow({ flight, stopped }: { flight: FleetFlight; stopped: boolean }) {
  const inAir = flight.current && flight.durationSeconds !== null;
  // A timeline needs the middle of the row: the airports give it up, and below wide screens it goes under them.
  const columns = inAir
    ? "sm:grid-cols-[5rem_auto_minmax(0,1fr)_auto_9rem]"
    : "sm:grid-cols-[5rem_minmax(0,1fr)_auto_minmax(0,1fr)_9rem]";

  return (
    <li className={`grid grid-cols-[minmax(0,1fr)_5rem_minmax(0,1fr)] items-start gap-x-1.5 py-2 tabular-nums sm:items-center sm:gap-x-3 ${columns}`}>
      <span className="col-start-2 row-start-1 text-center sm:col-start-1 sm:text-left">
        <span className="block text-sm font-bold leading-[18px] text-foreground sm:text-lg">{flight.flightNumber}</span>
        {flight.current && <span className="block text-xs font-semibold leading-5 text-primary">Now flying</span>}
      </span>
      <div className="col-start-1 row-span-2 row-start-1 min-w-0 sm:col-start-2 sm:row-span-1">
        <Airport size="compact" code={flight.departure} city={flight.departureCity} country={flight.departureCountry} />
      </div>
      {inAir ? (
        <div className="col-span-3 row-start-3 mt-2 min-w-0 sm:col-span-full sm:row-start-2 xl:col-span-1 xl:col-start-3 xl:row-start-1 xl:mt-0">
          {stopped ? (
            <LandingTimeline seconds={flight.durationSeconds!} />
          ) : (
            <Timeline airborne seconds={flight.durationSeconds} progress={flight.progressPercent} />
          )}
        </div>
      ) : (
        <span className="col-start-2 row-start-2 flex h-5 w-20 items-center justify-center gap-1 justify-self-center text-muted-foreground sm:col-start-3 sm:row-start-1 sm:h-auto sm:flex-col sm:gap-0">
          {flight.durationSeconds !== null && (
            <span className="whitespace-nowrap text-xs font-semibold sm:text-sm">{formatDuration(flight.durationSeconds)}</span>
          )}
          <RiArrowRightLine className="size-4" aria-label="to" />
        </span>
      )}
      <div className="col-start-3 row-span-2 row-start-1 flex min-w-0 justify-end sm:col-start-4 sm:row-span-1">
        <Airport size="compact" arrival code={flight.arrival} city={flight.arrivalCity} country={flight.arrivalCountry} />
      </div>
      {flight.pilots.length > 0 && (
        <span className="col-span-3 mt-1 space-y-1 text-sm font-semibold sm:col-span-1 sm:col-start-5 sm:mt-0">
          {flight.pilots.map((pilot, index) => (
            <PilotTag key={index} pilot={pilot} />
          ))}
        </span>
      )}
    </li>
  );
}

function Details({ item, now }: { item: FleetAircraft; now: number }) {
  return (
    <div className="border-t border-border pb-3 pt-3">
      {(item.groundSince || item.stoppedSince || item.claimedSince) && (
        <dl className="mb-2 flex flex-wrap gap-x-8 gap-y-2">
          {item.groundSince && (
            <Fact label="On ground since" value={clock(item.groundSince)} note={`${since(item.groundSince, now)} ago`} />
          )}
          {item.stoppedSince && (
            <Fact label="Stopped since" value={clock(item.stoppedSince)} note={`${since(item.stoppedSince, now)} ago`} />
          )}
          {item.claimedSince && (
            <Fact label="Claimed" value={clock(item.claimedSince)} note={`${since(item.claimedSince, now)} ago`} />
          )}
          {item.takeoffDeadlineAt && (
            <Fact label="Take off by" value={clock(item.takeoffDeadlineAt)} note={deadline(item.takeoffDeadlineAt, now)} />
          )}
        </dl>
      )}

      {item.flights.length === 0 ? (
        <p className="py-2 text-sm font-semibold text-muted-foreground">No upcoming flights</p>
      ) : (
        <ul aria-label="Flights" className="divide-y divide-border">
          {item.flights.map((flight, index) => (
            <FlightRow key={flight.scheduleId ?? index} flight={flight} stopped={item.state === "stopped"} />
          ))}
        </ul>
      )}

      {item.trips.length > 0 && (
        <div className="mt-2 flex justify-end">
          <Link to={`/fleet?aircraft=${encodeURIComponent(item.registration)}`} className={cn(buttonVariants({ size: "sm", variant: "outline" }), "max-sm:w-full")}>
            Claim on Available Fleet
          </Link>
        </div>
      )}
    </div>
  );
}

function AircraftRow({ item, now, sort }: { item: FleetAircraft; now: number; sort: Sort }) {
  const [open, setOpen] = React.useState(false);
  // Kept after the first opening, so that closing can animate too.
  const [opened, setOpened] = React.useState(false);
  const detailsId = React.useId();
  const photo = aircraftPhoto(item.aircraftIcao, item.liveryName, item.aircraftName);

  return (
    <article
      aria-label={item.registration}
      className="border-t border-border md:rounded-2xl md:border-x md:border-b md:bg-card md:px-3"
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={detailsId}
        onClick={() => {
          setOpen(!open);
          setOpened(true);
        }}
        className="relative flex w-full flex-wrap items-center gap-x-3 gap-y-0.5 rounded-lg py-2 text-left focus-visible:outline-2 focus-visible:outline-ring"
      >
        <span className="min-w-0 flex-1">
          <span className="block whitespace-nowrap text-2xl font-black leading-none tracking-tight text-foreground sm:text-3xl">
            {item.registration}
          </span>
          <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm">
            <span className="font-bold text-foreground">{where(item)}</span>
            <StatusLine item={item} now={now} />
            {coming(item, sort) && <span className="font-bold tabular-nums text-foreground">{coming(item, sort)}</span>}
          </span>
          {/* Without type headings the row says what it is. */}
          {sort !== "type" && <span className="block text-sm text-muted-foreground">{typeOf(item)}</span>}
        </span>
        <span className="w-44 shrink-0 max-sm:pb-4 sm:w-56">
          {photo && <img src={photo} alt="" loading="lazy" className="w-full drop-shadow-md" />}
        </span>
        <RiArrowDownSLine
          className={`size-5 shrink-0 text-muted-foreground transition-transform max-sm:absolute max-sm:bottom-2 max-sm:right-0 ${open ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
        {/* Its own line under the picture, so it has the whole width on phones. */}
        {!!item.schedulesNeeded && (
          <span className="flex w-full items-center gap-1 text-sm font-semibold tabular-nums text-primary max-sm:pr-7">
            <RiCalendarScheduleLine className="size-4 shrink-0" aria-hidden="true" />
            {SCHEDULES_AHEAD - item.schedulesNeeded} of {SCHEDULES_AHEAD} scheduled
          </span>
        )}
        {item.claimedSince && (
          <span className="flex w-full items-start gap-1 text-sm font-semibold text-amber-600 max-sm:pr-7 dark:text-amber-400">
            <RiTimerLine className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>
              {`${claimant(item)} claimed ${since(item.claimedSince, now)} ago`.trim()}
              {item.takeoffDeadlineAt && (
                <>
                  <span className="max-sm:hidden"> · </span>
                  <span className="max-sm:block">{deadline(item.takeoffDeadlineAt, now)}</span>
                </>
              )}
            </span>
          </span>
        )}
      </button>
      <div
        id={detailsId}
        inert={!open}
        className={cn(
          "grid transition-[grid-template-rows,opacity] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none",
          open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
        )}
      >
        {/* Clipped top and bottom only: the flags reach past the sides on phones. */}
        {opened && (
          <div className="min-h-0 overflow-y-clip">
            <Details item={item} now={now} />
          </div>
        )}
      </div>
    </article>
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

const unique = (values: (string | null)[]) => [...new Set(values.filter((value): value is string => !!value))].sort();

export default function LiveFleet() {
  const fleet = useGetLiveFleetQuery(undefined, {
    pollingInterval: 60_000,
    refetchOnMountOrArgChange: true,
  });
  const now = useNow();
  const [refresh, refreshState] = useRefreshFleetMutation();
  const refreshing = refreshState.isLoading || (refreshState.isSuccess && fleet.isFetching);
  const [position, setPosition] = React.useState<Position>("all");
  const [status, setStatus] = React.useState<Status>("any");
  const [manufacturer, setManufacturer] = React.useState("all");
  const [type, setType] = React.useState("all");
  const [search, setSearch] = React.useState("");
  const [sort, setSort] = React.useState<Sort>("type");

  const all = fleet.data ?? [];
  const at = (item: FleetAircraft, key: Position) =>
    POSITIONS[key].includes === null || (POSITIONS[key].includes as readonly string[]).includes(item.position);
  const needle = search.trim().toLowerCase();
  const shown = all.filter(
    (item) =>
      at(item, position) &&
      STATUSES[status].test(item) &&
      (manufacturer === "all" || item.manufacturer === manufacturer) &&
      (type === "all" || typeOf(item) === type) &&
      (!needle || matches(item, needle)),
  );
  const staff = all.some((item) => item.schedulesNeeded !== null);
  const offered = (key: string) => staff || !STAFF_ONLY.has(key);
  const manufacturers = unique(all.map((item) => item.manufacturer));
  const types = unique(
    all.filter((item) => manufacturer === "all" || item.manufacturer === manufacturer).map(typeOf),
  );

  return (
    <div className="mx-auto max-w-4xl space-y-4 px-4 py-6 sm:px-6 sm:py-8">
      <div className="flex flex-wrap items-center gap-x-2">
        <h1 className="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">Live Fleet</h1>
        {staff && (
          <Button
            variant="ghost"
            size="icon"
            aria-label="Refresh live data"
            title="Refresh live data"
            disabled={refreshing}
            onClick={() => refresh()}
          >
            <RiRefreshLine
              className={cn("size-5", refreshing && "animate-spin motion-reduce:animate-none")}
              aria-hidden="true"
            />
          </Button>
        )}
        <p role="status" className="text-sm font-semibold text-muted-foreground">
          {refreshState.isError
            ? "Could not refresh."
            : refreshState.data && !refreshState.data.refreshed
              ? `Refreshed moments ago. Try again in ${refreshState.data.retryAfterSeconds}s.`
              : ""}
        </p>
      </div>

      <Tabs variant="underline" value={position} onValueChange={(value) => setPosition(value as Position)}>
        <TabsList className="w-full justify-between sm:justify-start">
          {(Object.keys(POSITIONS) as Position[]).map((key) => (
            <TabsTrigger key={key} value={key} className="gap-1 px-0 sm:gap-1.5 sm:px-1">
              {POSITIONS[key].label}
              <span className="text-xs tabular-nums opacity-70">{all.filter((item) => at(item, key)).length}</span>
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <div className="space-y-2">
        <div>
          <ShimmerInput
            aria-label="Search aircraft, airport, flight or pilot"
            placeholder="Search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onClear={() => setSearch("")}
          />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Filter
            label="Status"
            value={status}
            options={(Object.keys(STATUSES) as Status[]).filter(offered).map((key) => [key, STATUSES[key].label])}
            onChange={(value) => setStatus(value as Status)}
          />
          <Filter
            label="Manufacturer"
            value={manufacturer}
            options={[["all", "All makes"], ...manufacturers.map((name): [string, string] => [name, name])]}
            onChange={(value) => {
              setManufacturer(value);
              setType("all");
            }}
          />
          <Filter
            label="Type"
            value={type}
            options={[["all", "All types"], ...types.map((name): [string, string] => [name, name])]}
            onChange={setType}
          />
          <Filter
            label="Sort"
            value={sort}
            options={(Object.keys(SORTS) as Sort[]).filter(offered).map((key) => [key, SORTS[key].label])}
            onChange={(value) => setSort(value as Sort)}
          />
        </div>
      </div>

      {fleet.data ? (
        shown.length > 0 && sort !== "type" ? (
          <div className="md:space-y-2">
            {sorted(shown, sort).map((item) => (
              <AircraftRow key={item.registration} item={item} now={now} sort={sort} />
            ))}
          </div>
        ) : shown.length > 0 ? (
          groupByType(shown).map(([name, items]) => (
            <section key={name} aria-label={name} className="md:space-y-2">
              <h2 className="flex items-baseline gap-2 pb-1 pt-2 text-base font-bold text-foreground">
                {name}
                <span className="text-xs font-semibold tabular-nums text-muted-foreground">{items.length}</span>
              </h2>
              {items.map((item) => (
                <AircraftRow key={item.registration} item={item} now={now} sort={sort} />
              ))}
            </section>
          ))
        ) : (
          <p className="py-10 text-center text-sm font-semibold text-muted-foreground">
            {all.length === 0 ? "No aircraft" : "No aircraft match"}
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
    </div>
  );
}
