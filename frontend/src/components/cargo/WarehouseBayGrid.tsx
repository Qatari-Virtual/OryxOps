import * as React from "react";
import {
  RiAlertLine,
  RiArrowRightLine,
  RiBox3Line,
  RiCheckLine,
  RiFlashlightLine,
  RiMagicLine,
  RiStackLine,
} from "@remixicon/react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { getCargoAssetUrl } from "@/store/api/cargoApi";
import type { CargoPalletOut } from "@/types/cargo";

export interface WarehouseBayGridProps {
  pallets: CargoPalletOut[];
  airportIcao?: string;
  selectedPalletId?: string | null;
  onSelectPallet?: (pallet: CargoPalletOut) => void;
  onAutoPack?: (palletIds: string[]) => void;
  onDragStartPallet?: (pallet: CargoPalletOut) => void;
  onDragEndPallet?: () => void;
  busy?: boolean;
  className?: string;
}

const TIER_TEXT_COLOR: Record<string, string> = {
  Qrgeneral: "text-[#2B547E] dark:text-blue-300",
  Qrpharma: "text-[#1D6F47] dark:text-emerald-300",
  Qrdrive: "text-[#55308C] dark:text-purple-300",
  Qrfresh: "text-[#1A6B73] dark:text-cyan-300",
  Qrlive: "text-[#B45309] dark:text-amber-300",
  Qraerospace: "text-[#1E40AF] dark:text-indigo-300",
  Qrcourier: "text-sky-700 dark:text-sky-300",
  Qrmail: "text-slate-700 dark:text-slate-300",
  Qrmasterpiece: "text-rose-700 dark:text-rose-300",
  Qrsecurelift: "text-amber-700 dark:text-amber-300",
  Qrtechlift: "text-indigo-700 dark:text-indigo-300",
  Qrenergylift: "text-orange-700 dark:text-orange-300",
};

interface WarehouseBayCardProps {
  pallet: CargoPalletOut;
  bayIndex: number;
  isSelected: boolean;
  isChecked: boolean;
  onSelect?: (pallet: CargoPalletOut) => void;
  onToggleCheck: (palletId: string) => void;
  onDragStartPallet?: (pallet: CargoPalletOut) => void;
  onDragEndPallet?: () => void;
}

