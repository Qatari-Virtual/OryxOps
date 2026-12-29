import * as React from "react";
import {
  RiAlertFill,
  RiArrowRightSLine,
  RiBox3Line,
  RiCheckboxCircleFill,
  RiCloseCircleFill,
  RiErrorWarningFill,
  RiFlightLandLine,
  RiRefreshLine,
  RiRouteLine,
  RiShieldCheckLine,
  RiTimeLine,
  RiVipCrownFill,
} from "@remixicon/react";
import { aircraftPhoto } from "@/components/ops/FlightAssignment";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { getCargoAirportMeta, getCargoFlagUrl } from "@/lib/cargoAirports";
import { cn } from "@/lib/utils";
import type {
  CargoLandingCheckOut,
  CargoManifestDetailOut,
  CargoManifestOut,
  CargoPalletOut,
} from "@/types/cargo";

export interface CargoFlightResultDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  manifest: CargoManifestOut;
  manifestDetail?: CargoManifestDetailOut | null;
  liveLandingCheck?: CargoLandingCheckOut | null;
  loadedPallets?: CargoPalletOut[];
  registration?: string;
  aircraftIcao?: string;
  manualLandingFpm?: number | null;
  isRefreshing?: boolean;
  onRefresh: () => void | Promise<void>;
  onGoToUnloadBay?: () => void;
  onRefilePirep?: () => void;
}

type DialogTone = "pass" | "warn" | "parked" | "fail";

const TONE_BADGE: Record<DialogTone, string> = {
  pass: "bg-[var(--status-approved-bg)] text-[var(--status-approved-text)] border-[var(--status-approved-border)]",
  warn: "bg-[var(--status-warn-bg)] text-[var(--status-warn-text)] border-[var(--status-warn-border)]",
  parked:
    "bg-[var(--status-completed-bg)] text-[var(--status-completed-text)] border-[var(--status-completed-border)]",
  fail: "bg-[var(--status-error-bg)] text-[var(--status-error-text)] border-[var(--status-error-border)]",
};

const TONE_CARD: Record<DialogTone, string> = {
  pass: "border-[var(--status-approved-border)] bg-[var(--status-approved-bg)]",
  warn: "border-[var(--status-warn-border)] bg-[var(--status-warn-bg)]",
  parked: "border-[var(--status-completed-border)] bg-[var(--status-completed-bg)]",
  fail: "border-[var(--status-error-border)] bg-[var(--status-error-bg)]",
};

const TONE_TEXT: Record<DialogTone, string> = {
  pass: "text-[var(--status-airborne)]",
  warn: "text-[var(--status-tod)]",
  parked: "text-[var(--status-parked)]",
  fail: "text-[var(--status-stopped)]",
};

const TONE_BAR: Record<DialogTone | "muted", string> = {
  pass: "bg-[var(--status-airborne)]",
  warn: "bg-[var(--status-tod)]",
  parked: "bg-[var(--status-parked)]",
  fail: "bg-[var(--status-stopped)]",
  muted: "bg-muted-foreground/35",
};

