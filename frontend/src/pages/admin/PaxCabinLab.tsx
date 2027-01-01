import * as React from "react";
import { RiAddLine, RiSubtractLine } from "@remixicon/react";
import { Page, Section } from "@/components/layout/Page";
import { PaxCabinMap } from "@/components/pax/PaxCabinMap";
import { SeatIcon } from "@/components/pax/SeatIcon";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  CABIN_LAYOUTS,
  SEAT_TYPES,
  countCabinSeats,
  type CabinClass,
  type SeatTypeId,
} from "@/config/cabinLayouts";

const SEAT_TYPE_ORDER: SeatTypeId[] = [
  "economy",
  "business-recliner",
  "business-flatbed",
  "business-herringbone",
  "business-qsuite",
  "first",
];

const AIRCRAFT_ORDER = ["A21N", "A321"] as const;

function defaultBoardedFor(icao: string): Partial<Record<CabinClass, number>> {
  const layout = CABIN_LAYOUTS[icao];
  const next: Partial<Record<CabinClass, number>> = {};
  for (const z of layout.zones) {
    next[z.cabin] = Math.round(z.totalSeats * 0.78);
  }
  return next;
}

/**
 * Executive-only test lab for Passenger Aircraft seat micro-SVGs, vertical cabin maps,
 * and lower-deck belly hold locking (no live DB/booking mutations).
 */
