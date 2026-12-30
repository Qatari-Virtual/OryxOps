import * as React from "react";
import { Link } from "react-router-dom";

import { Heatmap } from "@/components/charts/Heatmap";
import { Page, Section } from "@/components/layout/Page";
import { Choice, Loaded, useStatsFilters } from "@/components/staff/stats";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  hoursOf,
  useGetAircraftByDayQuery,
  useGetAircraftFlightsQuery,
  useGetPirepAircraftDaysQuery,
  useGetUtilisationQuery,
  useGetWeekdayHoursQuery,
  type AircraftDays,
  type AircraftRank,
  type Envelope,
  type Source,
  type StatsQuery,
} from "@/store/api/analyticsApi";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const ORDERS: [string, string][] = [
  ["most", "Most used"],
  ["least", "Least used"],
  ["flights", "By flights"],
  ["pilots", "By pilots"],
  ["idle", "Longest idle"],
];

/** Unknown figures sort last, whichever way the list runs. */
function ranked(items: AircraftRank[], order: string): AircraftRank[] {
  const value = (item: AircraftRank) =>
    order === "flights" ? item.flights : order === "pilots" ? item.pilots : order === "idle" ? item.days_idle : hoursOf(item);
  const direction = order === "least" ? 1 : -1;
  return [...items].sort((a, b) => {
    const x = value(a);
    const y = value(b);
    if (x === null) return y === null ? 0 : 1;
    if (y === null) return -1;
    return direction * (x - y) || a.registration.localeCompare(b.registration);
  });
}

function byType(items: AircraftRank[]) {
  const types = new Map<string, { aircraft: number; flights: number; hours: number }>();
  for (const item of items) {
    const name = item.aircraft_type_name ?? "Unknown type";
    const total = types.get(name) ?? { aircraft: 0, flights: 0, hours: 0 };
    types.set(name, {
      aircraft: total.aircraft + 1,
      flights: total.flights + (item.flights ?? 0),
      hours: Math.round((total.hours + (hoursOf(item) ?? 0)) * 10) / 10,
    });
  }
  return [...types].sort((a, b) => b[1].hours - a[1].hours);
}

/** Drops Infinite Flight figures when their hour is up, by reading them again. */
function useExpiry(envelope: Envelope<unknown> | undefined, refetch: () => unknown) {
  React.useEffect(() => {
    if (!envelope?.expires_at) return;
    const timer = setTimeout(refetch, Math.max(0, Date.parse(envelope.expires_at) - Date.now()));
    return () => clearTimeout(timer);
  }, [envelope?.expires_at, refetch]);
}

function SourceLine({ envelope }: { envelope: Envelope<unknown> }) {
  const missing = envelope.missing_aircraft ?? [];
  return (
    <p className="text-sm text-muted-foreground">
      {envelope.source_label}
      {envelope.data_starts_on && `, data from ${envelope.data_starts_on}`}
      {envelope.fetched_at && `, fetched ${envelope.fetched_at.slice(11, 16)} UTC`}
      {missing.length > 0 && `. Still missing: ${missing.map((m) => m.registration ?? "unknown").join(", ")}`}
    </p>
  );
}

function DayMap({ items }: { items: AircraftDays[] }) {
  const dates = items.find((item) => item.days)?.days?.map((day) => day.date) ?? [];
  return (
    <Heatmap
      label="Block hours by aircraft and day"
      columns={dates.map((date) => date.slice(8))}
      rows={items.map((item) => ({
        label: item.registration,
        cells: dates.map((date, index) => {
          const day = item.days?.[index];
          const hours = day ? hoursOf(day) : null;
          return {
            value: hours,
            description:
              day && day.flights !== null
                ? `${item.registration}, ${date}: ${day.flights} flights, ${hours} h`
                : `${item.registration}, ${date}: not known`,
          };
        }),
      }))}
    />
  );
}

