import { useCallback, useMemo, useState } from "react";
import { RiCloseLine, RiPlaneLine } from "@remixicon/react";

import { TrackerMap, type Focus, type Pin } from "@/components/ops/TrackerMap";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { WarehouseBatch } from "@/lib/cargoBatches";
import type { Line } from "@/lib/tracker";
import { cn } from "@/lib/utils";
import type { AirportSummary } from "./useWarehouse";

const TIERS = ["ALL", "HUB", "MAJOR", "SPOKE"] as const;

const count = (n: number) => `${n} ${n === 1 ? "pallet" : "pallets"}`;

/**
 * The Fleet Tracker's map with a marker per airport and a panel beside it. The panel lists the
 * airports with pallets; picking one draws where they go and lists them, and picking a
 * destination narrows the list to that route.
 */
export default function CargoWarehouseMap({
  airports,
  selectedAirport,
  batches,
  renderBatches,
  onSelectAirport,
  filters,
}: {
  airports: AirportSummary[];
  selectedAirport: string;
  batches: WarehouseBatch[];
  renderBatches: (batches: WarehouseBatch[]) => React.ReactNode;
  onSelectAirport: (icao: string) => void;
  /** Narrows the picked airport's pallets. */
  filters?: React.ReactNode;
}) {
  const [tier, setTier] = useState<(typeof TIERS)[number]>("ALL");
  const [hovered, setHovered] = useState<string | null>(null);
  // The destination narrowed to, remembered with the airport it belongs to.
  const [picked, setPicked] = useState<{ from: string; to: string } | null>(null);

  const open = selectedAirport !== "ALL";
  const destinationKey = [...new Set(batches.map((b) => b.destinationIcao))].sort().join(",");
  const destinations = useMemo(() => new Set(destinationKey.split(",").filter(Boolean)), [destinationKey]);
  const route = picked?.from === selectedAirport && destinations.has(picked.to) ? picked.to : null;
  const current = airports.find((a) => a.icao === selectedAirport);
  const listed = route ? batches.filter((b) => b.destinationIcao === route) : batches;

  const shown = airports.filter(
    (ap) =>
      ap.icao === selectedAirport ||
      destinations.has(ap.icao) ||
      ((tier === "ALL" || ap.tier === tier) && (ap.palletCount > 0 || ap.readyFleet.length > 0)),
  );

  const choose = (icao: string) => {
    setHovered(null);
    if (open && icao !== selectedAirport && destinations.has(icao)) setPicked({ from: selectedAirport, to: icao });
    else onSelectAirport(icao);
  };

  const pins: Pin[] = shown.map((ap) => {
    const selected = ap.icao === selectedAirport;
    const target = ap.icao === route;
    return {
      id: ap.icao,
      position: [ap.lon, ap.lat],
      priority: selected || target,
      content: (
        <button
          type="button"
          aria-pressed={selected || target}
          aria-label={`${ap.icao}, ${ap.city}, ${count(ap.palletCount)}`}
          onClick={() => choose(ap.icao)}
          onPointerEnter={() => setHovered(ap.icao)}
          onPointerLeave={() => setHovered(null)}
          onFocus={() => setHovered(ap.icao)}
          onBlur={() => setHovered(null)}
          className={cn(
            "whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-bold tabular-nums shadow-sm transition-transform hover:scale-110 focus-visible:outline-2 focus-visible:outline-ring",
            selected ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground",
            target && "border-2 border-primary",
          )}
        >
          {ap.icao} {ap.palletCount > 0 && <span className="font-normal">{ap.palletCount}</span>}
        </button>
      ),
    };
  });

  const pointed = shown.find((a) => a.icao === hovered);
  const hover = pointed
    ? {
        id: pointed.icao,
        position: [pointed.lon, pointed.lat] as [number, number],
        content: (
          <div role="status" className="pointer-events-none w-max rounded-xl border border-border bg-card px-3 py-2 text-sm shadow-lg max-md:hidden">
            <p className="font-bold text-foreground">
              {pointed.icao} <span className="font-normal text-primary [font-family:var(--font-artistic)]">{pointed.city}</span>
            </p>
            <p className="tabular-nums text-muted-foreground">
              {count(pointed.palletCount)}
              {pointed.readyFleet.length > 0 && ` \u00b7 ${pointed.readyFleet[0].registration} ready`}
            </p>
          </div>
        ),
      }
    : null;

  // Memoised so that the map only redraws and moves when something really changed.
  const { lines, focus } = useMemo(() => {
    const at = new Map(airports.map((ap) => [ap.icao, [ap.lon, ap.lat] as [number, number]]));
    const origin = at.get(selectedAirport);
    const places = (icaos: string[]) => icaos.flatMap((icao) => { const place = at.get(icao); return place ? [place] : []; });
    const ends = [...destinations].filter((icao) => icao !== selectedAirport);
    const lines: Line[] = origin
      ? ends.flatMap((icao) => places([icao]).map((end) => ({ registration: icao, state: "flying", kind: "ahead", points: [origin, end] })))
      : [];
    const stocked = airports.filter((ap) => ap.palletCount > 0).map((ap) => ap.icao);
    const focus: Focus = {
      key: `${selectedAirport}|${destinationKey}|${stocked.length > 0}`,
      points: origin ? [origin, ...places(ends)] : places(stocked),
    };
    return { lines, focus };
  }, [airports, selectedAirport, destinations, destinationKey]);

  // The route pointed at or narrowed to stands out; the rest fade.
  const lit = (hovered && destinations.has(hovered) ? hovered : null) ?? route;
  const opacity = useCallback((icao: string) => (!lit || icao === lit ? 1 : 0.2), [lit]);

  const stocked = shown.filter((a) => a.palletCount > 0);

  const wide = typeof window !== "undefined" && window.innerWidth >= 768;
  const panel =
    "absolute inset-x-2 bottom-2 z-10 flex max-h-[55%] flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-lg md:inset-x-auto md:bottom-auto md:right-4 md:top-4 md:max-h-[calc(100%-2rem)] md:w-96";

  return (
    <div data-testid="warehouse-map-panel" className="relative h-full overflow-hidden">
      <TrackerMap
        label="Warehouse map"
        padding={wide ? { top: 140, right: 440, bottom: 60, left: 60 } : { top: 140, right: 30, bottom: 340, left: 30 }}
        worldCopies
        pins={pins}
        labels={[]}
        lines={lines}
        opacity={opacity}
        focus={focus}
        panel={false}
        hover={hover}
        center={null}
      />

      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex flex-col items-start gap-3 bg-gradient-to-b from-background/90 to-transparent px-4 pb-10 pt-4 md:px-7 md:pt-6">
        <h1 className="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">Cargo Map</h1>
        <Tabs variant="underline" value={tier} onValueChange={(value) => setTier(value as (typeof TIERS)[number])} className="pointer-events-auto">
          <TabsList aria-label="Airport tier" className="rounded-full bg-card px-2 shadow">
            {TIERS.map((key) => (
              <TabsTrigger key={key} value={key}>
                {key === "ALL" ? "All tiers" : key.charAt(0) + key.slice(1).toLowerCase()}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>

        {!open ? (
          <section
            aria-label="Airports with pallets"
            className={cn(panel, "overflow-y-auto")}
          >
            <ul className="divide-y divide-border px-3">
              {stocked.map((ap) => (
                <li key={ap.icao}>
                  <button
                    type="button"
                    onClick={() => choose(ap.icao)}
                    onPointerEnter={() => setHovered(ap.icao)}
                    onPointerLeave={() => setHovered(null)}
                    className="flex w-full items-baseline justify-between gap-3 rounded-lg px-1 py-2.5 text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    <span className="min-w-0">
                      <span className="text-base font-bold text-foreground">{ap.icao}</span>{" "}
                      <span className="text-primary [font-family:var(--font-artistic)]">{ap.city}</span>
                    </span>
                    <span className="shrink-0 text-sm tabular-nums text-muted-foreground">{count(ap.palletCount)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : (
          <section
            aria-label={`${selectedAirport} pallets`}
            className={panel}
          >
            <div className="flex items-start justify-between gap-2 px-4 py-3">
              <div className="min-w-0">
                <h2 className="text-lg font-bold text-foreground">
                  {selectedAirport}
                  {route && ` \u2192 ${route}`}{" "}
                  <span className="font-normal text-primary [font-family:var(--font-artistic)]">
                    {airports.find((a) => a.icao === (route ?? selectedAirport))?.city}
                  </span>
                </h2>
                {current && current.readyFleet.length > 0 && (
                  <p className="flex items-center gap-1 text-sm text-muted-foreground">
                    <RiPlaneLine className="size-4" aria-hidden="true" />
                    {current.readyFleet[0].registration} ready
                  </p>
                )}
                {route && (
                  <div className="flex flex-wrap gap-x-3">
                    <Button type="button" variant="ghost" size="sm" className="-ml-3" onClick={() => setPicked(null)}>
                      All destinations
                    </Button>
                    {(airports.find((a) => a.icao === route)?.palletCount ?? 0) > 0 && (
                      <Button type="button" variant="ghost" size="sm" onClick={() => onSelectAirport(route)}>
                        Pallets at {route}
                      </Button>
                    )}
                  </div>
                )}
              </div>
              <Button type="button" variant="ghost" size="icon" aria-label="Close airport" onClick={() => onSelectAirport("ALL")}>
                <RiCloseLine aria-hidden="true" />
              </Button>
            </div>
            {filters && <div className="px-3 pb-3">{filters}</div>}
            <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
              {listed.length === 0 ? (
                <p className="py-6 text-center text-sm font-semibold text-muted-foreground">No pallets match.</p>
              ) : (
                renderBatches(listed)
              )}
            </div>
          </section>
        )}
    </div>
  );
}
