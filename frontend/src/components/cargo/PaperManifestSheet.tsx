import * as React from "react";
import {
  RiAlertLine,
  RiCheckLine,
  RiFileCopyLine,
  RiPrinterLine,
} from "@remixicon/react";
import type {
  CargoDeckOut,
  CargoManifestDetailOut,
  CargoPalletOut,
} from "@/types/cargo";

export interface PaperManifestSheetProps {
  deck: CargoDeckOut;
  manifestDetail?: CargoManifestDetailOut | null;
  destinationOverride?: string;
  callsignOverride?: string;
  className?: string;
}

interface ManifestCargoGroup {
  key: string;
  tierName: string;
  displayName: string;
  qty: number;
  totalWeightKg: number;
  slots: string[];
  shcCodes: string[];
  isDangerousGoods: boolean;
  isSpecialLoad: boolean;
  maxLandingFpm: number | null;
}

function formatUtcDate(iso?: string | null): string {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return "—";
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mon = d.toLocaleString("en-US", { month: "short", timeZone: "UTC" }).toUpperCase();
  const yyyy = d.getUTCFullYear();
  const hhmm = d.toISOString().slice(11, 16);
  return `${dd}-${mon}-${yyyy} / ${hhmm}Z`;
}

function compressRanges(nums: number[], prefix: string): string {
  if (nums.length === 0) return "";
  const sorted = [...new Set(nums)].sort((a, b) => a - b);
  const parts: string[] = [];
  let start = sorted[0];
  let end = sorted[0];

  for (let i = 1; i < sorted.length; i += 1) {
    if (sorted[i] === end + 1) {
      end = sorted[i];
    } else {
      parts.push(start === end ? `${prefix}${start}` : `${prefix}${start}–${prefix}${end}`);
      start = sorted[i];
      end = sorted[i];
    }
  }
  parts.push(start === end ? `${prefix}${start}` : `${prefix}${start}–${prefix}${end}`);
  return parts.join(", ");
}

function formatCompactSlots(slotCodes: string[]): string {
  const mdNums: number[] = [];
  const ldNums: number[] = [];
  const other: string[] = [];

  for (const raw of slotCodes) {
    if (!raw) continue;
    const mdMatch = /^MD-0*(\d+)$/i.exec(raw.trim());
    if (mdMatch) {
      mdNums.push(Number.parseInt(mdMatch[1], 10));
      continue;
    }
    const ldMatch = /^LD-0*(\d+)$/i.exec(raw.trim());
    if (ldMatch) {
      ldNums.push(Number.parseInt(ldMatch[1], 10));
      continue;
    }
    other.push(raw.trim());
  }

  const segments: string[] = [];
  if (mdNums.length > 0) segments.push(`MD ${compressRanges(mdNums, "")}`);
  if (ldNums.length > 0) segments.push(`LD ${compressRanges(ldNums, "L")}`);
  if (other.length > 0) segments.push(other.join(", "));
  return segments.length > 0 ? segments.join(" · ") : "—";
}

function shcListForPallet(p: CargoPalletOut): string[] {
  const codes: string[] = [];
  if (p.notoc_code) codes.push(p.notoc_code.toUpperCase());
  if (p.is_dangerous_goods && !codes.includes("CAO")) codes.push("CAO");
  if (p.is_q_prime && !codes.includes("VIC")) codes.push("VIC");
  return codes;
}