export default function PaxCabinLab() {
  const [selectedIcao, setSelectedIcao] = React.useState<string>("A21N");
  const [boardedByCabin, setBoardedByCabin] = React.useState<Partial<Record<CabinClass, number>>>(
    () => defaultBoardedFor("A21N"),
  );
  const [previewMode, setPreviewMode] = React.useState<"BOTH" | "EMPTY" | "OCCUPIED">("BOTH");

  const layout = CABIN_LAYOUTS[selectedIcao] ?? CABIN_LAYOUTS.A21N;
  const totalSeats = countCabinSeats(layout);

  const handleSelectAircraft = (icao: string) => {
    setSelectedIcao(icao);
    setBoardedByCabin(defaultBoardedFor(icao));
  };

  const setCabinCount = (cabin: CabinClass, value: number, max: number) => {
    setBoardedByCabin((prev) => ({
      ...prev,
      [cabin]: Math.max(0, Math.min(max, Math.round(value))),
    }));
  };

  const totalBoarded = layout.zones.reduce(
    (sum, z) => sum + Math.max(0, Math.min(z.totalSeats, Math.round(boardedByCabin[z.cabin] ?? 0))),
    0,
  );
  const paxWeightKg = totalBoarded * layout.belly.stdPaxWeightKg;
  const bagWeightKg = totalBoarded * layout.belly.bagWeightPerPaxKg;
  const bagSlotsLocked =
    totalBoarded > 0
      ? Math.min(
          layout.belly.forwardSlots + layout.belly.aftSlots,
          Math.ceil(totalBoarded / layout.belly.bagsPerSlot),
        )
      : 0;

  return (
    <Page
      title="Pax Cabin Lab"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant={previewMode === "EMPTY" ? "default" : "outline"}
            size="sm"
            onClick={() => setPreviewMode("EMPTY")}
          >
            Empty
          </Button>
          <Button
            type="button"
            variant={previewMode === "OCCUPIED" ? "default" : "outline"}
            size="sm"
            onClick={() => setPreviewMode("OCCUPIED")}
          >
            With Pax
          </Button>
          <Button
            type="button"
            variant={previewMode === "BOTH" ? "default" : "outline"}
            size="sm"
            onClick={() => setPreviewMode("BOTH")}
          >
            Compare Both
          </Button>
        </div>
      }
    >
      <Section title="Seat Type Library" note={`${SEAT_TYPE_ORDER.length} reusable SVGs`}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {SEAT_TYPE_ORDER.map((id) => {
            const meta = SEAT_TYPES[id];
            return (
              <Card key={id} className="p-4">
                <p className="text-sm font-semibold text-foreground">{meta.label}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{meta.aircraftExamples}</p>
                <div className="mt-4 flex items-center gap-6">
                  <div className="flex flex-col items-center gap-1.5">
                    <SeatIcon seatType={id} state="empty" sizeClass="h-12 w-12" />
                    <span className="text-xs text-muted-foreground">Empty</span>
                  </div>
                  <div className="flex flex-col items-center gap-1.5">
                    <SeatIcon seatType={id} state="occupied" sizeClass="h-12 w-12" />
                    <span className="text-xs text-muted-foreground">With Pax</span>
                  </div>
                  <div className="flex flex-col items-center gap-1.5">
                    <SeatIcon seatType={id} state="unavailable" sizeClass="h-12 w-12" />
                    <span className="text-xs text-muted-foreground">Capped</span>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      </Section>

      <Section
        title={layout.name}
        note={`${totalSeats} seats`}
      >
        <div className="space-y-4">
          {/* Aircraft Layout Switcher */}
          <Tabs value={selectedIcao} onValueChange={handleSelectAircraft} variant="underline">
            <TabsList className="w-full">
              {AIRCRAFT_ORDER.map((icao) => (
                <TabsTrigger key={icao} value={icao} className="tabular-nums">
                  {CABIN_LAYOUTS[icao].shortLabel}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>

          {/* Interactive boarding controls */}
          <Card className="p-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-6">
                {layout.zones.map((zone) => {
                  const current = Math.max(
                    0,
                    Math.min(zone.totalSeats, Math.round(boardedByCabin[zone.cabin] ?? 0)),
                  );
                  const step = zone.cabin === "ECONOMY" ? 5 : 1;
                  return (
                    <div key={zone.cabin} className="space-y-1">
                      <div className="flex items-center justify-between gap-3 text-xs">
                        <span className="font-semibold text-foreground">{zone.label}</span>
                        <span className="tabular-nums text-muted-foreground">
                          {current} / {zone.totalSeats}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          aria-label={`Remove ${zone.label} passenger`}
                          className="h-7 w-7"
                          onClick={() => setCabinCount(zone.cabin, current - step, zone.totalSeats)}
                        >
                          <RiSubtractLine className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                        <input
                          type="range"
                          min={0}
                          max={zone.totalSeats}
                          value={current}
                          onChange={(e) =>
                            setCabinCount(zone.cabin, Number(e.target.value), zone.totalSeats)
                          }
                          aria-label={`${zone.label} passengers`}
                          className="w-28 accent-primary"
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          aria-label={`Add ${zone.label} passenger`}
                          className="h-7 w-7"
                          onClick={() => setCabinCount(zone.cabin, current + step, zone.totalSeats)}
                        >
                          <RiAddLine className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums text-muted-foreground">
                <span>Pax {paxWeightKg.toLocaleString("en-US")} kg</span>
                <span>Bags {bagWeightKg.toLocaleString("en-US")} kg</span>
                <span>{bagSlotsLocked} BAG slots</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const full: Partial<Record<CabinClass, number>> = {};
                    layout.zones.forEach((z) => {
                      full[z.cabin] = z.totalSeats;
                    });
                    setBoardedByCabin(full);
                  }}
                >
                  Fill All
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const empty: Partial<Record<CabinClass, number>> = {};
                    layout.zones.forEach((z) => {
                      empty[z.cabin] = 0;
                    });
                    setBoardedByCabin(empty);
                  }}
                >
                  Clear All
                </Button>
              </div>
            </div>
          </Card>

          {/* Side-by-side vertical cabin comparison on desktop, stacked on mobile */}
          <div
            className={
              previewMode === "BOTH"
                ? "grid gap-4 lg:grid-cols-2"
                : "grid gap-4"
            }
          >
            {(previewMode === "EMPTY" || previewMode === "BOTH") && (
              <Card className="p-4">
                <PaxCabinMap
                  layout={layout}
                  heading="Without Pax Sitting (Empty)"
                  boardedByCabin={{}}
                />
              </Card>
            )}

            {(previewMode === "OCCUPIED" || previewMode === "BOTH") && (
              <Card className="p-4">
                <PaxCabinMap
                  layout={layout}
                  heading={`With Pax Sitting (${totalBoarded} boarded)`}
                  boardedByCabin={boardedByCabin}
                />
              </Card>
            )}
          </div>
        </div>
      </Section>
    </Page>
  );
}
