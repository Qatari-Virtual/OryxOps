import * as React from "react";
import { RiBriefcase4Line, RiLockLine, RiRestTimeLine, RiRestaurantLine } from "@remixicon/react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  countCabinSeats,
  getRowColumns,
  type CabinAmenityBlock,
  type CabinClass,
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
  /** Max visual cabin height / compact mode toggle. */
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

function AmenityStrip({ items }: { items: CabinAmenityBlock[] }) {
  return (
    <div className="flex w-full items-center gap-1.5 px-6">
      {items.map((item, idx) => (
        <div
          key={`${item.kind}-${idx}`}
          style={{ flex: item.span ?? 1 }}
          className={cn(
            "flex h-7 items-center justify-center gap-1 rounded-md border text-[10px] font-semibold tracking-wide",
            item.kind === "WC"
              ? "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300"
              : "border-border bg-muted/70 text-muted-foreground",
          )}
        >
          {item.kind === "WC" ? (
            <RiRestTimeLine className="h-3 w-3" aria-hidden="true" />
          ) : (
            <RiRestaurantLine className="h-3 w-3" aria-hidden="true" />
          )}
          <span>{item.label}</span>
        </div>
      ))}
    </div>
  );
}

function ExitRowBanner() {
  return (
    <div className="relative my-1.5 flex w-full items-center justify-between px-0.5">
      <span className="inline-flex items-center gap-1 text-[9px] font-bold tracking-wider text-amber-600 dark:text-amber-400">
        <span className="inline-block h-2.5 w-1 rounded-full bg-amber-500" aria-hidden="true" />
        EXIT
      </span>
      <span className="mx-2 h-px flex-1 border-t border-dashed border-amber-500/40" aria-hidden="true" />
      <span className="inline-flex items-center gap-1 text-[9px] font-bold tracking-wider text-amber-600 dark:text-amber-400">
        EXIT
        <span className="inline-block h-2.5 w-1 rounded-full bg-amber-500" aria-hidden="true" />
      </span>
    </div>
  );
}

function FuselageNoseCap() {
  return (
    <svg
      viewBox="0 0 280 98"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="block w-full select-none"
      aria-hidden="true"
    >
      {/* Outer fuselage nose cone */}
      <path
        d="M 4 98 C 6 58, 52 24, 140 6 C 228 24, 274 58, 276 98"
        fill="var(--card)"
        stroke="var(--cargo-hull-stroke)"
        strokeWidth="2.2"
      />
      {/* Cockpit windshield panes (Airbus 6-pane nose silhouette) */}
      <g stroke="var(--cargo-hull-stroke)" strokeWidth="1.4" fill="var(--muted)">
        <path d="M 103 44 L 137 37 L 137 50 L 106 54 Z" strokeLinejoin="round" />
        <path d="M 177 44 L 143 37 L 143 50 L 174 54 Z" strokeLinejoin="round" />
        <path d="M 79 56 L 98 46 L 102 55 L 84 65 Z" strokeLinejoin="round" />
        <path d="M 201 56 L 182 46 L 178 55 L 196 65 Z" strokeLinejoin="round" />
        <path d="M 62 72 L 75 59 L 81 67 L 70 79 Z" strokeLinejoin="round" />
        <path d="M 218 72 L 205 59 L 199 67 L 210 79 Z" strokeLinejoin="round" />
      </g>
      {/* Subtle flight deck bulkhead line */}
      <line x1="20" y1="90" x2="260" y2="90" stroke="var(--border)" strokeWidth="1.2" strokeDasharray="3 3" />
    </svg>
  );
}