function WarehouseBayCard({
  pallet,
  bayIndex,
  isSelected,
  isChecked,
  onSelect,
  onToggleCheck,
  onDragStartPallet,
  onDragEndPallet,
}: WarehouseBayCardProps) {
  const [imgError, setImgError] = React.useState(false);

  React.useEffect(() => {
    setImgError(false);
  }, [pallet.pallet_id, pallet.image_id]);

  const bayLabel = `BAY ${String(bayIndex + 1).padStart(2, "0")}`;
  const tierColorClass = TIER_TEXT_COLOR[pallet.id_prefix] ?? "text-primary";

  const handleDragStart = (e: React.DragEvent<HTMLDivElement>) => {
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
  };

  return (
    <div className="flex flex-col">
      <div className="mb-1 flex items-center justify-between px-0.5">
        <span className="font-mono text-[10px] font-bold tracking-wider text-slate-700 dark:text-slate-300">
          {bayLabel}
        </span>
        <label
          className="inline-flex cursor-pointer items-center gap-1 text-[10px] font-medium text-slate-600 dark:text-slate-400"
          onClick={(e) => e.stopPropagation()}
        >
          <input
            type="checkbox"
            checked={isChecked}
            onChange={() => onToggleCheck(pallet.pallet_id)}
            aria-label={`Select ${pallet.pallet_id} for Auto-Pack`}
            className="h-3.5 w-3.5 rounded border-slate-300 accent-[#6A0C2C] dark:border-slate-600"
          />
        </label>
      </div>

      <div
        role="button"
        tabIndex={0}
        data-testid={`warehouse-bay-${pallet.pallet_id}`}
        draggable
        onClick={() => onSelect?.(pallet)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onSelect?.(pallet);
          }
        }}
        onDragStart={handleDragStart}
        onDragEnd={() => onDragEndPallet?.()}
        className={cn(
          "group relative flex min-h-[178px] cursor-pointer flex-col justify-between rounded-lg border bg-card p-2.5 text-left transition-all hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6A0C2C]",
          isSelected
            ? "border-2 border-dashed border-blue-600 bg-blue-50/40 ring-2 ring-blue-500/20 dark:border-blue-400 dark:bg-blue-950/30"
            : isChecked
              ? "border-[#6A0C2C]/60 ring-1 ring-[#6A0C2C]/25 dark:border-rose-400/60"
              : "border-border",
        )}
      >
        <div className="flex items-start justify-between gap-1">
          <div className="flex flex-wrap items-center gap-1">
            {pallet.status === "RESERVED" && (
              <Badge variant="tod" className="px-1.5 py-0 text-[9px] font-bold">
                RESERVED
              </Badge>
            )}
            {pallet.is_q_prime && (
              <Badge variant="gold" className="gap-0.5 px-1.5 py-0 text-[9px] font-bold">
                <RiFlashlightLine className="h-2.5 w-2.5" aria-hidden="true" />
                <span>Q-Prime</span>
              </Badge>
            )}
            {pallet.is_dangerous_goods && (
              <Badge variant="stopped" className="gap-0.5 px-1.5 py-0 text-[9px] font-bold">
                <RiAlertLine className="h-2.5 w-2.5" aria-hidden="true" />
                <span>DG</span>
              </Badge>
            )}
          </div>
          {isSelected && (
            <Badge variant="default" className="px-1.5 py-0 text-[9px] font-bold">
              SELECTED
            </Badge>
          )}
        </div>

        {/* Cargo Thumbnail */}
        <div className="my-1.5 flex h-[84px] w-full items-center justify-center overflow-hidden rounded-md bg-muted/30 p-1">
          {!imgError ? (
            <img
              src={getCargoAssetUrl(pallet.image_id)}
              alt={pallet.display_name}
              className="pointer-events-none max-h-full max-w-full object-contain drop-shadow-xs"
              onError={() => setImgError(true)}
            />
          ) : (
            <div
              data-testid={`bay-image-fallback-${pallet.pallet_id}`}
              className="flex flex-col items-center gap-1 text-muted-foreground"
            >
              <RiBox3Line size={28} aria-hidden="true" />
              <span className="font-mono text-[9px]">{pallet.id_prefix}</span>
            </div>
          )}
        </div>

        {/* Metadata */}
        <div className="space-y-1 border-t border-border/70 pt-1.5 text-[10.5px] leading-tight">
          <div className="flex items-center justify-between gap-1">
            <span className="truncate font-mono font-bold text-foreground">
              {pallet.pallet_id}
            </span>
            <span className={cn("shrink-0 text-[9.5px] font-bold uppercase", tierColorClass)}>
              {pallet.tier_name}
            </span>
          </div>

          <p className="truncate text-[10px] font-medium text-muted-foreground">
            {pallet.display_name}
          </p>

          <div className="flex flex-wrap items-center justify-between gap-1 pt-0.5">
            <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-foreground">
              <span>{pallet.weight_kg.toLocaleString("en-US")} kg</span>
              <RiArrowRightLine className="h-2.5 w-2.5 text-muted-foreground" aria-hidden="true" />
              <span>{pallet.destination_icao}</span>
            </span>

            <Badge
              variant={pallet.effective_deck_rule === "MAIN_ONLY" ? "stopped" : "outline"}
              className="px-1.5 py-0 font-mono text-[9px]"
            >
              {pallet.effective_deck_rule}
            </Badge>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Warehouse staging bay grid displaying available and reserved pallets at the aircraft's airport,
 * supporting drag-and-drop to `B77FDeckMap`, pallet selection, and batch `Auto-Pack Selected`.
 */
