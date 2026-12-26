import { useState } from "react";
import {
  RiArrowDownSLine,
  RiArrowUpSLine,
  RiBox3Line,
  RiCheckLine,
  RiPlaneLine,
} from "@remixicon/react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { getCargoAssetUrl } from "@/store/api/cargoApi";
import type { CargoPalletOut, DeckRule } from "@/types/cargo";

export interface WarehouseBatch {
  key: string;
  tierName: string;
  displayName: string;
  imageId: string;
  originIcao: string;
  currentIcao: string;
  destinationIcao: string;
  deckRule: DeckRule;
  isQPrime: boolean;
  isDangerousGoods: boolean;
  notocCode: string | null;
  totalWeightKg: number;
  earliestExpiry: string | null;
  pallets: CargoPalletOut[];
}

function formatExpiryCountdown(iso: string | null): string | null {
  if (!iso) return null;
  const diffMs = new Date(iso).getTime() - Date.now();
  if (diffMs <= 0) return "Expiring";
  const totalHours = Math.floor(diffMs / 3600000);
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  return days > 0 ? `Exp: ${days}d ${hours}h` : `Exp: ${hours}h`;
}

export function groupPalletsIntoBatches(
  pallets: CargoPalletOut[],
): WarehouseBatch[] {
  const map = new Map<string, WarehouseBatch>();

  for (const pallet of pallets) {
    const loc = pallet.current_icao ?? pallet.origin_icao;
    const key = [
      loc,
      pallet.destination_icao,
      pallet.product_id,
      pallet.template_id ?? 0,
      pallet.effective_deck_rule,
      pallet.is_q_prime ? "QP" : "STD",
      pallet.is_dangerous_goods ? "DG" : "NODG",
    ].join("|");

    const existing = map.get(key);
    if (existing) {
      existing.pallets.push(pallet);
      existing.totalWeightKg += pallet.weight_kg;
      if (
        pallet.expires_at &&
        (!existing.earliestExpiry || pallet.expires_at < existing.earliestExpiry)
      ) {
        existing.earliestExpiry = pallet.expires_at;
      }
    } else {
      map.set(key, {
        key,
        tierName: pallet.tier_name,
        displayName: pallet.display_name,
        imageId: pallet.image_id,
        originIcao: pallet.origin_icao,
        currentIcao: loc,
        destinationIcao: pallet.destination_icao,
        deckRule: pallet.effective_deck_rule,
        isQPrime: pallet.is_q_prime,
        isDangerousGoods: pallet.is_dangerous_goods,
        notocCode: pallet.notoc_code,
        totalWeightKg: pallet.weight_kg,
        earliestExpiry: pallet.expires_at,
        pallets: [pallet],
      });
    }
  }

  return Array.from(map.values());
}

interface WarehouseBatchCardProps {
  batch: WarehouseBatch;
  currentPilotId?: number;
  remainingCap: number;
  busyPalletIds: Set<string>;
  onReserve: (palletId: string) => void;
  onUnreserve: (palletId: string) => void;
  onReserveAllOpen: (palletIds: string[]) => void;
  compact?: boolean;
}