function groupManifestPallets(pallets: CargoPalletOut[]): ManifestCargoGroup[] {
  const map = new Map<string, ManifestCargoGroup>();

  for (const p of pallets) {
    const key = `${p.product_id}::${p.tier_name}::${p.display_name}`;
    const existing = map.get(key);
    const palletShc = shcListForPallet(p);
    const palletFpm =
      typeof p.max_landing_fpm === "number" && Number.isFinite(p.max_landing_fpm)
        ? Math.abs(p.max_landing_fpm)
        : null;
    const palletIsSpecial =
      p.is_dangerous_goods || Boolean(p.notoc_code) || palletFpm !== null;

    if (!existing) {
      map.set(key, {
        key,
        tierName: p.tier_name,
        displayName: p.display_name,
        qty: 1,
        totalWeightKg: p.weight_kg,
        slots: p.current_slot_code ? [p.current_slot_code] : [],
        shcCodes: [...palletShc],
        isDangerousGoods: p.is_dangerous_goods,
        isSpecialLoad: palletIsSpecial,
        maxLandingFpm: palletFpm,
      });
    } else {
      existing.qty += 1;
      existing.totalWeightKg += p.weight_kg;
      if (p.current_slot_code) existing.slots.push(p.current_slot_code);
      for (const code of palletShc) {
        if (!existing.shcCodes.includes(code)) existing.shcCodes.push(code);
      }
      if (p.is_dangerous_goods) existing.isDangerousGoods = true;
      if (palletIsSpecial) existing.isSpecialLoad = true;
      if (
        palletFpm !== null &&
        (existing.maxLandingFpm === null || palletFpm < existing.maxLandingFpm)
      ) {
        existing.maxLandingFpm = palletFpm;
      }
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    if (a.isSpecialLoad !== b.isSpecialLoad) return a.isSpecialLoad ? -1 : 1;
    if (b.totalWeightKg !== a.totalWeightKg) return b.totalWeightKg - a.totalWeightKg;
    return a.displayName.localeCompare(b.displayName);
  });
}

