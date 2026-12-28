import * as React from "react";
import {
  RiAddLine,
  RiAlertLine,
  RiArrowRightLine,
  RiBox3Line,
  RiCloseLine,
  RiFlashlightLine,
  RiMagicLine,
  RiMapPin2Line,
  RiSubtractLine,
  RiUserLine,
} from "@remixicon/react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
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

const TIER_TEXT_COLOR: Record<string, string> = {
  Qrgeneral: "text-[var(--cargo-tier-general-fg)]",
  Qrpharma: "text-[var(--cargo-tier-pharma-fg)]",
  Qrdrive: "text-[var(--cargo-tier-drive-fg)]",
  Qrfresh: "text-[var(--cargo-tier-fresh-fg)]",
  Qrlive: "text-[var(--cargo-tier-live-fg)]",
  Qraerospace: "text-[var(--cargo-tier-aerospace-fg)]",
  Qrcourier: "text-sky-600 dark:text-sky-300",
  Qrmail: "text-slate-600 dark:text-slate-300",
  Qrmasterpiece: "text-rose-600 dark:text-rose-300",
  Qrsecurelift: "text-amber-600 dark:text-amber-300",
  Qrtechlift: "text-indigo-600 dark:text-indigo-300",
  Qrenergylift: "text-orange-600 dark:text-orange-300",
};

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
      <span className="rounded bg-primary px-1.5 py-0.5 font-mono text-xs font-extrabold tracking-wide text-primary-foreground">
        {icao}
      </span>
    </span>
  );
}

