import * as React from "react";
import { useSearchParams } from "react-router-dom";
import {
  RiAddLine,
  RiAlertLine,
  RiArrowDownLine,
  RiArrowGoBackLine,
  RiArrowRightLine,
  RiArrowUpLine,
  RiDeleteBinLine,
} from "@remixicon/react";

import { HoldToConfirmButton } from "@/components/kokonut/hold-to-confirm";
import { ShimmerInput } from "@/components/kokonut/shimmer-input";
import { Airport } from "@/components/ops/Airport";
import { Page, Section } from "@/components/layout/Page";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { arrivalOf, chainWarnings, spaceLegs, toInstant, type ChainLeg } from "@/lib/planner";
import { cn } from "@/lib/utils";
import {
  useDeleteLegMutation,
  useGetPlannerQuery,
  useMoveLegUpMutation,
  usePublishLegsMutation,
  useSetLegTimesMutation,
  type Planner,
  type PlannerLeg,
  type PlannerRoute,
} from "@/store/api/plannerApi";
import { useGetRouteAircraftQuery } from "@/store/api/analyticsApi";
import { useGetStaffOperationsQuery } from "@/store/api/staffOpsApi";

const AMBER = "text-amber-600 dark:text-amber-400";
const MAX_LEGS = 12;
const ROUTES_SHOWN = 30;

