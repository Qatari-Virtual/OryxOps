import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  RiArrowLeftLine,
  RiCheckLine,
  RiDeleteBinLine,
  RiDownloadLine,
  RiExternalLinkLine,
  RiFileCopyLine,
  RiFlightTakeoffLine,
  RiMapPin2Line,
} from "@remixicon/react";
import { HoldToConfirmButton } from "@/components/kokonut/hold-to-confirm";
import { Page, Section, Stat } from "@/components/layout/Page";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { VipConvoyBadge } from "@/components/vip/VipConvoyBadge";
import { VipFeedbackCard } from "@/components/vip/VipFeedbackCard";
import { VipFuelStopDialog } from "@/components/vip/VipFuelStopDialog";
import { VipPirepDialog } from "@/components/vip/VipPirepDialog";
import {
  useCancelVipAssignmentMutation,
  useDepartVipAssignmentMutation,
  useGetVipAssignmentQuery,
  useGetVipBoardQuery,
  useRemoveVipFuelStopMutation,
} from "@/store/api/vipApi";

function SmoothnessRing({
  score,
  fpm,
}: {
  score: number | null | undefined;
  fpm: number | null | undefined;
}) {
  const max = 5;
  const percent = score == null ? 0 : Math.min(100, Math.max(0, (score / max) * 100));
  return (
    <div className="flex flex-col items-center gap-1">
      <div
        role="progressbar"
        aria-label="Royal Smoothness Score"
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={score ?? undefined}
        className="relative size-16"
      >
        <svg viewBox="0 0 36 36" className="size-full -rotate-90" aria-hidden="true">
          <circle cx="18" cy="18" r="16" fill="none" strokeWidth="3" className="stroke-muted" />
          {percent > 0 && (
            <circle
              cx="18"
              cy="18"
              r="16"
              fill="none"
              strokeWidth="3"
              strokeLinecap="round"
              pathLength="100"
              strokeDasharray={`${percent} 100`}
              className="stroke-[#C5A059]"
            />
          )}
        </svg>
        <span className="absolute inset-0 flex items-center justify-center text-sm font-bold tabular-nums text-foreground">
          {score != null ? score.toFixed(1) : "—"}
        </span>
      </div>
      <span className="text-xs text-muted-foreground tabular-nums">
        {fpm != null ? `${fpm} fpm` : "Smoothness"}
      </span>
    </div>
  );
}

