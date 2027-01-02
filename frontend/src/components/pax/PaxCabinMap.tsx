import * as React from "react";
import { RiBriefcase4Line, RiLockLine } from "@remixicon/react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  SEAT_TYPES,
  countCabinSeats,
  getRowColumns,
  type CabinClass,
  type CabinHullBlueprint,
  type CabinLayoutConfig,
  type CabinZoneConfig,
} from "@/config/cabinLayouts";
import { cn } from "@/lib/utils";
import { A21NLowerHull } from "./A21NHull";
import { SeatIcon, type SeatVisualState } from "./SeatIcon";

export interface PaxCabinMapProps {
  layout: CabinLayoutConfig;
  /** Boarded passenger counts keyed by cabin class. */
  boardedByCabin: Partial<Record<CabinClass, number>>;
  /** Optional reputation-capped available seats per cabin (seats beyond render as `unavailable`). */
  availableByCabin?: Partial<Record<CabinClass, number>>;
  /** Controlled active tab (defaults to CABIN). */
  defaultTab?: "CABIN" | "BELLY";
  /** Optional compact title shown above the deck map. */
  heading?: string;
  className?: string;
}

function buildZoneSeatStates(
  zone: CabinZoneConfig,
  boardedCount: number,
  availableCount?: number,
): Map<string, SeatVisualState> {
  const states = new Map<string, SeatVisualState>();
  let idx = 0;
  const maxBoarded = Math.max(0, Math.min(zone.totalSeats, Math.round(boardedCount)));
  const maxAvailable =
    availableCount === undefined
      ? zone.totalSeats
      : Math.max(maxBoarded, Math.min(zone.totalSeats, Math.round(availableCount)));

  for (const rowNum of zone.rows) {
    const blocks = getRowColumns(zone, rowNum);
    blocks.forEach((block, blockIdx) => {
      block.forEach((letter, seatIdx) => {
        if (!letter) return;
        const key = `${rowNum}-${blockIdx}-${seatIdx}`;
        if (idx < maxBoarded) states.set(key, "occupied");
        else if (idx < maxAvailable) states.set(key, "empty");
        else states.set(key, "unavailable");
        idx += 1;
      });
    });
  }
  return states;
}

function MaskLayer({
  svgUrl,
  color,
  className,
}: {
  svgUrl: string;
  color: string;
  className?: string;
}) {
  return (
    <div
      aria-hidden="true"
      className={cn("pointer-events-none absolute inset-0 h-full w-full", className)}
      style={{
        backgroundColor: color,
        WebkitMaskImage: `url('${svgUrl}')`,
        maskImage: `url('${svgUrl}')`,
        WebkitMaskSize: "contain",
        maskSize: "contain",
        WebkitMaskRepeat: "no-repeat",
        maskRepeat: "no-repeat",
        WebkitMaskPosition: "center",
        maskPosition: "center",
      }}
    />
  );
}

function CabinBlueprintHull({ hull, icao }: { hull: CabinHullBlueprint; icao: string }) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [diag, setDiag] = React.useState<string>("checking...");

  React.useEffect(() => {
    let active = true;
    const urls = [
      ["floor", hull.floorSvg],
      ["amen", hull.amenitiesSvg],
      ["lines", hull.linesSvg],
    ] as const;

    void (async () => {
      const box = ref.current?.getBoundingClientRect();
      const cs = ref.current?.lastElementChild
        ? window.getComputedStyle(ref.current.lastElementChild)
        : null;
      const results = await Promise.all(
        urls.map(async ([k, url]) => {
          try {
            const res = await fetch(url, { cache: "no-store" });
            const ct = res.headers.get("content-type") ?? "none";
            const txt = await res.text();
            return `${k}:${res.status} ct=${ct} len=${txt.length} head=${JSON.stringify(txt.slice(0, 24))}`;
          } catch (e) {
            return `${k}:ERR(${String(e)})`;
          }
        }),
      );
      const summary = [
        `[${icao}]`,
        `rect=${box ? `${Math.round(box.width)}x${Math.round(box.height)}` : "null"}`,
        `bg=${cs?.backgroundColor ?? "none"}`,
        `mask=${cs?.getPropertyValue("mask-image").slice(0, 60) || "none"}`,
        `wkitMask=${cs?.getPropertyValue("-webkit-mask-image").slice(0, 60) || "none"}`,
        ...results,
      ].join(" | ");
      console.info("[PAX-HULL-DEBUG]", summary);
      if (active) setDiag(summary);
    })();

    return () => {
      active = false;
    };
  }, [hull, icao]);

  return (
    <>
      <div
        ref={ref}
        data-testid={`cabin-blueprint-${icao}`}
        role="img"
        aria-label={`${icao} Airbus cabin blueprint`}
        className="pointer-events-none absolute inset-0 h-full w-full select-none"
      >
        <MaskLayer svgUrl={hull.floorSvg} color="var(--card)" />
        <MaskLayer svgUrl={hull.amenitiesSvg} color="var(--pax-amenity-bg)" />
        <MaskLayer svgUrl={hull.linesSvg} color="var(--cargo-hull-stroke)" />
      </div>
      <div
        data-testid="pax-hull-debug"
        className="pointer-events-auto absolute left-0 top-0 z-20 max-w-full rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] text-amber-800 dark:text-amber-200"
      >
        {diag}
      </div>
    </>
  );
}