const clock = (iso: string) => `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
const length = (seconds: number) => `${Math.floor(seconds / 3600)}h ${Math.round((seconds % 3600) / 60)}m`;

function errorText(error: unknown, fallback: string): string {
  const detail = (error as { data?: { detail?: unknown } })?.data?.detail;
  return typeof detail === "string" ? detail : fallback;
}

function Route({ item }: { item: PlannerLeg | PlannerRoute }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <Airport size="compact" code={item.departure} city={item.departure_city} country={item.departure_country} />
      <RiArrowRightLine className="size-4 shrink-0 text-muted-foreground" aria-label="to" />
      <Airport size="compact" arrival code={item.arrival} city={item.arrival_city} country={item.arrival_country} />
    </span>
  );
}

function Choice({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: [string, string][];
  onChange: (value: string) => void;
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label} className="h-9 min-w-0 px-2 text-xs font-semibold sm:px-3 sm:text-sm">
        <SelectValue placeholder={label} />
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

function QueueLine({
  registration,
  leg,
  duration,
  onError,
}: {
  registration: string;
  leg: PlannerLeg;
  duration: number | null;
  onError: (message: string) => void;
}) {
  const [editing, setEditing] = React.useState(false);
  const [time, setTime] = React.useState("");
  const [move, moving] = useMoveLegUpMutation();
  const [remove, removing] = useDeleteLegMutation();
  const [save, saving] = useSetLegTimesMutation();
  const id = { registration, scheduleId: leg.schedule_id };
  const name = leg.flight_number ?? `${leg.departure}-${leg.arrival}`;

  const run = async (action: Promise<unknown>) => {
    onError("");
    try {
      await action;
      setEditing(false);
    } catch (error) {
      onError(errorText(error, "The leg could not be changed."));
    }
  };

  const saveTimes = () => {
    const departure = toInstant(time);
    const seconds =
      duration ??
      (leg.scheduled_departure && leg.scheduled_arrival
        ? (Date.parse(leg.scheduled_arrival) - Date.parse(leg.scheduled_departure)) / 1000
        : null);
    if (departure && !seconds) return onError("This route has no duration to time it with.");
    void run(
      save({
        ...id,
        departure_utc: departure,
        arrival_utc: departure ? new Date(Date.parse(departure) + seconds! * 1000).toISOString() : null,
      }).unwrap(),
    );
  };

  return (
    <li aria-label={name} className="space-y-2 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <span className="font-bold text-foreground">{leg.flight_number}</span>
        <Route item={leg} />
        {leg.scheduled_departure && (
          <span className="font-semibold tabular-nums text-muted-foreground">{clock(leg.scheduled_departure)}</span>
        )}
        {leg.crew.map((callsign) => (
          <span key={callsign} className="font-semibold text-foreground">
            {callsign}
          </span>
        ))}
        {!leg.open && leg.crew.length === 0 && <span className="font-semibold text-emerald-700 dark:text-emerald-400">Enroute</span>}
      </div>
      {leg.open && (
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" disabled={moving.isLoading} onClick={() => void run(move(id).unwrap())}>
            <RiArrowUpLine size={15} aria-hidden="true" />
            Move up
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setTime(leg.scheduled_departure?.slice(0, 16) ?? "");
              setEditing((open) => !open);
            }}
          >
            Times
          </Button>
          <HoldToConfirmButton
            disabled={removing.isLoading}
            onConfirm={() => void run(remove(id).unwrap())}
            className={cn(buttonVariants({ variant: "outline", size: "sm" }), "gap-1.5")}
          >
            <RiDeleteBinLine size={15} aria-hidden="true" />
            Hold to delete
          </HoldToConfirmButton>
        </div>
      )}
      {editing && (
        <div className="flex flex-wrap items-center gap-2">
          <Input
            type="datetime-local"
            aria-label={`New departure of ${name}, UTC`}
            value={time}
            onChange={(event) => setTime(event.target.value)}
            className="w-auto"
          />
          <Button size="sm" disabled={saving.isLoading} onClick={saveTimes}>
            Save
          </Button>
          <span className="text-xs text-muted-foreground">UTC. Empty makes it timeless.</span>
        </div>
      )}
    </li>
  );
}

function Workspace({
  data,
  initialDeparture,
  initialDestination,
}: {
  data: Planner;
  initialDeparture: string;
  initialDestination: string;
}) {
  const registration = data.aircraft.registration;
  const [chain, setChain] = React.useState<ChainLeg[]>([]);
  // The queue as it was before the first attempt, so a retry never adds a leg twice.
  const known = React.useRef<string[] | null>(null);
  const nextKey = React.useRef(0);
  const [turnaround, setTurnaround] = React.useState(60);
  const [from, setFrom] = React.useState(initialDeparture ? "asked" : "end");
  const [destination, setDestination] = React.useState(initialDestination);
  const [duration, setDuration] = React.useState("any");
  const [codeshare, setCodeshare] = React.useState("all");
  const [featured, setFeatured] = React.useState("all");
  const [problem, setProblem] = React.useState("");
  const [notes, setNotes] = React.useState<string[]>([]);
  const [publish, publishing] = usePublishLegsMutation();

  const queueEnd = data.queue.length ? data.queue[data.queue.length - 1].arrival : data.aircraft.airport;
  const end = chain.length ? chain[chain.length - 1].arrival : queueEnd;

  const needle = destination.trim().toLowerCase();
  const routes = data.routes.filter(
    (route) =>
      (from === "all" || (from === "asked" ? route.departure === initialDeparture : !end || route.departure === end)) &&
      (!needle ||
        route.arrival.toLowerCase().includes(needle) ||
        (route.arrival_city ?? "").toLowerCase().includes(needle)) &&
      (duration === "any" || route.duration <= Number(duration) * 3600) &&
      (codeshare === "all" || route.codeshare === (codeshare === "codeshare")) &&
      (featured === "all" || route.featured),
  );
  const reverseOf = (leg: ChainLeg) =>
    data.routes.find((route) => route.departure === leg.arrival && route.arrival === leg.departure);
  const booked = data.queue.flatMap((leg) =>
    leg.scheduled_departure && leg.scheduled_arrival
      ? [{ from: leg.scheduled_departure, to: leg.scheduled_arrival }]
      : [],
  );
  const warnings = chain.length ? chainWarnings(chain, queueEnd, data.aircraft.hubs, booked) : [];

  const add = (route: PlannerRoute) => {
    setFrom((value) => (value === "asked" ? "end" : value));
    setChain((legs) => [
      ...legs,
      {
        key: nextKey.current++,
        routeId: route.id,
        callsign: route.flight_numbers[0] ?? "",
        departure: route.departure,
        arrival: route.arrival,
        duration: route.duration,
        time: "",
      },
    ]);
  };
  const change = (key: number, patch: Partial<ChainLeg>) =>
    setChain((legs) => legs.map((leg) => (leg.key === key ? { ...leg, ...patch } : leg)));
  const swap = (index: number, other: number) =>
    setChain((legs) => {
      const copy = [...legs];
      [copy[index], copy[other]] = [copy[other], copy[index]];
      return copy;
    });

  const send = async () => {
    setProblem("");
    setNotes([]);
    known.current ??= data.queue.map((leg) => leg.schedule_id);
    const sent = chain;
    try {
      const result = await publish({
        registration,
        known_schedule_ids: known.current,
        legs: sent.map((leg) => ({
          route_id: leg.routeId,
          callsign: leg.callsign.trim(),
          departure_utc: toInstant(leg.time),
        })),
      }).unwrap();
      const failed = result.legs.filter((leg) => leg.status === "failed");
      known.current = failed.length
        ? [...known.current, ...result.legs.flatMap((leg) => leg.schedule_id ?? [])]
        : null;
      // Legs added to the chain while this was running stay.
      const done = new Set(result.legs.filter((leg) => leg.status !== "failed").map((leg) => sent[leg.index].key));
      setChain((legs) => legs.filter((leg) => !done.has(leg.key)));
      const added = result.legs.filter((leg) => leg.status === "created").length;
      const there = result.legs.length - failed.length - added;
      setNotes([
        `${added} of ${sent.length} legs added.`,
        ...(there ? [`${there} already in the queue, so not added again.`] : []),
        ...result.warnings,
      ]);
      if (failed.length) setProblem(failed[0].detail ?? "Some legs could not be added.");
    } catch (error) {
      setProblem(errorText(error, "The legs could not be published. Publish again to retry."));
    }
  };

  return (
    <>
      <p className="flex flex-wrap items-center gap-x-3 text-sm">
        <span className="font-bold text-foreground">{data.aircraft.aircraft_name}</span>
        {data.aircraft.airport && <span className="font-semibold">{data.aircraft.airport}</span>}
        {data.aircraft.state === "flying" && <span className="font-semibold text-emerald-700 dark:text-emerald-400">Enroute</span>}
        {data.aircraft.state === "stopped" && <span className={cn("font-semibold", AMBER)}>Stopped</span>}
        <span className="text-muted-foreground">Hub {data.aircraft.hubs.join(", ")}</span>
      </p>

      {problem && (
        <p role="alert" className={cn("flex items-center gap-1 text-sm font-semibold", AMBER)}>
          <RiAlertLine className="size-4 shrink-0" aria-hidden="true" />
          {problem}
        </p>
      )}
      {notes.length > 0 && (
        <ul role="status" className="text-sm font-semibold text-foreground">
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}

      <Section title="Queue" note={`${data.queue.length} legs`}>
        {data.queue.length === 0 ? (
          <p className="text-sm text-muted-foreground">No legs scheduled.</p>
        ) : (
          <Card className="px-4">
            <ul className="divide-y divide-border">
              {data.queue.map((leg) => (
                <QueueLine
                  key={leg.schedule_id}
                  registration={registration}
                  leg={leg}
                  duration={
                    data.routes.find((r) => r.departure === leg.departure && r.arrival === leg.arrival)?.duration ??
                    null
                  }
                  onError={setProblem}
                />
              ))}
            </ul>
          </Card>
        )}
      </Section>

      {chain.length > 0 && (
        <Section title="New legs" note={`${chain.length} of ${MAX_LEGS}`}>
          <Card className="px-4">
            <ol className="divide-y divide-border">
              {chain.map((leg, index) => {
                const reverse = reverseOf(leg);
                return (
                  <li key={leg.key} aria-label={`New leg ${index + 1}`} className="space-y-2 py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Input
                        aria-label={`Callsign of leg ${index + 1}`}
                        value={leg.callsign}
                        maxLength={32}
                        onChange={(event) => change(leg.key, { callsign: event.target.value.toUpperCase() })}
                        className="w-28 font-bold"
                      />
                      <span className="font-bold text-foreground">
                        {leg.departure}
                        <RiArrowRightLine className="mx-1 inline size-4" aria-label="to" />
                        {leg.arrival}
                      </span>
                      <span className="text-sm tabular-nums text-muted-foreground">{length(leg.duration)}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Input
                        type="datetime-local"
                        aria-label={`Departure of leg ${index + 1}, UTC`}
                        value={leg.time}
                        onChange={(event) => change(leg.key, { time: event.target.value })}
                        className="w-auto"
                      />
                      <span className="text-sm tabular-nums text-muted-foreground">
                        {leg.time ? `arrives ${arrivalOf(leg).replace("T", " ")} UTC` : "Timeless"}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        aria-label={`Move leg ${index + 1} up`}
                        disabled={index === 0}
                        onClick={() => swap(index, index - 1)}
                      >
                        <RiArrowUpLine size={15} aria-hidden="true" />
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        aria-label={`Move leg ${index + 1} down`}
                        disabled={index === chain.length - 1}
                        onClick={() => swap(index, index + 1)}
                      >
                        <RiArrowDownLine size={15} aria-hidden="true" />
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        aria-label={`Remove leg ${index + 1}`}
                        onClick={() => setChain((legs) => legs.filter((other) => other.key !== leg.key))}
                      >
                        <RiDeleteBinLine size={15} aria-hidden="true" />
                      </Button>
                      {index === chain.length - 1 && reverse && chain.length < MAX_LEGS && (
                        <Button variant="outline" size="sm" onClick={() => add(reverse)}>
                          <RiArrowGoBackLine size={15} aria-hidden="true" />
                          Add return
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          </Card>
          {warnings.map((warning) => (
            <p key={warning} className={cn("flex items-center gap-1 text-sm font-semibold", AMBER)}>
              <RiAlertLine className="size-4 shrink-0" aria-hidden="true" />
              {warning}
            </p>
          ))}
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              Turnaround minutes
              <Input
                type="number"
                min={0}
                value={turnaround}
                onChange={(event) => setTurnaround(Math.max(0, Number(event.target.value)))}
                className="w-20"
              />
            </label>
            <Button variant="outline" size="sm" onClick={() => setChain((legs) => spaceLegs(legs, turnaround))}>
              Space following legs
            </Button>
            <Button
              size="sm"
              className="ml-auto max-sm:w-full"
              disabled={publishing.isLoading || chain.some((leg) => !leg.callsign.trim())}
              onClick={() => void send()}
            >
              Publish {chain.length} {chain.length === 1 ? "leg" : "legs"}
            </Button>
          </div>
        </Section>
      )}

      <Section title="Routes" note={`${routes.length} of ${data.routes.length}`}>
        <ShimmerInput
          aria-label="Search destination"
          placeholder="Search destination"
          value={destination}
          onChange={(event) => setDestination(event.target.value)}
          onClear={() => setDestination("")}
        />
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Choice
            label="Departing"
            value={from}
            options={[
              ...(initialDeparture ? [["asked", `From ${initialDeparture}`] as [string, string]] : []),
              ["end", end ? `From ${end}` : "From anywhere"],
              ["all", "All departures"],
            ]}
            onChange={setFrom}
          />
          <Choice
            label="Duration"
            value={duration}
            options={[["any", "Any length"], ["3", "Up to 3h"], ["6", "Up to 6h"], ["10", "Up to 10h"]]}
            onChange={setDuration}
          />
          <Choice
            label="Codeshare"
            value={codeshare}
            options={[["all", "All operators"], ["own", "Qatar only"], ["codeshare", "Codeshare"]]}
            onChange={setCodeshare}
          />
          <Choice
            label="Featured"
            value={featured}
            options={[["all", "All routes"], ["featured", "Featured"]]}
            onChange={setFeatured}
          />
        </div>
        {routes.length === 0 ? (
          <p className="py-4 text-sm text-muted-foreground">No routes match.</p>
        ) : (
          <Card className="px-4">
            <ul className="divide-y divide-border">
              {routes.slice(0, ROUTES_SHOWN).map((route) => (
                <li key={route.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                  <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="font-bold text-foreground">{route.flight_numbers[0]}</span>
                    <Route item={route} />
                    <span className="tabular-nums text-muted-foreground">{length(route.duration)}</span>
                    <span className="tabular-nums text-muted-foreground">
                      {route.times_flown ? `Flown ${route.times_flown}, last ${route.last_flown}` : "Never flown"}
                    </span>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="max-sm:w-full"
                    disabled={chain.length >= MAX_LEGS}
                    aria-label={`Add ${route.departure} to ${route.arrival}`}
                    onClick={() => add(route)}
                  >
                    <RiAddLine size={15} aria-hidden="true" />
                    Add
                  </Button>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </Section>
    </>
  );
}

export default function SchedulePlanner() {
  const [params, setParams] = useSearchParams();
  const registration = params.get("aircraft") ?? "";
  const fleet = useGetStaffOperationsQuery();
  const planner = useGetPlannerQuery(registration, { skip: !registration });
  const departure = params.get("dep") ?? "";
  const arrival = params.get("to") ?? "";
  // Arriving from Route Analytics: offer only the aircraft that may fly the route.
  const able = useGetRouteAircraftQuery({ departure, arrival }, { skip: !departure || !arrival });
  const aircraft = (fleet.data?.aircraft ?? [])
    .filter((item) => item.category !== "Cargo")
    .map((item) => item.registration)
    .filter((name) => !able.data || able.data.items.includes(name))
    .sort();
  if (registration && !aircraft.includes(registration)) aircraft.unshift(registration);

  return (
    <Page title="Schedule Planner" className="space-y-4">
      <Choice
        label="Aircraft"
        value={registration}
        options={aircraft.map((name): [string, string] => [name, name])}
        onChange={(value) =>
          setParams((current) => {
            current.set("aircraft", value);
            return current;
          })
        }
      />
      {able.data && (
        <p className="text-sm font-semibold">
          {able.data.items.length} aircraft can fly {departure} to {arrival}.
        </p>
      )}
      {!registration ? (
        <p className="text-sm text-muted-foreground">Pick an aircraft.</p>
      ) : planner.isError && !planner.data ? (
        <div className="space-y-3 py-8 text-center">
          <p className="text-sm font-semibold text-foreground">
            {errorText(planner.error, "The planner could not be loaded.")}
          </p>
          <Button variant="outline" size="sm" onClick={() => void planner.refetch()}>
            Retry
          </Button>
        </div>
      ) : !planner.currentData ? (
        <Skeleton className="h-80 w-full rounded-2xl" />
      ) : (
        <Workspace key={registration} data={planner.currentData} initialDeparture={departure} initialDestination={arrival} />
      )}
    </Page>
  );
}
