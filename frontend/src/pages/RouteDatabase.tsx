import { useEffect, useState, type FormEvent } from "react";
import { useAppDispatch, useAppSelector } from "../store/hooks";
import {
  fetchScheduleRoutes,
  fetchNextLegOptions,
  type RouteSearchFilters,
  type ScheduleRoute,
} from "../store/slices/scheduleSlice";

const PAGE_SIZE = 20;

function formatDuration(route: ScheduleRoute) {
  if (route.duration) return route.duration;
  if (route.duration_minutes == null) return "—";

  const hours = Math.floor(route.duration_minutes / 60);
  const minutes = route.duration_minutes % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

function AirportPair({ route }: { route: ScheduleRoute }) {
  return (
    <div className="flex items-center gap-2 min-w-0">
      <span className="font-bold tracking-wide text-gray-900 dark:text-white">
        {route.dep_icao}
      </span>
      <span className="text-brand text-lg">→</span>
      <span className="font-bold tracking-wide text-gray-900 dark:text-white">
        {route.arr_icao}
      </span>
    </div>
  );
}

function RouteCard({
  route,
  selected,
  onSelect,
  actionLabel,
}: {
  route: ScheduleRoute;
  selected: boolean;
  onSelect: () => void;
  actionLabel: string;
}) {
  return (
    <div
      className={`rounded-xl border p-4 transition-colors ${
        selected
          ? "border-brand bg-brand-pale/40 dark:bg-brand/10"
          : "border-brand-border bg-white dark:bg-gray-900"
      }`}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-gray-500">
              {route.flight_number || `Route #${route.id}`}
            </span>
            {route.featured && (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-800">
                Featured
              </span>
            )}
          </div>
          <AirportPair route={route} />
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-500">
            <span>Duration: {formatDuration(route)}</span>
            <span>Multiplier: {route.multiplier}x</span>
            <span>Available aircraft: {route.available_aircraft_count}</span>
          </div>
        </div>
        <button
          type="button"
          onClick={onSelect}
          className={`shrink-0 rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
            selected
              ? "bg-brand text-white"
              : "border border-brand-border text-brand hover:bg-brand-pale dark:hover:bg-gray-800"
          }`}
        >
          {actionLabel}
        </button>
      </div>
    </div>
  );
}

export default function RouteDatabase() {
  const dispatch = useAppDispatch();
  const { routeSearch, nextLegOptions } = useAppSelector((state) => state.schedule);

  const [departure, setDeparture] = useState("");
  const [arrival, setArrival] = useState("");
  const [aircraftType, setAircraftType] = useState("");
  const [unclaimedOnly, setUnclaimedOnly] = useState(false);
  const [activeFilters, setActiveFilters] = useState<RouteSearchFilters>({});
  const [selectedRoute, setSelectedRoute] = useState<ScheduleRoute | null>(null);

  useEffect(() => {
    dispatch(fetchScheduleRoutes({ page: 1, limit: PAGE_SIZE }));
  }, [dispatch]);

  const runSearch = (event?: FormEvent) => {
    event?.preventDefault();

    const filters: RouteSearchFilters = {
      dep_icao: departure.trim().toUpperCase() || undefined,
      arr_icao: arrival.trim().toUpperCase() || undefined,
      aircraft_type: aircraftType.trim() || undefined,
      unclaimed_only: unclaimedOnly ? true : undefined,
      page: 1,
      limit: PAGE_SIZE,
    };

    setActiveFilters(filters);
    setSelectedRoute(null);
    dispatch(fetchScheduleRoutes(filters));
  };

  const resetSearch = () => {
    setDeparture("");
    setArrival("");
    setAircraftType("");
    setUnclaimedOnly(false);
    setActiveFilters({});
    setSelectedRoute(null);
    dispatch(fetchScheduleRoutes({ page: 1, limit: PAGE_SIZE }));
  };

  const changePage = (page: number) => {
    dispatch(fetchScheduleRoutes({
      ...activeFilters,
      page,
      limit: PAGE_SIZE,
    }));
  };

  const selectFirstLeg = (route: ScheduleRoute) => {
    setSelectedRoute(route);
    dispatch(fetchNextLegOptions(route.id));
  };

  return (
    <div className="mx-auto w-full max-w-[1500px] space-y-6 p-4 md:p-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="mb-1 text-xs font-bold uppercase tracking-[0.18em] text-brand">
            Flight planning
          </p>
          <h1 className="text-3xl font-bold text-brand dark:text-white">
            Route Database
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-gray-500">
            Search available routes and explore compatible consecutive
            two-leg journeys.
          </p>
        </div>
        <div className="rounded-xl border border-brand-border bg-white px-4 py-3 dark:bg-gray-900">
          <p className="text-xs text-gray-500">Routes found</p>
          <p className="text-2xl font-bold text-brand dark:text-white">
            {routeSearch.total.toLocaleString()}
          </p>
        </div>
      </div>

      <form
        onSubmit={runSearch}
        className="rounded-2xl border border-brand-border bg-white p-4 shadow-sm dark:bg-gray-900 md:p-5"
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h2 className="font-bold text-gray-900 dark:text-white">
              Search routes
            </h2>
            <p className="mt-1 text-xs text-gray-500">
              Filter by airports and aircraft type.
            </p>
          </div>
          <span className="text-xs font-semibold text-gray-400">
            ICAO airport codes
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <label className="space-y-1.5">
            <span className="text-xs font-semibold text-gray-600 dark:text-gray-300">
              Departure
            </span>
            <input
              value={departure}
              onChange={(event) => setDeparture(event.target.value.toUpperCase())}
              maxLength={4}
              placeholder="e.g. OTHH"
              className="w-full rounded-lg border border-brand-border bg-gray-50 px-3 py-2.5 text-sm font-semibold uppercase outline-none focus:border-brand focus:ring-2 focus:ring-brand/15 dark:bg-gray-800 dark:text-white"
            />
          </label>

          <label className="space-y-1.5">
            <span className="text-xs font-semibold text-gray-600 dark:text-gray-300">
              Arrival
            </span>
            <input
              value={arrival}
              onChange={(event) => setArrival(event.target.value.toUpperCase())}
              maxLength={4}
              placeholder="e.g. KJFK"
              className="w-full rounded-lg border border-brand-border bg-gray-50 px-3 py-2.5 text-sm font-semibold uppercase outline-none focus:border-brand focus:ring-2 focus:ring-brand/15 dark:bg-gray-800 dark:text-white"
            />
          </label>

          <label className="space-y-1.5">
            <span className="text-xs font-semibold text-gray-600 dark:text-gray-300">
              Aircraft type (4-character ICAO)
            </span>
            <input
              value={aircraftType}
              onChange={(event) => setAircraftType(event.target.value.toUpperCase())}
              maxLength={4}
              placeholder="e.g. A359"
              className="w-full rounded-lg border border-brand-border bg-gray-50 px-3 py-2.5 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/15 dark:bg-gray-800 dark:text-white"
            />
          </label>

          <div className="flex items-end">
            <label className="flex min-h-[42px] w-full cursor-pointer items-center gap-2 rounded-lg border border-brand-border px-3 text-sm text-gray-600 dark:text-gray-300">
              <input
                type="checkbox"
                checked={unclaimedOnly}
                onChange={(event) => setUnclaimedOnly(event.target.checked)}
                className="h-4 w-4 accent-brand"
              />
              Unclaimed routes only
            </label>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={resetSearch}
            className="rounded-lg border border-brand-border px-4 py-2 text-sm font-semibold text-gray-600 hover:bg-gray-50 dark:text-gray-300 dark:hover:bg-gray-800"
          >
            Reset
          </button>
          <button
            type="submit"
            disabled={routeSearch.loading}
            className="rounded-lg bg-brand px-5 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {routeSearch.loading ? "Searching..." : "Search routes"}
          </button>
        </div>
      </form>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-gray-900 dark:text-white">
              Available routes
            </h2>
            <p className="text-xs text-gray-500">
              {routeSearch.total
                ? `Showing page ${routeSearch.page} of ${routeSearch.pages}`
                : "Search results will appear here."}
            </p>
          </div>
          <span className="text-xs text-gray-500">
            {routeSearch.items.length} on this page
          </span>
        </div>

        {routeSearch.error && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            {routeSearch.error}
          </div>
        )}

        {routeSearch.loading ? (
          <div className="rounded-xl border border-brand-border bg-white p-10 text-center dark:bg-gray-900">
            <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-brand-border border-t-brand" />
            <p className="mt-3 text-sm text-gray-500">Loading routes...</p>
          </div>
        ) : routeSearch.items.length === 0 ? (
          <div className="rounded-xl border border-dashed border-brand-border bg-white p-10 text-center dark:bg-gray-900">
            <p className="font-semibold text-gray-700 dark:text-gray-200">
              No routes found
            </p>
            <p className="mt-1 text-sm text-gray-500">
              Try changing your filters or clearing the search.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {routeSearch.items.map((route) => (
              <RouteCard
                key={route.id}
                route={route}
                selected={selectedRoute?.id === route.id}
                onSelect={() => selectFirstLeg(route)}
                actionLabel={selectedRoute?.id === route.id ? "Selected" : "Choose leg 1"}
              />
            ))}
          </div>
        )}

        {routeSearch.pages > 1 && (
          <div className="flex items-center justify-between rounded-xl border border-brand-border bg-white p-3 dark:bg-gray-900">
            <button
              type="button"
              disabled={routeSearch.page <= 1 || routeSearch.loading}
              onClick={() => changePage(routeSearch.page - 1)}
              className="rounded-lg border border-brand-border px-3 py-2 text-sm font-semibold text-gray-600 disabled:opacity-40 dark:text-gray-300"
            >
              Previous
            </button>
            <span className="text-xs font-semibold text-gray-500">
              Page {routeSearch.page} / {routeSearch.pages}
            </span>
            <button
              type="button"
              disabled={routeSearch.page >= routeSearch.pages || routeSearch.loading}
              onClick={() => changePage(routeSearch.page + 1)}
              className="rounded-lg border border-brand-border px-3 py-2 text-sm font-semibold text-gray-600 disabled:opacity-40 dark:text-gray-300"
            >
              Next
            </button>
          </div>
        )}
      </section>

      {selectedRoute && (
        <section className="space-y-4 rounded-2xl border border-brand-border bg-white p-4 shadow-sm dark:bg-gray-900 md:p-5">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-brand">
              Consecutive flight pairing
            </p>
            <h2 className="mt-1 text-xl font-bold text-gray-900 dark:text-white">
              Select your second leg
            </h2>
            <p className="mt-1 text-sm text-gray-500">
              Leg 1: {selectedRoute.flight_number || `Route #${selectedRoute.id}`} ·{" "}
              {selectedRoute.dep_icao} → {selectedRoute.arr_icao}
            </p>
          </div>

          {nextLegOptions.loading ? (
            <p className="rounded-xl bg-gray-50 p-4 text-sm text-gray-500 dark:bg-gray-800">
              Finding compatible connections...
            </p>
          ) : nextLegOptions.error ? (
            <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
              {nextLegOptions.error}
            </p>
          ) : nextLegOptions.first_leg_id === selectedRoute.id ? (
            <>
              <div className="rounded-xl bg-brand-pale/50 p-3 text-sm dark:bg-gray-800">
                <p className="font-semibold text-brand dark:text-white">
                  Connection airport: {nextLegOptions.connection_icao || selectedRoute.arr_icao}
                </p>
                <p className="mt-1 text-xs text-gray-600 dark:text-gray-300">
                  Matching aircraft type: {nextLegOptions.aircraft_type_matching || "—"}
                </p>
                <p className="mt-1 text-xs text-gray-500">
                  {nextLegOptions.total} compatible next-leg route(s) found.
                </p>
              </div>

              {nextLegOptions.items.length === 0 ? (
                <p className="rounded-xl border border-dashed border-brand-border p-5 text-center text-sm text-gray-500">
                  No compatible next legs are currently available from this airport.
                </p>
              ) : (
                <div className="space-y-3">
                  {nextLegOptions.items.map((route) => (
                    <RouteCard
                      key={route.id}
                      route={route}
                      selected={false}
                      onSelect={() => {
                        // This endpoint discovers options; it does not book or create a pairing.
                      }}
                      actionLabel="Compatible leg"
                    />
                  ))}
                </div>
              )}
              <p className="text-xs text-gray-400">
                Compatibility is based on the matching aircraft type at the
                connection airport; it does not reserve a specific aircraft.
              </p>
            </>
          ) : (
            <p className="text-sm text-gray-500">
              Select a route to load its compatible next legs.
            </p>
          )}
        </section>
      )}
    </div>
  );
}
