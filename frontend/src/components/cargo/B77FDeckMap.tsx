import * as React from "react";
import {
  RiAlertLine,
  RiCheckLine,
  RiDeleteBinLine,
  RiLayoutColumnLine,
  RiLayoutTopLine,
  RiLockLine,
  RiMagicLine,
  RiPlaneLine,
  RiZoomInLine,
} from "@remixicon/react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
import type { FlightStatus } from "@/components/ui/status-pill";
import { B77FLowerDeckHull, B77FMainDeckHull } from "./B77FDeckHull";
import { getCargoAssetUrl } from "@/store/api/cargoApi";
import { cn } from "@/lib/utils";
import type { CargoDeckOut, CargoFleetOut, CargoPalletOut } from "@/types/cargo";

function deckFleetStatusPill(fleet: CargoFleetOut): {
  status: FlightStatus;
  label: string;
} {
  if (fleet.live_status?.is_stopped) return { status: "stopped", label: "STOPPED" };
  if (fleet.status === "IN_FLIGHT") return { status: "airborne", label: "IN FLIGHT" };
  if (fleet.status === "CLAIMED") return { status: "tod", label: "CLAIMED" };
  if (fleet.status === "MAINTENANCE") return { status: "stopped", label: "MAINT" };
  return { status: "parked", label: "READY" };
}

export type DeckViewMode = "compact" | "enlarged" | "preview";