export default function WarehouseBayGrid({
  pallets,
  airportIcao,
  selectedPalletId = null,
  onSelectPallet,
  onAutoPack,
  onDragStartPallet,
  onDragEndPallet,
  busy = false,
  className,
}: WarehouseBayGridProps) {
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(() => new Set());

  // Prune IDs that are no longer present in the warehouse list
  React.useEffect(() => {
    const validIds = new Set(pallets.map((p) => p.pallet_id));
    setSelectedIds((prev) => {
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (validIds.has(id)) {
          next.add(id);
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [pallets]);

  const orderedSelectedIds = React.useMemo(
    () =>
      pallets
        .map((p) => p.pallet_id)
        .filter((id) => selectedIds.has(id)),
    [pallets, selectedIds],
  );

  const toggleChecked = (palletId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(palletId)) {
        next.delete(palletId);
      } else {
        next.add(palletId);
      }
      return next;
    });
  };

  const allSelected = pallets.length > 0 && orderedSelectedIds.length === pallets.length;

  const handleToggleAll = () => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(pallets.map((p) => p.pallet_id)));
    }
  };

  const handleAutoPackSelected = () => {
    if (!onAutoPack || orderedSelectedIds.length === 0) return;
    onAutoPack(orderedSelectedIds);
  };

  return (
    <Card className={cn("flex flex-col border border-border bg-card shadow-sm", className)}>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b border-border/70 px-4 py-3">
        <div className="flex items-center gap-2">
          <RiStackLine className="h-4 w-4 text-[#6A0C2C] dark:text-rose-400" aria-hidden="true" />
          <CardTitle className="text-sm font-bold tracking-wide uppercase">
            {airportIcao
              ? `${airportIcao} Warehouse — Staging Area`
              : "Warehouse Cargo Staging Area"}
          </CardTitle>
          <Badge variant="outline" className="font-mono text-[10px]">
            {pallets.length} Staged
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {pallets.length > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={handleToggleAll}
              className="h-7 gap-1 text-xs"
            >
              <RiCheckLine className="h-3.5 w-3.5" />
              <span>{allSelected ? "Clear Selection" : "Select All"}</span>
            </Button>
          )}
          <Button
            type="button"
            variant="default"
            size="sm"
            disabled={busy || orderedSelectedIds.length === 0 || !onAutoPack}
            onClick={handleAutoPackSelected}
            className="h-7 gap-1.5 bg-[#6A0C2C] text-xs text-white hover:bg-[#520822]"
          >
            <RiMagicLine className="h-3.5 w-3.5" />
            <span>
              Auto-Pack Selected
              {orderedSelectedIds.length > 0 ? ` (${orderedSelectedIds.length})` : ""}
            </span>
          </Button>
        </div>
      </CardHeader>

      <CardContent className="p-4">
        {/* Architectural Warehouse Staging Floor */}
        <div className="relative overflow-hidden rounded-xl border-2 border-slate-300 bg-[#D6DCE2]/80 p-3.5 shadow-inner dark:border-slate-700 dark:bg-[#1B2332]">
          {pallets.length === 0 ? (
            <div className="flex min-h-[190px] flex-col items-center justify-center gap-2 text-center">
              <RiBox3Line className="h-8 w-8 text-muted-foreground/70" aria-hidden="true" />
              <p className="text-sm font-semibold text-foreground">
                No staged pallets available{airportIcao ? ` at ${airportIcao}` : ""}
              </p>
              <p className="max-w-xs text-xs text-muted-foreground">
                Reserve pallets from the Cargo Warehouse or wait for the next batch spawn.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {pallets.map((pallet, idx) => (
                <WarehouseBayCard
                  key={pallet.pallet_id}
                  pallet={pallet}
                  bayIndex={idx}
                  isSelected={selectedPalletId === pallet.pallet_id}
                  isChecked={selectedIds.has(pallet.pallet_id)}
                  onSelect={onSelectPallet}
                  onToggleCheck={toggleChecked}
                  onDragStartPallet={onDragStartPallet}
                  onDragEndPallet={onDragEndPallet}
                />
              ))}
            </div>
          )}

          <div className="mt-3 border-t border-dashed border-slate-400/50 pt-2 text-center dark:border-slate-600/60">
            <span className="font-mono text-[10px] font-bold tracking-[0.16em] text-slate-600 uppercase dark:text-slate-400">
              Cargo Staging Bays &middot; Drag to Aircraft Deck or Select for Auto-Pack
            </span>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
