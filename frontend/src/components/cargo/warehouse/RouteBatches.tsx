import { RiArrowRightLine } from "@remixicon/react";

import { getCargoAirportMeta } from "@/lib/cargoAirports";
import type { WarehouseBatch } from "@/lib/cargoBatches";
import WarehouseBatchCard from "./WarehouseBatchCard";
import { MAX_RESERVATIONS, useMyReservations, type usePalletActions } from "./useWarehouse";

/** Batches under a heading per route, so it is plain where each one goes. */
export default function RouteBatches({
  batches,
  currentPilotId,
  actions,
}: {
  batches: WarehouseBatch[];
  currentPilotId?: number;
  actions: ReturnType<typeof usePalletActions>;
}) {
  const { remaining = MAX_RESERVATIONS } = useMyReservations();
  const routes = new Map<string, WarehouseBatch[]>();
  for (const batch of batches) {
    const key = `${batch.currentIcao}|${batch.destinationIcao}`;
    routes.set(key, [...(routes.get(key) ?? []), batch]);
  }

  return (
    <div className="space-y-5">
      {[...routes].map(([key, group]) => {
        const [from, to] = key.split("|");
        const total = group.reduce((sum, b) => sum + b.pallets.length, 0);
        return (
          <section key={key} aria-label={`${from} to ${to}`} className="space-y-2">
            <h3 className="flex flex-wrap items-center gap-x-2 text-lg font-bold text-foreground">
              {from}
              <RiArrowRightLine className="size-4 text-muted-foreground" aria-label="to" />
              {to}
              <span className="font-normal text-primary [font-family:var(--font-artistic)]">
                {getCargoAirportMeta(to)?.city}
              </span>
              <span className="ml-auto text-sm font-normal tabular-nums text-muted-foreground">
                {total} {total === 1 ? "pallet" : "pallets"}
              </span>
            </h3>
            <div className="md:space-y-2">
              {group.map((batch) => (
                <WarehouseBatchCard
                  key={batch.key}
                  batch={batch}
                  currentPilotId={currentPilotId}
                  remainingCap={remaining}
                  busyPalletIds={actions.busyPalletIds}
                  onReserve={actions.reserve}
                  onUnreserve={actions.unreserve}
                  onReserveAllOpen={actions.reserveAll}
                />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
