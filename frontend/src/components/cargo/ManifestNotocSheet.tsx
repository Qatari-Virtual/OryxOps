import * as React from "react";
import {
  RiAlertLine,
  RiCheckLine,
  RiFileCopyLine,
  RiFileList3Line,
  RiFlightTakeoffLine,
} from "@remixicon/react";
import { GlowCard } from "@/components/kokonut/glow-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type {
  CargoDeckOut,
  CargoDepartRequest,
  CargoManifestDetailOut,
  CargoPalletOut,
} from "@/types/cargo";

export interface ManifestNotocSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  deck: CargoDeckOut;
  manifestDetail?: CargoManifestDetailOut | null;
  captainCallsign?: string;
  isDeparting?: boolean;
  departError?: string | null;
  onDepart?: (payload: CargoDepartRequest) => Promise<void> | void;
}

function shcCodeFor(pallet: CargoPalletOut): string {
  const codes: string[] = [];
  if (pallet.notoc_code) codes.push(pallet.notoc_code);
  if (pallet.is_dangerous_goods && !codes.includes("CAO")) codes.push("CAO");
  if (pallet.is_q_prime && !codes.includes("VIC")) codes.push("VIC");
  return codes.length > 0 ? codes.join("/") : "—";
}

function isNotocPallet(pallet: CargoPalletOut): boolean {
  return pallet.is_dangerous_goods || Boolean(pallet.notoc_code);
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

export default function ManifestNotocSheet({
  open,
  onOpenChange,
  deck,
  manifestDetail,
  captainCallsign,
  isDeparting = false,
  departError = null,
  onDepart,
}: ManifestNotocSheetProps) {
  const manifest = manifestDetail ?? deck.manifest;
  const pallets = React.useMemo(
    () =>
      [...deck.loaded_pallets].sort((a, b) => {
        const sa = a.current_slot_code ?? "";
        const sb = b.current_slot_code ?? "";
        const rank = (s: string) => (s.startsWith("MD-") ? 0 : s.startsWith("LD-") ? 1 : 2);
        return rank(sa) - rank(sb) || sa.localeCompare(sb);
      }),
    [deck.loaded_pallets],
  );

  const [destinationIcao, setDestinationIcao] = React.useState(
    manifest?.destination_icao && manifest.destination_icao !== manifest.origin_icao
      ? manifest.destination_icao
      : "",
  );
  const [arrivalPilotId, setArrivalPilotId] = React.useState("");
  const [copied, setCopied] = React.useState(false);
  const [copyError, setCopyError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (manifest?.destination_icao && manifest.destination_icao !== manifest.origin_icao) {
      setDestinationIcao(manifest.destination_icao);
    }
  }, [manifest?.destination_icao, manifest?.origin_icao]);

  const effectiveDest = (
    destinationIcao.trim() || manifest?.destination_icao || ""
  ).toUpperCase();

  const mainCount = pallets.filter((p) => p.current_slot_code?.startsWith("MD-")).length;
  const lowerCount = pallets.filter((p) => p.current_slot_code?.startsWith("LD-")).length;
  const notocPallets = pallets.filter(isNotocPallet);
  const notocCodes = Array.from(
    new Set(
      notocPallets.flatMap((p) => {
        const list: string[] = [];
        if (p.notoc_code) list.push(p.notoc_code);
        if (p.is_dangerous_goods && !list.includes("CAO")) list.push("CAO");
        return list;
      }),
    ),
  );

  const throughCargo = effectiveDest
    ? pallets.filter((p) => p.destination_icao.toUpperCase() !== effectiveDest)
    : [];
  const throughWeightKg = throughCargo.reduce((sum, p) => sum + p.weight_kg, 0);
  const totalKg = manifestDetail?.total_weight_kg ?? deck.total_weight_kg;
  const totalLbs = manifestDetail?.total_weight_lbs ?? deck.total_weight_lbs;
  const hasNotoc = manifestDetail?.has_notoc ?? deck.has_notoc ?? notocPallets.length > 0;

  const handleCopySimBrief = async () => {
    setCopyError(null);
    const palletWord = pallets.length === 1 ? "pallet" : "pallets";
    const text = `Payload: ${totalKg.toLocaleString()} kg (${totalLbs.toLocaleString()} lbs) — ${pallets.length} ${palletWord} (${deck.fleet.registration})`;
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

  const handleDepartSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onDepart) return;
    const cleanDest = destinationIcao.trim().toUpperCase();
    if (cleanDest.length !== 4) return;
    const parsedArrival =
      deck.fleet.mode === "LIVE" && arrivalPilotId.trim()
        ? Number(arrivalPilotId.trim())
        : undefined;
    await onDepart({
      destination_icao: cleanDest,
      arrival_pilot_id:
        parsedArrival && Number.isFinite(parsedArrival) ? parsedArrival : undefined,
    });
  };

  const canDepart =
    Boolean(onDepart) &&
    manifest?.status === "LOADING" &&
    pallets.length > 0 &&
    destinationIcao.trim().length === 4;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-2xl"
      >
        <SheetHeader className="border-b border-border bg-brand-dark px-6 py-4 text-white">
          <div className="flex items-center justify-between gap-2 pr-6">
            <SheetTitle className="flex items-center gap-2 text-base font-extrabold tracking-tight text-white">
              <RiFileList3Line size={18} aria-hidden="true" />
              <span>Air Cargo Manifest &amp; NOTOC</span>
            </SheetTitle>
            <Badge variant="gold" className="font-mono text-[10px]">
              ICAO ANNEX 9
            </Badge>
          </div>
          <SheetDescription className="font-mono text-xs text-white/75">
            QATAR AIRWAYS CARGO VA &middot; {deck.fleet.registration} ({deck.fleet.mode})
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 space-y-5 px-6 py-5">
          {/* Header Grid matching ICAO Annex 9 Mockup */}
          <div className="grid grid-cols-2 gap-x-6 gap-y-2.5 rounded-xl border border-border bg-muted/30 p-4 font-mono text-xs">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Operator
              </span>
              <p className="font-bold text-foreground">QATAR AIRWAYS CARGO</p>
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Flight / Schedule
              </span>
              <p className="font-bold text-foreground">
                {manifest ? `QTR8${String(manifest.id).padStart(3, "0")}` : "UNSCHEDULED"}
              </p>
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                A/C Type &amp; Reg
              </span>
              <p className="font-bold text-foreground">
                {deck.fleet.type_icao} &middot; {deck.fleet.registration} ({deck.fleet.mode})
              </p>
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Date / ETD
              </span>
              <p className="font-bold text-foreground">
                {formatUtcDate(manifest?.departed_at ?? manifest?.created_at)}
              </p>
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Loading
              </span>
              <p className="font-bold text-foreground">
                {manifest?.origin_icao ?? deck.fleet.current_icao}
              </p>
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Unloading
              </span>
              <p className="font-bold text-foreground">
                {effectiveDest || "—"}
              </p>
            </div>
            {captainCallsign && (
              <div className="col-span-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Captain
                </span>
                <p className="font-bold text-foreground">{captainCallsign}</p>
              </div>
            )}
          </div>

          {/* NOTOC Special Loads Banner */}
          {hasNotoc && (
            <GlowCard variant="tod" intensity="subtle" glow={false} className="space-y-1">
              <p className="flex items-center gap-1.5 text-sm font-bold text-foreground">
                <RiAlertLine size={16} className="text-amber-500" aria-hidden="true" />
                <span>NOTOC Attached — Special Loads Onboard</span>
              </p>
              <p className="font-mono text-xs text-muted-foreground">
                {notocPallets.length}{" "}
                {notocPallets.length === 1 ? "item" : "items"}
                {notocCodes.length > 0 ? `: ${notocCodes.join(", ")}` : ""}
              </p>
            </GlowCard>
          )}

          {/* Manifest Table (no AWB column per project spec) */}
          <div className="overflow-x-auto rounded-xl border border-border">
            <Table density="compact">
              <TableHeader variant="burgundy">
                <TableRow>
                  <TableHead>Slot</TableHead>
                  <TableHead>Pallet ID</TableHead>
                  <TableHead>Tier / Nature of Goods</TableHead>
                  <TableHead>Dest</TableHead>
                  <TableHead className="text-right">Wgt (kg)</TableHead>
                  <TableHead>SHC</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pallets.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={6}
                      className="py-6 text-center text-xs text-muted-foreground"
                    >
                      No pallets loaded on this aircraft yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  pallets.map((p) => (
                    <TableRow key={p.pallet_id}>
                      <TableCell mono className="font-semibold">
                        {p.current_slot_code ?? "—"}
                      </TableCell>
                      <TableCell mono className="text-xs">
                        {p.pallet_id}
                      </TableCell>
                      <TableCell className="text-xs">
                        {p.tier_name} &middot; {p.display_name}
                      </TableCell>
                      <TableCell mono className="font-semibold">
                        {p.destination_icao}
                      </TableCell>
                      <TableCell mono className="text-right font-semibold tabular-nums">
                        {p.weight_kg.toLocaleString()}
                      </TableCell>
                      <TableCell mono>
                        {shcCodeFor(p) === "—" ? (
                          <span className="text-muted-foreground">—</span>
                        ) : (
                          <Badge
                            variant={p.is_dangerous_goods ? "stopped" : "tod"}
                            className="font-mono text-[10px]"
                          >
                            {shcCodeFor(p)}
                          </Badge>
                        )}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>

          {/* Totals Summary Footer */}
          <div className="space-y-1.5 rounded-xl border border-border bg-card p-4 font-mono text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 font-bold text-foreground">
              <span>
                GRAND TOTAL: {pallets.length}{" "}
                {pallets.length === 1 ? "PALLET" : "PALLETS"} ({mainCount} MAIN /{" "}
                {lowerCount} LOWER)
              </span>
              <span>
                {totalKg.toLocaleString()} KG ({totalLbs.toLocaleString()} LBS)
              </span>
            </div>
            {throughCargo.length > 0 && (
              <p className="text-muted-foreground">
                THROUGH-CARGO (STAYS ONBOARD AT {effectiveDest}):{" "}
                {throughCargo.length}{" "}
                {throughCargo.length === 1 ? "PALLET" : "PALLETS"} (
                {Array.from(new Set(throughCargo.map((p) => p.destination_icao))).join(
                  ", ",
                )}{" "}
                &mdash; {throughWeightKg.toLocaleString()} KG)
              </p>
            )}
            <p className="text-muted-foreground">
              SPECIAL LOADS / DG:{" "}
              {notocPallets.length > 0
                ? `${notocPallets.length} ${notocPallets.length === 1 ? "ITEM" : "ITEMS"}${
                    notocCodes.length > 0 ? ` (${notocCodes.join(", ")})` : ""
                  }`
                : "NONE"}
            </p>
          </div>

          {/* Copy Payload for SimBrief */}
          <div className="space-y-1.5">
            <Button
              type="button"
              variant="outline"
              className="w-full gap-2"
              onClick={() => void handleCopySimBrief()}
            >
              {copied ? (
                <>
                  <RiCheckLine size={16} className="text-emerald-500" aria-hidden="true" />
                  <span>Copied Payload for SimBrief</span>
                </>
              ) : (
                <>
                  <RiFileCopyLine size={16} aria-hidden="true" />
                  <span>
                    Copy Payload for SimBrief ({totalKg.toLocaleString()} kg /{" "}
                    {totalLbs.toLocaleString()} lbs)
                  </span>
                </>
              )}
            </Button>
            {copyError && (
              <p role="alert" className="text-xs text-destructive">
                {copyError}
              </p>
            )}
          </div>

          {/* Confirm Load / Depart Form */}
          {onDepart && manifest?.status === "LOADING" && (
            <form
              onSubmit={(e) => void handleDepartSubmit(e)}
              className="space-y-3 rounded-xl border border-border bg-muted/20 p-4"
            >
              <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Confirm Load &amp; Depart
              </p>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label
                    htmlFor="manifest-dest-icao"
                    className="block text-xs font-semibold text-muted-foreground"
                  >
                    Destination ICAO
                  </label>
                  <Input
                    id="manifest-dest-icao"
                    mono
                    maxLength={4}
                    placeholder="e.g. OTHH"
                    value={destinationIcao}
                    onChange={(e) =>
                      setDestinationIcao(e.target.value.toUpperCase())
                    }
                  />
                </div>

                {deck.fleet.mode === "LIVE" && (
                  <div className="space-y-1">
                    <label
                      htmlFor="manifest-arrival-pilot"
                      className="block text-xs font-semibold text-muted-foreground"
                    >
                      Arrival Pilot ID (optional)
                    </label>
                    <Input
                      id="manifest-arrival-pilot"
                      mono
                      placeholder="Co-pilot ID for split leg"
                      value={arrivalPilotId}
                      onChange={(e) => setArrivalPilotId(e.target.value)}
                    />
                  </div>
                )}
              </div>

              {departError && (
                <p role="alert" className="text-xs text-destructive">
                  {departError}
                </p>
              )}

              <Button
                type="submit"
                className="w-full gap-2"
                loading={isDeparting}
                disabled={!canDepart}
              >
                <RiFlightTakeoffLine size={16} aria-hidden="true" />
                <span>Confirm Load / Depart</span>
              </Button>
            </form>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
