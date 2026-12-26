import * as React from "react";
import {
  RiAlertLine,
  RiCheckLine,
  RiDeleteBinLine,
  RiLockLine,
  RiMagicLine,
  RiPlaneLine,
} from "@remixicon/react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { CargoDeckOut, CargoPalletOut } from "@/types/cargo";

export interface B77FDeckMapProps {
  deck: CargoDeckOut;
  selectedPalletId?: string | null;
  activeDragPallet?: CargoPalletOut | null;
  onSelectPallet?: (pallet: CargoPalletOut) => void;
  onLoadPallet?: (palletId: string, slotCode: string) => void;
  onMoveSlot?: (palletId: string, toSlotCode: string) => void;
  onAutoPack?: () => void;
  onClearDeck?: () => void;
  busy?: boolean;
  className?: string;
}

const DEFAULT_MAIN_SLOTS = Array.from(
  { length: 27 },
  (_, idx) => `MD-${String(idx + 1).padStart(2, "0")}`,
);
const DEFAULT_LOWER_SLOTS = Array.from(
  { length: 10 },
  (_, idx) => `LD-${String(idx + 1).padStart(2, "0")}`,
);

const TIER_STYLES: Record<string, string> = {
  Qrgeneral:
    "bg-[#DCE8F5] border-[#7BA3CC] text-[#2B547E] dark:bg-blue-950/60 dark:border-blue-500/50 dark:text-blue-200",
  Qrpharma:
    "bg-[#D6F2E4] border-[#68B88E] text-[#1D6F47] dark:bg-emerald-950/60 dark:border-emerald-500/50 dark:text-emerald-200",
  Qrdrive:
    "bg-[#EAE0F8] border-[#9E7FD1] text-[#55308C] dark:bg-purple-950/60 dark:border-purple-500/50 dark:text-purple-200",
  Qrfresh:
    "bg-[#D4F0F2] border-[#5CB8C2] text-[#1A6B73] dark:bg-cyan-950/60 dark:border-cyan-500/50 dark:text-cyan-200",
  Qrlive:
    "bg-[#FEF0C7] border-[#E5A93B] text-[#925A0A] dark:bg-amber-950/60 dark:border-amber-500/50 dark:text-amber-200",
  Qraerospace:
    "bg-[#DBEAFE] border-[#60A5FA] text-[#1E40AF] dark:bg-indigo-950/60 dark:border-indigo-500/50 dark:text-indigo-200",
  Qrcourier:
    "bg-sky-50 border-sky-300 text-sky-900 dark:bg-sky-950/60 dark:border-sky-500/50 dark:text-sky-200",
  Qrmail:
    "bg-slate-100 border-slate-400 text-slate-800 dark:bg-slate-800/70 dark:border-slate-500/50 dark:text-slate-200",
  Qrmasterpiece:
    "bg-rose-50 border-rose-300 text-rose-900 dark:bg-rose-950/60 dark:border-rose-500/50 dark:text-rose-200",
  Qrsecurelift:
    "bg-amber-50 border-amber-400 text-amber-950 dark:bg-amber-950/60 dark:border-amber-500/50 dark:text-amber-200",
  Qrtechlift:
    "bg-indigo-50 border-indigo-300 text-indigo-900 dark:bg-indigo-950/60 dark:border-indigo-500/50 dark:text-indigo-200",
  Qrenergylift:
    "bg-orange-50 border-orange-300 text-orange-900 dark:bg-orange-950/60 dark:border-orange-500/50 dark:text-orange-200",
};

function getTierStyle(idPrefix: string): string {
  return (
    TIER_STYLES[idPrefix] ??
    "bg-slate-100 border-slate-300 text-slate-800 dark:bg-slate-800 dark:border-slate-600 dark:text-slate-100"
  );
}

function isMainDeckRequired(pallet: CargoPalletOut | null | undefined): boolean {
  if (!pallet) return false;
  return pallet.effective_deck_rule === "MAIN_ONLY" || pallet.is_dangerous_goods;
}

