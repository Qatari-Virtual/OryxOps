import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type { CargoPalletOut } from "@/types/cargo";
import { MAX_RESERVATIONS, useMyReservations, type usePalletActions } from "./useWarehouse";

/** What the pilot holds. Shown only once something is reserved. */
export default function ReservationBar({
  onPickAirport,
  actions,
}: {
  onPickAirport: (icao: string) => void;
  actions: ReturnType<typeof usePalletActions>;
}) {
  const [reviewOpen, setReviewOpen] = useState(false);
  const { pallets: myReservedPallets, count: myReservedCount } = useMyReservations();

  const reservationBreakdown = useMemo(() => {
    const byAirport = new Map<
      string,
      { icao: string; count: number; weightKg: number }
    >();
    for (const p of myReservedPallets) {
      const loc = p.current_icao ?? p.origin_icao;
      const cur = byAirport.get(loc);
      if (cur) {
        cur.count += 1;
        cur.weightKg += p.weight_kg;
      } else {
        byAirport.set(loc, { icao: loc, count: 1, weightKg: p.weight_kg });
      }
    }
    return Array.from(byAirport.values()).sort((a, b) => b.count - a.count);
  }, [myReservedPallets]);

  if (myReservedCount === 0) return null;

  return (
    <>
      <div className="border-t border-border bg-card px-4 py-3">
        <div className="mx-auto flex max-w-4xl flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-1.5 sm:w-64">
            <p className="text-sm font-bold tabular-nums text-foreground">
              My Reservations: {myReservedCount} / {MAX_RESERVATIONS} Pallets
            </p>
            <Progress value={myReservedCount} max={MAX_RESERVATIONS} aria-label="Reserved pallets" indicatorClassName="bg-primary" />
            {reservationBreakdown.length > 0 && (
              <p className="flex gap-3 overflow-x-auto whitespace-nowrap text-xs tabular-nums">
                {reservationBreakdown.slice(0, 3).map((item) => (
                  <button
                    key={item.icao}
                    type="button"
                    onClick={() => onPickAirport(item.icao)}
                    className="rounded text-muted-foreground underline-offset-2 hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    {item.icao} {item.count} &middot; {item.weightKg.toLocaleString()} kg
                  </button>
                ))}
              </p>
            )}
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setReviewOpen(true)}>
              Review List
            </Button>
          </div>
        </div>
      </div>

      {/* Review Reserved Pallets Drawer */}
      <Sheet open={reviewOpen} onOpenChange={setReviewOpen}>
        <SheetContent
          side="right"
          className="flex w-full flex-col gap-4 overflow-y-auto sm:max-w-md"
        >
          <SheetHeader>
            <SheetTitle>
              My Reserved Pallets ({myReservedCount} / {MAX_RESERVATIONS})
            </SheetTitle>
            <SheetDescription>
              Reservations hold pallets in your queue for up to 7 days until you
              load them onto a B77F freighter.
            </SheetDescription>
          </SheetHeader>

          {myReservedPallets.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              You have no reserved pallets yet.
            </p>
          ) : (
            <div>
              {myReservedPallets.map((pallet: CargoPalletOut) => (
                <div
                  key={pallet.pallet_id}
                  className="flex items-center justify-between gap-2 border-b border-border py-2.5"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-foreground">
                      {pallet.pallet_id}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {pallet.display_name} &middot;{" "}
                      <span>
                        {pallet.current_icao ?? pallet.origin_icao} &rarr;{" "}
                        {pallet.destination_icao}
                      </span>{" "}
                      &middot; {pallet.weight_kg.toLocaleString()} kg
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={actions.busyPalletIds.has(pallet.pallet_id)}
                    onClick={() => actions.unreserve(pallet.pallet_id)}
                  >
                    Unreserve
                  </Button>
                </div>
              ))}
            </div>
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}
