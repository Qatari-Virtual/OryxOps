import * as React from "react";
import { RiBriefcase4Line, RiLockLine } from "@remixicon/react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  countCabinSeats,
  type CabinClass,
  type CabinLayoutConfig,
  type CabinZoneConfig,
} from "@/config/cabinLayouts";
import { cn } from "@/lib/utils";
import { A21NLowerHull, A21NMainHull } from "./A21NHull";
import { SeatIcon, type SeatVisualState } from "./SeatIcon";

export interface PaxCabinMapProps {
  layout: CabinLayoutConfig;
  /** Boarded passenger counts keyed by cabin class. */
  boardedByCabin: Partial<Record<CabinClass, number>>;
  /** Optional reputation-capped available seats per cabin (seats beyond this render as `unavailable`). */
  availableByCabin?: Partial<Record<CabinClass, number>>;
  /** Controlled active tab (defaults to CABIN). */
  defaultTab?: "CABIN" | "BELLY";
  /** Optional compact title shown above the deck map. */
  heading?: string;
  className?: string;
}

function renderHull(icao: string, deck: "MAIN" | "LOWER") {
  if (icao.toUpperCase() === "A21N" || icao.toUpperCase() === "A321") {
    return deck === "MAIN" ? <A21NMainHull /> : <A21NLowerHull />;
  }
  // Fallback for future airframes registered in CABIN_LAYOUTS before their hull TSX is added
  return deck === "MAIN" ? <A21NMainHull /> : <A21NLowerHull />;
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
    const blocks = zone.rowOverrides?.[rowNum] ?? zone.pattern;
    blocks.forEach((count, blockIdx) => {
      for (let s = 0; s < count; s += 1) {
        const key = `${rowNum}-${blockIdx}-${s}`;
        if (idx < maxBoarded) states.set(key, "occupied");
        else if (idx < maxAvailable) states.set(key, "empty");
        else states.set(key, "unavailable");
        idx += 1;
      }
    });
  }
  return states;
}

/**
 * Reusable, data-driven passenger cabin & belly hold map.
 * - Reads geometry and seat rules from `CabinLayoutConfig` (`cabinLayouts.ts`).
 * - Switches between **Cabin (Seats)** and **Lower Deck (Belly)** with underline tabs.
 * - Auto-locks lower-deck `BAG` slots from boarded passenger count.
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

  return (
    <div className={cn("space-y-3", className)} data-testid={`pax-cabin-map-${layout.icao}`}>
      {heading && (
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-sm font-bold text-foreground">{heading}</h3>
          <span className="text-xs text-muted-foreground tabular-nums">
            {totalBoarded} / {totalSeats} pax seated
          </span>
        </div>
      )}

      <Tabs defaultValue={defaultTab} className="w-full">
        <TabsList variant="underline" className="w-full justify-start gap-4 border-b border-border">
          <TabsTrigger value="CABIN" className="tabular-nums">
            Cabin {totalBoarded}/{totalSeats}
          </TabsTrigger>
          <TabsTrigger value="BELLY" className="tabular-nums">
            Lower Deck {bagSlotsLocked}/{totalBellySlots} BAG
          </TabsTrigger>
        </TabsList>

        <TabsContent value="CABIN" className="pt-3">
          <div className="overflow-x-auto pb-2">
            <div className="min-w-[920px] space-y-2">
              {/* Scaled outer fuselage silhouette */}
              <div
                className="relative mx-auto w-full"
                style={{ aspectRatio: layout.aspectRatio }}
              >
                {renderHull(layout.icao, "MAIN")}

                {/* Horizontal seat grid positioned inside straight cylinder cabin zone */}
                <div
                  className="absolute z-10 flex items-center gap-2 overflow-hidden px-1"
                  style={{ left: "13%", width: "68%", top: "24%", height: "52%" }}
                >
                  {layout.zones.map((zone, zoneIdx) => {
                    const boarded = boardedByCabin[zone.cabin] ?? 0;
                    const available = availableByCabin?.[zone.cabin];
                    const stateMap = buildZoneSeatStates(zone, boarded, available);
                    const seatSize =
                      zone.seatType === "business-recliner" ? "h-[14px] w-[14px]" : "h-[11px] w-[11px]";

                    return (
                      <React.Fragment key={zone.cabin}>
                        {zoneIdx > 0 && (
                          <div
                            aria-hidden="true"
                            className="h-[82%] w-px shrink-0 bg-border"
                          />
                        )}
                        <div
                          data-testid={`cabin-zone-${zone.cabin}`}
                          className="flex h-full items-center gap-[3px]"
                        >
                          {zone.rows.map((rowNum) => {
                            const blocks = zone.rowOverrides?.[rowNum] ?? zone.pattern;
                            const hasBreak = zone.breakBeforeRows?.includes(rowNum);

                            return (
                              <React.Fragment key={rowNum}>
                                {hasBreak && (
                                  <div
                                    aria-hidden="true"
                                    className="mx-1 h-[76%] w-[2px] shrink-0 rounded-full bg-border"
                                  />
                                )}
                                <div
                                  className="flex h-full flex-col justify-between py-[2px]"
                                  title={`Row ${rowNum} (${zone.label})`}
                                >
                                  {blocks.map((count, blockIdx) => (
                                    <div key={blockIdx} className="flex flex-col gap-[1.5px]">
                                      {Array.from({ length: count }).map((_, s) => {
                                        const key = `${rowNum}-${blockIdx}-${s}`;
                                        const seatState = stateMap.get(key) ?? "empty";
                                        return (
                                          <SeatIcon
                                            key={key}
                                            seatType={zone.seatType}
                                            state={seatState}
                                            sizeClass={seatSize}
                                            label={`Row ${rowNum} ${zone.label} seat (${seatState})`}
                                            className="rounded-[2px] ring-[0.5px]"
                                          />
                                        );
                                      })}
                                    </div>
                                  ))}
                                </div>
                              </React.Fragment>
                            );
                          })}
                        </div>
                      </React.Fragment>
                    );
                  })}
                </div>
              </div>

              {/* Concise legend (no clutter) */}
              <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                {layout.zones.map((z) => {
                  const b = Math.max(0, Math.min(z.totalSeats, Math.round(boardedByCabin[z.cabin] ?? 0)));
                  return (
                    <span key={z.cabin} className="tabular-nums">
                      <span className="font-semibold text-foreground">{z.label}:</span> {b}/{z.totalSeats} ({z.pitchInches}&quot; pitch)
                    </span>
                  );
                })}
                <span className="ml-auto flex items-center gap-3">
                  <span className="inline-flex items-center gap-1.5">
                    <SeatIcon seatType="economy" state="empty" sizeClass="h-3.5 w-3.5" />
                    Empty
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <SeatIcon seatType="economy" state="occupied" sizeClass="h-3.5 w-3.5" />
                    Seated
                  </span>
                </span>
              </div>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="BELLY" className="pt-3">
          <div className="overflow-x-auto pb-2">
            <div className="min-w-[820px] space-y-2">
              <div
                className="relative mx-auto w-full"
                style={{ aspectRatio: layout.aspectRatio }}
              >
                {renderHull(layout.icao, "LOWER")}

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
                  {bagSlotsLocked} BAG locked ({totalBoarded * layout.belly.bagWeightPerPaxKg} kg)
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