function formatSlotNumber(slotCode: string): string {
  if (slotCode.startsWith("MD-")) {
    return String(Number.parseInt(slotCode.slice(3), 10));
  }
  if (slotCode.startsWith("LD-")) {
    return `L${Number.parseInt(slotCode.slice(3), 10)}`;
  }
  return slotCode;
}

function buildSlotOccupancy(
  deck: CargoDeckOut,
  mainSlots: string[],
  lowerSlots: string[],
): Map<string, { pallet: CargoPalletOut; isAnchor: boolean }> {
  const map = new Map<string, { pallet: CargoPalletOut; isAnchor: boolean }>();
  for (const pallet of deck.loaded_pallets) {
    const startCode = pallet.current_slot_code;
    if (!startCode) continue;
    const deckList = startCode.startsWith("MD-") ? mainSlots : lowerSlots;
    const startIdx = deckList.indexOf(startCode);
    const span = Math.max(1, pallet.slots_required || 1);
    if (startIdx === -1) {
      map.set(startCode, { pallet, isAnchor: true });
      continue;
    }
    for (let offset = 0; offset < span && startIdx + offset < deckList.length; offset++) {
      const code = deckList[startIdx + offset];
      map.set(code, { pallet, isAnchor: offset === 0 });
    }
  }
  return map;
}

interface DeckSlotButtonProps {
  slotCode: string;
  occupant: { pallet: CargoPalletOut; isAnchor: boolean } | undefined;
  isSelected: boolean;
  isHovered: boolean;
  blockedReason: string | null;
  hasActiveDrag: boolean;
  compact?: boolean;
  onSelect?: (pallet: CargoPalletOut) => void;
  onDragStartPallet: (e: React.DragEvent, pallet: CargoPalletOut, slotCode: string) => void;
  onDragEndPallet: () => void;
  onHoverSlot: (slotCode: string | null) => void;
  onDropSlot: (e: React.DragEvent, slotCode: string) => void;
}

