import * as React from "react";
import {
  RiAddLine,
  RiAlertLine,
  RiArrowRightLine,
  RiBox3Line,
  RiCheckLine,
  RiCloseLine,
  RiFlashlightLine,
  RiMagicLine,
  RiMapPin2Line,
  RiSubtractLine,
  RiUserLine,
} from "@remixicon/react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  getBatchOwnershipCounts,
  getLoadableBatchPallets,
  groupPalletsIntoBatches,
  isPalletLoadableByPilot,
  isPalletReservedByPilot,
  type WarehouseBatch,
} from "@/lib/cargoBatches";
import { getCargoAirportMeta, getCargoFlagUrl } from "@/lib/cargoAirports";
import { cn } from "@/lib/utils";
import { getCargoAssetUrl } from "@/store/api/cargoApi";
import type { CargoPalletOut } from "@/types/cargo";

export interface WarehouseBayGridProps {
  pallets: CargoPalletOut[];
  airportIcao?: string;
  currentPilotId?: number;
  selectedPalletId?: string | null;
  activeDestinationFilter?: string | null;
  onDestinationFilterChange?: (icao: string | null) => void;
  onSelectBatch?: (batch: WarehouseBatch) => void;
  onSelectPallet?: (pallet: CargoPalletOut) => void;
  onAutoPack?: (palletIds: string[]) => void;
  onDragStartPallet?: (pallet: CargoPalletOut) => void;
  onDragEndPallet?: () => void;
  busy?: boolean;
  totalAvailableCount?: number;
  isLoadingMore?: boolean;
  className?: string;
}

type StagingTab = "reserved" | "available";

const TIER_GHOST_VARS: Record<string, { bg: string; border: string; fg: string }> = {
  Qrgeneral: {
    bg: "--cargo-tier-general-bg",
    border: "--cargo-tier-general-border",
    fg: "--cargo-tier-general-fg",
  },
  Qrpharma: {
    bg: "--cargo-tier-pharma-bg",
    border: "--cargo-tier-pharma-border",
    fg: "--cargo-tier-pharma-fg",
  },
  Qrdrive: {
    bg: "--cargo-tier-drive-bg",
    border: "--cargo-tier-drive-border",
    fg: "--cargo-tier-drive-fg",
  },
  Qrfresh: {
    bg: "--cargo-tier-fresh-bg",
    border: "--cargo-tier-fresh-border",
    fg: "--cargo-tier-fresh-fg",
  },
  Qrlive: {
    bg: "--cargo-tier-live-bg",
    border: "--cargo-tier-live-border",
    fg: "--cargo-tier-live-fg",
  },
  Qraerospace: {
    bg: "--cargo-tier-aerospace-bg",
    border: "--cargo-tier-aerospace-border",
    fg: "--cargo-tier-aerospace-fg",
  },
};

function formatCompactGhostWeight(weightKg: number): string {
  return weightKg >= 1000 ? `${(weightKg / 1000).toFixed(1)}t` : `${weightKg}kg`;
}

