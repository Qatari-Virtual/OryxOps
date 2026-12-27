import * as React from "react";
import {
  RiAddLine,
  RiAlertLine,
  RiArrowDownSLine,
  RiArrowRightLine,
  RiArrowUpSLine,
  RiBox3Line,
  RiDraggable,
  RiFlashlightLine,
  RiFocus3Line,
  RiMagicLine,
  RiPlaneLine,
  RiStackLine,
  RiSubtractLine,
} from "@remixicon/react";
import { ShimmerInput } from "@/components/kokonut/shimmer-input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  formatExpiryCountdown,
  getBatchOwnershipCounts,
  getLoadableBatchPallets,
  groupPalletsIntoBatches,
  isPalletLoadableByPilot,
  isPalletReservedByPilot,
  type WarehouseBatch,
} from "@/lib/cargoBatches";
import { cn } from "@/lib/utils";
import { getCargoAssetUrl } from "@/store/api/cargoApi";
import type { CargoPalletOut, DeckRule } from "@/types/cargo";

export interface WarehouseBayGridProps {
  pallets: CargoPalletOut[];
  airportIcao?: string;
  currentPilotId?: number;
  selectedPalletId?: string | null;
  armedPalletId?: string | null;
  activeDestinationFilter?: string | null;
  onDestinationFilterChange?: (icao: string | null) => void;
  onSelectPallet?: (pallet: CargoPalletOut) => void;
  onArmPallet?: (pallet: CargoPalletOut | null) => void;
  onAutoPack?: (palletIds: string[]) => void;
  onDragStartPallet?: (pallet: CargoPalletOut) => void;
  onDragEndPallet?: () => void;
  busy?: boolean;
  totalAvailableCount?: number;
  isLoadingMore?: boolean;
  className?: string;
}

type StagingTab = "reserved" | "available";
type DeckRuleFilter = "ALL" | DeckRule;
type BatchSort = "reserved" | "expiry" | "weight" | "destination";

interface StagingBatchCardProps {
  batch: WarehouseBatch;
  currentPilotId?: number;
  selectedPalletId: string | null;
  armedPalletId: string | null;
  busy: boolean;
  onSelectPallet?: (pallet: CargoPalletOut) => void;
  onArmPallet?: (pallet: CargoPalletOut | null) => void;
  onLoadBatch?: (palletIds: string[]) => void;
  onDragStartPallet?: (pallet: CargoPalletOut) => void;
  onDragEndPallet?: () => void;
}

function startPalletDrag(
  e: React.DragEvent<HTMLElement>,
  pallet: CargoPalletOut,
  onDragStartPallet?: (pallet: CargoPalletOut) => void,
) {
  onDragStartPallet?.(pallet);
  try {
    e.dataTransfer.setData(
      "application/json",
      JSON.stringify({ palletId: pallet.pallet_id }),
    );
    e.dataTransfer.setData("text/plain", pallet.pallet_id);
    e.dataTransfer.effectAllowed = "move";
  } catch {
    // Safe fallback in synthetic test environments
  }
}

