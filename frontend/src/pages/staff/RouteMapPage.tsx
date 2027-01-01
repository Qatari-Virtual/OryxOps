import * as React from "react";
import { Link } from "react-router-dom";
import { RiCloseLine, RiEqualizerLine } from "@remixicon/react";
import { skipToken } from "@reduxjs/toolkit/query";

import { RoutePair, routeSplit } from "@/components/ops/RoutePair";
import { FREQUENCY_COLORS, RouteMap } from "@/components/staff/RouteMap";
import { Choice, useStatsFilters } from "@/components/staff/stats";
import { Button, buttonVariants } from "@/components/ui/button";
import { nauticalMiles } from "@/lib/geo";
import { cn } from "@/lib/utils";
import { useGetRouteMapQuery, type MapRoute } from "@/store/api/analyticsApi";

const SURFACE = "rounded-2xl bg-card/90 backdrop-blur-md";
const NONE: MapRoute[] = [];
const HOURS = Array.from({ length: 24 }, (_, hour) => String(hour));
const at = (hour: string, minutes: string) => `${hour.padStart(2, "0")}:${minutes}`;
const routeKey = (route: MapRoute) => `${route.departure}-${route.arrival}`;
const flightsText = (flights: number) => `${flights} ${flights === 1 ? "flight" : "flights"}`;

/** What the line colours stand for, up to the busiest route shown. */
function ColorKey({ most }: { most: number }) {
  return (
    <div role="group" aria-label="Line colour" className="flex items-center gap-2 px-2 text-xs font-semibold tabular-nums text-muted-foreground">
      <span>Fewer</span>
      <span
        aria-hidden="true"
        className="h-1.5 flex-1 rounded-full"
        style={{ background: `linear-gradient(to right, ${FREQUENCY_COLORS.map((name) => `var(${name})`).join(", ")})` }}
      />
      <span>{flightsText(most)}</span>
    </div>
  );
}

export default function RouteMapPage() {
  const { query, controls } = useStatsFilters("grid grid-cols-2 gap-2");
  const [from, setFrom] = React.useState("any");
  const [to, setTo] = React.useState("23");
  const [selected, setSelected] = React.useState("");
  // Phones keep the filters folded away, to leave the map in view.
  const [filtering, setFiltering] = React.useState(false);
  const timed = from !== "any";

  const map = useGetRouteMapQuery(
    query
      ? {
          ...query,
          // Only the flight log knows when a flight left.
          ...(timed ? { source: "if_flight_log", hour_from: from, hour_to: to } : {}),
        }
      : skipToken,
  );
  const data = query ? map.currentData : undefined;
  const routes = data?.items ?? NONE;
  const chosen = routes.find((route) => routeKey(route) === selected);

  const { refetch } = map;
  const expires = data?.expires_at;
  React.useEffect(() => {
    if (!expires) return;
    const timer = setTimeout(refetch, Math.max(10_000, Date.parse(expires) - Date.now()));
    return () => clearTimeout(timer);
  }, [expires, refetch]);

  const status = !query
    ? "Pick both dates."
    : map.isError
      ? ((map.error as { data?: { detail?: string } }).data?.detail ?? "The map could not be loaded.")
      : !data
        ? "Loading routes"
        : data.total === 0
          ? "Nothing in this period."
          : `${data.total} ${data.total === 1 ? "route" : "routes"}${data.complete ? "" : ", some aircraft still missing"}`;

  return (
    <div
      className="relative h-(--page-height) overflow-hidden bg-background"
      onKeyDown={(event) => {
        if (event.key === "Escape") setSelected("");
      }}
    >
      <RouteMap routes={routes} selected={selected} onSelect={setSelected} />

      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 bg-gradient-to-b from-background/90 to-transparent px-4 pb-10 pt-4 md:px-7 md:pt-6">
        <h1 className="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">Route Map</h1>
      </div>

      <section
        aria-label="Routes and filters"
        className={cn(
          SURFACE,
          "absolute inset-x-2 bottom-2 z-20 flex flex-col gap-3 p-3 md:inset-x-auto md:bottom-auto md:right-7 md:top-6 md:h-auto md:max-h-[calc(100%-3rem)] md:w-80",
          filtering ? "h-[75%]" : "h-[40%]",
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <p role="status" className="text-sm font-extrabold">
            {status}
          </p>
          <span className="flex gap-1">
            {map.isError && (
              <Button variant="outline" size="sm" onClick={() => void refetch()}>
                Retry
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              className="md:hidden"
              aria-expanded={filtering}
              onClick={() => setFiltering(!filtering)}
            >
              <RiEqualizerLine className="size-4" aria-hidden="true" />
              Filters
            </Button>
          </span>
        </div>

        {/* One scroll for the whole sheet on phones; on desktop only the list scrolls. */}
        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto md:flex-1 md:overflow-hidden">
          <div className={cn("space-y-2", !filtering && "max-md:hidden")}>
            {controls}
            <div className="grid grid-cols-2 gap-2">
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
            <p className="text-xs text-muted-foreground">
              {timed
                ? "Infinite Flight flight log, fleet aircraft only. It goes back 180 days."
                : "Accepted PIREPs. Pick a time to use the flight log."}
            </p>
          </div>

          {routes.length > 0 && !chosen && <ColorKey most={Math.max(...routes.map((route) => route.flights))} />}

          {chosen ? (
            <article aria-label={routeKey(chosen)} className="space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-xl leading-none tracking-tight">
                    <RoutePair departure={chosen.departure} arrival={chosen.arrival} />
                  </h2>
                  <p className="mt-1 text-sm font-semibold tabular-nums text-muted-foreground">
                    {flightsText(chosen.flights)} · {Math.round(nauticalMiles(chosen.from, chosen.to))} nm
                  </p>
                  <p className="text-xs tabular-nums text-muted-foreground">{routeSplit(chosen)}</p>
                </div>
                <Button variant="ghost" size="icon" aria-label="Close" onClick={() => setSelected("")}>
                  <RiCloseLine className="size-4" aria-hidden="true" />
                </Button>
              </div>
              <div className="flex flex-wrap gap-2">
                <Link
                  to={`/staff/planner?dep=${chosen.departure}&to=${chosen.arrival}`}
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  Schedule this route
                </Link>
                <Link
                  to={`/staff/planner?dep=${chosen.arrival}&to=${chosen.departure}`}
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  Schedule return leg
                </Link>
              </div>
            </article>
          ) : (
            <ul className="min-h-0 md:overflow-y-auto">
              {routes.map((route) => (
                <li key={routeKey(route)}>
                  <button
                    type="button"
                    onClick={() => {
                      setFiltering(false);
                      setSelected(routeKey(route));
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-xl px-2 py-1.5 text-sm hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    <span className="tracking-tight">
                      <RoutePair departure={route.departure} arrival={route.arrival} />
                    </span>
                    <span className="text-xs font-semibold tabular-nums text-muted-foreground">
                      {flightsText(route.flights)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