function attachCompactDragGhost(
  e: React.DragEvent<HTMLElement>,
  pallet: CargoPalletOut,
): void {
  if (typeof document === "undefined" || !e.dataTransfer?.setDragImage) return;

  const isDark = document.documentElement.classList.contains("dark");
  const styles = getComputedStyle(document.documentElement);
  const vars = TIER_GHOST_VARS[pallet.id_prefix];
  const bg =
    (isDark ? styles.getPropertyValue("--card").trim() : vars && styles.getPropertyValue(vars.bg).trim()) ||
    styles.getPropertyValue("--card").trim();
  const border =
    (vars && styles.getPropertyValue(vars.border).trim()) ||
    styles.getPropertyValue("--primary").trim();
  const fg =
    (vars && styles.getPropertyValue(vars.fg).trim()) ||
    styles.getPropertyValue("--foreground").trim();
  const danger = styles.getPropertyValue("--destructive").trim() || fg;

  const span = Math.max(1, pallet.slots_required || 1);
  const widthPx = span > 1 ? Math.min(200, 82 + Math.ceil(span / 2 - 1) * 44) : 82;
  const heightPx = 54;

  const ghost = document.createElement("div");
  ghost.style.position = "fixed";
  ghost.style.top = "-1000px";
  ghost.style.left = "-1000px";
  ghost.style.width = `${widthPx}px`;
  ghost.style.height = `${heightPx}px`;
  ghost.style.borderRadius = "8px";
  ghost.style.border = `2px solid ${border}`;
  ghost.style.background = bg;
  ghost.style.color = fg;
  ghost.style.display = "flex";
  ghost.style.flexDirection = "column";
  ghost.style.alignItems = "center";
  ghost.style.justifyContent = "center";
  ghost.style.gap = "2px";
  ghost.style.padding = "4px 6px";
  ghost.style.fontFamily = "system-ui, -apple-system, sans-serif";
  ghost.style.boxShadow = "0 8px 20px rgba(0, 0, 0, 0.35)";
  ghost.style.pointerEvents = "none";
  ghost.style.zIndex = "9999";

  if (pallet.is_dangerous_goods || pallet.effective_deck_rule === "MAIN_ONLY") {
    const dot = document.createElement("span");
    dot.style.position = "absolute";
    dot.style.top = "5px";
    dot.style.right = "5px";
    dot.style.width = "6px";
    dot.style.height = "6px";
    dot.style.borderRadius = "9999px";
    dot.style.background = danger;
    ghost.appendChild(dot);
  }

  const title = document.createElement("span");
  title.textContent = pallet.tier_name;
  title.style.fontSize = "10.5px";
  title.style.fontWeight = "800";
  title.style.lineHeight = "1.1";
  title.style.maxWidth = "100%";
  title.style.overflow = "hidden";
  title.style.textOverflow = "ellipsis";
  title.style.whiteSpace = "nowrap";

  const meta = document.createElement("span");
  meta.textContent =
    span > 1
      ? `${pallet.destination_icao} · ${formatCompactGhostWeight(pallet.weight_kg)} · ${span}u`
      : `${pallet.destination_icao} · ${formatCompactGhostWeight(pallet.weight_kg)}`;
  meta.style.fontSize = "9px";
  meta.style.fontWeight = "700";
  meta.style.fontFamily = "ui-monospace, SFMono-Regular, monospace";
  meta.style.opacity = "0.9";
  meta.style.whiteSpace = "nowrap";

  ghost.appendChild(title);
  ghost.appendChild(meta);
  document.body.appendChild(ghost);

  e.dataTransfer.setDragImage(ghost, Math.round(widthPx / 2), Math.round(heightPx / 2));
  window.setTimeout(() => ghost.remove(), 0);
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
    attachCompactDragGhost(e, pallet);
  } catch {
    // Safe fallback in synthetic test environments
  }
}

interface MinimalPalletCardProps {
  batch: WarehouseBatch;
  currentPilotId?: number;
  isSelected: boolean;
  busy: boolean;
  onInspect: (batch: WarehouseBatch) => void;
  onLoadBatch?: (palletIds: string[]) => void;
  onDragStartPallet?: (pallet: CargoPalletOut) => void;
  onDragEndPallet?: () => void;
}

export function AirportLocationBadge({ icao }: { icao?: string }) {
  const [flagErr, setFlagErr] = React.useState(false);
  React.useEffect(() => {
    setFlagErr(false);
  }, [icao]);
  if (!icao) return null;
  const meta = getCargoAirportMeta(icao);
  const flagUrl = getCargoFlagUrl(icao);
  return (
    <span
      data-testid="toolbar-airport-badge"
      className="inline-flex h-8 shrink-0 items-center gap-2 rounded-lg border-2 border-primary/50 bg-primary/12 px-3 text-sm font-extrabold text-foreground shadow-xs"
    >
      {flagUrl && !flagErr ? (
        <img
          src={flagUrl}
          alt={icao}
          className="h-4 w-6 rounded-[2px] object-cover ring-1 ring-black/20"
          onError={() => setFlagErr(true)}
        />
      ) : (
        <RiMapPin2Line className="h-4 w-4 text-primary" aria-hidden="true" />
      )}
      {meta?.city && (
        <span className="hidden tracking-tight sm:inline">
          {meta.city} Warehouse
        </span>
      )}
      <span className="rounded bg-primary px-1.5 py-0.5  text-xs font-extrabold text-primary-foreground">
        {icao}
      </span>
    </span>
  );
}