function DeckSlotButton({
  slotCode,
  occupant,
  isSelected,
  isHovered,
  blockedReason,
  hasActiveDrag,
  compact = false,
  onSelect,
  onDragStartPallet,
  onDragEndPallet,
  onHoverSlot,
  onDropSlot,
}: DeckSlotButtonProps) {
  const pallet = occupant?.pallet ?? null;
  const label = formatSlotNumber(slotCode);
  const isBlocked = Boolean(blockedReason);
  const isDropHighlight = hasActiveDrag && isHovered && !isBlocked && !pallet;

  const buttonNode = (
    <button
      type="button"
      data-testid={`deck-slot-${slotCode}`}
      data-slot-code={slotCode}
      data-blocked={isBlocked ? "true" : "false"}
      aria-disabled={isBlocked || undefined}
      aria-label={
        pallet
          ? `${slotCode} loaded with ${pallet.pallet_id} (${pallet.tier_name})`
          : isBlocked
            ? `${slotCode} blocked: ${blockedReason}`
            : `${slotCode} empty slot`
      }
      draggable={Boolean(pallet)}
      onClick={() => {
        if (pallet && onSelect) {
          onSelect(pallet);
        } else if (!pallet && hasActiveDrag && !isBlocked) {
          onDropSlot({ preventDefault: () => {}, dataTransfer: undefined } as unknown as React.DragEvent, slotCode);
        }
      }}
      onDragStart={(e) => {
        if (pallet) onDragStartPallet(e, pallet, slotCode);
      }}
      onDragEnd={onDragEndPallet}
      onDragOver={(e) => {
        e.preventDefault();
        if (!isHovered) onHoverSlot(slotCode);
      }}
      onDragLeave={() => {
        if (isHovered) onHoverSlot(null);
      }}
      onDrop={(e) => onDropSlot(e, slotCode)}
      className={cn(
        "relative flex h-full w-full flex-col items-center justify-center rounded text-center transition-all select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6A0C2C]",
        compact ? "min-h-[34px] px-1" : "min-h-0 px-0.5",
        pallet
          ? cn(
              "cursor-pointer border shadow-xs hover:-translate-y-px",
              getTierStyle(pallet.id_prefix),
              !occupant?.isAnchor && "opacity-85 border-dashed",
              isSelected && "ring-2 ring-blue-600 shadow-md dark:ring-blue-400",
            )
          : isBlocked
            ? "cursor-not-allowed border border-red-300/80 bg-red-50/75 text-red-500/80 dark:border-red-500/40 dark:bg-red-950/35 dark:text-red-300/80"
            : isDropHighlight
              ? "cursor-copy border-2 border-dashed border-blue-600 bg-blue-50/90 text-blue-700 ring-2 ring-blue-400/30 dark:border-blue-400 dark:bg-blue-950/50 dark:text-blue-200"
              : "cursor-pointer border border-dashed border-slate-300 bg-white/75 text-slate-700 hover:border-blue-500 hover:bg-blue-50/70 dark:border-slate-600 dark:bg-slate-900/75 dark:text-slate-200 dark:hover:border-blue-400 dark:hover:bg-blue-950/40",
      )}
    >
      {pallet && (pallet.is_dangerous_goods || pallet.effective_deck_rule === "MAIN_ONLY") && (
        <span
          className="absolute top-0.5 right-0.5 h-1.5 w-1.5 rounded-full bg-red-500"
          aria-hidden="true"
        />
      )}
      <span
        className={cn(
          "font-mono font-bold leading-tight",
          compact ? "text-[11px]" : "text-[11px]",
        )}
      >
        {label}
      </span>
      {pallet && (
        <span
          className={cn(
            "max-w-full truncate font-semibold leading-tight",
            compact ? "text-[8px]" : "text-[8.5px]",
          )}
        >
          {compact ? pallet.tier_name.replace(/^QR\s+/i, "") : pallet.tier_name}
        </span>
      )}
    </button>
  );

  if (!pallet && !blockedReason) {
    return buttonNode;
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>{buttonNode}</TooltipTrigger>
      <TooltipContent side="top">
        {pallet ? (
          <div className="space-y-0.5">
            <div className="font-mono font-semibold">
              {slotCode} · {pallet.pallet_id}
            </div>
            <div>
              {pallet.tier_name} · {pallet.display_name} ({pallet.weight_kg.toLocaleString("en-US")} kg →{" "}
              {pallet.destination_icao})
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-1.5">
            <RiLockLine className="h-3.5 w-3.5 shrink-0" />
            <span>{blockedReason}</span>
          </div>
        )}
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * Interactive Boeing 777F top-down cargo load bay grid (`MD-01..MD-27` & `LD-01..LD-10`)
 * with real CAD fuselage template, payload tracking, and visual MAIN_ONLY / DG lock guard.
 */
export default function B77FDeckMap({
  deck,
  selectedPalletId = null,
  activeDragPallet = null,
  onSelectPallet,
  onLoadPallet,
  onMoveSlot,
  onAutoPack,
  onClearDeck,
  busy = false,
  className,
}: B77FDeckMapProps) {
  const [internalDrag, setInternalDrag] = React.useState<{
    pallet: CargoPalletOut;
    sourceSlot: string;
  } | null>(null);
  const [hoveredSlot, setHoveredSlot] = React.useState<string | null>(null);

  const mainSlots =
    deck.main_deck_slots.length > 0 ? deck.main_deck_slots : DEFAULT_MAIN_SLOTS;
  const lowerSlots =
    deck.lower_deck_slots.length > 0 ? deck.lower_deck_slots : DEFAULT_LOWER_SLOTS;

  const slotOccupancy = React.useMemo(
    () => buildSlotOccupancy(deck, mainSlots, lowerSlots),
    [deck, mainSlots, lowerSlots],
  );

  const draggingPallet = internalDrag?.pallet ?? activeDragPallet ?? null;
  const isDragMainOnly = isMainDeckRequired(draggingPallet);

  const totalSlots = mainSlots.length + lowerSlots.length;
  const occupiedCount = slotOccupancy.size;
  const slotPercent = totalSlots > 0 ? Math.round((occupiedCount / totalSlots) * 100) : 0;

  const maxPayloadKg = Math.max(1, deck.max_payload_kg || 102000);
  const payloadPercent = Math.min(100, Math.round((deck.total_weight_kg / maxPayloadKg) * 100));

  const destinationBreakdown = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const pallet of deck.loaded_pallets) {
      counts.set(pallet.destination_icao, (counts.get(pallet.destination_icao) ?? 0) + 1);
    }
    return Array.from(counts.entries());
  }, [deck.loaded_pallets]);

  const topRowSlots = React.useMemo(
    () => mainSlots.slice(0, 26).filter((_, idx) => idx % 2 === 0),
    [mainSlots],
  );
  const bottomRowSlots = React.useMemo(
    () => mainSlots.slice(0, 26).filter((_, idx) => idx % 2 === 1),
    [mainSlots],
  );
  const tailSlotCode = mainSlots[26] ?? null;

  const lowerFwdSlots = lowerSlots.slice(0, 6);
  const lowerAftSlots = lowerSlots.slice(6, 10);

  const getBlockedReason = (slotCode: string): string | null => {
    if (!draggingPallet) return null;
    if (slotCode.startsWith("LD-") && isDragMainOnly) {
      return draggingPallet.is_dangerous_goods
        ? "Dangerous Goods (CAO) require the Main Deck"
        : "MAIN_ONLY cargo cannot be loaded in the Lower Deck Belly Hold";
    }
    if (!internalDrag && deck.total_weight_kg + draggingPallet.weight_kg > maxPayloadKg) {
      return `Exceeds max payload (${maxPayloadKg.toLocaleString("en-US")} kg)`;
    }
    return null;
  };

  const handleDragStartPallet = (
    e: React.DragEvent,
    pallet: CargoPalletOut,
    slotCode: string,
  ) => {
    setInternalDrag({ pallet, sourceSlot: slotCode });
    try {
      e.dataTransfer.setData(
        "application/json",
        JSON.stringify({ palletId: pallet.pallet_id, sourceSlot: slotCode }),
      );
      e.dataTransfer.setData("text/plain", pallet.pallet_id);
      e.dataTransfer.effectAllowed = "move";
    } catch {
      // Safe fallback for synthetic drag events in jsdom
    }
  };

  const handleDropSlot = (e: React.DragEvent, targetSlotCode: string) => {
    e.preventDefault();
    setHoveredSlot(null);

    let draggedPalletId = draggingPallet?.pallet_id ?? null;
    let sourceSlot = internalDrag?.sourceSlot ?? null;

    if (!draggedPalletId && e.dataTransfer) {
      try {
        const rawJson = e.dataTransfer.getData("application/json");
        if (rawJson) {
          const parsed = JSON.parse(rawJson) as { palletId?: string; sourceSlot?: string };
          if (parsed.palletId) draggedPalletId = parsed.palletId;
          if (parsed.sourceSlot) sourceSlot = parsed.sourceSlot;
        } else {
          const rawText = e.dataTransfer.getData("text/plain");
          if (rawText) draggedPalletId = rawText;
        }
      } catch {
        // Ignore malformed drag payload
      }
    }

    const candidatePallet =
      draggingPallet ??
      deck.loaded_pallets.find((p) => p.pallet_id === draggedPalletId) ??
      null;

    if (!draggedPalletId) {
      setInternalDrag(null);
      return;
    }

    if (
      targetSlotCode.startsWith("LD-") &&
      (isMainDeckRequired(candidatePallet) || isDragMainOnly)
    ) {
      setInternalDrag(null);
      return;
    }

    if (sourceSlot) {
      if (sourceSlot !== targetSlotCode && onMoveSlot) {
        onMoveSlot(draggedPalletId, targetSlotCode);
      }
    } else if (onLoadPallet) {
      onLoadPallet(draggedPalletId, targetSlotCode);
    }

    setInternalDrag(null);
  };

  const aircraftTitle = deck.fleet.profile?.display_name ?? deck.fleet.type_icao;
  const indicatorClass =
    payloadPercent >= 98
      ? "bg-red-600"
      : payloadPercent >= 85
        ? "bg-amber-500"
        : "bg-[#7A133C]";

  return (
    <TooltipProvider delayDuration={150}>
      <Card
        className={cn(
          "overflow-hidden border border-border bg-card shadow-sm",
          className,
        )}
      >
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b border-border/70 px-5 py-3">
          <div className="flex items-center gap-2.5">
            <RiPlaneLine className="h-4 w-4 text-[#6A0C2C] dark:text-rose-400" />
            <CardTitle className="text-[15px] font-bold tracking-tight">
              Aircraft Load Bay — {aircraftTitle} ({deck.fleet.registration})
            </CardTitle>
            {deck.fleet.mode === "LIVE" && (
              <Badge variant="airborne" className="text-[10px] font-bold uppercase">
                LIVE
              </Badge>
            )}
          </div>
          <span className="font-mono text-[11px] text-muted-foreground">
            MD-01..MD-{String(mainSlots.length).padStart(2, "0")} · LD-01..LD-
            {String(lowerSlots.length).padStart(2, "0")}
          </span>
        </CardHeader>

        {/* Telemetry & Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 bg-muted/40 px-5 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-medium text-muted-foreground">
              Payload Utilized:{" "}
              <strong
                data-testid="payload-kg-readout"
                className="font-mono font-bold text-foreground"
              >
                {deck.total_weight_kg.toLocaleString("en-US")} / {maxPayloadKg.toLocaleString("en-US")} kg
              </strong>{" "}
              <span
                data-testid="payload-lbs-readout"
                className="font-mono text-[11px] text-muted-foreground"
              >
                ({deck.total_weight_lbs.toLocaleString("en-US")} lbs)
              </span>
            </span>
            <Progress
              value={deck.total_weight_kg}
              max={maxPayloadKg}
              className="h-2.5 w-36 sm:w-48"
              indicatorClassName={indicatorClass}
              aria-label="Payload utilization"
            />
            <span
              data-testid="payload-percent-readout"
              className="font-mono font-bold text-[#7A133C] dark:text-rose-400"
            >
              {payloadPercent}%
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-muted-foreground">
            <span data-testid="slots-loaded-readout" className="font-mono font-semibold text-foreground">
              {occupiedCount} / {totalSlots} Slots Loaded ({slotPercent}%)
            </span>
            <span className="text-border">|</span>
            <span>
              In Hold:{" "}
              <strong className="font-mono text-foreground">
                {destinationBreakdown.length > 0
                  ? destinationBreakdown.map(([icao, count]) => `${icao} (${count})`).join(" · ")
                  : "Empty"}
              </strong>
            </span>
          </div>

          {(onAutoPack || onClearDeck) && (
            <div className="flex items-center gap-2">
              {onAutoPack && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={onAutoPack}
                  className="h-7 gap-1.5 text-xs"
                >
                  <RiMagicLine className="h-3.5 w-3.5" />
                  <span>Auto-Pack</span>
                </Button>
              )}
              {onClearDeck && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy || deck.loaded_pallets.length === 0}
                  onClick={onClearDeck}
                  className="h-7 gap-1.5 text-xs text-red-600 hover:border-red-300 hover:bg-red-50 hover:text-red-700 dark:text-red-400 dark:hover:bg-red-950/40"
                >
                  <RiDeleteBinLine className="h-3.5 w-3.5" />
                  <span>Clear Deck</span>
                </Button>
              )}
            </div>
          )}
        </div>

        <CardContent className="overflow-x-auto px-5 pt-4 pb-5">
          <div className="min-w-[820px]">
            <div className="mb-1.5 flex items-center justify-between pl-[12.6%]">
              <span className="text-[11px] font-bold tracking-wider text-muted-foreground uppercase">
                MAIN DECK · {mainSlots.length} SLOTS · MAX HEIGHT 3.0M
              </span>
              {draggingPallet && (
                <span className="flex items-center gap-1 text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                  {isDragMainOnly && <RiAlertLine className="h-3.5 w-3.5" />}
                  <span>
                    Placing {draggingPallet.pallet_id} ({draggingPallet.effective_deck_rule})
                  </span>
                </span>
              )}
            </div>

            {/* Real Boeing 777F Blueprint Base + Calibrated Interactive Slot Grid */}
            <div
              className="relative mx-auto w-full"
              style={{ aspectRatio: "1648 / 280" }}
            >
              <img
                src="/assets/cargo/b77f-blueprint.png"
                alt="Boeing 777F Top-Down Blueprint"
                className="pointer-events-none block h-full w-full select-none object-contain dark:invert-[0.89] dark:hue-rotate-180 dark:brightness-95 dark:contrast-110"
              />

              <div
                className="absolute z-10 flex items-center gap-1"
                style={{ left: "12.6%", width: "62.6%", top: "27.5%", height: "45%" }}
              >
                <div
                  className="grid h-full flex-1 gap-1"
                  style={{
                    gridTemplateColumns: "repeat(13, minmax(0, 1fr))",
                    gridTemplateRows: "repeat(2, minmax(0, 1fr))",
                  }}
                >
                  {topRowSlots.map((slotCode) => {
                    const occupant = slotOccupancy.get(slotCode);
                    return (
                      <DeckSlotButton
                        key={slotCode}
                        slotCode={slotCode}
                        occupant={occupant}
                        isSelected={Boolean(occupant && occupant.pallet.pallet_id === selectedPalletId)}
                        isHovered={hoveredSlot === slotCode}
                        blockedReason={getBlockedReason(slotCode)}
                        hasActiveDrag={Boolean(draggingPallet)}
                        onSelect={onSelectPallet}
                        onDragStartPallet={handleDragStartPallet}
                        onDragEndPallet={() => {
                          setInternalDrag(null);
                          setHoveredSlot(null);
                        }}
                        onHoverSlot={setHoveredSlot}
                        onDropSlot={handleDropSlot}
                      />
                    );
                  })}
                  {bottomRowSlots.map((slotCode) => {
                    const occupant = slotOccupancy.get(slotCode);
                    return (
                      <DeckSlotButton
                        key={slotCode}
                        slotCode={slotCode}
                        occupant={occupant}
                        isSelected={Boolean(occupant && occupant.pallet.pallet_id === selectedPalletId)}
                        isHovered={hoveredSlot === slotCode}
                        blockedReason={getBlockedReason(slotCode)}
                        hasActiveDrag={Boolean(draggingPallet)}
                        onSelect={onSelectPallet}
                        onDragStartPallet={handleDragStartPallet}
                        onDragEndPallet={() => {
                          setInternalDrag(null);
                          setHoveredSlot(null);
                        }}
                        onHoverSlot={setHoveredSlot}
                        onDropSlot={handleDropSlot}
                      />
                    );
                  })}
                </div>

                {tailSlotCode && (
                  <div className="flex h-[56%] w-[6.9%] shrink-0 items-center">
                    <DeckSlotButton
                      slotCode={tailSlotCode}
                      occupant={slotOccupancy.get(tailSlotCode)}
                      isSelected={Boolean(
                        slotOccupancy.get(tailSlotCode)?.pallet.pallet_id === selectedPalletId,
                      )}
                      isHovered={hoveredSlot === tailSlotCode}
                      blockedReason={getBlockedReason(tailSlotCode)}
                      hasActiveDrag={Boolean(draggingPallet)}
                      onSelect={onSelectPallet}
                      onDragStartPallet={handleDragStartPallet}
                      onDragEndPallet={() => {
                        setInternalDrag(null);
                        setHoveredSlot(null);
                      }}
                      onHoverSlot={setHoveredSlot}
                      onDropSlot={handleDropSlot}
                    />
                  </div>
                )}
              </div>
            </div>

            {/* Lower Deck Belly Hold (10 Slots: Forward 1-6 + Aft 7-10) */}
            <div className="mt-3 flex flex-col gap-1.5 pl-[12.6%]">
              <span className="text-[11px] font-bold tracking-wider text-muted-foreground uppercase">
                LOWER DECK BELLY HOLD ({lowerSlots.length} SLOTS · FORWARD 1–6 · AFT 7–10 · ANY ONLY)
              </span>
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex flex-1 items-center gap-1.5 rounded-lg border border-border bg-muted/60 p-1.5">
                  <div className="grid flex-[6] grid-cols-6 gap-1.5">
                    {lowerFwdSlots.map((slotCode) => {
                      const occupant = slotOccupancy.get(slotCode);
                      return (
                        <DeckSlotButton
                          key={slotCode}
                          slotCode={slotCode}
                          occupant={occupant}
                          compact
                          isSelected={Boolean(occupant && occupant.pallet.pallet_id === selectedPalletId)}
                          isHovered={hoveredSlot === slotCode}
                          blockedReason={getBlockedReason(slotCode)}
                          hasActiveDrag={Boolean(draggingPallet)}
                          onSelect={onSelectPallet}
                          onDragStartPallet={handleDragStartPallet}
                          onDragEndPallet={() => {
                            setInternalDrag(null);
                            setHoveredSlot(null);
                          }}
                          onHoverSlot={setHoveredSlot}
                          onDropSlot={handleDropSlot}
                        />
                      );
                    })}
                  </div>

                  <div
                    className="flex h-7 w-7 shrink-0 items-center justify-center border-x border-dashed border-border text-[9px] font-bold text-muted-foreground select-none"
                    title="Center Wing Box"
                  >
                    WB
                  </div>

                  <div className="grid flex-[4] grid-cols-4 gap-1.5">
                    {lowerAftSlots.map((slotCode) => {
                      const occupant = slotOccupancy.get(slotCode);
                      return (
                        <DeckSlotButton
                          key={slotCode}
                          slotCode={slotCode}
                          occupant={occupant}
                          compact
                          isSelected={Boolean(occupant && occupant.pallet.pallet_id === selectedPalletId)}
                          isHovered={hoveredSlot === slotCode}
                          blockedReason={getBlockedReason(slotCode)}
                          hasActiveDrag={Boolean(draggingPallet)}
                          onSelect={onSelectPallet}
                          onDragStartPallet={handleDragStartPallet}
                          onDragEndPallet={() => {
                            setInternalDrag(null);
                            setHoveredSlot(null);
                          }}
                          onHoverSlot={setHoveredSlot}
                          onDropSlot={handleDropSlot}
                        />
                      );
                    })}
                  </div>
                </div>

                {isDragMainOnly ? (
                  <Badge
                    data-testid="lower-deck-guard-badge"
                    variant="stopped"
                    className="gap-1.5 px-2.5 py-1 text-xs font-semibold"
                  >
                    <RiLockLine className="h-3.5 w-3.5" />
                    <span>Locked for MAIN_ONLY</span>
                  </Badge>
                ) : (
                  <Badge
                    data-testid="lower-deck-guard-badge"
                    variant="airborne"
                    className="gap-1.5 px-2.5 py-1 text-xs font-semibold"
                  >
                    <RiCheckLine className="h-3.5 w-3.5" />
                    <span>Available for ANY_DECK</span>
                  </Badge>
                )}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </TooltipProvider>
  );
}