function Flights({ registration }: { registration: string }) {
  const flights = useGetAircraftFlightsQuery(registration);
  return (
    <Loaded query={flights} empty={(data) => data.flights.length === 0}>
      {(data) => (
        <ul className="divide-y divide-border text-sm">
          {data.flights.map((flight, index) => (
            <li key={index} className="flex flex-wrap gap-x-3 py-1.5">
              <span className="font-bold">
                {flight.departure ?? "?"}-{flight.arrival ?? "?"}
              </span>
              <span className="tabular-nums">
                {flight.departed_at?.slice(0, 16).replace("T", " ")} UTC
              </span>
              {flight.block_hours !== null && <span className="tabular-nums">{flight.block_hours} h</span>}
              <span className="text-muted-foreground">
                {flight.pilots.map((p) => `${p.callsign} ${p.block_hours} h`).join(", ")}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Loaded>
  );
}

function Fleet({ data, detail }: { data: Envelope<AircraftRank>; detail: boolean }) {
  const [order, setOrder] = React.useState("most");
  const [open, setOpen] = React.useState("");
  return (
    <>
      <Section title="Leaderboard" note={<Choice label="Ranking" value={order} options={ORDERS} onChange={setOrder} />}>
        {data.total > data.items.length && (
          <p className="text-sm">Showing {data.items.length} of {data.total} aircraft.</p>
        )}
        <ul className="divide-y divide-border">
          {ranked(data.items, order).map((item) => (
            <li key={item.registration} aria-label={item.registration} className="space-y-2 py-2 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex flex-wrap items-center gap-x-3 tabular-nums">
                  <span className="text-base font-bold">{item.registration}</span>
                  <span className="text-muted-foreground">{item.aircraft_type_name}</span>
                  {item.flights !== null && <span>{item.flights} flights</span>}
                  {hoursOf(item) !== null && <span>{hoursOf(item)} h</span>}
                  {item.pilots !== null && <span>{item.pilots} pilots</span>}
                  {item.days_idle !== null && <span>{item.days_idle} days idle</span>}
                  {item.partial && <span className="font-semibold">Partial figures</span>}
                </span>
                <span className="flex gap-2">
                  {detail && (
                    <Button
                      variant="outline"
                      size="sm"
                      aria-expanded={open === item.registration}
                      aria-label={`Recent flights of ${item.registration}`}
                      onClick={() => setOpen(open === item.registration ? "" : item.registration)}
                    >
                      Flights
                    </Button>
                  )}
                  <Link
                    to={`/staff/planner?aircraft=${encodeURIComponent(item.registration)}`}
                    className={buttonVariants({ variant: "outline", size: "sm" })}
                  >
                    Plan routes
                  </Link>
                </span>
              </div>
              {open === item.registration && <Flights registration={item.registration} />}
            </li>
          ))}
        </ul>
      </Section>
      <Section title="By aircraft type">
        <ul className="divide-y divide-border text-sm tabular-nums">
          {byType(data.items).map(([name, total]) => (
            <li key={name} className="flex flex-wrap gap-x-3 py-1.5">
              <span className="font-bold">{name}</span>
              <span>{total.aircraft} aircraft</span>
              <span>{total.flights} flights</span>
              <span>{total.hours} h</span>
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}

function FlightLogDays({ query }: { query: StatsQuery }) {
  const days = useGetAircraftByDayQuery(query);
  const hours = useGetWeekdayHoursQuery(query);
  useExpiry(days.currentData, days.refetch);
  useExpiry(hours.currentData, hours.refetch);
  return (
    <>
      <Section title="Aircraft by day">
        <Loaded query={days}>{(data) => <DayMap items={data.items} />}</Loaded>
      </Section>
      <Section title="Departures by weekday and UTC hour">
        <Loaded query={hours}>
          {(data) => (
            <Heatmap
              label="Departures by weekday and UTC hour"
              columns={Array.from({ length: 24 }, (_, hour) => String(hour).padStart(2, "0"))}
              rows={WEEKDAYS.map((name, weekday) => ({
                label: name,
                cells: Array.from({ length: 24 }, (_, hour) => {
                  const value = data.items.find((i) => i.weekday === weekday && i.hour === hour)?.departures ?? 0;
                  return { value, description: `${name} ${hour}:00 UTC: ${value} departures` };
                }),
              }))}
            />
          )}
        </Loaded>
      </Section>
    </>
  );
}

function PirepDays({ query }: { query: StatsQuery }) {
  const days = useGetPirepAircraftDaysQuery(query);
  return (
    <Section title="Aircraft by day">
      <Loaded query={days}>{(data) => <DayMap items={data.items} />}</Loaded>
    </Section>
  );
}

function Figures({ query, source }: { query: StatsQuery; source: Source }) {
  const fleet = useGetUtilisationQuery({ ...query, source, page_size: 100 });
  useExpiry(fleet.currentData, fleet.refetch);
  if (fleet.isError) {
    return (
      <div className="space-y-2 text-sm font-semibold">
        <p>
          {source === "if_flight_log"
            ? "The flight log cannot be read for this period. It goes back 180 days; PIREPs cover longer periods."
            : "This could not be loaded."}
        </p>
        <Button variant="outline" size="sm" onClick={() => void fleet.refetch()}>
          Retry
        </Button>
      </div>
    );
  }
  if (!fleet.currentData) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {source === "if_flight_log" ? "Reading the fleet's flight log. This can take a while." : "Loading"}
      </p>
    );
  }
  return (
    <>
      <SourceLine envelope={fleet.currentData} />
      {source === "if_flight_log" ? <FlightLogDays query={{ ...query, source, page_size: 100 }} /> : <PirepDays query={query} />}
      <Fleet data={fleet.currentData} detail={source === "if_flight_log"} />
    </>
  );
}

export default function AircraftAnalytics() {
  const { query, controls } = useStatsFilters();
  const [source, setSource] = React.useState<Source>("if_flight_log");
  return (
    <Page title="Aircraft Utilisation" className="max-w-6xl space-y-4">
      {controls}
      <Choice
        label="Source"
        value={source}
        options={[["if_flight_log", "Infinite Flight flight log"], ["pireps", "PIREPs"]]}
        onChange={(value) => setSource(value as Source)}
      />
      {query ? (
        <Figures query={query} source={source} />
      ) : (
        <p className="text-sm text-muted-foreground">Pick both dates.</p>
      )}
    </Page>
  );
}