export function PilotRibbon({
  label,
  callsign,
  avatarUrl,
  tone,
}: {
  label: "HELD" | "DELIVERED";
  callsign?: string | null;
  avatarUrl?: string | null;
  tone: "amber" | "emerald";
}) {
  const [imgErr, setImgErr] = React.useState(false);
  const toneClass =
    tone === "emerald"
      ? "border-emerald-400/50 bg-emerald-700/90 text-white"
      : "border-amber-400/50 bg-amber-600/90 text-white";
  return (
    <div
      data-testid={`pilot-ribbon-${label.toLowerCase()}`}
      className={cn(
        "pointer-events-none absolute inset-x-1.5 bottom-1 z-10 flex items-center justify-center gap-1.5 rounded-md border px-1.5 py-0.5 text-[9.5px] font-bold shadow-sm backdrop-blur-xs",
        toneClass,
      )}
    >
      {avatarUrl && !imgErr ? (
        <img
          src={avatarUrl}
          alt={callsign ?? label}
          className="h-4 w-4 shrink-0 rounded-full object-cover ring-1 ring-white/60"
          onError={() => setImgErr(true)}
        />
      ) : (
        <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-white/25">
          <RiUserLine className="h-2.5 w-2.5" aria-hidden="true" />
        </span>
      )}
      <span className="truncate font-mono uppercase tracking-wide">
        {label}
        {callsign ? ` · ${callsign}` : ""}
      </span>
    </div>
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
  const tierColorClass = TIER_TEXT_COLOR[batch.idPrefix] ?? "text-primary";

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

  return (
    <Card
      data-testid={`staging-batch-${batch.key}`}
      draggable={Boolean(nextLoadable) && !busy}
      onDragStart={(e) => {
        if (!nextLoadable || busy) return;
        startPalletDrag(e, nextLoadable, onDragStartPallet);
      }}
      onDragEnd={() => onDragEndPallet?.()}
      className={cn(
        "group flex flex-col overflow-hidden border bg-card transition-colors duration-150",
        nextLoadable && "cursor-grab active:cursor-grabbing",
        isSelected
          ? "border-primary ring-2 ring-primary/25"
          : "border-border hover:border-primary/50",
      )}
    >
      {/* Clickable preview + minimal summary (opens detail & single-pallet Sheet) */}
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
        className="flex flex-1 cursor-pointer flex-col focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        {/* Tight transparent frame with prominent burgundy batch count badge (e.g. 4x) */}
        <div className="relative flex h-[94px] w-full items-center justify-center overflow-hidden p-0.5 pt-1.5">
          {/* Prominent upper-left batch count badge */}
          <span
            data-testid="batch-count-badge"
            className="pointer-events-none absolute top-1.5 left-1.5 z-10 inline-flex items-center rounded-lg bg-primary px-2 py-1 font-mono text-[13px] font-black leading-none text-primary-foreground shadow-sm tabular-nums"
          >
            {batch.pallets.length}&times;
          </span>

          {/* Upper-right special handling / ownership flags */}
          {(batch.isDangerousGoods ||
            batch.isQPrime ||
            batch.deckRule === "MAIN_ONLY" ||
            ownership.reservedByMe > 0 ||
            ownership.reservedByOther > 0) && (
            <div className="pointer-events-none absolute top-1.5 right-1.5 z-10 flex flex-wrap justify-end gap-1">
              {batch.isDangerousGoods && (
                <Badge variant="stopped" className="gap-0.5 px-1.5 py-0 text-[9px] font-bold">
                  <RiAlertLine className="h-2.5 w-2.5" aria-hidden="true" />
                  <span>DG</span>
                </Badge>
              )}
              {batch.isQPrime && (
                <Badge variant="gold" className="gap-0.5 px-1.5 py-0 text-[9px] font-bold">
                  <RiFlashlightLine className="h-2.5 w-2.5" aria-hidden="true" />
                  <span>Q-Prime</span>
                </Badge>
              )}
              {batch.deckRule === "MAIN_ONLY" && (
                <Badge
                  variant="outline"
                  className="border-border bg-card/90 px-1.5 py-0 font-mono text-[9px] font-bold text-foreground"
                >
                  MAIN
                </Badge>
              )}
              {!isDeliveredBatch && ownership.reservedByMe > 0 && (
                <Badge variant="airborne" className="px-1.5 py-0 font-mono text-[9px]">
                  {ownership.reservedByMe} Yours
                </Badge>
              )}
              {!isDeliveredBatch && ownership.reservedByOther > 0 && (
                <Badge variant="tod" className="px-1.5 py-0 font-mono text-[9px]">
                  {ownership.reservedByOther} Held
                </Badge>
              )}
            </div>
          )}

          {deliveredSample ? (
            <PilotRibbon
              label="DELIVERED"
              callsign={deliveredSample.delivered_by_callsign}
              avatarUrl={deliveredSample.delivered_by_avatar}
              tone="emerald"
            />
          ) : heldSample && maxQty === 0 ? (
            <PilotRibbon
              label="HELD"
              callsign={heldSample.reserved_by_callsign}
              avatarUrl={heldSample.reserved_by_avatar}
              tone="amber"
            />
          ) : heldSample ? (
            <PilotRibbon
              label="HELD"
              callsign={heldSample.reserved_by_callsign}
              avatarUrl={heldSample.reserved_by_avatar}
              tone="amber"
            />
          ) : null}

          {!imgError ? (
            <img
              src={getCargoAssetUrl(batch.imageId)}
              alt={batch.displayName}
              className="pointer-events-none h-full w-full object-contain drop-shadow-sm transition-transform duration-150 group-hover:scale-[1.04]"
              onError={() => setImgError(true)}
            />
          ) : (
            <div
              data-testid={`batch-image-fallback-${batch.imageId}`}
              className="flex flex-col items-center gap-1 text-muted-foreground"
            >
              <RiBox3Line size={30} aria-hidden="true" />
              <span className="font-mono text-[10px]">{batch.idPrefix}</span>
            </div>
          )}
        </div>

        {/* Tight 2-line info block: Line 1 Tier + Flag/ICAO, Line 2 single-line pure name (zero dead gap) */}
        <div className="space-y-1 px-2.5 pt-1 pb-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className={cn("truncate text-[9.5px] font-extrabold leading-none tracking-wider uppercase", tierColorClass)}>
              {batch.tierName}
            </span>
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-primary/40 bg-primary/15 px-2 py-0.5 font-mono text-[11.5px] font-black leading-none tracking-wide text-foreground shadow-xs">
              {flagUrl && !flagError ? (
                <img
                  src={flagUrl}
                  alt={batch.destinationIcao}
                  className="h-3.5 w-5 rounded-[2px] object-cover ring-1 ring-black/15"
                  onError={() => setFlagError(true)}
                />
              ) : (
                <RiArrowRightLine className="h-3 w-3 text-primary" aria-hidden="true" />
              )}
              <span>{batch.destinationIcao}</span>
            </span>
          </div>

          <h3
            title={batch.displayName}
            className="truncate text-[12.5px] font-semibold leading-tight text-foreground"
          >
            {batch.displayName}
          </h3>
        </div>
      </div>

      {/* Single compact action row */}
      <div className="flex items-center gap-1 border-t border-border/80 px-2 py-1">
        {maxQty > 0 && onLoadBatch ? (
          <>
            <div className="inline-flex h-6 shrink-0 items-center rounded-md border border-border bg-muted/50 px-0.5">
              <button
                type="button"
                disabled={busy || clampedQty <= 1}
                onClick={() => setQty((prev) => Math.max(1, prev - 1))}
                aria-label={`Decrease load quantity for ${batch.displayName}`}
                className="flex h-5 w-5 items-center justify-center rounded text-foreground transition-colors hover:bg-card disabled:opacity-40"
              >
                <RiSubtractLine className="h-3 w-3" aria-hidden="true" />
              </button>
              <span
                aria-label="Load quantity"
                className="min-w-[1.25rem] text-center font-mono text-[11px] font-bold tabular-nums text-foreground"
              >
                {clampedQty}
              </span>
              <button
                type="button"
                disabled={busy || clampedQty >= maxQty}
                onClick={() => setQty((prev) => Math.min(maxQty, prev + 1))}
                aria-label={`Increase load quantity for ${batch.displayName}`}
                className="flex h-5 w-5 items-center justify-center rounded text-foreground transition-colors hover:bg-card disabled:opacity-40"
              >
                <RiAddLine className="h-3 w-3" aria-hidden="true" />
              </button>
            </div>

            <Button
              type="button"
              size="sm"
              disabled={busy}
              onClick={handleLoadQty}
              className="h-6 flex-1 px-2 text-[11px] font-semibold"
            >
              Load
            </Button>

            {maxQty > 1 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={handleLoadAll}
                className="h-6 shrink-0 px-2 text-[10.5px] font-semibold"
              >
                All ({maxQty})
              </Button>
            )}
          </>
        ) : isDeliveredBatch ? (
          <p className="w-full py-0.5 text-center font-mono text-[10.5px] font-semibold text-emerald-600 dark:text-emerald-400">
            Delivered{deliveredSample?.delivered_by_callsign ? ` by ${deliveredSample.delivered_by_callsign}` : ""}
          </p>
        ) : (
          <p className="w-full py-0.5 text-center font-mono text-[10.5px] text-muted-foreground">
            Held{heldSample?.reserved_by_callsign ? ` by ${heldSample.reserved_by_callsign}` : " by another pilot"}
          </p>
        )}
      </div>
    </Card>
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
      <div className="sticky top-0 z-10 grid grid-cols-1 items-center gap-2 rounded-xl border border-border bg-card/95 px-2.5 py-1.5 backdrop-blur-md sm:grid-cols-[1fr_auto_1fr]">
        <div className="flex flex-wrap items-center gap-2">
          <Tabs
            value={effectiveTab}
            onValueChange={(value) => setUserTab(value as StagingTab)}
            className="w-auto"
          >
            <TabsList className="h-7 p-0.5">
              <TabsTrigger value="reserved" className="h-6 px-2.5 text-[11.5px]">
                Reserved ({myReservedPallets.length})
              </TabsTrigger>
              <TabsTrigger value="available" className="h-6 px-2.5 text-[11.5px]">
                Available ({loadableAirportCount})
              </TabsTrigger>
            </TabsList>
          </Tabs>

          {destFilter && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setDestFilter(null)}
              className="h-7 gap-1 rounded-full px-2.5 font-mono text-[11px] font-bold"
            >
              <span>{destFilter}</span>
              <RiCloseLine className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          )}

          {isLoadingMore && (
            <span className="font-mono text-[11px] text-muted-foreground">
              Syncing {pallets.length}/{totalAvailableCount}...
            </span>
          )}
        </div>

        <div className="flex justify-center">
          <AirportLocationBadge icao={airportIcao} />
        </div>

        <div className="flex justify-end">
          <Button
            type="button"
            size="sm"
            disabled={busy || filteredLoadableIds.length === 0 || !onAutoPack}
            onClick={() => onAutoPack?.(filteredLoadableIds)}
            className="h-7 shrink-0 gap-1.5 px-2.5 text-[11.5px]"
          >
            <RiMagicLine className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Auto-Pack</span>
          </Button>
        </div>
      </div>

      {/* Tight Cargo Card Grid (minimal side dead space, more cards visible above the fold) */}
      {pallets.length === 0 ? (
        <Card className="flex min-h-[180px] flex-col items-center justify-center gap-2 border-dashed p-8 text-center">
          <RiBox3Line className="h-8 w-8 text-muted-foreground/70" aria-hidden="true" />
          <p className="text-sm font-semibold text-foreground">
            No cargo waiting{airportIcao ? ` at ${airportIcao}` : ""}
          </p>
          <p className="max-w-xs text-xs text-muted-foreground">
            Reserve cargo from the Warehouse or wait for the next batch spawn.
          </p>
        </Card>
      ) : batches.length === 0 ? (
        <Card className="flex min-h-[150px] flex-col items-center justify-center gap-2 border-dashed p-6 text-center">
          <RiBox3Line className="h-7 w-7 text-muted-foreground/70" aria-hidden="true" />
          <p className="text-sm font-semibold text-foreground">
            {destFilter
              ? `No cargo headed to ${destFilter}`
              : "No reserved cargo left"}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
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
        </Card>
      ) : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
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
