import * as React from "react";
import { Link } from "react-router-dom";
import { RiDownload2Line } from "@remixicon/react";

import { Heatmap } from "@/components/charts/Heatmap";
import { TrendChart } from "@/components/charts/TrendChart";
import { Page, Section } from "@/components/layout/Page";
import { RoutePair, routeSplit } from "@/components/ops/RoutePair";
import { Change, Loaded, useStatsFilters } from "@/components/staff/stats";
import { Button, buttonVariants } from "@/components/ui/button";
import { downloadCsv } from "@/lib/csv";
import {
  hoursOf,
  useGetAirportWeekdayQuery,
  useGetFlightsPerDayQuery,
  useGetRouteDetailQuery,
  useGetRouteGapsQuery,
  useGetRouteRankingQuery,
  type StatsQuery,
} from "@/store/api/analyticsApi";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function ScheduleLink({
  departure,
  arrival,
  label = "Schedule this route",
}: {
  departure: string;
  arrival: string;
  label?: string;
}) {
  return (
    <Link
      to={`/staff/planner?dep=${departure}&to=${arrival}`}
      className={buttonVariants({ variant: "outline", size: "sm" })}
    >
      {label}
    </Link>
  );
}

function Export({ path, query }: { path: string; query: StatsQuery }) {
  const [failed, setFailed] = React.useState(false);
  return (
    <span className="flex items-center gap-2">
      {failed && <span role="alert">Export failed.</span>}
      <Button
        variant="outline"
        size="sm"
        aria-label={`Download ${path.replace("/", " ")} as CSV`}
        onClick={() => {
          setFailed(false);
          downloadCsv(path, query, localStorage.getItem("token")).catch(() => setFailed(true));
        }}
      >
        <RiDownload2Line size={15} aria-hidden="true" />
        CSV
      </Button>
    </span>
  );
}

function Detail({ query, departure, arrival }: { query: StatsQuery; departure: string; arrival: string }) {
  const detail = useGetRouteDetailQuery({ ...query, departure, arrival });
  return (
    <Loaded query={detail}>
      {(data) => (
        <div className="space-y-3 text-sm">
          <TrendChart data={data.history.map((day) => ({ ...day, prev_flights: null }))} />
          <p>
            <span className="font-bold">Aircraft: </span>
            {data.aircraft_types.map((item) => `${item.name} (${item.flights})`).join(", ") || "none"}
          </p>
          <p>
            <span className="font-bold">Top pilots: </span>
            {data.pilots.map((item) => `${item.callsign ?? item.name} (${item.flights})`).join(", ") || "none"}
          </p>
        </div>
      )}
    </Loaded>
  );
}

function Figures({ query }: { query: StatsQuery }) {
  const [open, setOpen] = React.useState("");
  const top = useGetRouteRankingQuery({ ...query, page_size: 10 });
  const gaps = useGetRouteGapsQuery({ ...query, page_size: 10 });
  const days = useGetFlightsPerDayQuery({ ...query, page_size: 366 });
  const airports = useGetAirportWeekdayQuery(query);

  return (
    <>
      <Section title="Top routes" note={<Export path="routes/ranking" query={query} />}>
        <Loaded query={top} empty={(data) => data.items.length === 0}>
          {(data) => (
            <ul className="divide-y divide-border">
              {data.items.map((route) => {
                const key = `${route.departure}-${route.arrival}`;
                return (
                  <li key={key} className="space-y-2 py-2 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="flex flex-wrap items-center gap-x-3">
                        <span className="text-base">
                          <RoutePair departure={route.departure} arrival={route.arrival} />
                        </span>
                        <span className="tabular-nums">
                          {route.flights} flights <Change now={route.flights} before={route.prev_flights} />
                        </span>
                        <span className="tabular-nums text-muted-foreground">
                          {hoursOf(route)} h, {route.pilots} pilots
                        </span>
                        <span className="tabular-nums text-muted-foreground">{routeSplit(route)}</span>
                      </span>
                      <span className="flex gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          aria-expanded={open === key}
                          aria-label={`Details of ${key}`}
                          onClick={() => setOpen(open === key ? "" : key)}
                        >
                          Details
                        </Button>
                        <ScheduleLink departure={route.departure} arrival={route.arrival} />
                      </span>
                    </div>
                    {open === key && (
                      <>
                        <Detail query={query} departure={route.departure} arrival={route.arrival} />
                        <ScheduleLink departure={route.arrival} arrival={route.departure} label="Schedule return leg" />
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Loaded>
      </Section>

      <Section title="Least flown" note={<Export path="routes/gaps" query={query} />}>
        <Loaded query={gaps} empty={(data) => data.items.length === 0}>
          {(data) => (
            <ul className="divide-y divide-border">
              {data.items.map((route) => (
                <li key={route.route_id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <span className="flex flex-wrap items-center gap-x-3">
                    <span className="text-base font-bold">
                      {route.departure}-{route.arrival}
                    </span>
                    <span className="text-muted-foreground">{route.fltnum}</span>
                    <span className="tabular-nums">
                      {route.ever_flown ? `${route.flights} flights` : "Never flown"}
                    </span>
                  </span>
                  <ScheduleLink departure={route.departure} arrival={route.arrival} />
                </li>
              ))}
            </ul>
          )}
        </Loaded>
      </Section>

      <Section title="Flights over time">
        {/* A longer period than the page holds would draw only its start. */}
        <Loaded query={days} empty={(data) => data.items.length === 0}>
          {(data) =>
            data.total > data.items.length ? (
              <p className="py-2 text-sm">Pick a period of a year or less to see the chart.</p>
            ) : (
              <TrendChart data={data.items} />
            )
          }
        </Loaded>
      </Section>

      <Section title="Departures by weekday">
        <Loaded query={airports} empty={(data) => data.items.length === 0}>
          {(data) => (
            <Heatmap
              label="Departures by airport and weekday"
              columns={WEEKDAYS}
              rows={data.items.map((row) => ({
                label: row.airport,
                cells: row.weekdays.map((value, day) => ({
                  value,
                  description: `${row.airport}, ${WEEKDAYS[day]}: ${value} departures`,
                })),
              }))}
            />
          )}
        </Loaded>
      </Section>
    </>
  );
}

export default function RouteAnalytics() {
  const { query, controls } = useStatsFilters();
  return (
    <Page title="Route Analytics" className="max-w-6xl space-y-4">
      <Link to="/staff/route-map" className={buttonVariants({ variant: "outline", size: "sm" })}>
        Open route map
      </Link>
      {controls}
      {query ? <Figures query={query} /> : <p className="text-sm text-muted-foreground">Pick both dates.</p>}
    </Page>
  );
}