export default function PaperManifestSheet({
  deck,
  manifestDetail,
  destinationOverride,
  callsignOverride,
  className = "",
}: PaperManifestSheetProps) {
  const manifest = manifestDetail ?? deck.manifest;
  const pallets = deck.loaded_pallets;

  const groups = React.useMemo(() => groupManifestPallets(pallets), [pallets]);
  const notocGroups = React.useMemo(
    () => groups.filter((g) => g.isSpecialLoad),
    [groups],
  );

  const governingMaxFpm = React.useMemo(() => {
    let minFpm: number | null = null;
    for (const g of notocGroups) {
      if (g.maxLandingFpm !== null && (minFpm === null || g.maxLandingFpm < minFpm)) {
        minFpm = g.maxLandingFpm;
      }
    }
    return minFpm;
  }, [notocGroups]);

  const mdPallets = pallets.filter((p) => p.current_slot_code?.startsWith("MD-"));
  const ldPallets = pallets.filter((p) => p.current_slot_code?.startsWith("LD-"));
  const mdWeightKg = mdPallets.reduce((sum, p) => sum + p.weight_kg, 0);
  const ldWeightKg = ldPallets.reduce((sum, p) => sum + p.weight_kg, 0);
  const totalKg =
    (manifestDetail?.total_weight_kg && manifestDetail.total_weight_kg > 0
      ? manifestDetail.total_weight_kg
      : 0) ||
    (deck.total_weight_kg && deck.total_weight_kg > 0 ? deck.total_weight_kg : 0) ||
    mdWeightKg + ldWeightKg;
  const totalLbs =
    manifestDetail?.total_weight_lbs && manifestDetail.total_weight_lbs > 0
      ? manifestDetail.total_weight_lbs
      : deck.total_weight_lbs && deck.total_weight_lbs > 0
        ? deck.total_weight_lbs
        : Math.round(totalKg * 2.20462);
  const maxPayloadKg = deck.max_payload_kg || deck.fleet.profile?.max_payload_kg || 102000;
  const payloadPct = Math.min(100, Math.round((totalKg / Math.max(1, maxPayloadKg)) * 100));

  const mainSlotCap = deck.main_deck_slots.length || deck.fleet.profile?.main_deck_slots || 27;
  const lowerSlotCap = deck.lower_deck_slots.length || deck.fleet.profile?.lower_deck_slots || 10;

  const flightCallsign = (
    callsignOverride?.trim() ||
    (manifest ? `QTR8${String(manifest.id).padStart(3, "0")}` : "UNSCHEDULED")
  ).toUpperCase();
  const originIcao = (manifest?.origin_icao ?? deck.fleet.current_icao).toUpperCase();
  const rawDest = (destinationOverride?.trim() || manifest?.destination_icao || "").toUpperCase();
  const destIcao = rawDest && rawDest !== originIcao ? rawDest : "TBD";
  const manifestNo = manifest ? `#${String(manifest.id).padStart(4, "0")}` : "—";

  const [copied, setCopied] = React.useState(false);
  const [copyError, setCopyError] = React.useState<string | null>(null);

  const handleCopyPayload = async () => {
    setCopyError(null);
    const palletWord = pallets.length === 1 ? "pallet" : "pallets";
    const limitNote =
      governingMaxFpm !== null ? ` | Max Landing: -${governingMaxFpm} fpm` : "";
    const text = `${flightCallsign} ${originIcao}->${destIcao} | ${deck.fleet.registration} (${deck.fleet.type_icao}) | ${pallets.length} ${palletWord} | ${totalKg.toLocaleString("en-US")} kg (${totalLbs.toLocaleString("en-US")} lbs)${limitNote}`;

    try {
      if (!navigator?.clipboard?.writeText) {
        throw new Error("Clipboard unavailable");
      }
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopyError("Could not copy automatically. Select the totals above to copy manually.");
    }
  };

  return (
    <article
      data-testid="paper-manifest-sheet"
      className={[
        "oryx-paper-sheet oryx-printable-manifest mx-auto w-full max-w-4xl rounded-md border shadow-md",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {/* Top Al-Annabi Burgundy Accent Bar */}
      <div className="h-1.5 w-full rounded-t-md bg-[var(--paper-accent)] print:rounded-none" />

      <div className="space-y-5 p-6 sm:p-8">
        {/* 1. Document Header with New Qatari Virtual Cargo Logo */}
        <header className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b-2 border-[var(--paper-rule-strong)] pb-4">
            <div className="flex items-center gap-4">
              <img
                src="/assets/cargo/QRV_Cargo_Logo.webp"
                alt="Qatari Virtual Cargo"
                className="h-12 w-auto shrink-0 object-contain sm:h-14"
              />
              <div className="border-l border-[var(--paper-rule)] pl-4">
                <p className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-[var(--paper-muted)]">
                  Load Control Release
                </p>
                <h2 className="font-mono text-lg font-extrabold tracking-tight text-[var(--paper-ink)] sm:text-xl">
                  AIR CARGO MANIFEST
                </h2>
              </div>
            </div>

            <div className="flex flex-col items-end gap-1">
              <span className="rounded border border-[var(--paper-rule)] bg-[var(--paper-surface)] px-2.5 py-0.5 font-mono text-[10px] font-bold tracking-wider text-[var(--paper-muted)]">
                ICAO ANNEX 9
              </span>
              <span className="font-mono text-xs font-bold tracking-wider text-[var(--paper-accent)]">
                {manifestNo}
              </span>
            </div>
          </div>

          {/* 2x3 Ruled Metadata Grid */}
          <div className="grid grid-cols-2 border border-[var(--paper-rule)] font-mono text-xs sm:grid-cols-3">
            <div className="border-b border-r border-[var(--paper-rule)] px-3.5 py-2">
              <span className="block text-[9px] font-bold uppercase tracking-wider text-[var(--paper-muted)]">
                Flight
              </span>
              <span className="font-extrabold text-[var(--paper-ink)]">{flightCallsign}</span>
            </div>
            <div className="border-b border-[var(--paper-rule)] px-3.5 py-2 sm:border-r">
              <span className="block text-[9px] font-bold uppercase tracking-wider text-[var(--paper-muted)]">
                Aircraft
              </span>
              <span className="font-extrabold text-[var(--paper-ink)]">
                {deck.fleet.registration} &middot; {deck.fleet.type_icao} ({deck.fleet.mode})
              </span>
            </div>
            <div className="col-span-2 border-b border-[var(--paper-rule)] px-3.5 py-2 sm:col-span-1">
              <span className="block text-[9px] font-bold uppercase tracking-wider text-[var(--paper-muted)]">
                Date / ETD
              </span>
              <span className="font-bold text-[var(--paper-ink)]">
                {formatUtcDate(manifest?.departed_at ?? manifest?.created_at)}
              </span>
            </div>

            <div className="border-r border-[var(--paper-rule)] px-3.5 py-2">
              <span className="block text-[9px] font-bold uppercase tracking-wider text-[var(--paper-muted)]">
                Origin
              </span>
              <span className="text-base font-extrabold text-[var(--paper-ink)]">{originIcao}</span>
            </div>
            <div className="border-r border-[var(--paper-rule)] px-3.5 py-2">
              <span className="block text-[9px] font-bold uppercase tracking-wider text-[var(--paper-muted)]">
                Destination
              </span>
              <span className="text-base font-extrabold text-[var(--paper-ink)]">{destIcao}</span>
            </div>
            <div className="hidden px-3.5 py-2 sm:block">
              <span className="block text-[9px] font-bold uppercase tracking-wider text-[var(--paper-muted)]">
                Manifest No.
              </span>
              <span className="text-base font-extrabold text-[var(--paper-ink)]">{manifestNo}</span>
            </div>
          </div>
        </header>

        {/* 2. Payload Summary Strip (4 Compact Cells) */}
        <section
          aria-label="Payload Summary"
          className="grid grid-cols-2 border border-[var(--paper-rule)] bg-[var(--paper-surface)] font-mono text-xs sm:grid-cols-4"
        >
          <div className="border-b border-r border-[var(--paper-rule)] px-3.5 py-2.5 sm:border-b-0">
            <span className="block text-[9px] font-bold uppercase tracking-wider text-[var(--paper-muted)]">
              Total Pallets
            </span>
            <span className="text-lg font-extrabold tabular-nums text-[var(--paper-ink)]">
              {pallets.length}
            </span>
          </div>
          <div className="border-b border-[var(--paper-rule)] px-3.5 py-2.5 sm:border-b-0 sm:border-r">
            <span className="block text-[9px] font-bold uppercase tracking-wider text-[var(--paper-muted)]">
              Main Deck
            </span>
            <span className="text-sm font-extrabold tabular-nums text-[var(--paper-ink)]">
              {mdPallets.length} / {mainSlotCap}
            </span>
            <span className="block text-[10px] tabular-nums text-[var(--paper-muted)]">
              {mdWeightKg.toLocaleString("en-US")} kg
            </span>
          </div>
          <div className="border-r border-[var(--paper-rule)] px-3.5 py-2.5">
            <span className="block text-[9px] font-bold uppercase tracking-wider text-[var(--paper-muted)]">
              Lower Deck
            </span>
            <span className="text-sm font-extrabold tabular-nums text-[var(--paper-ink)]">
              {ldPallets.length} / {lowerSlotCap}
            </span>
            <span className="block text-[10px] tabular-nums text-[var(--paper-muted)]">
              {ldWeightKg.toLocaleString("en-US")} kg
            </span>
          </div>
          <div className="px-3.5 py-2.5">
            <span className="block text-[9px] font-bold uppercase tracking-wider text-[var(--paper-muted)]">
              Total Weight
            </span>
            <span className="text-sm font-extrabold tabular-nums text-[var(--paper-accent)]">
              {totalKg.toLocaleString("en-US")} kg
            </span>
            <span className="block text-[10px] tabular-nums text-[var(--paper-muted)]">
              {totalLbs.toLocaleString("en-US")} lbs ({payloadPct}%)
            </span>
          </div>
        </section>

        {/* 3. Cargo Loadsheet (Grouped by Cargo Type — No Destination, No Raw Pallet IDs) */}
        <section className="space-y-2">
          <h3 className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--paper-muted)]">
            Cargo Loadsheet
          </h3>

          <div className="overflow-x-auto border border-[var(--paper-rule)] print:overflow-visible">
            <table
              data-testid="paper-loadsheet-table"
              className="w-full border-collapse text-left text-xs print:table-fixed print:text-[10px]"
            >
              <thead>
                <tr className="border-b-2 border-[var(--paper-rule-strong)] bg-[var(--paper-surface)] font-mono text-[10px] uppercase tracking-wider text-[var(--paper-muted)]">
                  <th className="w-12 px-2 py-2 font-bold sm:w-14 sm:px-3.5 print:w-10 print:px-1.5">Qty</th>
                  <th className="px-2 py-2 font-bold sm:px-3.5 print:px-1.5">Cargo Type</th>
                  <th className="px-2 py-2 font-bold sm:px-3.5 print:px-1.5">Product Tier</th>
                  <th className="px-2 py-2 font-bold sm:px-3.5 print:px-1.5">Deck / Slots</th>
                  <th className="px-2 py-2 text-right font-bold sm:px-3.5 print:w-20 print:px-1.5">Total Weight</th>
                  <th className="w-16 px-2 py-2 font-bold sm:w-24 sm:px-3.5 print:w-14 print:px-1.5">SHC</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--paper-rule)]">
                {groups.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-3.5 py-6 text-center font-mono text-xs text-[var(--paper-muted)]"
                    >
                      No cargo loaded on this aircraft.
                    </td>
                  </tr>
                ) : (
                  groups.map((g) => (
                    <tr key={g.key} className="print:break-inside-avoid">
                      <td className="px-2 py-2 font-mono font-extrabold tabular-nums text-[var(--paper-ink)] sm:px-3.5 sm:py-2.5 print:px-1.5">
                        {g.qty}&times;
                      </td>
                      <td className="px-2 py-2 font-semibold text-[var(--paper-ink)] sm:px-3.5 sm:py-2.5 print:break-words print:px-1.5">
                        {g.displayName}
                      </td>
                      <td className="px-2 py-2 font-mono text-[11px] text-[var(--paper-muted)] sm:px-3.5 sm:py-2.5 print:break-words print:px-1.5">
                        {g.tierName}
                      </td>
                      <td className="px-2 py-2 font-mono text-[11px] font-semibold text-[var(--paper-ink)] sm:px-3.5 sm:py-2.5 print:break-words print:px-1.5">
                        {formatCompactSlots(g.slots)}
                      </td>
                      <td className="px-2 py-2 text-right font-mono font-bold tabular-nums text-[var(--paper-ink)] sm:px-3.5 sm:py-2.5 print:px-1.5">
                        {g.totalWeightKg.toLocaleString("en-US")} kg
                      </td>
                      <td className="px-2 py-2 font-mono text-[11px] sm:px-3.5 sm:py-2.5 print:px-1.5">
                        {g.shcCodes.length > 0 ? (
                          <span
                            className={
                              g.isDangerousGoods
                                ? "font-extrabold text-[var(--paper-danger)]"
                                : "font-bold text-[var(--paper-ink)]"
                            }
                          >
                            {g.shcCodes.join("/")}
                          </span>
                        ) : (
                          <span className="text-[var(--paper-muted)]">—</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* 4. NOTOC — Special Loads & Governing Landing Limit */}
        {notocGroups.length > 0 && (
          <section
            data-testid="paper-notoc-section"
            className="space-y-2.5 border-2 border-[var(--paper-warn-border)] bg-[var(--paper-warn-bg)] p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--paper-warn-border)]/40 pb-2">
              <h3 className="flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-[0.12em] text-[var(--paper-ink)]">
                <RiAlertLine className="h-4 w-4 text-[var(--paper-warn-border)]" aria-hidden="true" />
                <span>NOTOC — Special Loads &amp; Limits</span>
              </h3>

              {governingMaxFpm !== null && (
                <span className="rounded border border-[var(--paper-warn-border)] bg-[var(--paper-bg)] px-2.5 py-0.5 font-mono text-[11px] font-extrabold text-[var(--paper-ink)]">
                  MAX LANDING RATE: -{governingMaxFpm} fpm
                </span>
              )}
            </div>

            <div className="overflow-x-auto border border-[var(--paper-rule)] bg-[var(--paper-bg)]">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--paper-rule)] bg-[var(--paper-surface)] font-mono text-[10px] uppercase tracking-wider text-[var(--paper-muted)]">
                    <th className="w-14 px-3.5 py-1.5 font-bold">Qty</th>
                    <th className="px-3.5 py-1.5 font-bold">Cargo Type</th>
                    <th className="px-3.5 py-1.5 font-bold">Slots</th>
                    <th className="w-24 px-3.5 py-1.5 font-bold">SHC</th>
                    <th className="px-3.5 py-1.5 text-right font-bold">Max Landing Rate</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--paper-rule)] font-mono text-[11px]">
                  {notocGroups.map((g) => (
                    <tr key={g.key}>
                      <td className="px-3.5 py-2 font-bold tabular-nums text-[var(--paper-ink)]">
                        {g.qty}&times;
                      </td>
                      <td className="px-3.5 py-2 font-sans font-semibold text-[var(--paper-ink)]">
                        {g.displayName}
                      </td>
                      <td className="px-3.5 py-2 text-[var(--paper-ink)]">
                        {formatCompactSlots(g.slots)}
                      </td>
                      <td className="px-3.5 py-2 font-bold text-[var(--paper-ink)]">
                        {g.shcCodes.length > 0 ? g.shcCodes.join("/") : "—"}
                      </td>
                      <td className="px-3.5 py-2 text-right font-bold tabular-nums text-[var(--paper-ink)]">
                        {g.maxLandingFpm !== null ? `-${g.maxLandingFpm} fpm` : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* 5. Minimal Document Footer */}
        <footer className="space-y-3 border-t border-[var(--paper-rule)] pt-4">
          {copyError && (
            <p role="alert" className="oryx-print-hidden text-xs font-medium text-[var(--paper-danger)]">
              {copyError}
            </p>
          )}

          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div className="grid grid-cols-2 gap-8 font-mono text-[10px] text-[var(--paper-muted)]">
              <div className="space-y-1">
                <span className="block uppercase tracking-wider">Prepared By</span>
                <span className="block border-b border-dashed border-[var(--paper-rule)] pb-0.5 font-semibold text-[var(--paper-ink)]">
                  OryxOps Load Control
                </span>
              </div>
              <div className="space-y-1">
                <span className="block uppercase tracking-wider">Captain Signature</span>
                <span className="block min-w-[150px] border-b border-dashed border-[var(--paper-rule)] pb-0.5 text-transparent select-none">
                  _
                </span>
              </div>
            </div>

            <div className="oryx-print-hidden flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyPayload()}
                className="inline-flex h-8 items-center gap-1.5 rounded border border-[var(--paper-rule)] bg-[var(--paper-surface)] px-3 font-mono text-[11px] font-semibold text-[var(--paper-ink)] transition-colors hover:bg-[var(--paper-rule)]/40"
              >
                {copied ? (
                  <>
                    <RiCheckLine className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                    <span>Copied Payload</span>
                  </>
                ) : (
                  <>
                    <RiFileCopyLine className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copy Payload</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex h-8 items-center gap-1.5 rounded bg-[var(--paper-accent)] px-3 font-mono text-[11px] font-semibold text-white transition-opacity hover:opacity-90"
              >
                <RiPrinterLine className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Print Sheet</span>
              </button>
            </div>
          </div>
        </footer>
      </div>
    </article>
  );
}
