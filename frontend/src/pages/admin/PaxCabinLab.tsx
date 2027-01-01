import * as React from "react";
import { RiAddLine, RiSubtractLine } from "@remixicon/react";
import { Page, Section } from "@/components/layout/Page";
import { PaxCabinMap } from "@/components/pax/PaxCabinMap";
import { SeatIcon } from "@/components/pax/SeatIcon";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  CABIN_LAYOUTS,
  SEAT_TYPES,
  countCabinSeats,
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

/**
 * Executive-only test lab for Passenger Aircraft seat micro-SVGs, cabin layouts,
 * and lower-deck belly hold locking (no live DB/booking mutations).
 */
export default function PaxCabinLab() {
  const layout = CABIN_LAYOUTS.A21N;
  const maxJ = layout.zones.find((z) => z.cabin === "BUSINESS")?.totalSeats ?? 12;
  const maxY = layout.zones.find((z) => z.cabin === "ECONOMY")?.totalSeats ?? 165;
  const totalSeats = countCabinSeats(layout);

  const [businessPax, setBusinessPax] = React.useState(9);
  const [economyPax, setEconomyPax] = React.useState(132);
  const [previewMode, setPreviewMode] = React.useState<"BOTH" | "EMPTY" | "OCCUPIED">("BOTH");

  const totalBoarded = businessPax + economyPax;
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
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground">{meta.label}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">{meta.aircraftExamples}</p>
                  </div>
                </div>
                <div className="mt-4 flex items-center gap-6">
                  <div className="flex flex-col items-center gap-1.5">
                    <SeatIcon seatType={id} state="empty" sizeClass="h-11 w-11" />
                    <span className="text-xs text-muted-foreground">Empty</span>
                  </div>
                  <div className="flex flex-col items-center gap-1.5">
                    <SeatIcon seatType={id} state="occupied" sizeClass="h-11 w-11" />
                    <span className="text-xs text-muted-foreground">With Pax</span>
                  </div>
                  <div className="flex flex-col items-center gap-1.5">
                    <SeatIcon seatType={id} state="unavailable" sizeClass="h-11 w-11" />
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
        note={`${totalSeats} seats (${maxJ}J / ${maxY}Y)`}
      >
        <div className="space-y-4">
          {/* Interactive boarding controls */}
          <Card className="p-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-6">
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <span className="font-semibold text-foreground">Business (J)</span>
                    <span className="tabular-nums text-muted-foreground">
                      {businessPax} / {maxJ}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label="Remove Business passenger"
                      className="h-7 w-7"
                      onClick={() => setBusinessPax((n) => Math.max(0, n - 1))}
                    >
                      <RiSubtractLine className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                    <input
                      type="range"
                      min={0}
                      max={maxJ}
                      value={businessPax}
                      onChange={(e) => setBusinessPax(Number(e.target.value))}
                      aria-label="Business passengers"
                      className="w-24 accent-primary"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label="Add Business passenger"
                      className="h-7 w-7"
                      onClick={() => setBusinessPax((n) => Math.min(maxJ, n + 1))}
                    >
                      <RiAddLine className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <span className="font-semibold text-foreground">Economy (Y)</span>
                    <span className="tabular-nums text-muted-foreground">
                      {economyPax} / {maxY}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label="Remove Economy passenger"
                      className="h-7 w-7"
                      onClick={() => setEconomyPax((n) => Math.max(0, n - 5))}
                    >
                      <RiSubtractLine className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                    <input
                      type="range"
                      min={0}
                      max={maxY}
                      value={economyPax}
                      onChange={(e) => setEconomyPax(Number(e.target.value))}
                      aria-label="Economy passengers"
                      className="w-32 accent-primary"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label="Add Economy passenger"
                      className="h-7 w-7"
                      onClick={() => setEconomyPax((n) => Math.min(maxY, n + 5))}
                    >
                      <RiAddLine className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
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
                    setBusinessPax(maxJ);
                    setEconomyPax(maxY);
                  }}
                >
                  Fill All
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setBusinessPax(0);
                    setEconomyPax(0);
                  }}
                >
                  Clear All
                </Button>
              </div>
            </div>
          </Card>

          {(previewMode === "EMPTY" || previewMode === "BOTH") && (
            <Card className="p-4">
              <PaxCabinMap
                layout={layout}
                heading="Without Pax Sitting (Empty)"
                boardedByCabin={{ BUSINESS: 0, ECONOMY: 0 }}
              />
            </Card>
          )}

          {(previewMode === "OCCUPIED" || previewMode === "BOTH") && (
            <Card className="p-4">
              <PaxCabinMap
                layout={layout}
                heading={`With Pax Sitting (${totalBoarded} boarded)`}
                boardedByCabin={{ BUSINESS: businessPax, ECONOMY: economyPax }}
              />
            </Card>
          )}
        </div>
      </Section>
    </Page>
  );
}