function MinimalPalletCard({
  batch,
  currentPilotId,
  isSelected,
  busy,
  onInspect,
  onLoadBatch,
  onDragStartPallet,
  onDragEndPallet,
}: MinimalPalletCardProps) {
  const [imgError, setImgError] = React.useState(false);
  const [flagError, setFlagError] = React.useState(false);
  const [qty, setQty] = React.useState(1);

  const ownership = React.useMemo(
    () => getBatchOwnershipCounts(batch, currentPilotId),
    [batch, currentPilotId],
  );
  const loadablePallets = React.useMemo(
    () => getLoadableBatchPallets(batch, currentPilotId),
    [batch, currentPilotId],
  );
  const isDeliveredBatch = batch.pallets.every((p) => p.status === "DELIVERED");
  const heldSample = batch.pallets.find(
    (p) => p.status === "RESERVED" && !isPalletReservedByPilot(p, currentPilotId),
  );
  const deliveredSample = isDeliveredBatch ? batch.pallets[0] : null;
  const maxQty = isDeliveredBatch ? 0 : loadablePallets.length;
  const clampedQty = maxQty > 0 ? Math.min(Math.max(1, qty), maxQty) : 0;
  const nextLoadable = loadablePallets[0] ?? null;
  const flagUrl = getCargoFlagUrl(batch.destinationIcao);
  React.useEffect(() => {
    setImgError(false);
  }, [batch.imageId]);

  React.useEffect(() => {
    setFlagError(false);
  }, [batch.destinationIcao]);

  const handleLoadQty = () => {
    if (!onLoadBatch || clampedQty === 0) return;
    onLoadBatch(loadablePallets.slice(0, clampedQty).map((p) => p.pallet_id));
  };

  const handleLoadAll = () => {
    if (!onLoadBatch || maxQty === 0) return;
    onLoadBatch(loadablePallets.map((p) => p.pallet_id));
  };

  const city = getCargoAirportMeta(batch.destinationIcao)?.city;
  const tonnes = batch.pallets.reduce((sum, p) => sum + (p.weight_kg || 0), 0) / 1000;
  const amber = "text-amber-600 dark:text-amber-400";

  return (
    <article
      data-testid={`staging-batch-${batch.key}`}
      draggable={Boolean(nextLoadable) && !busy}
      onDragStart={(e) => {
        if (!nextLoadable || busy) return;
        startPalletDrag(e, nextLoadable, onDragStartPallet);
      }}
      onDragEnd={() => onDragEndPallet?.()}
      className={cn(
        "flex flex-col border-t border-border py-3 md:rounded-2xl md:border-x md:border-b md:bg-card md:px-4",
        nextLoadable && "cursor-grab active:cursor-grabbing",
        isSelected && "bg-muted/50 md:border-primary",
      )}
    >
      <div
        role="button"
        tabIndex={0}
        aria-label={`Inspect ${batch.displayName} to ${batch.destinationIcao}`}
        onClick={() => onInspect(batch)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onInspect(batch);
          }
        }}
        className="flex flex-1 cursor-pointer items-center gap-3 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2">
            {flagUrl && !flagError && (
              <img
                src={flagUrl}
                alt=""
                className="h-4 w-6 rounded-[2px] object-cover"
                onError={() => setFlagError(true)}
              />
            )}
            <span className="text-2xl font-black leading-none tracking-tight text-foreground">
              {batch.destinationIcao}
            </span>
            {city && <span className="text-sm text-primary [font-family:var(--font-artistic)]">{city}</span>}
          </p>
          <h3 title={batch.displayName} className="mt-1.5 truncate text-sm font-semibold text-foreground">
            {batch.displayName}
          </h3>
          <p className="text-sm tabular-nums text-muted-foreground">
            <span data-testid="batch-count-badge">{batch.pallets.length}&times;</span>
            {` \u00b7 ${tonnes.toFixed(1)} t \u00b7 ${batch.tierName}`}
            {batch.deckRule === "MAIN_ONLY" && " \u00b7 Main deck"}
          </p>
          <p className="flex flex-wrap items-center gap-x-3 text-sm font-semibold empty:hidden">
            {!isDeliveredBatch && ownership.reservedByMe > 0 && (
              <span className="inline-flex items-center gap-1 text-primary">
                <RiUserLine className="size-4" aria-hidden="true" />
                {ownership.reservedByMe} yours
              </span>
            )}
            {!isDeliveredBatch && ownership.reservedByOther > 0 && (
              <span data-testid="pilot-ribbon-held" className={cn("inline-flex items-center gap-1", amber)}>
                <RiUserLine className="size-4" aria-hidden="true" />
                {ownership.reservedByOther} held
                {heldSample?.reserved_by_callsign ? ` by ${heldSample.reserved_by_callsign}` : ""}
              </span>
            )}
            {deliveredSample && (
              <span
                data-testid="pilot-ribbon-delivered"
                className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400"
              >
                <RiCheckLine className="size-4" aria-hidden="true" />
                Delivered
                {deliveredSample.delivered_by_callsign ? ` by ${deliveredSample.delivered_by_callsign}` : ""}
              </span>
            )}
            {batch.isDangerousGoods && (
              <span className={cn("inline-flex items-center gap-1", amber)}>
                <RiAlertLine className="size-4" aria-hidden="true" />
                Dangerous goods
              </span>
            )}
            {batch.isQPrime && (
              <span className={cn("inline-flex items-center gap-1", amber)}>
                <RiFlashlightLine className="size-4" aria-hidden="true" />
                Q-Prime
              </span>
            )}
          </p>
        </div>

        <span className="flex h-20 w-28 shrink-0 items-center justify-center sm:w-32">
          {!imgError ? (
            <img
              src={getCargoAssetUrl(batch.imageId)}
              alt={batch.displayName}
              className="pointer-events-none h-full w-full object-contain drop-shadow-md"
              onError={() => setImgError(true)}
            />
          ) : (
            <span data-testid={`batch-image-fallback-${batch.imageId}`} className="text-muted-foreground">
              <RiBox3Line size={30} aria-hidden="true" />
            </span>
          )}
        </span>
      </div>

      {maxQty > 0 && onLoadBatch && (
        <div className="mt-2 flex items-center justify-end gap-2">
          {maxQty > 1 && (
            <div className="inline-flex shrink-0 items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy || clampedQty <= 1}
                onClick={() => setQty((prev) => Math.max(1, prev - 1))}
                aria-label={`Decrease load quantity for ${batch.displayName}`}
                className="px-2"
              >
                <RiSubtractLine className="size-4" aria-hidden="true" />
              </Button>
              <span aria-label="Load quantity" className="min-w-5 text-center text-sm font-bold tabular-nums">
                {clampedQty}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy || clampedQty >= maxQty}
                onClick={() => setQty((prev) => Math.min(maxQty, prev + 1))}
                aria-label={`Increase load quantity for ${batch.displayName}`}
                className="px-2"
              >
                <RiAddLine className="size-4" aria-hidden="true" />
              </Button>
            </div>
          )}
          <Button type="button" size="sm" disabled={busy} onClick={handleLoadQty} className="max-sm:flex-1">
            Load
          </Button>
          {maxQty > 1 && (
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={handleLoadAll}>
              All ({maxQty})
            </Button>
          )}
        </div>
      )}
    </article>
  );
}