export default function WarehouseBatchCard({
  batch,
  currentPilotId,
  remainingCap,
  busyPalletIds,
  onReserve,
  onUnreserve,
  onReserveAllOpen,
  compact = false,
}: WarehouseBatchCardProps) {
  const [expanded, setExpanded] = useState(false);
  const [imgError, setImgError] = useState(false);

  const openPallets = batch.pallets.filter((p) => p.status === "OPEN");
  const openIds = openPallets.map((p) => p.pallet_id);
  const canReserveBatch = openIds.length > 0 && remainingCap > 0;
  const expiryLabel = formatExpiryCountdown(batch.earliestExpiry);
  const awbCode = `${batch.currentIcao}-${batch.destinationIcao}`;

  return (
    <Card className="p-4 transition-colors hover:border-primary/40">
      <div
        className={cn(
          "flex flex-col gap-3",
          !compact && "sm:flex-row sm:items-start sm:justify-between",
        )}
      >
        <div className="flex min-w-0 flex-1 items-start gap-3.5">
          <div className="flex h-14 w-14 flex-shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border bg-muted/40">
            {!imgError ? (
              <img
                src={getCargoAssetUrl(batch.imageId)}
                alt={batch.displayName}
                className="h-full w-full object-contain p-1"
                onError={() => setImgError(true)}
              />
            ) : (
              <RiBox3Line
                size={24}
                className="text-muted-foreground"
                aria-hidden="true"
              />
            )}
          </div>

          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-[15px] font-bold tracking-tight text-foreground">
                {batch.tierName} &middot; {batch.displayName}
              </h3>
              <Badge variant="burgundy" className="text-xs font-semibold tabular-nums">
                {batch.pallets.length}{" "}
                {batch.pallets.length === 1 ? "Pallet" : "Pallets"} &middot;{" "}
                {batch.totalWeightKg.toLocaleString()} kg
              </Badge>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[12.5px] font-medium text-muted-foreground tabular-nums">
              <span className="inline-flex items-center gap-1 font-semibold text-foreground">
                <RiPlaneLine size={13} aria-hidden="true" />
                AWB {awbCode} &rarr; {batch.destinationIcao}
              </span>
              {batch.originIcao !== batch.currentIcao && (
                <span>(Origin {batch.originIcao})</span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <Badge variant="outline" className="font-mono">
                {batch.deckRule}
              </Badge>
              {batch.isQPrime && (
                <Badge variant="gold" className="font-mono">
                  Q-Prime
                </Badge>
              )}
              {batch.isDangerousGoods && (
                <Badge variant="tod" className="font-mono">
                  DG {batch.notocCode ? `(${batch.notocCode})` : "(CAO)"}
                </Badge>
              )}
              {!batch.isDangerousGoods && batch.notocCode && (
                <Badge variant="tod" className="font-mono">
                  NOTOC {batch.notocCode}
                </Badge>
              )}
              {expiryLabel && (
                <Badge variant="outline" className="font-mono text-muted-foreground">
                  {expiryLabel}
                </Badge>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:flex-shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
          >
            <span>
              {expanded
                ? "Hide Pallets"
                : `Pick Single (${batch.pallets.length})`}
            </span>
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
          >
            Reserve All Open ({openIds.length})
          </Button>
        </div>
      </div>

      {expanded && (
        <div
          className={cn(
            "mt-3 grid gap-2 border-t border-border pt-3",
            compact ? "grid-cols-1" : "grid-cols-1 md:grid-cols-2",
          )}
        >
          {batch.pallets.map((pallet) => {
            const isReservedByMe =
              pallet.status === "RESERVED" &&
              (currentPilotId === undefined ||
                pallet.reserved_by_pilot_id === currentPilotId);
            const isReservedOther =
              pallet.status === "RESERVED" && !isReservedByMe;
            const isBusy = busyPalletIds.has(pallet.pallet_id);

            return (
              <div
                key={pallet.pallet_id}
                className="flex items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-3 py-2"
              >
                <div className="min-w-0 font-mono text-xs">
                  <span className="font-bold text-foreground">
                    {pallet.pallet_id}
                  </span>
                  <span className="text-muted-foreground">
                    {" "}
                    &middot; {pallet.weight_kg.toLocaleString()} kg &middot;{" "}
                    {pallet.slots_required}u
                  </span>
                </div>

                {isReservedByMe ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isBusy}
                    onClick={() => onUnreserve(pallet.pallet_id)}
                    aria-label={`Unreserve ${pallet.pallet_id}`}
                    className="h-7 gap-1 border-emerald-500/40 bg-emerald-500/10 px-2.5 text-xs text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
                  >
                    <RiCheckLine size={13} aria-hidden="true" />
                    <span>Reserved</span>
                  </Button>
                ) : isReservedOther ? (
                  <Badge variant="tod" className="font-mono">
                    Held
                  </Badge>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isBusy || remainingCap <= 0}
                    onClick={() => onReserve(pallet.pallet_id)}
                    aria-label={`Reserve ${pallet.pallet_id}`}
                    className="h-7 px-2.5 text-xs"
                  >
                    + Reserve
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