/**
 * Reusable, data-driven horizontal passenger cabin & belly hold map (nose LEFT, matching cargo decks).
 * - **Cabin tab:** Real Airbus/Boeing ACAP horizontal nose-LEFT blueprint (3 CSS-mask layers for light/dark themes).
 *   Seat compartments sit accurately between real passenger/emergency doors and overwing exits.
 *   Starboard (D/E/F, H/K) is on top; Port (A/B/C) is on the bottom — true to top-down aircraft geometry.
 *   Seats keep their fixed cabin color whether empty or occupied; occupied seats overlay `--pax-figure`.
 * - **Lower Deck tab:** Matching horizontal nose-LEFT belly hold (`BF` / `BA`), auto-locking `BAG` slots.
 */
export function PaxCabinMap({
  layout,
  boardedByCabin,
  availableByCabin,
  defaultTab = "CABIN",
  heading,
  className,
}: PaxCabinMapProps) {
  const totalSeats = countCabinSeats(layout);
  const totalBoarded = layout.zones.reduce(
    (sum, z) => sum + Math.max(0, Math.min(z.totalSeats, Math.round(boardedByCabin[z.cabin] ?? 0))),
    0,
  );
  const totalBellySlots = layout.belly.forwardSlots + layout.belly.aftSlots;
  const bagSlotsLocked = Math.min(
    totalBellySlots,
    totalBoarded > 0 ? Math.ceil(totalBoarded / Math.max(1, layout.belly.bagsPerSlot)) : 0,
  );
  const openBellySlots = Math.max(0, totalBellySlots - bagSlotsLocked);

  const stateMaps = React.useMemo(
    () =>
      layout.zones.map((zone) =>
        buildZoneSeatStates(zone, boardedByCabin[zone.cabin] ?? 0, availableByCabin?.[zone.cabin]),
      ),
    [layout.zones, boardedByCabin, availableByCabin],
  );

  const legendCabins = React.useMemo(() => {
    const seen = new Set<string>();
    return layout.zones.filter((z) => {
      if (seen.has(z.cabin)) return false;
      seen.add(z.cabin);
      return true;
    });
  }, [layout.zones]);

  return (
    <div className={cn("space-y-3", className)} data-testid={`pax-cabin-map-${layout.icao}`}>
      {heading && (
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-sm font-bold text-foreground">{heading}</h3>
          <span className="text-xs font-medium text-muted-foreground tabular-nums">
            {totalBoarded} / {totalSeats} pax seated
          </span>
        </div>
      )}

      <Tabs defaultValue={defaultTab} variant="underline" className="w-full">
        <TabsList className="w-full">
          <TabsTrigger value="CABIN" className="tabular-nums">
            Cabin {totalBoarded}/{totalSeats}
          </TabsTrigger>
          <TabsTrigger value="BELLY" className="tabular-nums">
            Lower Deck {bagSlotsLocked}/{totalBellySlots} BAG
          </TabsTrigger>
        </TabsList>

        {/* HORIZONTAL NOSE-LEFT AIRBUS/BOEING CABIN BLUEPRINT + SEATS */}
        <TabsContent value="CABIN" className="pt-4">
          <div className="space-y-3">
            {/* Minimal cabin color + pax legend */}
            <div className="flex flex-wrap items-center justify-between gap-3 text-[11px] text-muted-foreground">
              <div className="flex flex-wrap items-center gap-3">
                {legendCabins.map((z) => (
                  <span key={z.cabin} className="inline-flex items-center gap-1.5">
                    <SeatIcon seatType={z.seatType} state="empty" sizeClass="h-4 w-4" />
                    {z.label}
                  </span>
                ))}
                <span className="inline-flex items-center gap-1.5">
                  <SeatIcon
                    seatType={layout.zones[0].seatType}
                    state="occupied"
                    sizeClass="h-4 w-4"
                  />
                  Pax seated
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums">
                {layout.zones.map((zone) => {
                  const boarded = Math.max(
                    0,
                    Math.min(zone.totalSeats, Math.round(boardedByCabin[zone.cabin] ?? 0)),
                  );
                  return (
                    <span key={zone.cabin} className="inline-flex items-center gap-1.5">
                      <span
                        className="inline-block h-2.5 w-2.5 rounded-[3px]"
                        style={{ backgroundColor: SEAT_TYPES[zone.seatType].colorVar }}
                        aria-hidden="true"
                      />
                      {zone.label}: {boarded}/{zone.totalSeats}
                    </span>
                  );
                })}
              </div>
            </div>

            {/* Smooth horizontal scroll container (matches B77F / A33F cargo deck UX) */}
            <div className="overflow-x-auto pb-2">
              <div
                className="relative mx-auto select-none"
                style={{
                  width: `${layout.cabinHull.minWidthPx}px`,
                  aspectRatio: layout.cabinHull.aspectRatio,
                }}
              >
                <CabinBlueprintHull hull={layout.cabinHull} icao={layout.icao} />

                {/* Seat compartments aligned cleanly between real doors/exits */}
                {layout.sections.map((section, sIdx) => {
                  const zone = layout.zones[section.zoneIndex];
                  const stateMap = stateMaps[section.zoneIndex];
                  const isWide = zone.seatType === "business-recliner";
                  const seatSize = isWide ? "h-[31px] w-[31px]" : "h-[22px] w-[22px]";
                  const gapClass = isWide ? "gap-[5px]" : "gap-[2px]";

                  return (
                    <div
                      key={`${zone.cabin}-sec-${sIdx}`}
                      data-testid={`cabin-section-${zone.cabin}-${sIdx}`}
                      data-cabin-zone={zone.cabin}
                      className="absolute z-10 flex flex-row justify-between"
                      style={{
                        left: `${section.leftPct}%`,
                        width: `${section.rightPct - section.leftPct}%`,
                        top: `${layout.cabinHull.innerTopPct}%`,
                        bottom: `${layout.cabinHull.innerBottomPct}%`,
                      }}
                    >
                      {section.rows.map((rowNum) => {
                        const [portBlock, stbdBlock] = getRowColumns(zone, rowNum);
                        // Rotate -90° CCW mapping: Starboard (D/E/F, H/K) reversed at TOP (window F/K outermost),
                        // Port (A/B/C) reversed at BOTTOM (aisle C outermost inward, window A outermost bottom).
                        const topSeats = [...stbdBlock].reverse().map((letter, revIdx) => ({
                          letter,
                          origIdx: stbdBlock.length - 1 - revIdx,
                        }));
                        const bottomSeats = [...portBlock].reverse().map((letter, revIdx) => ({
                          letter,
                          origIdx: portBlock.length - 1 - revIdx,
                        }));

                        return (
                          <div
                            key={rowNum}
                            className="flex h-full flex-col items-center justify-between"
                          >
                            {/* Starboard block (top) */}
                            <div className={cn("flex flex-col items-center", gapClass)}>
                              {topSeats.map(({ letter, origIdx }) => {
                                if (!letter) {
                                  return (
                                    <span
                                      key={`empty-s-${rowNum}-${origIdx}`}
                                      aria-hidden="true"
                                      className={cn("inline-block shrink-0", seatSize)}
                                    />
                                  );
                                }
                                const key = `${rowNum}-1-${origIdx}`;
                                const seatState = stateMap.get(key) ?? "empty";
                                return (
                                  <SeatIcon
                                    key={key}
                                    seatType={zone.seatType}
                                    state={seatState}
                                    facing="left"
                                    sizeClass={seatSize}
                                    label={`Row ${rowNum}${letter} (${zone.label}, ${seatState})`}
                                  />
                                );
                              })}
                            </div>

                            {/* Single quiet centered aisle row number */}
                            <span
                              aria-hidden="true"
                              className="flex flex-1 items-center justify-center text-[8.5px] font-semibold leading-none text-muted-foreground/80 tabular-nums"
                            >
                              {rowNum}
                            </span>

                            {/* Port block (bottom) */}
                            <div className={cn("flex flex-col items-center", gapClass)}>
                              {bottomSeats.map(({ letter, origIdx }) => {
                                if (!letter) {
                                  return (
                                    <span
                                      key={`empty-p-${rowNum}-${origIdx}`}
                                      aria-hidden="true"
                                      className={cn("inline-block shrink-0", seatSize)}
                                    />
                                  );
                                }
                                const key = `${rowNum}-0-${origIdx}`;
                                const seatState = stateMap.get(key) ?? "empty";
                                return (
                                  <SeatIcon
                                    key={key}
                                    seatType={zone.seatType}
                                    state={seatState}
                                    facing="left"
                                    sizeClass={seatSize}
                                    label={`Row ${rowNum}${letter} (${zone.label}, ${seatState})`}
                                  />
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>

            <p className="text-[11px] text-muted-foreground">{layout.variantNote}</p>
          </div>
        </TabsContent>

        {/* HORIZONTAL LOWER DECK BELLY HOLD */}
        <TabsContent value="BELLY" className="pt-4">
          <div className="overflow-x-auto pb-2">
            <div className="min-w-[680px] space-y-2">
              <div
                className="relative mx-auto w-full"
                style={{ aspectRatio: layout.aspectRatio }}
              >
                <A21NLowerHull />

                {/* Forward Hold (BF) slots */}
                <div
                  className="absolute z-10 grid gap-1"
                  style={{
                    left: "16.5%",
                    width: "21.5%",
                    top: "30.5%",
                    height: "37%",
                    gridTemplateColumns: `repeat(${layout.belly.forwardSlots}, minmax(0, 1fr))`,
                  }}
                >
                  {Array.from({ length: layout.belly.forwardSlots }).map((_, i) => {
                    const isLockedBag = i < bagSlotsLocked;
                    return (
                      <div
                        key={`BF-${i}`}
                        data-testid={`belly-slot-BF-${i + 1}`}
                        data-slot-state={isLockedBag ? "BAG" : "OPEN"}
                        className={cn(
                          "flex flex-col items-center justify-center rounded border text-[9px] font-bold tabular-nums",
                          isLockedBag
                            ? "border-amber-600/60 bg-amber-500/15 text-amber-700 dark:border-amber-400/60 dark:text-amber-300"
                            : "border-dashed border-border bg-card/60 text-muted-foreground",
                        )}
                      >
                        {isLockedBag ? (
                          <>
                            <RiLockLine className="h-3 w-3" aria-hidden="true" />
                            <span>BAG</span>
                          </>
                        ) : (
                          <span>L{i + 1}</span>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Aft Hold (BA) slots */}
                <div
                  className="absolute z-10 grid gap-1"
                  style={{
                    left: "52%",
                    width: "22%",
                    top: "30.5%",
                    height: "37%",
                    gridTemplateColumns: `repeat(${layout.belly.aftSlots}, minmax(0, 1fr))`,
                  }}
                >
                  {Array.from({ length: layout.belly.aftSlots }).map((_, i) => {
                    const globalIdx = layout.belly.forwardSlots + i;
                    const isLockedBag = globalIdx < bagSlotsLocked;
                    return (
                      <div
                        key={`BA-${i}`}
                        data-testid={`belly-slot-BA-${i + 1}`}
                        data-slot-state={isLockedBag ? "BAG" : "OPEN"}
                        className={cn(
                          "flex flex-col items-center justify-center rounded border text-[9px] font-bold tabular-nums",
                          isLockedBag
                            ? "border-amber-600/60 bg-amber-500/15 text-amber-700 dark:border-amber-400/60 dark:text-amber-300"
                            : "border-dashed border-border bg-card/60 text-muted-foreground",
                        )}
                      >
                        {isLockedBag ? (
                          <>
                            <RiLockLine className="h-3 w-3" aria-hidden="true" />
                            <span>BAG</span>
                          </>
                        ) : (
                          <span>L{globalIdx + 1}</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground tabular-nums">
                <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-400">
                  <RiBriefcase4Line className="h-3.5 w-3.5" aria-hidden="true" />
                  {bagSlotsLocked} BAG locked ({(totalBoarded * layout.belly.bagWeightPerPaxKg).toLocaleString("en-US")} kg)
                </span>
                <span>{openBellySlots} open for ANY cargo pallets</span>
              </div>
            </div>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