export interface B77FDeckMapProps {
  deck: CargoDeckOut;
  selectedPalletId?: string | null;
  activeDragPallet?: CargoPalletOut | null;
  armedPallet?: CargoPalletOut | null;
  onClearArmedPallet?: () => void;
  activeDestinationFilter?: string | null;
  onClickDestination?: (icao: string) => void;
  onSelectPallet?: (pallet: CargoPalletOut) => void;
  onLoadPallet?: (palletId: string, slotCode: string) => void;
  onMoveSlot?: (palletId: string, toSlotCode: string) => void;
  onDragStartLoadedPallet?: (pallet: CargoPalletOut) => void;
  onDragEndLoadedPallet?: () => void;
  onAutoPack?: () => void;
  autoPackLabel?: string;
  autoPackDisabled?: boolean;
  onClearDeck?: () => void;
  busy?: boolean;
  compact?: boolean;
  viewMode?: DeckViewMode;
  onViewModeChange?: (mode: DeckViewMode) => void;
  highlightDueForIcao?: string;
  dimNonDue?: boolean;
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
    "bg-[var(--cargo-tier-general-bg)] border-[var(--cargo-tier-general-border)] text-[var(--cargo-tier-general-fg)] dark:bg-blue-950/60 dark:border-blue-500/50 dark:text-blue-200",
  Qrpharma:
    "bg-[var(--cargo-tier-pharma-bg)] border-[var(--cargo-tier-pharma-border)] text-[var(--cargo-tier-pharma-fg)] dark:bg-emerald-950/60 dark:border-emerald-500/50 dark:text-emerald-200",
  Qrdrive:
    "bg-[var(--cargo-tier-drive-bg)] border-[var(--cargo-tier-drive-border)] text-[var(--cargo-tier-drive-fg)] dark:bg-purple-950/60 dark:border-purple-500/50 dark:text-purple-200",
  Qrfresh:
    "bg-[var(--cargo-tier-fresh-bg)] border-[var(--cargo-tier-fresh-border)] text-[var(--cargo-tier-fresh-fg)] dark:bg-cyan-950/60 dark:border-cyan-500/50 dark:text-cyan-200",
  Qrlive:
    "bg-[var(--cargo-tier-live-bg)] border-[var(--cargo-tier-live-border)] text-[var(--cargo-tier-live-fg)] dark:bg-amber-950/60 dark:border-amber-500/50 dark:text-amber-200",
  Qraerospace:
    "bg-[var(--cargo-tier-aerospace-bg)] border-[var(--cargo-tier-aerospace-border)] text-[var(--cargo-tier-aerospace-fg)] dark:bg-indigo-950/60 dark:border-indigo-500/50 dark:text-indigo-200",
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

function formatCompactWeight(weightKg: number): string {
  if (weightKg >= 1000) {
    return `${(weightKg / 1000).toFixed(1)}t`;
  }
  return `${weightKg}kg`;
}

function buildSlotOccupancy(
  deck: CargoDeckOut,
  mainSlots: string[],
  lowerSlots: string[],
): Map<string, { pallet: CargoPalletOut; isAnchor: boolean; span: number; footprint: string[] }> {
  const map = new Map<
    string,
    { pallet: CargoPalletOut; isAnchor: boolean; span: number; footprint: string[] }
  >();
  for (const pallet of deck.loaded_pallets) {
    const startCode = pallet.current_slot_code;
    if (!startCode) continue;
    const deckList = startCode.startsWith("MD-") ? mainSlots : lowerSlots;
    const startIdx = deckList.indexOf(startCode);
    const span = Math.max(1, pallet.slots_required || 1);
    if (startIdx === -1) {
      map.set(startCode, { pallet, isAnchor: true, span: 1, footprint: [startCode] });
      continue;
    }
    const footprint = deckList.slice(startIdx, Math.min(deckList.length, startIdx + span));
    footprint.forEach((code, offset) => {
      map.set(code, { pallet, isAnchor: offset === 0, span, footprint });
    });
  }
  return map;
}

function getOversizedMainRect(
  startCode: string,
  span: number,
  gridSlots: string[],
): { colStart: number; colSpan: number; rowStart: number; rowSpan: number } | null {
  const startIdx = gridSlots.indexOf(startCode);
  if (startIdx === -1 || span < 2 || span % 2 !== 0) return null;
  // Clean paired rectangle on the 13x2 main deck grid: starts on top row (even index)
  if (startIdx % 2 === 0 && startIdx + span <= gridSlots.length) {
    return {
      colStart: Math.floor(startIdx / 2) + 1,
      colSpan: span / 2,
      rowStart: 1,
      rowSpan: 2,
    };
  }
  return null;
}

interface DeckSlotButtonProps {
  slotCode: string;
  occupant:
    | { pallet: CargoPalletOut; isAnchor: boolean; span: number; footprint: string[] }
    | undefined;
  isSelected: boolean;
  isHovered: boolean;
  blockedReason: string | null;
  hasActiveDrag: boolean;
  isArmedMode?: boolean;
  isDueHere?: boolean;
  dimWhenNotDue?: boolean;
  compact?: boolean;
  enlarged?: boolean;
  mergedLabel?: string;
  style?: React.CSSProperties;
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
  isArmedMode = false,
  isDueHere = false,
  dimWhenNotDue = false,
  compact = false,
  enlarged = false,
  mergedLabel,
  style,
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
      style={style}
      data-testid={`deck-slot-${slotCode}`}
      data-slot-code={slotCode}
      data-slot-span={mergedLabel && occupant ? String(occupant.span) : "1"}
      data-due={pallet ? (isDueHere ? "true" : "false") : undefined}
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
      onMouseEnter={() => {
        if (isArmedMode && !pallet && !isBlocked) onHoverSlot(slotCode);
      }}
      onMouseLeave={() => {
        if (isArmedMode && isHovered) onHoverSlot(null);
      }}
      onDragOver={(e) => {
        e.preventDefault();
        if (!isHovered) onHoverSlot(slotCode);
      }}
      onDragLeave={() => {
        if (isHovered) onHoverSlot(null);
      }}
      onDrop={(e) => onDropSlot(e, slotCode)}
      className={cn(
        "relative flex h-full w-full flex-col items-center justify-center rounded text-center transition-all select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        compact ? "min-h-[30px] px-1" : "min-h-0 px-0.5",
        pallet
          ? cn(
              "cursor-pointer shadow-xs hover:-translate-y-px",
              isDueHere
                ? "border-2 border-[var(--cargo-due-border)] bg-[var(--cargo-due-bg)] text-[var(--cargo-due-fg)] ring-2 ring-[var(--cargo-due-border)]/45 shadow-sm"
                : cn("border", getTierStyle(pallet.id_prefix)),
              dimWhenNotDue && !isDueHere && "opacity-55 hover:opacity-100",
              !occupant?.isAnchor && "opacity-85 border-dashed",
              isSelected && "ring-2 ring-primary shadow-sm",
            )
          : isBlocked
            ? "cursor-not-allowed border border-destructive/40 bg-destructive/10 text-destructive/80"
            : isDropHighlight
              ? "cursor-copy border-2 border-dashed border-primary bg-primary/15 text-primary ring-2 ring-primary/30 shadow-sm"
              : isArmedMode
                ? "cursor-pointer border-2 border-dashed border-primary/70 bg-primary/5 text-primary hover:border-primary hover:bg-primary/15"
                : "cursor-pointer border border-dashed border-border bg-background/80 text-muted-foreground hover:border-primary/60 hover:bg-primary/5 hover:text-foreground",
      )}
    >
      {isDropHighlight && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -top-6 left-1/2 z-30 -translate-x-1/2 whitespace-nowrap rounded-md bg-primary px-1.5 py-0.5  text-[9px] font-bold text-primary-foreground shadow-sm"
        >
          DROP · {label}
        </span>
      )}
      {pallet && isDueHere && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-0.5 left-0.5 rounded bg-[var(--cargo-due-border)] px-1 py-0  text-[6.5px] font-black leading-[1.3] tracking-tight text-white shadow-xs"
        >
          DUE
        </span>
      )}
      {pallet && (pallet.is_dangerous_goods || pallet.effective_deck_rule === "MAIN_ONLY") && (
        <span
          className="absolute top-0.5 right-0.5 h-1.5 w-1.5 rounded-full bg-red-500"
          aria-hidden="true"
        />
      )}
      <span
        className={cn(
          " font-bold leading-tight",
          compact ? "text-[11px]" : "text-[11px]",
        )}
      >
        {mergedLabel ?? label}
      </span>
      {pallet && (
        <span
          className={cn(
            "max-w-full truncate font-semibold leading-tight",
            enlarged ? "text-[10px]" : "text-[8.5px]",
          )}
        >
          {enlarged ? pallet.tier_name : pallet.tier_name.replace(/^QR\s+/i, "")}
        </span>
      )}
      {pallet && enlarged && (
        <span className="max-w-full truncate text-[8.5px] opacity-85 tabular-nums">
          {pallet.destination_icao} &middot; {formatCompactWeight(pallet.weight_kg)}
        </span>
      )}
      {pallet && mergedLabel && (
        <span className="mt-0.5 rounded bg-foreground/10 px-1 py-0 text-[8px] font-bold">
          {occupant?.span} slots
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
            <div className="font-semibold">
              {slotCode} · {pallet.pallet_id}
            </div>
            <div>
              {pallet.tier_name} · {pallet.display_name} ({pallet.weight_kg.toLocaleString("en-US")} kg →{" "}
              {pallet.destination_icao})
              {isDueHere ? " · DUE HERE" : ""}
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

/** On a phone the plane drawing is too small to read, so the deck is a grid of its slots. */
function PhoneDeck({
  decks,
  slotOccupancy,
  highlightDueForIcao,
  dimNonDue,
  onSelectPallet,
}: {
  decks: { key: "MAIN" | "LOWER"; label: string; slots: string[] }[];
  slotOccupancy: Map<string, { pallet: CargoPalletOut; isAnchor: boolean }>;
  highlightDueForIcao?: string;
  dimNonDue: boolean;
  onSelectPallet?: (pallet: CargoPalletOut) => void;
}) {
  const [shown, setShown] = React.useState<"MAIN" | "LOWER">("MAIN");
  const loaded = (slots: string[]) => slots.filter((code) => slotOccupancy.has(code)).length;
  const deck = decks.find((d) => d.key === shown) ?? decks[0];

  return (
    <div className="space-y-2">
      <Tabs variant="underline" value={shown} onValueChange={(value) => setShown(value as "MAIN" | "LOWER")}>
        <TabsList aria-label="Deck" className="w-full justify-start">
          {decks.map((d) => (
            <TabsTrigger key={d.key} value={d.key}>
              {d.label}
              <span className="ml-1.5 tabular-nums opacity-60">
                {loaded(d.slots)}/{d.slots.length}
              </span>
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <ul className="grid grid-cols-5 gap-1.5">
        {deck.slots.map((code) => {
          const occupant = slotOccupancy.get(code);
          const pallet = occupant?.pallet;
          const due = Boolean(
            pallet && pallet.destination_icao.toUpperCase() === highlightDueForIcao?.toUpperCase(),
          );
          return (
            <li key={code}>
              <button
                type="button"
                data-testid={`deck-slot-${code}`}
                aria-label={pallet ? `${code} loaded with ${pallet.pallet_id}` : `${code} empty slot`}
                disabled={!pallet}
                onClick={() => pallet && onSelectPallet?.(pallet)}
                className={cn(
                  "relative flex aspect-square w-full items-center justify-center overflow-hidden rounded-lg border",
                  !pallet && "border-dashed border-border",
                  pallet && (due ? "border-2 border-[var(--cargo-due-border)] bg-[var(--cargo-due-bg)]" : "border-border bg-muted/40"),
                  pallet && dimNonDue && !due && "opacity-50",
                )}
              >
                {pallet && (
                  <img
                    src={getCargoAssetUrl(pallet.image_id)}
                    alt=""
                    className={cn("h-full w-full object-contain p-1", !occupant.isAnchor && "opacity-40")}
                  />
                )}
                <span className="absolute bottom-0.5 left-1 text-[10px] font-semibold tabular-nums text-muted-foreground">
                  {formatSlotNumber(code)}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const PHONE = "(max-width: 639px)";

function useIsPhone() {
  const [phone, setPhone] = React.useState(() => Boolean(window.matchMedia?.(PHONE)?.matches));
  React.useEffect(() => {
    const query = window.matchMedia?.(PHONE);
    if (!query?.addEventListener) return;
    const update = () => setPhone(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return phone;
}

function VerticalDeckPreview({
  mainSlots,
  lowerSlots,
  slotOccupancy,
  selectedPalletId,
  highlightDueForIcao,
  dimNonDue = false,
  onSelectPallet,
}: {
  mainSlots: string[];
  lowerSlots: string[];
  slotOccupancy: Map<string, { pallet: CargoPalletOut; isAnchor: boolean; span: number; footprint: string[] }>;
  selectedPalletId: string | null;
  highlightDueForIcao?: string;
  dimNonDue?: boolean;
  onSelectPallet?: (pallet: CargoPalletOut) => void;
}) {
  const pairedMainSlots = mainSlots.slice(0, 26);
  const tailSlot = mainSlots[26] ?? null;
  const hiddenMain = new Set<string>();
  const rows: Array<{
    key: string;
    merged?: { code: string; footprint: string[]; pallet: CargoPalletOut; span: number };
    left?: string;
    right?: string;
  }> = [];

  for (let i = 0; i < pairedMainSlots.length; i += 2) {
    const leftCode = pairedMainSlots[i];
    const rightCode = pairedMainSlots[i + 1];
    if (hiddenMain.has(leftCode) && (!rightCode || hiddenMain.has(rightCode))) {
      continue;
    }
    const leftOcc = slotOccupancy.get(leftCode);
    if (leftOcc?.isAnchor && leftOcc.span >= 2) {
      leftOcc.footprint.slice(1).forEach((s) => hiddenMain.add(s));
      rows.push({
        key: leftCode,
        merged: { code: leftCode, footprint: leftOcc.footprint, pallet: leftOcc.pallet, span: leftOcc.span },
      });
      continue;
    }
    rows.push({ key: leftCode, left: leftCode, right: rightCode });
  }

  const renderSlotTile = (slotCode: string, spanNote?: string) => {
    const occ = slotOccupancy.get(slotCode);
    const pallet = occ?.pallet ?? null;
    const isSelected = Boolean(pallet && pallet.pallet_id === selectedPalletId);
    const isDueHere = Boolean(
      pallet &&
        highlightDueForIcao &&
        pallet.destination_icao.toUpperCase() === highlightDueForIcao.toUpperCase(),
    );

    if (!pallet) {
      return (
        <div
          key={slotCode}
          data-testid={`deck-slot-${slotCode}`}
          className="flex min-h-[74px] items-center justify-center rounded-xl border border-dashed border-border bg-muted/20 px-3 py-2 text-xs text-muted-foreground"
        >
          <span>{slotCode} &middot; Empty</span>
        </div>
      );
    }

    return (
      <button
        key={slotCode}
        type="button"
        data-testid={`deck-slot-${slotCode}`}
        data-due={isDueHere ? "true" : "false"}
        onClick={() => onSelectPallet?.(pallet)}
        className={cn(
          "flex min-h-[74px] w-full items-center gap-3 rounded-xl p-2.5 text-left transition-all hover:border-primary/60",
          isDueHere
            ? "border-2 border-[var(--cargo-due-border)] bg-[var(--cargo-due-bg)] text-[var(--cargo-due-fg)] ring-2 ring-[var(--cargo-due-border)]/45 shadow-sm"
            : cn("border", getTierStyle(pallet.id_prefix)),
          dimNonDue && !isDueHere && "opacity-55 hover:opacity-100",
          isSelected && "ring-2 ring-primary shadow-sm",
        )}
      >
        <div className="flex h-12 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-background/50 p-0.5">
          <img
            src={getCargoAssetUrl(pallet.image_id)}
            alt={pallet.display_name}
            className="h-full w-full object-contain"
          />
        </div>
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold">
              {spanNote ?? slotCode}
            </span>
            <span className="truncate text-[10px] font-semibold opacity-85">
              {pallet.tier_name}
            </span>
            {isDueHere && (
              <span className="rounded bg-[var(--cargo-due-border)] px-1.5 py-0 text-[9px] font-black text-white ">
                DUE
              </span>
            )}
            {(pallet.is_dangerous_goods || pallet.effective_deck_rule === "MAIN_ONLY") && (
              <span className="rounded bg-destructive/15 px-1 py-0 text-[9px] font-bold text-destructive">
                {pallet.is_dangerous_goods ? "DG" : "MAIN"}
              </span>
            )}
          </div>
          <p className="truncate text-xs font-bold leading-tight">{pallet.display_name}</p>
          <p className="truncate text-[10.5px] opacity-85 tabular-nums">
            {pallet.pallet_id} &middot; {pallet.destination_icao} &middot;{" "}
            {pallet.weight_kg.toLocaleString("en-US")} kg
          </p>
        </div>
      </button>
    );
  };

  return (
    <div data-testid="vertical-deck-preview" className="mx-auto max-w-3xl space-y-5 py-2">
      {/* Nose header */}
      <div className="flex flex-col items-center gap-1">
        <div className="flex items-center gap-1.5 rounded-full border border-border bg-muted/50 px-3 py-1  text-[10px] font-bold text-muted-foreground ">
          <RiPlaneLine className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
          <span>Nose &middot; Main Deck ({mainSlots.length} Slots)</span>
        </div>
      </div>

      {/* 2-Column Main Deck fuselage bay layout */}
      <div className="space-y-2 rounded-3xl border-2 border-border bg-muted/15 p-3 sm:p-4">
        {rows.map((row) =>
          row.merged ? (
            <div key={row.key}>
              {renderSlotTile(
                row.merged.code,
                `${row.merged.footprint[0]}–${row.merged.footprint[row.merged.footprint.length - 1]} (${row.merged.span} slots)`,
              )}
            </div>
          ) : (
            <div key={row.key} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {row.left && renderSlotTile(row.left)}
              {row.right && renderSlotTile(row.right)}
            </div>
          ),
        )}

        {tailSlot && (
          <div className="mx-auto max-w-sm pt-1">
            {renderSlotTile(tailSlot)}
          </div>
        )}
      </div>

      {/* Lower Deck Belly Hold */}
      <div className="space-y-2">
        <div className="text-center  text-[10px] font-bold text-muted-foreground ">
          Lower Deck Belly Hold ({lowerSlots.length} Slots &middot; BF 1–5 / BA 6–10)
        </div>
        <div className="grid grid-cols-1 gap-2 rounded-2xl border border-border bg-muted/15 p-3 sm:grid-cols-2">
          {lowerSlots.map((slotCode) => renderSlotTile(slotCode))}
        </div>
      </div>
    </div>
  );
}

/**
 * Interactive Boeing 777F cargo load bay supporting 3 modes:
 * - `compact` (Split): slim fuselage pinned above the cargo grid
 * - `enlarged` (Zoom): scrollable wide fuselage showing full tier, destination, and weight per slot
 * - `preview`: vertical nose-up showcase with cargo artwork and full pallet details
 */
export default function B77FDeckMap({
  deck,
  selectedPalletId = null,
  activeDragPallet = null,
  armedPallet = null,
  onClearArmedPallet,
  activeDestinationFilter = null,
  onClickDestination,
  onSelectPallet,
  onLoadPallet,
  onMoveSlot,
  onDragStartLoadedPallet,
  onDragEndLoadedPallet,
  onAutoPack,
  autoPackLabel,
  autoPackDisabled = false,
  onClearDeck,
  busy = false,
  compact = false,
  viewMode: controlledViewMode,
  onViewModeChange,
  highlightDueForIcao,
  dimNonDue = false,
  className,
}: B77FDeckMapProps) {
  const [internalViewMode, setInternalViewMode] = React.useState<DeckViewMode>(
    compact ? "compact" : "compact",
  );
  const viewMode = controlledViewMode ?? internalViewMode;
  const setViewMode = (next: DeckViewMode) => {
    if (onViewModeChange) {
      onViewModeChange(next);
    } else {
      setInternalViewMode(next);
    }
  };
  const isPhone = useIsPhone() && compact;
  const isEnlarged = viewMode === "enlarged";
  const isPreview = viewMode === "preview";
  const isCompactLayout = compact && viewMode === "compact";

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

  const draggingPallet = internalDrag?.pallet ?? activeDragPallet ?? armedPallet ?? null;
  const isArmedMode = !internalDrag && !activeDragPallet && Boolean(armedPallet);
  const isDragMainOnly = isMainDeckRequired(draggingPallet);

  const totalSlots = mainSlots.length + lowerSlots.length;
  const occupiedCount = slotOccupancy.size;
  const slotPercent = totalSlots > 0 ? Math.round((occupiedCount / totalSlots) * 100) : 0;

  const maxPayloadKg = Math.max(1, deck.max_payload_kg || 102000);
  const payloadPercent = Math.min(100, Math.round((deck.total_weight_kg / maxPayloadKg) * 100));
  const normalizedDueIcao = highlightDueForIcao?.trim().toUpperCase() || "";
  const isPalletDueHere = (pallet: CargoPalletOut | null | undefined): boolean =>
    Boolean(pallet && normalizedDueIcao && pallet.destination_icao.toUpperCase() === normalizedDueIcao);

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

  const lowerFwdSlots = lowerSlots.slice(0, 5);
  const lowerAftSlots = lowerSlots.slice(5, 10);
  const [activeDeck, setActiveDeck] = React.useState<"MAIN" | "LOWER">("MAIN");

  const mainOccupiedCount = React.useMemo(
    () => mainSlots.filter((code) => slotOccupancy.has(code)).length,
    [mainSlots, slotOccupancy],
  );
  const lowerOccupiedCount = React.useMemo(
    () => lowerSlots.filter((code) => slotOccupancy.has(code)).length,
    [lowerSlots, slotOccupancy],
  );

  // Auto-switch to Main Deck when arming/dragging a MAIN_ONLY or DG pallet.
  React.useEffect(() => {
    if (draggingPallet && isDragMainOnly && activeDeck === "LOWER") {
      setActiveDeck("MAIN");
    }
  }, [draggingPallet, isDragMainOnly, activeDeck]);

  const getBlockedReason = (slotCode: string): string | null => {
    if (!draggingPallet) return null;
    if (slotCode.startsWith("LD-") && isDragMainOnly) {
      return draggingPallet.is_dangerous_goods
        ? "Dangerous Goods (CAO) require the Main Deck"
        : "MAIN_ONLY cargo cannot be loaded in the Lower Deck Belly Hold";
    }
    const span = Math.max(1, draggingPallet.slots_required || 1);
    const deckList = slotCode.startsWith("MD-") ? mainSlots : lowerSlots;
    const startIdx = deckList.indexOf(slotCode);
    if (startIdx === -1) return "Unknown slot";
    if (startIdx + span > deckList.length) {
      return `Needs ${span} contiguous slots; does not fit starting at ${slotCode}`;
    }
    if (slotCode.startsWith("LD-") && deckList.length === 10 && startIdx < 5 && startIdx + span > 5) {
      return `Cannot span across the wingbox between LD-05 and LD-06`;
    }
    const targetFootprint = deckList.slice(startIdx, startIdx + span);
    const collision = targetFootprint.find((code) => {
      const occ = slotOccupancy.get(code);
      return occ && occ.pallet.pallet_id !== draggingPallet.pallet_id;
    });
    if (collision) {
      return `Blocked by occupied slot ${collision}`;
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
    onDragStartLoadedPallet?.(pallet);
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
        : "bg-[var(--cargo-progress)]";
  const compactStatusPill = deckFleetStatusPill(deck.fleet);

  return (
    <TooltipProvider delayDuration={150}>
      <Card
        className={cn(
          "overflow-hidden border border-border bg-card shadow-sm",
          className,
        )}
      >
        {!compact && (
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b border-border/70 px-5 py-3">
            <div className="flex items-center gap-2.5">
              <RiPlaneLine className="h-4 w-4 text-primary" />
              <CardTitle className="text-[15px] font-bold tracking-tight">
                Aircraft Load Bay — {aircraftTitle} ({deck.fleet.registration})
              </CardTitle>
              {deck.fleet.mode === "LIVE" && (
                <Badge variant="airborne" className="text-[10px] font-bold ">
                  LIVE
                </Badge>
              )}
            </div>
            <span className="text-[11px] text-muted-foreground">
              MD-01..MD-{String(mainSlots.length).padStart(2, "0")} · LD-01..LD-
              {String(lowerSlots.length).padStart(2, "0")}
            </span>
          </CardHeader>
        )}

        {/* Telemetry & Action Bar — C4.9 layout: left = Aircraft ID/Mode/Status, center = kg + bar + %, right = slots + views + Clear */}
        <div
          className={cn(
            "flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-muted/40 text-xs",
            compact
              ? "px-3 py-1 whitespace-nowrap"
              : "flex-wrap px-5 py-2.5",
          )}
        >
          {compact ? (
            <>
              {/* Left: Aircraft identity (moved down from top global header) */}
              <div className="flex shrink-0 items-center gap-1.5 max-sm:hidden">
                <span className="text-xs font-extrabold tracking-tight text-foreground">
                  {deck.fleet.registration}
                </span>
                <Badge variant="outline" className="hidden px-1.5 py-0 text-[9.5px] sm:inline-flex">
                  {deck.fleet.type_icao}
                </Badge>
                <span className="hidden text-xs text-muted-foreground md:inline">
                  {deck.fleet.mode === "LIVE" ? "Live" : "Virtual"}
                </span>
                <span className="text-xs font-semibold text-primary">{compactStatusPill.label}</span>
              </div>

              {/* Center: Payload kg + progress bar + % */}
              <div className="flex shrink-0 items-center gap-2">
                <strong
                  data-testid="payload-kg-readout"
                  className="text-[11.5px] font-bold text-foreground tabular-nums"
                >
                  {deck.total_weight_kg.toLocaleString("en-US")} / {maxPayloadKg.toLocaleString("en-US")} kg
                </strong>
                <Progress
                  value={deck.total_weight_kg}
                  max={maxPayloadKg}
                  className="h-2 w-20 sm:w-28"
                  indicatorClassName={indicatorClass}
                  aria-label="Payload utilization"
                />
                <span
                  data-testid="payload-percent-readout"
                  className="text-[11.5px] font-bold text-primary tabular-nums"
                >
                  {payloadPercent}%
                </span>
              </div>

              {/* Right: Slot count shifted next to view switcher & Clear */}
              <div className="flex shrink-0 items-center gap-2">
                <span
                  data-testid="slots-loaded-readout"
                  className="text-[11.5px] font-bold text-foreground tabular-nums"
                >
                  {occupiedCount}/{totalSlots}
                </span>
                <div
                  role="group"
                  aria-label="Deck view mode"
                  className="max-sm:hidden inline-flex h-7 items-center rounded-md border border-border bg-card p-0.5"
                >
                  {(
                    [
                      { id: "compact", label: "Split", icon: RiLayoutTopLine },
                      { id: "enlarged", label: "Zoom", icon: RiZoomInLine },
                      { id: "preview", label: "Preview", icon: RiLayoutColumnLine },
                    ] as const
                  ).map(({ id, label, icon: Icon }) => (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={viewMode === id}
                      title={`${label} view`}
                      onClick={() => setViewMode(id)}
                      className={cn(
                        "inline-flex h-6 items-center gap-1 rounded px-1.5 text-[10.5px] font-semibold transition-colors",
                        viewMode === id
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      <span className="hidden xl:inline">{label}</span>
                    </button>
                  ))}
                </div>
                {onClearDeck && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label="Clear Deck"
                    disabled={busy || deck.loaded_pallets.length === 0}
                    onClick={onClearDeck}
                    className="h-7 gap-1 px-2 text-xs text-red-600 hover:border-red-300 hover:bg-red-50 hover:text-red-700 dark:text-red-400 dark:hover:bg-red-950/40"
                  >
                    <RiDeleteBinLine className="h-3.5 w-3.5" />
                    <span>Clear</span>
                  </Button>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="flex shrink-0 items-center gap-2">
                <span className="font-medium text-muted-foreground">
                  Payload Utilized:{" "}
                  <strong
                    data-testid="payload-kg-readout"
                    className="font-bold text-foreground tabular-nums"
                  >
                    {deck.total_weight_kg.toLocaleString("en-US")} / {maxPayloadKg.toLocaleString("en-US")} kg
                  </strong>{" "}
                  <span
                    data-testid="payload-lbs-readout"
                    className="text-[11px] text-muted-foreground"
                  >
                    ({deck.total_weight_lbs.toLocaleString("en-US")} lbs)
                  </span>
                </span>
                <Progress
                  value={deck.total_weight_kg}
                  max={maxPayloadKg}
                  className="h-2 w-28 sm:w-40"
                  indicatorClassName={indicatorClass}
                  aria-label="Payload utilization"
                />
                <span
                  data-testid="payload-percent-readout"
                  className="font-bold text-primary tabular-nums"
                >
                  {payloadPercent}%
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-muted-foreground">
                <span data-testid="slots-loaded-readout" className="shrink-0 font-semibold text-foreground tabular-nums">
                  {occupiedCount} / {totalSlots} Slots Loaded ({slotPercent}%)
                </span>
                <span className="shrink-0 text-border">|</span>
                <span className="flex shrink-0 items-center gap-1">
                  <span>In Hold:</span>
                  {destinationBreakdown.length > 0 ? (
                    onClickDestination ? (
                      destinationBreakdown.map(([icao, count]) => (
                        <button
                          key={icao}
                          type="button"
                          onClick={() => onClickDestination(icao)}
                          className={cn(
                            "rounded-full border px-2 py-0.5  text-[10px] font-bold transition-colors",
                            activeDestinationFilter === icao
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-border bg-card text-foreground hover:border-primary/40",
                          )}
                        >
                          {icao} ({count})
                        </button>
                      ))
                    ) : (
                      <strong className="text-foreground">
                        {destinationBreakdown.map(([icao, count]) => `${icao} (${count})`).join(" · ")}
                      </strong>
                    )
                  ) : (
                    <strong className="text-foreground">Empty</strong>
                  )}
                </span>
              </div>

              {(onAutoPack || onClearDeck || onViewModeChange) && (
                <div className="flex shrink-0 items-center gap-1.5">
                  {onViewModeChange && (
                    <div
                      role="group"
                      aria-label="Deck view mode"
                      className="inline-flex h-7 items-center rounded-md border border-border bg-card p-0.5"
                    >
                      {(
                        [
                          { id: "compact", label: "Split", icon: RiLayoutTopLine },
                          { id: "enlarged", label: "Zoom", icon: RiZoomInLine },
                          { id: "preview", label: "Preview", icon: RiLayoutColumnLine },
                        ] as const
                      ).map(({ id, label, icon: Icon }) => (
                        <button
                          key={id}
                          type="button"
                          aria-pressed={viewMode === id}
                          title={`${label} view`}
                          onClick={() => setViewMode(id)}
                          className={cn(
                            "inline-flex h-6 items-center gap-1 rounded px-1.5 text-[10.5px] font-semibold transition-colors",
                            viewMode === id
                              ? "bg-primary text-primary-foreground"
                              : "text-muted-foreground hover:text-foreground",
                          )}
                        >
                          <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                          <span className="hidden xl:inline">{label}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {onAutoPack && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busy || autoPackDisabled}
                      onClick={onAutoPack}
                      className="h-7 gap-1.5 text-xs"
                    >
                      <RiMagicLine className="h-3.5 w-3.5" />
                      <span>{autoPackLabel ?? "Auto-Pack"}</span>
                    </Button>
                  )}
                  {onClearDeck && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label="Clear Deck"
                      disabled={busy || deck.loaded_pallets.length === 0}
                      onClick={onClearDeck}
                      className="h-7 gap-1 px-2 text-xs text-red-600 hover:border-red-300 hover:bg-red-50 hover:text-red-700 dark:text-red-400 dark:hover:bg-red-950/40"
                    >
                      <RiDeleteBinLine className="h-3.5 w-3.5" />
                      <span>Clear Deck</span>
                    </Button>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        <CardContent className={cn(isCompactLayout || isEnlarged ? "px-3 py-1.5" : "overflow-x-auto px-5 pt-3 pb-4")}>
          {isPhone ? (
            <PhoneDeck
              decks={[
                { key: "MAIN", label: "Main deck", slots: mainSlots },
                { key: "LOWER", label: "Lower deck", slots: lowerSlots },
              ]}
              slotOccupancy={slotOccupancy}
              highlightDueForIcao={highlightDueForIcao}
              dimNonDue={dimNonDue}
              onSelectPallet={onSelectPallet}
            />
          ) : isPreview ? (
            <VerticalDeckPreview
              mainSlots={mainSlots}
              lowerSlots={lowerSlots}
              slotOccupancy={slotOccupancy}
              selectedPalletId={selectedPalletId}
              highlightDueForIcao={highlightDueForIcao}
              dimNonDue={dimNonDue}
              onSelectPallet={onSelectPallet}
            />
          ) : (
            <div className={cn(isCompactLayout || isEnlarged ? "space-y-1" : "min-w-[780px]")}>
              {(!isCompactLayout && !isEnlarged) || draggingPallet ? (
                <div className={cn("mb-1 flex items-center justify-between", isCompactLayout || isEnlarged ? "pl-11" : "pl-[12.6%]")}>
                  <span className="text-[10.5px] font-bold text-muted-foreground ">
                    MAIN DECK &middot; {mainSlots.length} SLOTS{isEnlarged ? " · SCROLLABLE ZOOM VIEW" : " · MAX HEIGHT 3.0M"}
                  </span>
                  {draggingPallet && (
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-primary">
                      {isDragMainOnly && <RiAlertLine className="h-3.5 w-3.5" aria-hidden="true" />}
                      <span>
                        Placing {draggingPallet.pallet_id} ({draggingPallet.effective_deck_rule})
                        {isArmedMode ? " — Click an empty highlighted slot" : ""}
                      </span>
                      {isArmedMode && onClearArmedPallet && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={onClearArmedPallet}
                          className="h-6 px-2 text-[11px] text-muted-foreground hover:text-foreground"
                        >
                          Cancel placement
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              ) : null}

              {/* Deck switcher + Split: full nose-to-tail plane fits without scroll */}
              {(isCompactLayout || isEnlarged) && (
                <div className="mb-1 flex items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="deck-tab-main"
                    onClick={() => setActiveDeck("MAIN")}
                    className={cn(
                      "rounded-md border px-2.5 py-0.5  text-[10px] font-bold   transition-colors",
                      activeDeck === "MAIN"
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background/60 text-muted-foreground hover:text-foreground",
                    )}
                  >
                    Main Deck ({mainOccupiedCount}/{mainSlots.length})
                  </button>
                  <button
                    type="button"
                    data-testid="deck-tab-lower"
                    onClick={() => setActiveDeck("LOWER")}
                    className={cn(
                      "rounded-md border px-2.5 py-0.5  text-[10px] font-bold   transition-colors",
                      activeDeck === "LOWER"
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background/60 text-muted-foreground hover:text-foreground",
                    )}
                  >
                    Lower Deck ({lowerOccupiedCount}/{lowerSlots.length})
                  </button>
                </div>
              )}

              {/* Split: full nose-to-tail plane fits without scroll; Zoom: enlarged scrollable plane inside the exact same box height */}
              <div className={cn((isCompactLayout || isEnlarged) && (activeDeck === "MAIN" ? "flex items-center gap-2" : "hidden"))}>
                {(isCompactLayout || isEnlarged) && (
                  <span
                    aria-hidden="true"
                    className="w-10 shrink-0  text-[9.5px] font-bold text-muted-foreground "
                  >
                    MD {mainSlots.length}
                  </span>
                )}
                <div
                  className={cn(
                    isEnlarged
                      ? "flex min-w-0 flex-1 items-center overflow-x-auto overflow-y-hidden py-1"
                      : isCompactLayout
                        ? "flex min-w-0 flex-1 items-center justify-center"
                        : "w-full",
                  )}
                >
                  <div
                    className={cn(
                      "relative",
                      isEnlarged
                        ? "min-w-[1260px] shrink-0"
                        : isCompactLayout
                          ? "w-full max-w-[960px]"
                          : "mx-auto w-full",
                    )}
                    style={{
                      aspectRatio: "352 / 63",
                      ...(isCompactLayout
                        ? { width: "100%" }
                        : {}),
                    }}
                  >
                    <B77FMainDeckHull />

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
                  {(() => {
                    const gridSlots = mainSlots.slice(0, 26);
                    const hiddenSlots = new Set<string>();
                    const mergedRects = new Map<
                      string,
                      { colStart: number; colSpan: number; rowStart: number; rowSpan: number }
                    >();
                    for (const slotCode of gridSlots) {
                      const occ = slotOccupancy.get(slotCode);
                      if (occ?.isAnchor && occ.span >= 2) {
                        const rect = getOversizedMainRect(slotCode, occ.span, gridSlots);
                        if (rect) {
                          mergedRects.set(slotCode, rect);
                          occ.footprint.slice(1).forEach((s) => hiddenSlots.add(s));
                        }
                      }
                    }

                    const renderMainSlot = (slotCode: string, defaultRow: number, colIdx: number) => {
                      if (hiddenSlots.has(slotCode)) return null;
                      const occupant = slotOccupancy.get(slotCode);
                      const rect = mergedRects.get(slotCode);
                      const gridStyle: React.CSSProperties = rect
                        ? {
                            gridColumn: `${rect.colStart} / span ${rect.colSpan}`,
                            gridRow: `${rect.rowStart} / span ${rect.rowSpan}`,
                          }
                        : {
                            gridColumn: `${colIdx + 1} / span 1`,
                            gridRow: `${defaultRow} / span 1`,
                          };
                      const mergedLabel =
                        rect && occupant
                          ? `${formatSlotNumber(occupant.footprint[0])}–${formatSlotNumber(
                              occupant.footprint[occupant.footprint.length - 1],
                            )}`
                          : undefined;

                      return (
                        <DeckSlotButton
                          key={slotCode}
                          slotCode={slotCode}
                          occupant={occupant}
                          style={gridStyle}
                          mergedLabel={mergedLabel}
                          isSelected={Boolean(occupant && occupant.pallet.pallet_id === selectedPalletId)}
                          isHovered={hoveredSlot === slotCode}
                          blockedReason={getBlockedReason(slotCode)}
                          hasActiveDrag={Boolean(draggingPallet)}
                          isArmedMode={isArmedMode}
                          isDueHere={isPalletDueHere(occupant?.pallet)}
                          dimWhenNotDue={dimNonDue}
                          enlarged={isEnlarged}
                          onSelect={onSelectPallet}
                          onDragStartPallet={handleDragStartPallet}
                          onDragEndPallet={() => {
                            setInternalDrag(null);
                            setHoveredSlot(null);
                            onDragEndLoadedPallet?.();
                          }}
                          onHoverSlot={setHoveredSlot}
                          onDropSlot={handleDropSlot}
                        />
                      );
                    };

                    return (
                      <>
                        {topRowSlots.map((slotCode, colIdx) => renderMainSlot(slotCode, 1, colIdx))}
                        {bottomRowSlots.map((slotCode, colIdx) => renderMainSlot(slotCode, 2, colIdx))}
                      </>
                    );
                  })()}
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
                      isArmedMode={isArmedMode}
                      isDueHere={isPalletDueHere(slotOccupancy.get(tailSlotCode)?.pallet)}
                      dimWhenNotDue={dimNonDue}
                      enlarged={isEnlarged || isCompactLayout}
                      onSelect={onSelectPallet}
                      onDragStartPallet={handleDragStartPallet}
                      onDragEndPallet={() => {
                        setInternalDrag(null);
                        setHoveredSlot(null);
                        onDragEndLoadedPallet?.();
                      }}
                      onHoverSlot={setHoveredSlot}
                      onDropSlot={handleDropSlot}
                    />
                  </div>
                )}
              </div>
            </div>
                </div>
              {/* End blueprint flex row */}
              </div>

            {/* Lower Deck Belly Hold — Top-down diagram B (BF 5 + BA 5) */}
            <div
              className={cn(
                isCompactLayout || isEnlarged
                  ? activeDeck === "LOWER"
                    ? "flex items-center gap-2 pt-0.5"
                    : "hidden"
                  : "mt-3 flex flex-col gap-1.5",
              )}
            >
              {isCompactLayout || isEnlarged ? (
                <span className="w-10 shrink-0  text-[9.5px] font-bold text-muted-foreground ">
                  LD {lowerSlots.length}
                </span>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2 pl-[12.6%]">
                  <span className="text-[10.5px] font-bold text-muted-foreground ">
                    LOWER DECK BELLY HOLD ({lowerSlots.length} SLOTS &middot; BF 1–5 / BA 6–10 &middot; ANY ONLY)
                  </span>
                  {isDragMainOnly ? (
                    <Badge
                      data-testid="lower-deck-guard-badge"
                      variant="stopped"
                      className="gap-1.5 px-2.5 py-0.5 text-xs font-semibold"
                    >
                      <RiLockLine className="h-3.5 w-3.5" />
                      <span>Locked for MAIN_ONLY</span>
                    </Badge>
                  ) : (
                    <Badge
                      data-testid="lower-deck-guard-badge"
                      variant="airborne"
                      className="gap-1.5 px-2.5 py-0.5 text-xs font-semibold"
                    >
                      <RiCheckLine className="h-3.5 w-3.5" />
                      <span>Available for ANY_DECK</span>
                    </Badge>
                  )}
                </div>
              )}

              <div
                className={cn(
                  isEnlarged
                    ? "flex min-w-0 flex-1 items-center overflow-x-auto overflow-y-hidden py-1"
                    : isCompactLayout
                      ? "flex min-w-0 flex-1 items-center justify-center"
                      : "w-full",
                )}
              >
                <div
                  className={cn(
                    "relative",
                    isEnlarged
                      ? "min-w-[1260px] shrink-0"
                      : isCompactLayout
                        ? "w-full max-w-[960px]"
                        : "mx-auto w-full",
                  )}
                  style={{
                    aspectRatio: "352 / 63",
                    ...(isCompactLayout
                      ? { width: "100%" }
                      : {}),
                  }}
                >
                  <B77FLowerDeckHull />

                  {/* Forward Lower Hold (BF: L1–L5) */}
                  <div
                    className="absolute z-10 grid grid-cols-5 gap-1"
                    style={{ left: "14.1%", width: "24.1%", top: "28.5%", height: "38.5%" }}
                  >
                    {(() => {
                      const hidden = new Set<string>();
                      return lowerFwdSlots.map((slotCode) => {
                        if (hidden.has(slotCode)) return null;
                        const occupant = slotOccupancy.get(slotCode);
                        let spanCount = 1;
                        let mergedLabel: string | undefined;
                        if (occupant?.isAnchor && occupant.span >= 2) {
                          const fits = occupant.footprint.filter((s) => lowerFwdSlots.includes(s));
                          if (fits.length >= 2) {
                            spanCount = fits.length;
                            fits.slice(1).forEach((s) => hidden.add(s));
                            mergedLabel = `${formatSlotNumber(fits[0])}–${formatSlotNumber(
                              fits[fits.length - 1],
                            )}`;
                          }
                        }
                        return (
                          <DeckSlotButton
                            key={slotCode}
                            slotCode={slotCode}
                            occupant={occupant}
                            compact
                            mergedLabel={mergedLabel}
                            style={spanCount > 1 ? { gridColumn: `span ${spanCount} / span ${spanCount}` } : undefined}
                            isSelected={Boolean(occupant && occupant.pallet.pallet_id === selectedPalletId)}
                            isHovered={hoveredSlot === slotCode}
                            blockedReason={getBlockedReason(slotCode)}
                            hasActiveDrag={Boolean(draggingPallet)}
                            isArmedMode={isArmedMode}
                            isDueHere={isPalletDueHere(occupant?.pallet)}
                            dimWhenNotDue={dimNonDue}
                            enlarged={isEnlarged}
                            onSelect={onSelectPallet}
                            onDragStartPallet={handleDragStartPallet}
                            onDragEndPallet={() => {
                              setInternalDrag(null);
                              setHoveredSlot(null);
                              onDragEndLoadedPallet?.();
                            }}
                            onHoverSlot={setHoveredSlot}
                            onDropSlot={handleDropSlot}
                          />
                        );
                      });
                    })()}
                  </div>

                  {/* Aft Lower Hold (BA: L6–L10) */}
                  <div
                    className="absolute z-10 grid grid-cols-5 gap-1"
                    style={{ left: "49.4%", width: "23.6%", top: "28.5%", height: "38.5%" }}
                  >
                    {(() => {
                      const hidden = new Set<string>();
                      return lowerAftSlots.map((slotCode) => {
                        if (hidden.has(slotCode)) return null;
                        const occupant = slotOccupancy.get(slotCode);
                        let spanCount = 1;
                        let mergedLabel: string | undefined;
                        if (occupant?.isAnchor && occupant.span >= 2) {
                          const fits = occupant.footprint.filter((s) => lowerAftSlots.includes(s));
                          if (fits.length >= 2) {
                            spanCount = fits.length;
                            fits.slice(1).forEach((s) => hidden.add(s));
                            mergedLabel = `${formatSlotNumber(fits[0])}–${formatSlotNumber(
                              fits[fits.length - 1],
                            )}`;
                          }
                        }
                        return (
                          <DeckSlotButton
                            key={slotCode}
                            slotCode={slotCode}
                            occupant={occupant}
                            compact
                            mergedLabel={mergedLabel}
                            style={spanCount > 1 ? { gridColumn: `span ${spanCount} / span ${spanCount}` } : undefined}
                            isSelected={Boolean(occupant && occupant.pallet.pallet_id === selectedPalletId)}
                            isHovered={hoveredSlot === slotCode}
                            blockedReason={getBlockedReason(slotCode)}
                            hasActiveDrag={Boolean(draggingPallet)}
                            isArmedMode={isArmedMode}
                            isDueHere={isPalletDueHere(occupant?.pallet)}
                            dimWhenNotDue={dimNonDue}
                            enlarged={isEnlarged}
                            onSelect={onSelectPallet}
                            onDragStartPallet={handleDragStartPallet}
                            onDragEndPallet={() => {
                              setInternalDrag(null);
                              setHoveredSlot(null);
                              onDragEndLoadedPallet?.();
                            }}
                            onHoverSlot={setHoveredSlot}
                            onDropSlot={handleDropSlot}
                          />
                        );
                      });
                    })()}
                  </div>

                  {/* Subtle inline lower-deck rule badge (bottom-right, clear of tail tip) */}
                  {(isCompactLayout || isEnlarged) && (
                    <div className="pointer-events-none absolute right-2 bottom-1 z-10">
                      {isDragMainOnly ? (
                        <Badge
                          data-testid="lower-deck-guard-badge"
                          variant="stopped"
                          className="gap-1 px-2 py-0.5 text-[10px] font-semibold"
                        >
                          <RiLockLine className="h-3 w-3" />
                          <span className="hidden lg:inline">MAIN_ONLY</span>
                        </Badge>
                      ) : (
                        <Badge
                          data-testid="lower-deck-guard-badge"
                          variant="airborne"
                          className="gap-1 px-2 py-0.5 text-[10px] font-semibold"
                        >
                          <RiCheckLine className="h-3 w-3" />
                          <span className="hidden lg:inline">ANY_DECK</span>
                        </Badge>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
            </div>
          )}
        </CardContent>
      </Card>
    </TooltipProvider>
  );
}