function StagingBatchCard({
  batch,
  currentPilotId,
  selectedPalletId,
  armedPalletId,
  busy,
  onSelectPallet,
  onArmPallet,
  onLoadBatch,
  onDragStartPallet,
  onDragEndPallet,
}: StagingBatchCardProps) {
  const [expanded, setExpanded] = React.useState(false);
  const [imgError, setImgError] = React.useState(false);
  const [qty, setQty] = React.useState(1);

  const ownership = React.useMemo(
    () => getBatchOwnershipCounts(batch, currentPilotId),
    [batch, currentPilotId],
  );
  const loadablePallets = React.useMemo(
    () => getLoadableBatchPallets(batch, currentPilotId),
    [batch, currentPilotId],
  );
  const maxQty = loadablePallets.length;
  const clampedQty = maxQty > 0 ? Math.min(Math.max(1, qty), maxQty) : 0;
  const nextLoadable = loadablePallets[0] ?? null;
  const isBatchArmed =
    armedPalletId !== null &&
    batch.pallets.some((p) => p.pallet_id === armedPalletId);
  const expiryLabel = formatExpiryCountdown(batch.earliestExpiry);

  React.useEffect(() => {
    setImgError(false);
  }, [batch.imageId]);

  const handleLoadQty = () => {
    if (!onLoadBatch || clampedQty === 0) return;
    onLoadBatch(loadablePallets.slice(0, clampedQty).map((p) => p.pallet_id));
  };

  const handleLoadAll = () => {
    if (!onLoadBatch || maxQty === 0) return;
    onLoadBatch(loadablePallets.map((p) => p.pallet_id));
  };

  const handleTogglePlaceNext = () => {
    if (!onArmPallet || !nextLoadable) return;
    onArmPallet(isBatchArmed ? null : nextLoadable);
  };

  return (
    <div
      data-testid={`staging-batch-${batch.key}`}
      draggable={Boolean(nextLoadable) && !busy}
      onDragStart={(e) => {
        if (!nextLoadable || busy) return;
        startPalletDrag(e, nextLoadable, onDragStartPallet);
      }}
      onDragEnd={() => onDragEndPallet?.()}
      className={cn(
        "rounded-xl border bg-card p-3.5 transition-colors",
        isBatchArmed
          ? "border-2 border-dashed border-primary bg-primary/5 ring-2 ring-primary/15"
          : "border-border hover:border-primary/40",
      )}
    >
      <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
        {/* Batch Summary */}
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <div className="relative flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border bg-muted/40">
            {!imgError ? (
              <img
                src={getCargoAssetUrl(batch.imageId)}
                alt={batch.displayName}
                className="pointer-events-none h-full w-full object-contain p-1"
                onError={() => setImgError(true)}
              />
            ) : (
              <div
                data-testid={`batch-image-fallback-${batch.imageId}`}
                className="flex flex-col items-center justify-center text-muted-foreground"
              >
                <RiBox3Line size={22} aria-hidden="true" />
              </div>
            )}
            {nextLoadable && (
              <span
                title="Drag batch to deck slot"
                className="absolute top-0.5 left-0.5 rounded bg-card/85 p-0.5 text-muted-foreground"
              >
                <RiDraggable className="h-3 w-3" aria-hidden="true" />
              </span>
            )}
          </div>

          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold tracking-tight text-foreground">
                {batch.tierName} &middot; {batch.displayName}
              </h3>
              <Badge variant="burgundy" className="font-mono text-[11px] font-semibold tabular-nums">
                {batch.pallets.length}{" "}
                {batch.pallets.length === 1 ? "Pallet" : "Pallets"} &middot;{" "}
                {batch.totalWeightKg.toLocaleString("en-US")} kg
              </Badge>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1 font-mono font-semibold text-foreground">
                <RiPlaneLine size={13} className="text-primary" aria-hidden="true" />
                <span>{batch.currentIcao}</span>
                <RiArrowRightLine size={12} className="text-muted-foreground" aria-hidden="true" />
                <span>{batch.destinationIcao}</span>
              </span>

              {ownership.reservedByMe > 0 && (
                <Badge
                  variant="outline"
                  className="border-emerald-500/40 bg-emerald-500/10 font-mono text-[10px] font-semibold text-emerald-700 dark:text-emerald-300"
                >
                  {ownership.reservedByMe} Yours
                </Badge>
              )}
              {ownership.open > 0 && (
                <Badge variant="outline" className="font-mono text-[10px]">
                  {ownership.open} Open
                </Badge>
              )}
              {ownership.reservedByOther > 0 && (
                <Badge variant="tod" className="font-mono text-[10px]">
                  {ownership.reservedByOther} Held
                </Badge>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Badge
                variant={batch.deckRule === "MAIN_ONLY" ? "stopped" : "outline"}
                className="font-mono text-[10px]"
              >
                {batch.deckRule}
              </Badge>
              {batch.isQPrime && (
                <Badge variant="gold" className="gap-0.5 font-mono text-[10px]">
                  <RiFlashlightLine className="h-2.5 w-2.5" aria-hidden="true" />
                  <span>Q-Prime</span>
                </Badge>
              )}
              {batch.isDangerousGoods && (
                <Badge variant="stopped" className="gap-0.5 font-mono text-[10px]">
                  <RiAlertLine className="h-2.5 w-2.5" aria-hidden="true" />
                  <span>DG</span>
                </Badge>
              )}
              {!batch.isDangerousGoods && batch.notocCode && (
                <Badge variant="tod" className="font-mono text-[10px]">
                  NOTOC {batch.notocCode}
                </Badge>
              )}
              {expiryLabel && (
                <Badge variant="outline" className="font-mono text-[10px] text-muted-foreground">
                  {expiryLabel}
                </Badge>
              )}
            </div>
          </div>
        </div>

        {/* Batch Loading Controls */}
        <div className="flex flex-wrap items-center gap-2 xl:shrink-0">
          {maxQty > 0 && onLoadBatch && (
            <div className="inline-flex items-center rounded-lg border border-border bg-muted/40 p-0.5">
              <button
                type="button"
                disabled={busy || clampedQty <= 1}
                onClick={() => setQty((prev) => Math.max(1, prev - 1))}
                aria-label={`Decrease load quantity for ${batch.displayName}`}
                className="flex h-7 w-7 items-center justify-center rounded-md text-foreground transition-colors hover:bg-card disabled:opacity-40"
              >
                <RiSubtractLine className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <span
                aria-label="Load quantity"
                className="min-w-[1.75rem] text-center font-mono text-xs font-bold tabular-nums text-foreground"
              >
                {clampedQty}
              </span>
              <button
                type="button"
                disabled={busy || clampedQty >= maxQty}
                onClick={() => setQty((prev) => Math.min(maxQty, prev + 1))}
                aria-label={`Increase load quantity for ${batch.displayName}`}
                className="flex h-7 w-7 items-center justify-center rounded-md text-foreground transition-colors hover:bg-card disabled:opacity-40"
              >
                <RiAddLine className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {maxQty > 0 && onLoadBatch && (
            <Button
              type="button"
              size="sm"
              disabled={busy}
              onClick={handleLoadQty}
              className="h-8 bg-brand text-xs text-white hover:bg-brand-dark"
            >
              Load ({clampedQty})
            </Button>
          )}

          {maxQty > 1 && onLoadBatch && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={handleLoadAll}
              className="h-8 text-xs"
            >
              Load All ({maxQty})
            </Button>
          )}

          {nextLoadable && onArmPallet && (
            <Button
              type="button"
              variant={isBatchArmed ? "default" : "outline"}
              size="sm"
              disabled={busy}
              onClick={handleTogglePlaceNext}
              className="h-8 gap-1 text-xs"
            >
              <RiFocus3Line className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isBatchArmed ? "Cancel" : "Place Next"}</span>
            </Button>
          )}

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
            className="h-8 gap-1 px-2.5 text-xs text-muted-foreground hover:text-foreground"
          >
            <span>
              {expanded ? "Hide Pallets" : `Pick Single (${batch.pallets.length})`}
            </span>
            {expanded ? (
              <RiArrowUpSLine size={15} aria-hidden="true" />
            ) : (
              <RiArrowDownSLine size={15} aria-hidden="true" />
            )}
          </Button>
        </div>
      </div>

      {/* Expandable Single-Pallet Picker */}
      {expanded && (
        <div className="mt-3 grid grid-cols-1 gap-2 border-t border-border/80 pt-3 md:grid-cols-2">
          {batch.pallets.map((pallet) => {
            const reservedByMe = isPalletReservedByPilot(pallet, currentPilotId);
            const loadable = isPalletLoadableByPilot(pallet, currentPilotId);
            const isSelected = selectedPalletId === pallet.pallet_id;
            const isArmed = armedPalletId === pallet.pallet_id;

            return (
              <div
                key={pallet.pallet_id}
                role="button"
                tabIndex={0}
                data-testid={`warehouse-pallet-${pallet.pallet_id}`}
                draggable={loadable && !busy}
                onClick={() => onSelectPallet?.(pallet)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelectPallet?.(pallet);
                  }
                }}
                onDragStart={(e) => {
                  if (!loadable || busy) {
                    e.preventDefault();
                    return;
                  }
                  e.stopPropagation();
                  startPalletDrag(e, pallet, onDragStartPallet);
                }}
                onDragEnd={(e) => {
                  e.stopPropagation();
                  onDragEndPallet?.();
                }}
                className={cn(
                  "flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  isArmed
                    ? "border-dashed border-primary bg-primary/10"
                    : isSelected
                      ? "border-primary/70 bg-primary/5"
                      : "border-border bg-muted/30 hover:border-primary/40",
                )}
              >
                <div className="min-w-0 space-y-0.5 font-mono text-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate font-bold text-foreground">
                      {pallet.pallet_id}
                    </span>
                    {reservedByMe ? (
                      <Badge
                        variant="outline"
                        className="border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0 text-[9px] font-semibold text-emerald-700 dark:text-emerald-300"
                      >
                        Yours
                      </Badge>
                    ) : loadable ? (
                      <Badge variant="outline" className="px-1.5 py-0 text-[9px]">
                        Open
                      </Badge>
                    ) : (
                      <Badge variant="tod" className="px-1.5 py-0 text-[9px]">
                        Held
                      </Badge>
                    )}
                  </div>
                  <div className="text-[11px] text-muted-foreground tabular-nums">
                    {pallet.weight_kg.toLocaleString("en-US")} kg &middot;{" "}
                    {pallet.slots_required}u &middot; {pallet.effective_deck_rule}
                  </div>
                </div>

                {loadable && onArmPallet && (
                  <Button
                    type="button"
                    variant={isArmed ? "default" : "outline"}
                    size="sm"
                    disabled={busy}
                    aria-label={
                      isArmed
                        ? `Cancel placing ${pallet.pallet_id}`
                        : `Place ${pallet.pallet_id}`
                    }
                    onClick={(e) => {
                      e.stopPropagation();
                      onArmPallet(isArmed ? null : pallet);
                    }}
                    className="h-7 shrink-0 gap-1 px-2.5 text-xs"
                  >
                    <RiFocus3Line className="h-3 w-3" aria-hidden="true" />
                    <span>{isArmed ? "Armed" : "Place"}</span>
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * Batch-grouped cargo staging console for `/cargo/dispatch/:fleetId`, matching the grouping
 * logic of `/cargo/warehouse` while providing quantity loading, click-to-place arming,
 * drag-to-deck, destination chips, search, deck-rule filtering, and sorting.
 */
export default function WarehouseBayGrid({
  pallets,
  airportIcao,
  currentPilotId,
  selectedPalletId = null,
  armedPalletId = null,
  activeDestinationFilter,
  onDestinationFilterChange,
  onSelectPallet,
  onArmPallet,
  onAutoPack,
  onDragStartPallet,
  onDragEndPallet,
  busy = false,
  totalAvailableCount,
  isLoadingMore = false,
  className,
}: WarehouseBayGridProps) {
  const [userTab, setUserTab] = React.useState<StagingTab | null>(null);
  const [internalDestFilter, setInternalDestFilter] = React.useState<string | null>(null);
  const [deckRuleFilter, setDeckRuleFilter] = React.useState<DeckRuleFilter>("ALL");
  const [search, setSearch] = React.useState("");
  const [sortBy, setSortBy] = React.useState<BatchSort>("reserved");

  const destFilter =
    activeDestinationFilter !== undefined ? activeDestinationFilter : internalDestFilter;
  const setDestFilter = (icao: string | null) => {
    if (onDestinationFilterChange) {
      onDestinationFilterChange(icao);
    } else {
      setInternalDestFilter(icao);
    }
  };

  const myReservedPallets = React.useMemo(
    () => pallets.filter((p) => isPalletReservedByPilot(p, currentPilotId)),
    [pallets, currentPilotId],
  );
  const loadableAirportCount = React.useMemo(
    () => pallets.filter((p) => isPalletLoadableByPilot(p, currentPilotId)).length,
    [pallets, currentPilotId],
  );

  const effectiveTab: StagingTab =
    userTab ?? (myReservedPallets.length > 0 ? "reserved" : "available");

  const tabPallets = React.useMemo(
    () => (effectiveTab === "reserved" ? myReservedPallets : pallets),
    [effectiveTab, myReservedPallets, pallets],
  );

  // Build destination quick-filter chips from the active tab's loadable pallets
  const destinationChips = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const pallet of tabPallets) {
      if (!isPalletLoadableByPilot(pallet, currentPilotId)) continue;
      counts.set(pallet.destination_icao, (counts.get(pallet.destination_icao) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [tabPallets, currentPilotId]);

  const filteredPallets = React.useMemo(() => {
    const term = search.trim().toLowerCase();
    return tabPallets.filter((pallet) => {
      if (destFilter && pallet.destination_icao !== destFilter) return false;
      if (deckRuleFilter !== "ALL" && pallet.effective_deck_rule !== deckRuleFilter) return false;
      if (term) {
        const haystack = [
          pallet.pallet_id,
          pallet.display_name,
          pallet.tier_name,
          pallet.destination_icao,
          pallet.origin_icao,
          pallet.notoc_code ?? "",
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(term)) return false;
      }
      return true;
    });
  }, [tabPallets, destFilter, deckRuleFilter, search]);

  const batches = React.useMemo(() => {
    const grouped = groupPalletsIntoBatches(filteredPallets);
    return grouped.sort((a, b) => {
      if (sortBy === "weight") {
        return b.totalWeightKg - a.totalWeightKg;
      }
      if (sortBy === "destination") {
        return a.destinationIcao.localeCompare(b.destinationIcao) || b.totalWeightKg - a.totalWeightKg;
      }
      if (sortBy === "expiry") {
        const ae = a.earliestExpiry ?? "9999";
        const be = b.earliestExpiry ?? "9999";
        return ae.localeCompare(be) || b.totalWeightKg - a.totalWeightKg;
      }
      // "reserved": batches containing the pilot's own reservations appear first
      const aMine = getBatchOwnershipCounts(a, currentPilotId).reservedByMe > 0 ? 1 : 0;
      const bMine = getBatchOwnershipCounts(b, currentPilotId).reservedByMe > 0 ? 1 : 0;
      if (aMine !== bMine) return bMine - aMine;
      return b.pallets.length - a.pallets.length || a.destinationIcao.localeCompare(b.destinationIcao);
    });
  }, [filteredPallets, sortBy, currentPilotId]);

  const filteredLoadableIds = React.useMemo(() => {
    const ids: string[] = [];
    for (const batch of batches) {
      for (const pallet of getLoadableBatchPallets(batch, currentPilotId)) {
        ids.push(pallet.pallet_id);
      }
    }
    return ids;
  }, [batches, currentPilotId]);

  const totalLabel =
    totalAvailableCount !== undefined && totalAvailableCount > pallets.length
      ? `${pallets.length} / ${totalAvailableCount}`
      : String(pallets.length);

  return (
    <Card className={cn("flex flex-col border border-border bg-card shadow-sm", className)}>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-border/70 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <RiStackLine className="h-4 w-4 text-primary" aria-hidden="true" />
          <CardTitle className="text-sm font-bold tracking-wide uppercase">
            {airportIcao ? `${airportIcao} Staging` : "Cargo Staging"}
          </CardTitle>
          <Badge variant="outline" className="font-mono text-[10px]">
            {batches.length} {batches.length === 1 ? "Batch" : "Batches"}
          </Badge>
          <Badge variant="outline" className="font-mono text-[10px] text-muted-foreground">
            {totalLabel} Pallets
          </Badge>
          {isLoadingMore && (
            <Badge variant="outline" className="font-mono text-[10px] text-muted-foreground">
              Syncing more...
            </Badge>
          )}
        </div>

        <Button
          type="button"
          size="sm"
          disabled={busy || filteredLoadableIds.length === 0 || !onAutoPack}
          onClick={() => onAutoPack?.(filteredLoadableIds)}
          className="h-8 gap-1.5 bg-brand text-xs text-white hover:bg-brand-dark"
        >
          <RiMagicLine className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Auto-Pack Filtered ({filteredLoadableIds.length})</span>
        </Button>
      </CardHeader>

      <CardContent className="space-y-3 p-4">
        {/* Ownership Tabs + Search + Filters */}
        <div className="flex flex-col gap-3 rounded-xl border border-border bg-muted/25 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              role="group"
              aria-label="Ownership filter"
              className="inline-flex rounded-lg border border-border bg-card p-0.5"
            >
              <button
                type="button"
                onClick={() => setUserTab("reserved")}
                className={cn(
                  "rounded-md px-3 py-1 text-xs font-semibold transition-colors",
                  effectiveTab === "reserved"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                My Reserved ({myReservedPallets.length})
              </button>
              <button
                type="button"
                onClick={() => setUserTab("available")}
                className={cn(
                  "rounded-md px-3 py-1 text-xs font-semibold transition-colors",
                  effectiveTab === "available"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                All Available ({loadableAirportCount})
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="Deck rule filter"
                className="inline-flex rounded-lg border border-border bg-card p-0.5"
              >
                {(["ALL", "MAIN_ONLY", "ANY"] as DeckRuleFilter[]).map((rule) => (
                  <button
                    key={rule}
                    type="button"
                    onClick={() => setDeckRuleFilter(rule)}
                    className={cn(
                      "rounded-md px-2.5 py-1 font-mono text-[10px] font-bold transition-colors",
                      deckRuleFilter === rule
                        ? "bg-primary/15 text-primary"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {rule}
                  </button>
                ))}
              </div>

              <Select value={sortBy} onValueChange={(v) => setSortBy(v as BatchSort)}>
                <SelectTrigger className="h-8 w-[148px] bg-card text-xs" aria-label="Sort batches">
                  <SelectValue placeholder="Sort" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="reserved">Reserved First</SelectItem>
                  <SelectItem value="expiry">Expiring Soon</SelectItem>
                  <SelectItem value="weight">Heaviest First</SelectItem>
                  <SelectItem value="destination">Destination</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 md:grid-cols-12 md:items-center">
            <div className="md:col-span-5">
              <ShimmerInput
                sizeVariant="sm"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onClear={() => setSearch("")}
                placeholder="Search item, ID, ICAO, NOTOC..."
                aria-label="Search staged cargo"
                containerClassName="bg-card"
              />
            </div>

            {destinationChips.length > 0 && (
              <div
                role="group"
                aria-label="Destination filter"
                className="flex flex-wrap items-center gap-1.5 md:col-span-7"
              >
                <button
                  type="button"
                  onClick={() => setDestFilter(null)}
                  className={cn(
                    "rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-bold transition-colors",
                    destFilter === null
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground",
                  )}
                >
                  All
                </button>
                {destinationChips.map(([icao, count]) => (
                  <button
                    key={icao}
                    type="button"
                    onClick={() => setDestFilter(destFilter === icao ? null : icao)}
                    className={cn(
                      "rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-bold transition-colors",
                      destFilter === icao
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground",
                    )}
                  >
                    {icao} ({count})
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Batch List */}
        {pallets.length === 0 ? (
          <div className="flex min-h-[180px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border py-10 text-center">
            <RiBox3Line className="h-8 w-8 text-muted-foreground/70" aria-hidden="true" />
            <p className="text-sm font-semibold text-foreground">
              No staged pallets available{airportIcao ? ` at ${airportIcao}` : ""}
            </p>
            <p className="max-w-xs text-xs text-muted-foreground">
              Reserve pallets from the Global Warehouse or wait for the next batch spawn.
            </p>
          </div>
        ) : batches.length === 0 ? (
          <div className="flex min-h-[150px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border py-8 text-center">
            <RiBox3Line className="h-7 w-7 text-muted-foreground/70" aria-hidden="true" />
            <p className="text-sm font-semibold text-foreground">
              {effectiveTab === "reserved" && myReservedPallets.length === 0
                ? `No reserved pallets remaining${airportIcao ? ` at ${airportIcao}` : ""}`
                : "No batches match the active filters"}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {effectiveTab === "reserved" && myReservedPallets.length === 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setUserTab("available")}
                >
                  View All Available ({loadableAirportCount})
                </Button>
              )}
              {(destFilter || deckRuleFilter !== "ALL" || search.trim()) && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setDestFilter(null);
                    setDeckRuleFilter("ALL");
                    setSearch("");
                  }}
                >
                  Clear Filters
                </Button>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            {batches.map((batch) => (
              <StagingBatchCard
                key={batch.key}
                batch={batch}
                currentPilotId={currentPilotId}
                selectedPalletId={selectedPalletId}
                armedPalletId={armedPalletId}
                busy={busy}
                onSelectPallet={onSelectPallet}
                onArmPallet={onArmPallet}
                onLoadBatch={onAutoPack}
                onDragStartPallet={onDragStartPallet}
                onDragEndPallet={onDragEndPallet}
              />
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