function FuselageTailCap() {
  return (
    <svg
      viewBox="0 0 280 76"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="block w-full select-none"
      aria-hidden="true"
    >
      {/* Tapered aft fuselage cone */}
      <path
        d="M 4 0 C 8 28, 52 56, 118 70 L 162 70 C 228 56, 272 28, 276 0"
        fill="var(--card)"
        stroke="var(--cargo-hull-stroke)"
        strokeWidth="2.2"
      />
      {/* Pressure bulkhead hint */}
      <line x1="36" y1="22" x2="244" y2="22" stroke="var(--border)" strokeWidth="1.2" strokeDasharray="3 3" />
      {/* APU cone line */}
      <path d="M 122 69 L 140 74 L 158 69" stroke="var(--cargo-hull-stroke)" strokeWidth="1.4" />
    </svg>
  );
}

/**
 * Reusable, data-driven passenger cabin & belly hold map.
 * - **Cabin tab:** Vertical nose-UP seat map (matches airline seat maps & zero horizontal clipping on phones/desktop).
 *   Dynamic fuselage walls expand cleanly to fit every row, aisle, exit door, galley, and lavatory.
 * - **Lower Deck tab:** Horizontal nose-LEFT belly hold (`BF` / `BA`) reusing the exact ACAP hull SVG,
 *   auto-locking `BAG` slots from boarded passenger count.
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

        {/* VERTICAL NOSE-UP SEAT MAP */}
        <TabsContent value="CABIN" className="pt-4">
          <div className="mx-auto w-full max-w-[330px]">
            {/* Legend */}
            <div className="mb-3 flex flex-wrap items-center justify-center gap-3 text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <SeatIcon seatType="economy" state="empty" sizeClass="h-4 w-4" />
                Empty
              </span>
              <span className="inline-flex items-center gap-1.5">
                <SeatIcon seatType="economy" state="occupied" sizeClass="h-4 w-4" />
                Seated
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-3 w-3 rounded-[2px] border border-border bg-card border-t-2 border-t-amber-500" aria-hidden="true" />
                Extra legroom
              </span>
            </div>

            {/* Nose + Cockpit */}
            <div className="mx-auto w-[280px]">
              <FuselageNoseCap />
            </div>

            {/* Straight Fuselage Tube containing Amenities + Cabin Zones */}
            <div
              className="relative mx-auto w-[280px] border-x-[2.2px] bg-card py-2.5"
              style={{ borderColor: "var(--cargo-hull-stroke)" }}
            >
              {/* Forward Galley / Lavatory */}
              <AmenityStrip items={layout.frontAmenities} />

              <div className="mt-2.5 space-y-3">
                {layout.zones.map((zone, zoneIdx) => {
                  const boarded = boardedByCabin[zone.cabin] ?? 0;
                  const available = availableByCabin?.[zone.cabin];
                  const stateMap = buildZoneSeatStates(zone, boarded, available);
                  const seatSize =
                    zone.seatType === "business-recliner" ? "h-9 w-9" : "h-[30px] w-[28px]";
                  const midAmenity = layout.midAmenities?.[zoneIdx];

                  return (
                    <React.Fragment key={zone.cabin}>
                      {midAmenity && (
                        <div className="my-2.5 border-y border-border/60 py-2">
                          <AmenityStrip items={midAmenity} />
                        </div>
                      )}

                      <div data-testid={`cabin-zone-${zone.cabin}`} className="space-y-1">
                        {/* Zone Header */}
                        <div className="flex items-center justify-between px-4 text-[10px]">
                          <span className="font-bold uppercase tracking-wider text-foreground">
                            {zone.label}
                          </span>
                          <span className="tabular-nums text-muted-foreground">
                            {Math.min(zone.totalSeats, Math.round(boarded))}/{zone.totalSeats} · {zone.pitchInches}&quot;
                          </span>
                        </div>

                        {/* Column Letter Headers */}
                        <div className="flex items-center justify-between px-1.5 text-[9.5px] font-semibold text-muted-foreground">
                          <span className="w-4" aria-hidden="true" />
                          <div className="flex flex-1 items-center justify-between px-1">
                            {zone.columns.map((block, bIdx) => (
                              <div key={bIdx} className="flex items-center gap-1">
                                {block.map((letter) => (
                                  <span
                                    key={letter}
                                    className={cn(
                                      "text-center",
                                      zone.seatType === "business-recliner" ? "w-9" : "w-[28px]",
                                    )}
                                  >
                                    {letter}
                                  </span>
                                ))}
                              </div>
                            ))}
                          </div>
                          <span className="w-4" aria-hidden="true" />
                        </div>

                        {/* Seat Rows */}
                        <div className="space-y-1.5 px-1.5">
                          {zone.rows.map((rowNum) => {
                            const blocks = getRowColumns(zone, rowNum);
                            const isExitBefore = zone.exitBeforeRows?.includes(rowNum);
                            const isExtraLegroom = zone.extraLegroomRows?.includes(rowNum);
                            const rightAmenity = zone.rowRightAmenity?.[rowNum];

                            return (
                              <React.Fragment key={rowNum}>
                                {isExitBefore && <ExitRowBanner />}
                                <div
                                  className={cn(
                                    "flex items-center justify-between",
                                    isExtraLegroom && "pt-1.5",
                                  )}
                                >
                                  {/* Left Row Number */}
                                  <span className="w-4 text-right text-[9.5px] font-semibold text-muted-foreground tabular-nums">
                                    {rowNum}
                                  </span>

                                  {/* Seat Blocks */}
                                  <div className="flex flex-1 items-center justify-between px-1">
                                    {blocks.map((block, blockIdx) => {
                                      // Optional small galley block replacing empty starboard half of row (e.g. A21N row 41)
                                      if (
                                        blockIdx === blocks.length - 1 &&
                                        rightAmenity &&
                                        block.every((l) => !l)
                                      ) {
                                        return (
                                          <div
                                            key={blockIdx}
                                            className="flex h-[30px] w-[92px] items-center justify-center gap-1 rounded-md border border-border bg-muted/70 text-[9.5px] font-semibold text-muted-foreground"
                                          >
                                            {rightAmenity === "WC" ? (
                                              <RiRestTimeLine className="h-3 w-3" aria-hidden="true" />
                                            ) : (
                                              <RiRestaurantLine className="h-3 w-3" aria-hidden="true" />
                                            )}
                                            <span>{rightAmenity === "WC" ? "WC" : "G"}</span>
                                          </div>
                                        );
                                      }

                                      return (
                                        <div key={blockIdx} className="flex items-center gap-1">
                                          {block.map((letter, seatIdx) => {
                                            if (!letter) {
                                              return (
                                                <span
                                                  key={`empty-${blockIdx}-${seatIdx}`}
                                                  aria-hidden="true"
                                                  className={cn("inline-block shrink-0", seatSize)}
                                                />
                                              );
                                            }
                                            const key = `${rowNum}-${blockIdx}-${seatIdx}`;
                                            const seatState = stateMap.get(key) ?? "empty";
                                            return (
                                              <SeatIcon
                                                key={key}
                                                seatType={zone.seatType}
                                                state={seatState}
                                                seatLetter={letter}
                                                extraLegroom={isExtraLegroom}
                                                sizeClass={seatSize}
                                                label={`Row ${rowNum}${letter} (${zone.label}, ${seatState})`}
                                              />
                                            );
                                          })}
                                        </div>
                                      );
                                    })}
                                  </div>

                                  {/* Right Row Number */}
                                  <span className="w-4 text-left text-[9.5px] font-semibold text-muted-foreground tabular-nums">
                                    {rowNum}
                                  </span>
                                </div>
                              </React.Fragment>
                            );
                          })}
                        </div>
                      </div>
                    </React.Fragment>
                  );
                })}
              </div>

              {/* Aft Exit Doors + Galleys / Lavatories */}
              <div className="mt-3 px-1.5">
                <ExitRowBanner />
              </div>
              <div className="mt-2">
                <AmenityStrip items={layout.aftAmenities} />
              </div>
            </div>

            {/* Tail Cone */}
            <div className="mx-auto w-[280px]">
              <FuselageTailCap />
            </div>

            <p className="mt-2 text-center text-[11px] text-muted-foreground">
              {layout.variantNote}
            </p>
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