export function CargoFlightResultDialog({
  open,
  onOpenChange,
  manifest,
  manifestDetail,
  liveLandingCheck,
  loadedPallets = [],
  registration,
  aircraftIcao = "B77F",
  manualLandingFpm = null,
  isRefreshing = false,
  onRefresh,
  onGoToUnloadBay,
  onRefilePirep,
}: CargoFlightResultDialogProps) {
  const [showAllRows, setShowAllRows] = React.useState(false);

  React.useEffect(() => {
    if (!open) setShowAllRows(false);
  }, [open]);

  const effectiveFpm =
    typeof liveLandingCheck?.landing_fpm === "number"
      ? Math.round(Math.abs(liveLandingCheck.landing_fpm))
      : typeof manifest.landing_fpm === "number"
        ? Math.round(Math.abs(manifest.landing_fpm))
        : manualLandingFpm != null
          ? Math.round(Math.abs(manualLandingFpm))
          : null;

  const maxFpm =
    typeof liveLandingCheck?.governing_max_fpm === "number"
      ? Math.abs(liveLandingCheck.governing_max_fpm)
      : 500;

  const isLandingPass =
    liveLandingCheck?.status === "PASS" ||
    liveLandingCheck?.status === "OK" ||
    (effectiveFpm != null && effectiveFpm <= maxFpm);
  const isLandingFail =
    liveLandingCheck?.status === "FAIL" ||
    (effectiveFpm != null && effectiveFpm > maxFpm);

  const pirepStatus = (manifest.departure_pirep_status ?? "PENDING").toUpperCase();
  const arrPirepStatus = (manifest.arrival_pirep_status ?? "").toUpperCase();
  const isDualPilot =
    manifest.mode === "LIVE" &&
    manifest.arrival_pilot_id !== manifest.departure_pilot_id;
  const isRejected =
    pirepStatus === "REJECTED" || (isDualPilot && arrPirepStatus === "REJECTED");
  const isApproved =
    pirepStatus === "APPROVED" && (!isDualPilot || arrPirepStatus === "APPROVED");

  const items = manifestDetail?.items ?? [];
  const palletById = React.useMemo(() => {
    const map = new Map<string, CargoPalletOut>();
    for (const p of loadedPallets) map.set(p.pallet_id, p);
    return map;
  }, [loadedPallets]);

  const landingTotal = items.filter(
    (it) => it.landing_check === "PASS" || it.landing_check === "FAIL",
  ).length;
  const landingPass = items.filter((it) => it.landing_check === "PASS").length;

  const timeTotal = items.filter(
    (it) => it.time_check === "PASS" || it.time_check === "FAIL",
  ).length;
  const timePass = items.filter((it) => it.time_check === "PASS").length;

  const dueCount = items.filter(
    (it) =>
      it.time_check === "PASS" ||
      it.time_check === "FAIL" ||
      it.unloaded_action === "DELIVERED",
  ).length;
  const transitCount = Math.max(0, (items.length || manifest.total_pallets) - dueCount);
  const isTransitOnly = isApproved && timeTotal === 0 && items.length > 0 && manifest.time_score == null;

  const flaggedItems = items.filter(
    (it) => it.landing_check === "FAIL" || it.time_check === "FAIL",
  );
  const hasPartialIssues =
    isApproved &&
    (flaggedItems.length > 0 ||
      isLandingFail ||
      (manifest.reputation_score != null && manifest.reputation_score < 5));

  const tone: DialogTone = isRejected
    ? "fail"
    : !isApproved
      ? "warn"
      : isTransitOnly
        ? "parked"
        : hasPartialIssues
          ? "warn"
          : "pass";

  const badgeText = isRejected
    ? "PIREP Rejected"
    : !isApproved
      ? "Awaiting Approval"
      : isTransitOnly
        ? "Transit Stop Approved"
        : hasPartialIssues
          ? "Partial Cargo Pass"
          : "PIREP Approved";

  const BadgeIcon =
    tone === "pass"
      ? RiCheckboxCircleFill
      : tone === "fail"
        ? RiCloseCircleFill
        : tone === "parked"
          ? RiRouteLine
          : RiAlertFill;

  const landingScoreDisplay =
    typeof manifest.landing_score === "number"
      ? `${manifest.landing_score.toFixed(2)} / 2.50`
      : isLandingPass
        ? "PASS"
        : isLandingFail
          ? "FAIL"
          : "N/A";
  const landingPct =
    typeof manifest.landing_score === "number"
      ? Math.max(0, Math.min(100, Math.round((manifest.landing_score / 2.5) * 100)))
      : landingTotal > 0
        ? Math.round((landingPass / landingTotal) * 100)
        : isLandingPass
          ? 100
          : isLandingFail
            ? 20
            : 0;
  const landingTone: DialogTone | "muted" =
    isLandingFail || (landingTotal > 0 && landingPass < landingTotal)
      ? "warn"
      : isLandingPass || (landingTotal > 0 && landingPass === landingTotal)
        ? "pass"
        : "muted";

  const timeScoreDisplay =
    typeof manifest.time_score === "number"
      ? `${manifest.time_score.toFixed(2)} / 2.50`
      : isTransitOnly
        ? "N/A"
        : "Pending";
  const timePct =
    typeof manifest.time_score === "number"
      ? Math.max(0, Math.min(100, Math.round((manifest.time_score / 2.5) * 100)))
      : timeTotal > 0
        ? Math.round((timePass / timeTotal) * 100)
        : 0;
  const timeTone: DialogTone | "muted" =
    typeof manifest.time_score !== "number"
      ? "muted"
      : manifest.time_score >= 2.5
        ? "pass"
        : "warn";

  const scoreValue = isRejected
    ? "FAIL"
    : typeof manifest.reputation_score === "number"
      ? manifest.reputation_score.toFixed(2)
      : isTransitOnly && typeof manifest.landing_score === "number"
        ? manifest.landing_score.toFixed(2)
        : isLandingPass
          ? "PASS"
          : isLandingFail
            ? "FAIL"
            : "PENDING";
  const scoreDenom = isRejected
    ? "Status = 2"
    : typeof manifest.reputation_score === "number"
      ? "/ 5.00"
      : isTransitOnly && typeof manifest.landing_score === "number"
        ? "/ 2.50"
        : "";
  const scoreCaption = isRejected
    ? "Review Failed"
    : typeof manifest.reputation_score === "number"
      ? "Cargo Reputation"
      : isTransitOnly
        ? "Landing Score"
        : "Flight Status";

  const verdictTitle = isRejected
    ? `Staff Rejected PIREP${manifest.departure_pirep_id ? ` #${manifest.departure_pirep_id}` : ""}`
    : !isApproved
      ? `PIREP${manifest.departure_pirep_id ? ` #${manifest.departure_pirep_id}` : ""} Submitted — Pending Review`
      : isTransitOnly
        ? "Transit Stop Approved — Cargo Stays Onboard"
        : flaggedItems.length > 0
          ? `PIREP Approved — ${flaggedItems.length} ${flaggedItems.length === 1 ? "Pallet" : "Pallets"} Flagged`
          : isLandingFail
            ? "PIREP Approved — Hard Landing Exceeded Limit"
            : "Flight Successful — All Cargo Cleared";

  const verdictDesc = isRejected
    ? "Cargo remains locked onboard. Your previous PIREP link was cleared so you can correct details and re-file immediately."
    : !isApproved
      ? "Staff review is required in CrewCenter before the aircraft moves to the destination and Cargo Reputation is finalized."
      : isTransitOnly
        ? `No pallets are due at ${manifest.destination_icao}. All onboard pallets remain carried over for the next leg; Delivery SLA is deferred.`
        : hasPartialIssues
          ? "Per-pallet checks completed. Review flagged landing rate or SLA items below before unloading."
          : "Smooth touchdown within pallet limits and on-time delivery SLA recorded for this manifest.";

  const origFlag = getCargoFlagUrl(manifest.origin_icao);
  const destFlag = getCargoFlagUrl(manifest.destination_icao);
  const origMeta = getCargoAirportMeta(manifest.origin_icao);
  const destMeta = getCargoAirportMeta(manifest.destination_icao);
  const planeImg = aircraftPhoto(aircraftIcao, "Qatar Airways", aircraftIcao);
  const manifestCode = `#${String(manifest.id).padStart(4, "0")} · QTR8${String(manifest.id).padStart(3, "0")}`;

  const displayItems = showAllRows
    ? items
    : flaggedItems.length > 0
      ? flaggedItems.slice(0, 4)
      : items.slice(0, 3);

  const footerNote = isRejected
    ? "Aircraft remains IN FLIGHT until PIREP is approved"
    : isApproved
      ? `Aircraft ${registration ?? `#${manifest.fleet_id}`} ready at ${manifest.destination_icao}`
      : `PIREP${manifest.departure_pirep_id ? ` #${manifest.departure_pirep_id}` : ""} awaiting staff review`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] gap-0 overflow-hidden overflow-y-auto rounded-2xl border border-border bg-card p-0 sm:max-w-[580px]">
        {/* Visually accessible title */}
        <DialogTitle className="sr-only">
          Flight Result — {manifest.origin_icao} to {manifest.destination_icao}
        </DialogTitle>

        {/* Header */}
        <div className="flex flex-col gap-3 border-b border-border px-5 pt-4 pb-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <img
                src="/assets/cargo/QRV_Cargo_Logo.webp"
                alt="Qatari Virtual Cargo"
                className="block h-9 w-auto object-contain dark:hidden"
              />
              <img
                src="/assets/cargo/QRV_Cargo_Logo_White.webp"
                alt="Qatari Virtual Cargo"
                className="hidden h-9 w-auto object-contain dark:block"
              />
              <span className="h-5 w-px bg-border" aria-hidden="true" />
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider",
                  TONE_BADGE[tone],
                )}
              >
                <BadgeIcon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{badgeText}</span>
              </span>
            </div>

            <div className="flex items-center gap-1.5 pr-8">
              <span className="rounded-md border border-border bg-muted px-2 py-0.5 font-mono text-[11px] font-semibold text-muted-foreground tabular-nums">
                {manifestCode}
              </span>
              <span className="rounded-md border border-primary/35 bg-primary/10 px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-primary">
                {manifest.mode}
              </span>
            </div>
          </div>

          {/* Route Strip */}
          <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/45 px-3.5 py-3">
            <div className="min-w-[84px]">
              <div className="flex items-center gap-1.5">
                {origFlag && (
                  <img
                    src={origFlag}
                    alt={manifest.origin_icao}
                    className="h-4 w-6 shrink-0 rounded-[3px] object-cover ring-1 ring-foreground/15"
                  />
                )}
                <span className="font-mono text-xl font-bold leading-none tracking-wide text-foreground">
                  {manifest.origin_icao}
                </span>
              </div>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span className="font-mono text-[9px] font-bold uppercase tracking-wider text-muted-foreground/75">
                  DEP
                </span>
                {origMeta?.city && (
                  <span className="truncate font-[family-name:var(--font-artistic)] text-[17px] leading-none text-muted-foreground">
                    {origMeta.city}
                  </span>
                )}
              </div>
            </div>

            <div className="flex min-w-0 flex-1 flex-col items-center gap-1">
              <div className="flex w-full items-center gap-1.5">
                <span className="h-px flex-1 border-t border-dashed border-primary/50" />
                {planeImg ? (
                  <img
                    src={planeImg}
                    alt={aircraftIcao}
                    className="h-7 w-auto shrink-0 object-contain drop-shadow-sm"
                  />
                ) : (
                  <RiFlightLandLine className="h-4 w-4 text-primary" aria-hidden="true" />
                )}
                <span className="h-px flex-1 border-t border-dashed border-primary/50" />
              </div>
              <span className="truncate font-mono text-[10px] text-muted-foreground tabular-nums">
                {aircraftIcao} &middot; {registration ?? `Fleet #${manifest.fleet_id}`} &middot;{" "}
                {manifest.total_pallets} Pallets &middot;{" "}
                {manifest.total_weight_kg.toLocaleString("en-US")} kg
              </span>
            </div>

            <div className="min-w-[84px] text-right">
              <div className="flex items-center justify-end gap-1.5">
                <span className="font-mono text-xl font-bold leading-none tracking-wide text-foreground">
                  {manifest.destination_icao}
                </span>
                {destFlag && (
                  <img
                    src={destFlag}
                    alt={manifest.destination_icao}
                    className="h-4 w-6 shrink-0 rounded-[3px] object-cover ring-1 ring-foreground/15"
                  />
                )}
              </div>
              <div className="mt-1 flex items-baseline justify-end gap-1.5">
                {destMeta?.city && (
                  <span className="truncate font-[family-name:var(--font-artistic)] text-[17px] leading-none text-muted-foreground">
                    {destMeta.city}
                  </span>
                )}
                <span className="font-mono text-[9px] font-bold uppercase tracking-wider text-muted-foreground/75">
                  ARR
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="space-y-3.5 px-5 py-4">
          {/* Score Verdict Banner */}
          <div
            className={cn(
              "flex items-center justify-between gap-4 rounded-xl border px-4 py-3.5",
              TONE_CARD[tone],
            )}
          >
            <div className="min-w-0">
              <h2 className="text-[14.5px] font-bold leading-snug text-foreground">
                {verdictTitle}
              </h2>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                {verdictDesc}
              </p>
            </div>
            <div className="shrink-0 text-right">
              <div className={cn("font-mono text-2xl font-bold leading-none tabular-nums", TONE_TEXT[tone])}>
                {scoreValue}
                {scoreDenom && (
                  <span className="ml-1 text-xs font-medium text-muted-foreground">
                    {scoreDenom}
                  </span>
                )}
              </div>
              <p className="mt-1 font-mono text-[9.5px] font-bold uppercase tracking-wider text-muted-foreground">
                {scoreCaption}
              </p>
            </div>
          </div>

          {isRejected ? (
            <div className="space-y-1.5 rounded-xl border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-3.5 py-3">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--status-stopped)]">
                <RiErrorWarningFill className="h-4 w-4" aria-hidden="true" />
                <span>Action Required</span>
              </div>
              <p className="text-xs leading-relaxed text-foreground">
                Your submitted PIREP was rejected by staff in CrewCenter. Check the flight
                duration, date, and matching route in the picker, then submit again.
              </p>
              <p className="font-mono text-[10.5px] text-muted-foreground">
                departure_pirep_id cleared automatically &middot; Ready to re-submit
              </p>
            </div>
          ) : (
            <>
              {/* Dual Check Cards: Landing Rate + Delivery SLA */}
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {/* Landing Rate Card */}
                <div className="space-y-2 rounded-xl border border-border bg-muted/40 px-3.5 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground">
                      <RiFlightLandLine className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Landing Rate</span>
                    </span>
                    <span
                      className={cn(
                        "font-mono text-[11.5px] font-bold tabular-nums",
                        landingTone === "muted" ? "text-muted-foreground" : TONE_TEXT[landingTone],
                      )}
                    >
                      {landingScoreDisplay}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-mono text-[17px] font-bold text-foreground tabular-nums">
                      {effectiveFpm != null ? `-${effectiveFpm} fpm` : "Not recorded"}
                    </span>
                    <span className="font-mono text-[10.5px] text-muted-foreground tabular-nums">
                      Limit -{maxFpm} fpm
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-background">
                    <div
                      className={cn("h-full rounded-full transition-all", TONE_BAR[landingTone])}
                      style={{ width: `${landingPct}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between font-mono text-[10.5px] text-muted-foreground">
                    <span>
                      {landingTotal > 0
                        ? `${landingPass} / ${landingTotal} pallets passed`
                        : effectiveFpm != null
                          ? isLandingFail
                            ? "Exceeded limit"
                            : "Within limit"
                          : "Awaiting touchdown data"}
                    </span>
                    <span>
                      {liveLandingCheck?.available ? "IF v3 Hardest" : "Manual"}
                    </span>
                  </div>
                </div>

                {/* Delivery SLA Card */}
                <div className="space-y-2 rounded-xl border border-border bg-muted/40 px-3.5 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground">
                      <RiTimeLine className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Delivery SLA</span>
                    </span>
                    <span
                      className={cn(
                        "font-mono text-[11.5px] font-bold tabular-nums",
                        timeTone === "muted" ? "text-muted-foreground" : TONE_TEXT[timeTone],
                      )}
                    >
                      {timeScoreDisplay}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-mono text-[17px] font-bold text-foreground tabular-nums">
                      {isTransitOnly
                        ? "0 Due"
                        : timeTotal > 0
                          ? `${timePass} / ${timeTotal} Due`
                          : "Pending"}
                    </span>
                    <span className="font-mono text-[10.5px] text-muted-foreground">
                      {isTransitOnly ? "Transit Stop" : "Q-Prime 3d · Std 7d"}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-background">
                    <div
                      className={cn("h-full rounded-full transition-all", TONE_BAR[timeTone])}
                      style={{ width: `${timePct}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between font-mono text-[10.5px] text-muted-foreground">
                    <span>
                      {isTransitOnly
                        ? `${transitCount} carried over`
                        : timeTotal > 0
                          ? `${Math.round((timePass / timeTotal) * 100)}% on-time at ${manifest.destination_icao}`
                          : "Scored on approval"}
                    </span>
                    <span>{transitCount > 0 ? `${transitCount} transit` : "Direct"}</span>
                  </div>
                </div>
              </div>

              {/* Pallet Breakdown */}
              {items.length > 0 && (
                <div className="overflow-hidden rounded-xl border border-border bg-background">
                  <div className="flex items-center justify-between border-b border-border bg-muted/60 px-3 py-2">
                    <span className="text-[11px] font-bold text-foreground">
                      {flaggedItems.length > 0 && !showAllRows
                        ? `Flagged Pallets (${flaggedItems.length})`
                        : `Cargo Summary (${items.length} Total${transitCount > 0 ? ` · ${transitCount} Transit` : ""})`}
                    </span>
                    {items.length > displayItems.length || showAllRows ? (
                      <button
                        type="button"
                        onClick={() => setShowAllRows((prev) => !prev)}
                        className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-primary hover:underline"
                      >
                        <span>{showAllRows ? "Show Less" : `View All ${items.length}`}</span>
                        <RiArrowRightSLine className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>
                  <div className="max-h-44 divide-y divide-border overflow-y-auto">
                    {displayItems.map((it) => {
                      const pal = palletById.get(it.pallet_id);
                      const isLandFail = it.landing_check === "FAIL";
                      const isTimeFail = it.time_check === "FAIL";
                      const isTransit =
                        it.time_check === "NOT_SET" &&
                        it.unloaded_action !== "DELIVERED" &&
                        isApproved;
                      const tagText = isLandFail
                        ? "FPM FAIL"
                        : isTimeFail
                          ? "SLA FAIL"
                          : isTransit
                            ? "CARRIED OVER"
                            : it.landing_check === "PASS" && it.time_check === "PASS"
                              ? "CLEARED"
                              : it.landing_check === "PASS"
                                ? "FPM PASS"
                                : it.time_check === "PASS"
                                  ? "SLA PASS"
                                  : "ONBOARD";
                      const tagTone: DialogTone = isLandFail || isTimeFail
                        ? "fail"
                        : isTransit
                          ? "parked"
                          : it.landing_check === "PASS" || it.time_check === "PASS"
                            ? "pass"
                            : "warn";

                      return (
                        <div
                          key={it.id}
                          className="flex items-center justify-between gap-2.5 px-3 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-[11.5px] font-semibold text-foreground">
                                {it.pallet_id}
                              </span>
                              <span className="rounded border border-border bg-muted px-1 py-0.5 font-mono text-[9.5px] font-semibold text-muted-foreground">
                                {it.slot_code}
                              </span>
                              {pal?.is_q_prime && (
                                <span className="inline-flex items-center gap-0.5 font-mono text-[9.5px] font-bold text-[var(--brand-gold)]">
                                  <RiVipCrownFill className="h-3 w-3" aria-hidden="true" />
                                  <span>Q-PRIME</span>
                                </span>
                              )}
                            </div>
                            <p className="truncate text-[11px] text-muted-foreground">
                              {pal ? `${pal.display_name} · ${pal.destination_icao}` : `Manifest item #${it.id}`}
                              {pal?.max_landing_fpm ? ` · Limit -${pal.max_landing_fpm} fpm` : ""}
                            </p>
                          </div>
                          <span
                            className={cn(
                              "shrink-0 rounded-md border px-1.5 py-0.5 font-mono text-[9.5px] font-bold",
                              TONE_BADGE[tagTone],
                            )}
                          >
                            {tagText}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-border bg-muted/35 px-5 py-3">
          <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <RiShieldCheckLine className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{footerNote}</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void onRefresh()}
              disabled={isRefreshing}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 text-xs font-semibold text-foreground transition-colors hover:bg-muted disabled:opacity-50"
            >
              <RiRefreshLine
                className={cn("h-3.5 w-3.5", isRefreshing && "animate-spin")}
                aria-hidden="true"
              />
              <span>Check Again</span>
            </button>

            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="inline-flex h-8 items-center rounded-lg border border-border bg-muted px-3 text-xs font-semibold text-foreground transition-colors hover:bg-muted/80"
            >
              Close
            </button>

            {isRejected && onRefilePirep ? (
              <button
                type="button"
                data-testid="dialog-refile-pirep-btn"
                onClick={() => {
                  onOpenChange(false);
                  onRefilePirep();
                }}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-destructive px-3 text-xs font-semibold text-destructive-foreground transition-colors hover:opacity-90"
              >
                <RiRefreshLine className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Re-file PIREP</span>
              </button>
            ) : isApproved && onGoToUnloadBay ? (
              <button
                type="button"
                data-testid="goto-unload-bay-btn"
                onClick={() => {
                  onOpenChange(false);
                  onGoToUnloadBay();
                }}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground transition-colors hover:bg-[var(--brand-dark)]"
              >
                <RiBox3Line className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Go to Unload Bay ({manifest.destination_icao})</span>
              </button>
            ) : null}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
