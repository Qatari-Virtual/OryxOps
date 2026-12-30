import * as React from "react";

import { Section } from "@/components/layout/Page";
import { Choice, Loaded } from "@/components/staff/stats";
import { useGetRouteMapQuery, type MapRoute, type StatsQuery } from "@/store/api/analyticsApi";

const RouteMap = React.lazy(() => import("@/components/staff/RouteMap").then((m) => ({ default: m.RouteMap })));

const HOURS = Array.from({ length: 24 }, (_, hour) => String(hour));
const routeKey = (route: MapRoute) => `${route.departure}-${route.arrival}`;
const at = (hour: string, minutes: string) => `${hour.padStart(2, "0")}:${minutes}`;

export function RouteMapSection({ query }: { query: StatsQuery }) {
  const [from, setFrom] = React.useState("any");
  const [to, setTo] = React.useState("23");
  const [selected, setSelected] = React.useState("");
  const timed = from !== "any";
  const map = useGetRouteMapQuery({
    ...query,
    // Only the flight log knows when a flight left.
    ...(timed ? { source: "if_flight_log", hour_from: from, hour_to: to } : {}),
  });
  const { refetch } = map;
  const expires = map.currentData?.expires_at;
  React.useEffect(() => {
    if (!expires) return;
    const timer = setTimeout(refetch, Math.max(10_000, Date.parse(expires) - Date.now()));
    return () => clearTimeout(timer);
  }, [expires, refetch]);

  return (
    <Section title="Route map">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Choice
          label="Departing from hour"
          value={from}
          options={[["any", "Any time"], ...HOURS.map((h): [string, string] => [h, `From ${at(h, "00")} UTC`])]}
          onChange={setFrom}
        />
        {timed && (
          <Choice
            label="Departing until hour"
            value={to}
            options={HOURS.map((h): [string, string] => [h, `Until ${at(h, "59")} UTC`])}
            onChange={setTo}
          />
        )}
      </div>
      <p className="text-sm text-muted-foreground">
        {timed
          ? "Infinite Flight flight log, fleet aircraft only. It goes back 180 days."
          : "Accepted PIREPs. Pick a time to use the flight log."}
      </p>
      {map.isError ? (
        <p role="alert" className="text-sm font-semibold">
          {(map.error as { data?: { detail?: string } }).data?.detail ?? "The map could not be loaded."}
        </p>
      ) : (
        <Loaded query={map} empty={(data) => data.items.length === 0}>
          {(data) => (
            <div className="space-y-2">
              <React.Suspense fallback={<div className="h-80 sm:h-[28rem]" />}>
                <RouteMap routes={data.items} selected={selected} onSelect={setSelected} />
              </React.Suspense>
              <p className="text-sm font-semibold" role="status">
                {data.items.find((route) => routeKey(route) === selected)
                  ? `${selected}: ${data.items.find((route) => routeKey(route) === selected)!.flights} flights`
                  : `${data.total} routes. Thicker lines are flown more.`}
                {!data.complete && " Some aircraft are still missing."}
              </p>
              <details className="text-sm">
                <summary className="cursor-pointer font-semibold">Show as list</summary>
                <ul className="max-h-64 overflow-auto">
                  {data.items.map((route) => (
                    <li key={routeKey(route)}>
                      <button
                        type="button"
                        aria-pressed={routeKey(route) === selected}
                        onClick={() => setSelected(routeKey(route))}
                        className="w-full py-1 text-left tabular-nums aria-pressed:font-bold"
                      >
                        {routeKey(route)}: {route.flights} flights
                      </button>
                    </li>
                  ))}
                </ul>
              </details>
            </div>
          )}
        </Loaded>
      )}
    </Section>
  );
}