export default function VipAssignmentCenter() {
  const { assignmentId } = useParams();
  const id = Number(assignmentId);
  const navigate = useNavigate();

  const { data: assignment, isLoading, isError, refetch } = useGetVipAssignmentQuery(id, {
    skip: !Number.isFinite(id),
  });
  const { data: board } = useGetVipBoardQuery();
  const [depart, { isLoading: departing }] = useDepartVipAssignmentMutation();
  const [cancel, { isLoading: cancelling }] = useCancelVipAssignmentMutation();
  const [removeFuelStop] = useRemoveVipFuelStopMutation();

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  const handleDownloadPdf = async () => {
    setActionErr(null);
    setDownloadingPdf(true);
    try {
      const token = localStorage.getItem("token");
      const base = import.meta.env.VITE_API_URL || "/api";
      const resp = await fetch(`${base}/vip/assignments/${id}/briefing.pdf`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!resp.ok) throw new Error("PDF download failed");
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `vip-briefing-${assignment?.flight_number || id}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setActionErr("Could not download briefing PDF.");
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleCopy = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(label);
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // Clipboard API unavailable
    }
  };

  const handleDepart = async () => {
    setActionErr(null);
    try {
      await depart(id).unwrap();
    } catch (err: unknown) {
      setActionErr((err as { data?: { detail?: string } })?.data?.detail || "Could not depart.");
    }
  };

  const handleCancel = async () => {
    setActionErr(null);
    try {
      await cancel(id).unwrap();
      navigate("/vip");
    } catch (err: unknown) {
      setActionErr((err as { data?: { detail?: string } })?.data?.detail || "Could not cancel.");
    }
  };

  const handleRemoveStop = async (legId: number) => {
    setActionErr(null);
    try {
      await removeFuelStop({ assignmentId: id, legId }).unwrap();
    } catch (err: unknown) {
      setActionErr(
        (err as { data?: { detail?: string } })?.data?.detail || "Could not remove fuel stop.",
      );
    }
  };

  if (isLoading) {
    return (
      <Page title="VIP Mission">
        <Skeleton className="h-32 w-full rounded-2xl" />
        <Skeleton className="h-56 w-full rounded-2xl" />
      </Page>
    );
  }

  if (isError || !assignment) {
    return (
      <Page title="VIP Mission">
        <div className="flex items-center gap-3 text-sm">
          <span className="text-muted-foreground">Could not load mission.</span>
          <button
            type="button"
            onClick={() => refetch()}
            className="font-semibold text-primary underline"
          >
            Retry
          </button>
        </div>
      </Page>
    );
  }

  const nextPendingLeg = assignment.legs.find((l) => l.status === "PENDING");
  const isOpen = !["COMPLETED", "CANCELLED", "EXPIRED"].includes(assignment.status);

  return (
    <Page
      title={assignment.flight_number}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/vip" className={buttonVariants({ variant: "outline", size: "sm" })}>
            <RiArrowLeftLine className="mr-1.5 h-4 w-4" aria-hidden="true" />
            Back
          </Link>
          <Button
            variant="outline"
            size="sm"
            onClick={handleDownloadPdf}
            disabled={downloadingPdf}
          >
            <RiDownloadLine className="mr-1.5 h-4 w-4" aria-hidden="true" />
            {downloadingPdf ? "PDF..." : "Briefing PDF"}
          </Button>
          {assignment.simbrief_url && (
            <a
              href={assignment.simbrief_url}
              target="_blank"
              rel="noreferrer"
              className={buttonVariants({ size: "sm" })}
            >
              Open in SimBrief
              <RiExternalLinkLine className="ml-1.5 h-4 w-4" aria-hidden="true" />
            </a>
          )}
        </div>
      }
    >
      {actionErr && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {actionErr}
        </p>
      )}

      <Card className="grid grid-cols-2 items-center gap-4 p-4 sm:grid-cols-4">
        <Stat label="Aircraft" value={assignment.type_icao} note={assignment.mode} />
        <Stat
          label="Progress"
          value={`${assignment.completed_legs} / ${assignment.total_legs}`}
          note="legs"
        />
        <Stat label="Distance" value={`${assignment.total_nm.toLocaleString()} NM`} />
        <div className="flex justify-center sm:justify-end">
          <SmoothnessRing
            score={assignment.smoothness_score}
            fpm={assignment.avg_landing_fpm}
          />
        </div>
      </Card>

      <Section title="Trip Dossier">
        <Card className="space-y-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5">
              <p className="text-sm font-semibold text-foreground">
                {assignment.contract?.title || assignment.flight_number}
              </p>
              <p className="text-sm text-muted-foreground">{assignment.callsign_used}</p>
            </div>
            {assignment.contract && <VipConvoyBadge role={assignment.contract.convoy_role} />}
          </div>
          {assignment.contract?.briefing_text && (
            <p className="text-sm text-muted-foreground">{assignment.contract.briefing_text}</p>
          )}
          <div className="flex flex-wrap gap-2 pt-1">
            <Button
              size="sm"
              variant="outline"
              onClick={() => handleCopy("flt", assignment.flight_number)}
            >
              {copiedKey === "flt" ? (
                <RiCheckLine className="mr-1.5 h-4 w-4 text-emerald-700" aria-hidden="true" />
              ) : (
                <RiFileCopyLine className="mr-1.5 h-4 w-4" aria-hidden="true" />
              )}
              Copy Flight #
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => handleCopy("cs", assignment.callsign_used)}
            >
              {copiedKey === "cs" ? (
                <RiCheckLine className="mr-1.5 h-4 w-4 text-emerald-700" aria-hidden="true" />
              ) : (
                <RiFileCopyLine className="mr-1.5 h-4 w-4" aria-hidden="true" />
              )}
              Copy Callsign
            </Button>
          </div>
        </Card>
      </Section>

      <Section title="Flight Legs" note={`${assignment.legs.length} leg(s)`}>
        <Card className="divide-y divide-border px-4">
          {assignment.legs.map((leg) => (
            <div
              key={leg.id}
              className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="space-y-0.5">
                <p className="text-sm font-bold tabular-nums text-foreground">
                  Leg {leg.leg_number}: {leg.origin_icao} → {leg.destination_icao}
                  <span className="ml-2 font-normal text-muted-foreground">
                    {leg.distance_nm.toLocaleString()} NM
                  </span>
                  {leg.is_fuel_stop && (
                    <span className="ml-2 text-xs font-semibold text-amber-600 dark:text-amber-400">
                      Fuel Stop
                    </span>
                  )}
                </p>
                {leg.fbo_stand_note && (
                  <p className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                    <RiMapPin2Line className="h-3.5 w-3.5" aria-hidden="true" />
                    {leg.fbo_stand_note}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {leg.status === "IN_FLIGHT" && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    <RiFlightTakeoffLine className="h-3.5 w-3.5" aria-hidden="true" />
                    Airborne
                  </span>
                )}
                {leg.status === "COMPLETED" && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    <RiCheckLine className="h-3.5 w-3.5" aria-hidden="true" />
                    Completed
                  </span>
                )}
                {(leg.status === "IN_FLIGHT" || leg.status === "AWAITING_PIREP") && (
                  <VipPirepDialog assignmentId={assignment.id} leg={leg} />
                )}
                {leg.status === "PENDING" && board?.tech_stops && (
                  <VipFuelStopDialog
                    assignmentId={assignment.id}
                    leg={leg}
                    techStops={board.tech_stops}
                  />
                )}
                {leg.is_fuel_stop && leg.status === "PENDING" && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleRemoveStop(leg.id)}
                    aria-label="Remove fuel stop"
                  >
                    <RiDeleteBinLine className="h-4 w-4 text-destructive" aria-hidden="true" />
                  </Button>
                )}
              </div>
            </div>
          ))}
        </Card>
      </Section>

      {assignment.status === "COMPLETED" && (
        <Section title="Quick Feedback">
          <VipFeedbackCard
            assignmentId={assignment.id}
            usedFuelStop={assignment.legs.some((l) => l.is_fuel_stop)}
          />
        </Section>
      )}

      {isOpen && (
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <HoldToConfirmButton
            onConfirm={handleCancel}
            disabled={cancelling}
            className="h-9 rounded-xl border border-destructive/40 px-4 text-sm font-medium text-destructive hover:bg-destructive/10"
          >
            Hold to Cancel Mission
          </HoldToConfirmButton>
          {nextPendingLeg && (
            <Button onClick={handleDepart} disabled={departing}>
              <RiFlightTakeoffLine className="mr-1.5 h-4 w-4" aria-hidden="true" />
              {departing ? "Departing..." : `Depart Leg ${nextPendingLeg.leg_number}`}
            </Button>
          )}
        </div>
      )}
    </Page>
  );
}
