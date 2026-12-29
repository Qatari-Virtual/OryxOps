import { useState } from "react";
import {
  RiArrowDownSLine,
  RiArrowUpSLine,
  RiBox3Line,
  RiCheckLine,
  RiErrorWarningLine,
  RiStarLine,
} from "@remixicon/react";
import { Button } from "@/components/ui/button";
import {
  formatExpiryCountdown,
  groupPalletsIntoBatches,
  isPalletReservedByPilot,
  type WarehouseBatch,
} from "@/lib/cargoBatches";
import { getCargoAssetUrl } from "@/store/api/cargoApi";
import type { CargoPalletOut } from "@/types/cargo";

export { groupPalletsIntoBatches, type WarehouseBatch };

interface WarehouseBatchCardProps {
  batch: WarehouseBatch;
  currentPilotId?: number;
  remainingCap: number;
  busyPalletIds: Set<string>;
  onReserve: (palletId: string) => void;
  onUnreserve: (palletId: string) => void;
  onReserveAllOpen: (palletIds: string[]) => void;
}

export default function WarehouseBatchCard({
  batch,
  currentPilotId,
  remainingCap,
  busyPalletIds,
  onReserve,
  onUnreserve,
  onReserveAllOpen,
}: WarehouseBatchCardProps) {
  const [expanded, setExpanded] = useState(false);
  const [imgError, setImgError] = useState(false);

  const openPallets = batch.pallets.filter((p) => p.status === "OPEN");
  const openIds = openPallets.map((p) => p.pallet_id);
  const canReserveBatch = openIds.length > 0 && remainingCap > 0;
  const expiryLabel = formatExpiryCountdown(batch.earliestExpiry);

  const danger = batch.isDangerousGoods
    ? `Dangerous goods ${batch.notocCode ?? "CAO"}`
    : batch.notocCode
      ? `NOTOC ${batch.notocCode}`
      : null;

  return (
    <article
      aria-label={`${batch.displayName} to ${batch.destinationIcao}`}
      className="@container border-t border-border py-3 md:rounded-2xl md:border-x md:border-b md:bg-card md:px-4"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          {imgError ? (
            <RiBox3Line className="size-10 shrink-0 text-muted-foreground" aria-hidden="true" />
          ) : (
            <img
              src={getCargoAssetUrl(batch.imageId)}
              alt=""
              className="size-14 shrink-0 object-contain"
              onError={() => setImgError(true)}
            />
          )}
          <div className="min-w-0">
            <h4 className="text-base font-bold leading-tight text-foreground">{batch.displayName}</h4>
            <p className="text-sm tabular-nums text-muted-foreground">
              {batch.pallets.length} {batch.pallets.length === 1 ? "pallet" : "pallets"} &middot;{" "}
              {batch.totalWeightKg.toLocaleString()} kg &middot; {batch.tierName}
              {batch.deckRule === "MAIN_ONLY" && " \u00b7 Main deck"}
              {expiryLabel && ` \u00b7 ${expiryLabel}`}
            </p>
            {(batch.isQPrime || danger) && (
              <p className="flex flex-wrap gap-x-3 text-sm font-semibold text-amber-600 dark:text-amber-400">
                {batch.isQPrime && (
                  <span className="inline-flex items-center gap-1">
                    <RiStarLine className="size-4" aria-hidden="true" />
                    Q-Prime
                  </span>
                )}
                {danger && (
                  <span className="inline-flex items-center gap-1">
                    <RiErrorWarningLine className="size-4" aria-hidden="true" />
                    {danger}
                  </span>
                )}
              </p>
            )}
          </div>
        </div>

        <div className="flex w-full gap-2 @lg:w-auto">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
            className="flex-1 @lg:flex-none"
          >
            {expanded ? "Hide Pallets" : "Pick Single"}
            {expanded ? (
              <RiArrowUpSLine size={15} aria-hidden="true" />
            ) : (
              <RiArrowDownSLine size={15} aria-hidden="true" />
            )}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!canReserveBatch}
            onClick={() => onReserveAllOpen(openIds.slice(0, remainingCap))}
            className="flex-1 @lg:flex-none"
          >
            Reserve All ({openIds.length})
          </Button>
        </div>
      </div>

      {expanded && (
        <ul className="mt-2 divide-y divide-border border-t border-border">
          {batch.pallets.map((pallet) => {
            const isReservedByMe = isPalletReservedByPilot(pallet, currentPilotId);
            const isReservedOther = pallet.status === "RESERVED" && !isReservedByMe;
            const isBusy = busyPalletIds.has(pallet.pallet_id);

            return (
              <li key={pallet.pallet_id} className="flex items-center justify-between gap-2 py-2">
                <p className="min-w-0 text-sm tabular-nums">
                  <span className="font-bold text-foreground">{pallet.pallet_id}</span>
                  <span className="text-muted-foreground">
                    {" "}
                    &middot; {pallet.weight_kg.toLocaleString()} kg &middot; {pallet.slots_required}{" "}
                    {pallet.slots_required === 1 ? "slot" : "slots"}
                  </span>
                </p>

                {isReservedByMe ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={isBusy}
                    onClick={() => onUnreserve(pallet.pallet_id)}
                    aria-label={`Unreserve ${pallet.pallet_id}`}
                    className="gap-1 text-emerald-700 dark:text-emerald-400"
                  >
                    <RiCheckLine size={15} aria-hidden="true" />
                    Reserved
                  </Button>
                ) : isReservedOther ? (
                  <span className="px-3 text-sm font-semibold text-muted-foreground">Held</span>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isBusy || remainingCap <= 0}
                    onClick={() => onReserve(pallet.pallet_id)}
                    aria-label={`Reserve ${pallet.pallet_id}`}
                  >
                    Reserve
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </article>
  );
}