/**
 * Ultra-slim cargo card grid built strictly from OryxOps repo primitives. Keeps only the
 * `Reserved` / `Available` tabs and a single `Auto-Pack` action above a tight, zero-bloat
 * grid designed to scroll underneath the pinned `B77FDeckMap`.
 */
export default function WarehouseBayGrid({
  pallets,
  airportIcao,
  currentPilotId,
  selectedPalletId = null,
  activeDestinationFilter,
  onDestinationFilterChange,
  onSelectBatch,
  onSelectPallet,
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

  const filteredPallets = React.useMemo(
    () =>
      destFilter
        ? tabPallets.filter((pallet) => pallet.destination_icao === destFilter)
        : tabPallets,
    [tabPallets, destFilter],
  );

  const batches = React.useMemo(() => {
    const grouped = groupPalletsIntoBatches(filteredPallets);
    return grouped.sort((a, b) => {
      const aMine = getBatchOwnershipCounts(a, currentPilotId).reservedByMe > 0 ? 1 : 0;
      const bMine = getBatchOwnershipCounts(b, currentPilotId).reservedByMe > 0 ? 1 : 0;
      if (aMine !== bMine) return bMine - aMine;
      return b.pallets.length - a.pallets.length || a.destinationIcao.localeCompare(b.destinationIcao);
    });
  }, [filteredPallets, currentPilotId]);

  const filteredLoadableIds = React.useMemo(() => {
    const ids: string[] = [];
    for (const batch of batches) {
      for (const pallet of getLoadableBatchPallets(batch, currentPilotId)) {
        ids.push(pallet.pallet_id);
      }
    }
    return ids;
  }, [batches, currentPilotId]);

  const handleInspectBatch = (batch: WarehouseBatch) => {
    if (onSelectBatch) {
      onSelectBatch(batch);
      return;
    }
    const rep = getLoadableBatchPallets(batch, currentPilotId)[0] ?? batch.pallets[0];
    if (rep) onSelectPallet?.(rep);
  };

  return (
    <div className={cn("space-y-2 pb-2", className)}>
      {/* Single ultra-slim bar: Left = Reserved / Available, Center = [flag] City Warehouse ICAO, Right = Auto-Pack */}
      <div className="sticky top-0 z-10 flex items-center justify-between gap-2 bg-background">
        <div className="flex flex-wrap items-center gap-2">
          <Tabs
            value={effectiveTab}
            onValueChange={(value) => setUserTab(value as StagingTab)}
            variant="underline"
            className="w-auto"
          >
            <TabsList>
              <TabsTrigger value="reserved">
                Reserved ({myReservedPallets.length})
              </TabsTrigger>
              <TabsTrigger value="available">
                Available ({loadableAirportCount})
              </TabsTrigger>
            </TabsList>
          </Tabs>

          {destFilter && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setDestFilter(null)}
              className="gap-1"
            >
              <span>{destFilter}</span>
              <RiCloseLine className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          )}

          {isLoadingMore && (
            <span className="text-[11px] text-muted-foreground">
              Syncing {pallets.length}/{totalAvailableCount}...
            </span>
          )}
        </div>

        <div className="flex justify-end">
          <Button
            type="button"
            size="sm"
            disabled={busy || filteredLoadableIds.length === 0 || !onAutoPack}
            onClick={() => onAutoPack?.(filteredLoadableIds)}
            className="shrink-0 gap-1.5"
          >
            <RiMagicLine className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Auto-Pack</span>
          </Button>
        </div>
      </div>

      {/* Tight Cargo Card Grid (minimal side dead space, more cards visible above the fold) */}
      {pallets.length === 0 ? (
        <p className="py-3 text-sm text-muted-foreground">
          No cargo waiting{airportIcao ? ` at ${airportIcao}` : ""}
        </p>
      ) : batches.length === 0 ? (
        <div className="flex flex-wrap items-center gap-2 py-3 text-sm text-muted-foreground">
          <p>{destFilter ? `No cargo headed to ${destFilter}` : "No reserved cargo left"}</p>
          {effectiveTab === "reserved" && myReservedPallets.length === 0 && (
            <Button type="button" variant="outline" size="sm" onClick={() => setUserTab("available")}>
              View Available ({loadableAirportCount})
            </Button>
          )}
          {destFilter && (
            <Button type="button" variant="ghost" size="sm" onClick={() => setDestFilter(null)}>
              Clear Filter
            </Button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 md:gap-3">
          {batches.map((batch) => (
            <MinimalPalletCard
              key={batch.key}
              batch={batch}
              currentPilotId={currentPilotId}
              isSelected={
                selectedPalletId !== null &&
                batch.pallets.some((p) => p.pallet_id === selectedPalletId)
              }
              busy={busy}
              onInspect={handleInspectBatch}
              onLoadBatch={onAutoPack}
              onDragStartPallet={onDragStartPallet}
              onDragEndPallet={onDragEndPallet}
            />
          ))}
        </div>
      )}
    </div>
  );
}
