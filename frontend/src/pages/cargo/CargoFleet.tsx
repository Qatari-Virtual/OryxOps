import * as React from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  RiAlertLine,
  RiArrowRightLine,
  RiBox3Line,
  RiFlightTakeoffLine,
  RiGitMergeLine,
  RiMapPin2Line,
  RiPlaneLine,
  RiRadarLine,
  RiRouteLine,
  RiServerLine,
  RiTimeLine,
  RiVerifiedBadgeFill,
} from "@remixicon/react";

import { ShimmerInput } from "@/components/kokonut/shimmer-input";
import { aircraftPhoto } from "@/components/ops/FlightAssignment";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusPill, type FlightStatus } from "@/components/ui/status-pill";
import { getCargoAirportMeta, getCargoFlagUrl } from "@/lib/cargoAirports";
import { cn } from "@/lib/utils";
import {
  useClaimCargoFleetMutation,
  useClaimOpenCargoLegMutation,
  useGetCargoDeckQuery,
  useGetCargoReputationQuery,
  useListCargoFleetQuery,
  useListOpenCargoLegsQuery,
} from "@/store/api/cargoApi";
import { useAppSelector } from "@/store/hooks";
import type { CargoFleetOut } from "@/types/cargo";

function matchesSearch(frame: CargoFleetOut, needle: string): boolean {
  if (!needle) return true;
  return [
    frame.registration,
    frame.type_icao,
    frame.current_icao,
    frame.mode,
    frame.status,
    frame.live_status?.callsign,
    frame.live_status?.pilot_username,
  ].some((v) => v?.toLowerCase().includes(needle));
}

function statusPillFor(frame: CargoFleetOut): {
  status: FlightStatus;
  label: string;
} {
  if (frame.live_status?.is_stopped) return { status: "stopped", label: "STOPPED" };
  if (frame.status === "IN_FLIGHT") return { status: "airborne", label: "IN FLIGHT" };
  if (frame.status === "CLAIMED") return { status: "tod", label: "CLAIMED" };
  if (frame.status === "MAINTENANCE") return { status: "stopped", label: "MAINT" };
  return { status: "parked", label: "READY" };
}

function formatClaimExpiry(iso: string | null): string | null {
  if (!iso) return null;
  const diffMs = new Date(iso).getTime() - Date.now();
  if (diffMs <= 0) return "Expired";
  const mins = Math.floor(diffMs / 60000);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}h ${String(m).padStart(2, "0")}m left`;
}

function claimErrorMessage(error: unknown): string {
  const { status, data } = error as { status?: unknown; data?: { detail?: unknown } };
  if (status === 409) return "Another pilot claimed this freighter first.";
  return typeof data?.detail === "string"
    ? data.detail
    : "Could not claim this aircraft. Try again shortly.";
}

function FleetRowSkeleton() {
  return (
    <Card className="flex items-center justify-between gap-4 p-4">
      <div className="flex items-center gap-4">
        <Skeleton className="h-16 w-28 rounded-lg" />
        <div className="space-y-2">
          <Skeleton className="h-6 w-32" />
          <Skeleton className="h-4 w-48" />
        </div>
      </div>
      <Skeleton className="h-9 w-28 rounded-lg" />
    </Card>
  );
}

function ActiveCargoFlightCard({ frame }: { frame: CargoFleetOut }) {
  const { data: deck } = useGetCargoDeckQuery(frame.id);
  const manifest = deck?.manifest;

  if (!manifest) {
    if (frame.status !== "CLAIMED") return null;
    return (
      <Card
        data-testid={`active-cargo-claim-${frame.id}`}
        className="flex flex-col gap-3 border-primary/35 bg-card p-3.5 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <RiRouteLine size={15} className="text-primary" aria-hidden="true" />
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Claimed Aircraft
            </span>
            <Badge variant="outline" className="font-mono text-[10px]">
              {frame.registration} &middot; {frame.current_icao}
            </Badge>
            <Badge variant="tod" className="font-mono text-[10px]">
              READY TO LOAD
            </Badge>
          </div>
          <p className="font-mono text-xs font-semibold text-foreground">
            0 pallets loaded &middot; Open Load Bay to start loading
          </p>
        </div>
        <Link
          to={`/cargo/dispatch/${frame.id}`}
          className={cn(
            buttonVariants({ variant: "default", size: "sm" }),
            "gap-1.5 bg-primary text-primary-foreground hover:bg-[var(--brand-dark)]",
          )}
        >
          <span>Resume Loading</span>
          <RiArrowRightLine size={15} aria-hidden="true" />
        </Link>
      </Card>
    );
  }

  if (
    manifest.status !== "LOADING" &&
    manifest.status !== "IN_FLIGHT" &&
    manifest.status !== "AWAITING_PIREP"
  ) {
    return null;
  }

  const destLabel =
    manifest.status === "LOADING" && manifest.destination_icao === manifest.origin_icao
      ? "TBD"
      : manifest.destination_icao;

  const displayPallets =
    manifest.status === "LOADING"
      ? (deck?.loaded_pallets.length ?? manifest.total_pallets)
      : manifest.total_pallets;
  const displayWeightKg =
    manifest.status === "LOADING"
      ? (deck?.total_weight_kg ?? manifest.total_weight_kg)
      : manifest.total_weight_kg;

  return (
    <Card
      data-testid={`active-cargo-flight-${manifest.id}`}
      className="flex flex-col gap-3 border-primary/35 bg-card p-3.5 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="space-y-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <RiRouteLine size={15} className="text-primary" aria-hidden="true" />
          <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            My Active Cargo Flight
          </span>
          <Badge variant="outline" className="font-mono text-[10px]">
            {frame.registration}
          </Badge>
          <Badge
            variant={manifest.status === "LOADING" ? "tod" : "airborne"}
            className="font-mono text-[10px]"
          >
            {manifest.status}
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 font-mono text-sm font-bold text-foreground">
          <span>
            {manifest.origin_icao} &rarr; {destLabel}
          </span>
          <span className="text-xs font-normal text-muted-foreground tabular-nums">
            {displayPallets} {displayPallets === 1 ? "pallet" : "pallets"} &middot;{" "}
            {displayWeightKg.toLocaleString("en-US")} kg
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {manifest.status === "LOADING" && (
          <Link
            to={`/cargo/dispatch/${frame.id}`}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            Edit Load Bay
          </Link>
        )}
        <Link
          to={`/cargo/flights/${manifest.id}`}
          className={cn(
            buttonVariants({ variant: "default", size: "sm" }),
            "gap-1.5 bg-primary text-primary-foreground hover:bg-[var(--brand-dark)]",
          )}
        >
          <RiFlightTakeoffLine size={15} aria-hidden="true" />
          <span>Open Dispatch Center</span>
        </Link>
      </div>
    </Card>
  );
}

interface FleetRowCardProps {
  frame: CargoFleetOut;
  selected: boolean;
  isMine: boolean;
  isClaiming: boolean;
  photo?: string;
  onSelect: () => void;
  onClaim: () => void;
  onOpenDeck: () => void;
}

function FleetRowCard({
  frame,
  selected,
  isMine,
  isClaiming,
  photo,
  onSelect,
  onClaim,
  onOpenDeck,
}: FleetRowCardProps) {
  const { data: deck } = useGetCargoDeckQuery(frame.id);
  const pill = statusPillFor(frame);
  const expiry = formatClaimExpiry(frame.claim_expires_at);
  const meta = getCargoAirportMeta(frame.current_icao);
  const flagUrl = getCargoFlagUrl(frame.current_icao);
  const isLive = frame.mode === "LIVE";

  const totalSlots =
    (frame.profile?.main_deck_slots ?? 27) + (frame.profile?.lower_deck_slots ?? 10);
  const usedSlots = deck
    ? deck.loaded_pallets.reduce((sum, p) => sum + Math.max(1, p.slots_required || 1), 0)
    : 0;
  const loadedWeightTons = deck ? (deck.total_weight_kg / 1000).toFixed(1) : null;
  const inFlightManifestId =
    frame.status === "IN_FLIGHT" && deck?.manifest?.id ? deck.manifest.id : null;

  return (
    <div
      data-testid={`fleet-row-${frame.registration}`}
      onClick={onSelect}
      className={cn(
        "group flex cursor-pointer flex-col justify-between gap-4 rounded-xl border bg-card p-4 transition-all sm:flex-row sm:items-center",
        isLive && selected
          ? "border-2 border-[var(--status-radar)] bg-[var(--status-radar)]/[0.04] shadow-sm"
          : isLive
            ? "border-[var(--status-radar)]/45 hover:border-[var(--status-radar)]"
            : selected
              ? "border-2 border-primary/70 bg-primary/[0.03] shadow-sm"
              : "border-border hover:border-primary/40 hover:bg-muted/30",
      )}
    >
      <div className="flex min-w-0 items-center gap-4">
        <div
          className={cn(
            "flex h-16 w-28 shrink-0 items-center justify-center rounded-lg px-2 py-1",
            isLive ? "bg-[var(--status-radar)]/10" : "bg-muted/70",
          )}
        >
          {photo ? (
            <img
              src={photo}
              alt={frame.registration}
              className="h-full w-full object-contain drop-shadow-sm transition-transform duration-150 group-hover:scale-[1.04]"
            />
          ) : (
            <RiPlaneLine size={24} className="text-muted-foreground" aria-hidden="true" />
          )}
        </div>

        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xl font-extrabold leading-none tracking-tight text-foreground tabular-nums">
              {frame.registration}
            </span>
            <Badge
              variant={isLive ? "radar" : "outline"}
              className="font-mono text-[10px] font-bold"
            >
              {frame.mode}
            </Badge>
            <StatusPill status={pill.status} label={pill.label} />
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs text-muted-foreground tabular-nums">
            <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
              {flagUrl && (
                <img
                  src={flagUrl}
                  alt={frame.current_icao}
                  className="h-3 w-4 rounded-[2px] object-cover ring-1 ring-foreground/15"
                />
              )}
              <span>{frame.current_icao}</span>
              {meta?.city && (
                <span className="font-sans text-[11px] font-normal text-muted-foreground">
                  &middot; {meta.city}
                </span>
              )}
            </span>

            {frame.live_status?.state && (
              <span className="text-[11px] text-muted-foreground">
                {frame.live_status.state.replace(/_/g, " ")}
              </span>
            )}

            <span>
              {usedSlots} / {totalSlots} slots
              {loadedWeightTons && usedSlots > 0 ? ` · ${loadedWeightTons} t` : ""}
            </span>

            {expiry && frame.status === "CLAIMED" && (
              <span className="inline-flex items-center gap-1 text-[var(--status-tod)]">
                <RiTimeLine size={12} aria-hidden="true" />
                <span>{expiry}</span>
              </span>
            )}
          </div>

          {frame.live_status?.pilot_username && (
            <p className="truncate text-[11px] text-muted-foreground">
              Pilot:{" "}
              <span className="font-semibold text-foreground">
                {frame.live_status.pilot_username}
              </span>
              {frame.live_status.callsign ? ` (${frame.live_status.callsign})` : ""}
            </p>
          )}
        </div>
      </div>

      <div
        className="flex shrink-0 items-center gap-2"
        onClick={(e) => e.stopPropagation()}
      >
        {frame.status === "READY" ? (
          <Button
            type="button"
            size="sm"
            loading={isClaiming}
            onClick={onClaim}
            className="gap-1.5 bg-primary px-4 text-primary-foreground hover:bg-[var(--brand-dark)]"
          >
            <span>Claim &amp; Load</span>
            <RiArrowRightLine size={15} aria-hidden="true" />
          </Button>
        ) : isMine && frame.status === "IN_FLIGHT" ? (
          <Link
            to={inFlightManifestId ? `/cargo/flights/${inFlightManifestId}` : `/cargo/dispatch/${frame.id}`}
            className={cn(
              buttonVariants({ variant: "default", size: "sm" }),
              "gap-1.5 bg-primary px-4 text-primary-foreground hover:bg-[var(--brand-dark)]",
            )}
          >
            <span>Open Dispatch</span>
            <RiArrowRightLine size={15} aria-hidden="true" />
          </Link>
        ) : isMine ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onOpenDeck}
            className="gap-1.5 border-border bg-muted/40 px-4 hover:border-primary/50 hover:bg-primary hover:text-primary-foreground"
          >
            <span>Open Deck</span>
            <RiArrowRightLine size={15} aria-hidden="true" />
          </Button>
        ) : (
          <Button type="button" variant="outline" size="sm" disabled className="px-4">
            {frame.status === "IN_FLIGHT" ? "In Flight" : "Unavailable"}
          </Button>
        )}
      </div>
    </div>
  );
}

function CargoReputationCard() {
  const { data: rep, isLoading } = useGetCargoReputationQuery();

  const scoreText =
    rep?.airline_reputation != null ? rep.airline_reputation.toFixed(2) : "—";
  const landingScore = rep?.avg_landing_score ?? null;
  const timeScore = rep?.avg_time_score ?? null;
  const landingPct = landingScore != null ? Math.round((landingScore / 2.5) * 100) : 0;
  const timePct = timeScore != null ? Math.round((timeScore / 2.5) * 100) : 0;
  const overallPassRate =
    rep && rep.time_total_count + rep.landing_total_count > 0
      ? (
          ((rep.time_pass_count + rep.landing_pass_count) /
            (rep.time_total_count + rep.landing_total_count)) *
          100
        ).toFixed(1)
      : null;

  return (
    <Card
      data-testid="cargo-reputation-card"
      className="space-y-4 border-border bg-card p-5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <RiVerifiedBadgeFill
            size={18}
            className="text-[var(--brand-gold)]"
            aria-hidden="true"
          />
          <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            Cargo Reputation
          </span>
        </div>
        <Badge variant="gold" className="font-mono text-[9.5px] font-bold">
          Q-PRIME {rep?.qprime_sla_days ?? 3}D &middot; STD {rep?.standard_sla_days ?? 7}D
        </Badge>
      </div>

      {isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-9 w-36" />
          <Skeleton className="h-2 w-full rounded-full" />
          <Skeleton className="h-2 w-full rounded-full" />
        </div>
      ) : (
        <>
          <div className="flex items-baseline justify-between gap-2">
            <div className="flex items-baseline gap-1.5">
              <span className="font-mono text-4xl font-extrabold leading-none tracking-tight text-foreground tabular-nums">
                {scoreText}
              </span>
              <span className="font-mono text-sm font-medium text-muted-foreground tabular-nums">
                / 5.00
              </span>
            </div>
            {overallPassRate != null ? (
              <span className="font-mono text-xs font-semibold text-[var(--status-airborne)] tabular-nums">
                {overallPassRate}% pass
              </span>
            ) : (
              <span className="font-mono text-[11px] text-muted-foreground">
                {rep?.scored_manifests ?? 0} scored
              </span>
            )}
          </div>

          <div className="space-y-3 border-t border-border pt-3">
            {/* Landing Rate */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-muted-foreground">
                  Landing Rate
                  {rep?.landing_pass_rate != null ? ` (${rep.landing_pass_rate}%)` : ""}
                </span>
                <span className="font-mono font-semibold text-[var(--status-airborne)] tabular-nums">
                  {landingScore != null ? `${landingScore.toFixed(2)} / 2.50` : "— / 2.50"}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-[var(--status-airborne)] transition-all"
                  style={{ width: `${landingPct}%` }}
                />
              </div>
            </div>

            {/* On-Time SLA */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-muted-foreground">
                  On-Time SLA
                  {rep?.time_pass_rate != null ? ` (${rep.time_pass_rate}%)` : ""}
                </span>
                <span className="font-mono font-semibold text-[var(--brand-gold)] tabular-nums">
                  {timeScore != null ? `${timeScore.toFixed(2)} / 2.50` : "— / 2.50"}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-[var(--brand-gold)] transition-all"
                  style={{ width: `${timePct}%` }}
                />
              </div>
            </div>
          </div>

          <p className="font-mono text-[10.5px] text-muted-foreground">
            {rep?.scored_manifests ?? 0} of {rep?.completed_manifests ?? 0} completed flights scored
          </p>
        </>
      )}
    </Card>
  );
}

interface SelectedAirframeInspectorProps {
  frame: CargoFleetOut | null;
  isMine: boolean;
  isClaiming: boolean;
  photo?: string;
  onClaim: (frame: CargoFleetOut) => void;
  onNavigate: (path: string) => void;
}

function SelectedAirframeInspector({
  frame,
  isMine,
  isClaiming,
  photo,
  onClaim,
  onNavigate,
}: SelectedAirframeInspectorProps) {
  const { data: deck } = useGetCargoDeckQuery(frame?.id ?? 0, { skip: !frame });

  if (!frame) {
    return (
      <Card className="border-border bg-card p-6 text-center">
        <RiPlaneLine size={28} className="mx-auto mb-2 text-muted-foreground" aria-hidden="true" />
        <p className="text-sm font-semibold text-foreground">Select an airframe</p>
        <p className="mt-1 text-xs text-muted-foreground">
          Click any LIVE or VIRTUAL aircraft to inspect its load and status.
        </p>
      </Card>
    );
  }

  const pill = statusPillFor(frame);
  const expiry = formatClaimExpiry(frame.claim_expires_at);
  const isLive = frame.mode === "LIVE";
  const totalSlots =
    (frame.profile?.main_deck_slots ?? 27) + (frame.profile?.lower_deck_slots ?? 10);
  const usedSlots = deck
    ? deck.loaded_pallets.reduce((sum, p) => sum + Math.max(1, p.slots_required || 1), 0)
    : 0;
  const capacityPct = totalSlots > 0 ? Math.min(100, Math.round((usedSlots / totalSlots) * 100)) : 0;
  const weightTons = deck ? (deck.total_weight_kg / 1000).toFixed(1) : "0.0";
  const manifest = deck?.manifest;
  const destLabel =
    manifest && manifest.status === "LOADING" && manifest.destination_icao === manifest.origin_icao
      ? "TBD"
      : manifest?.destination_icao;

  return (
    <Card
      data-testid="selected-airframe-inspector"
      className="space-y-4 border-border bg-card p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
            Selected Airframe
          </span>
          <div className="mt-0.5 flex flex-wrap items-center gap-2">
            <h3 className="font-mono text-2xl font-extrabold leading-none tracking-tight text-foreground tabular-nums">
              {frame.registration}
            </h3>
            <Badge
              variant={isLive ? "radar" : "outline"}
              className="font-mono text-[10px] font-bold"
            >
              {frame.mode}
            </Badge>
          </div>
        </div>
        <StatusPill status={pill.status} label={pill.label} />
      </div>

      <div className="flex h-28 items-center justify-center rounded-xl bg-muted/50 px-3">
        {photo ? (
          <img
            src={photo}
            alt={frame.profile?.display_name ?? frame.type_icao}
            className="max-h-24 w-auto object-contain drop-shadow-md"
          />
        ) : (
          <RiPlaneLine size={36} className="text-muted-foreground" aria-hidden="true" />
        )}
      </div>

      <div className="space-y-2.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">Location</span>
          <span className="inline-flex items-center gap-1 font-mono font-semibold text-foreground">
            <RiMapPin2Line size={13} aria-hidden="true" />
            {frame.current_icao}
            {frame.live_status?.state
              ? ` · ${frame.live_status.state.replace(/_/g, " ")}`
              : ""}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">Assignment</span>
          <span className="font-mono font-semibold text-foreground">
            {manifest ? `${manifest.origin_icao} → ${destLabel} (${manifest.status})` : "Unassigned"}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">Claim Window</span>
          <span className="font-mono font-semibold text-[var(--brand-gold)]">
            {frame.status === "CLAIMED" && expiry ? expiry : frame.status === "READY" ? "Available" : frame.status}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">Deck Capacity</span>
          <span className="font-mono font-semibold text-foreground tabular-nums">
            {usedSlots} / {totalSlots} slots &middot; {weightTons} t
          </span>
        </div>

        <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full bg-primary transition-all"
            style={{ width: `${capacityPct}%` }}
          />
        </div>

        {frame.live_status?.pilot_username && (
          <p className="text-[11px] text-muted-foreground">
            IF Live Pilot:{" "}
            <span className="font-semibold text-foreground">
              {frame.live_status.pilot_username}
            </span>
            {frame.live_status.callsign ? ` (${frame.live_status.callsign})` : ""}
          </p>
        )}
      </div>

      <div className="border-t border-border pt-3">
        {frame.status === "READY" ? (
          <Button
            type="button"
            className="w-full gap-2 bg-primary text-primary-foreground hover:bg-[var(--brand-dark)]"
            loading={isClaiming}
            onClick={() => onClaim(frame)}
          >
            <span>Claim &amp; Load</span>
            <RiArrowRightLine size={16} aria-hidden="true" />
          </Button>
        ) : isMine && frame.status === "IN_FLIGHT" ? (
          <Button
            type="button"
            className="w-full gap-2 bg-primary text-primary-foreground hover:bg-[var(--brand-dark)]"
            onClick={() =>
              onNavigate(
                manifest?.id ? `/cargo/flights/${manifest.id}` : `/cargo/dispatch/${frame.id}`,
              )
            }
          >
            <RiFlightTakeoffLine size={16} aria-hidden="true" />
            <span>Open Dispatch Center</span>
          </Button>
        ) : isMine ? (
          <Button
            type="button"
            className="w-full gap-2 bg-primary text-primary-foreground hover:bg-[var(--brand-dark)]"
            onClick={() => onNavigate(`/cargo/dispatch/${frame.id}`)}
          >
            <RiBox3Line size={16} aria-hidden="true" />
            <span>Open Deck</span>
          </Button>
        ) : (
          <Button type="button" variant="outline" className="w-full" disabled>
            {frame.status === "IN_FLIGHT" ? "In Flight" : "Unavailable"}
          </Button>
        )}
      </div>
    </Card>
  );
}

export default function CargoFleet() {
  const navigate = useNavigate();
  const currentPilotId = useAppSelector((state) => state.auth.user?.id);
  const { data: fleet = [], isLoading, isError, refetch } = useListCargoFleetQuery();
  const { data: openLegs = [], refetch: refetchOpenLegs } = useListOpenCargoLegsQuery();
  const [claimCargoFleet, { isLoading: isClaiming }] = useClaimCargoFleetMutation();
  const [claimOpenCargoLeg, { isLoading: isClaimingLeg }] = useClaimOpenCargoLegMutation();
  const [claimingLegId, setClaimingLegId] = React.useState<number | null>(null);
  const [claimingId, setClaimingId] = React.useState<number | null>(null);
  const [selectedId, setSelectedId] = React.useState<number | null>(null);
  const [search, setSearch] = React.useState("");
  const [actionError, setActionError] = React.useState<string | null>(null);

  const needle = search.trim().toLowerCase();
  const filteredFleet = React.useMemo(
    () => fleet.filter((f) => matchesSearch(f, needle)),
    [fleet, needle],
  );
  const liveFrames = React.useMemo(
    () => filteredFleet.filter((f) => f.mode === "LIVE"),
    [filteredFleet],
  );
  const virtualFrames = React.useMemo(
    () => filteredFleet.filter((f) => f.mode !== "LIVE"),
    [filteredFleet],
  );

  const myActiveFrames = React.useMemo(
    () =>
      fleet.filter(
        (frame) =>
          currentPilotId != null &&
          (frame.claimed_by_pilot_id === currentPilotId ||
            frame.claimed_by_copilot_id === currentPilotId) &&
          (frame.status === "CLAIMED" || frame.status === "IN_FLIGHT"),
      ),
    [fleet, currentPilotId],
  );

  const selectedFrame = React.useMemo(() => {
    if (selectedId != null) {
      const found = fleet.find((f) => f.id === selectedId);
      if (found) return found;
    }
    return liveFrames[0] ?? myActiveFrames[0] ?? virtualFrames[0] ?? fleet[0] ?? null;
  }, [selectedId, fleet, liveFrames, myActiveFrames, virtualFrames]);

  const photo = aircraftPhoto("B77F", "Qatar");

  const handleClaim = async (frame: CargoFleetOut) => {
    setActionError(null);
    setClaimingId(frame.id);
    try {
      await claimCargoFleet({ fleetId: frame.id }).unwrap();
      navigate(`/cargo/dispatch/${frame.id}`);
    } catch (err) {
      setActionError(claimErrorMessage(err));
    } finally {
      setClaimingId(null);
    }
  };

  const handleClaimOpenLeg = async (manifestId: number) => {
    setActionError(null);
    setClaimingLegId(manifestId);
    try {
      await claimOpenCargoLeg(manifestId).unwrap();
      void refetchOpenLegs();
      navigate(`/cargo/flights/${manifestId}`);
    } catch (err) {
      setActionError(claimErrorMessage(err));
    } finally {
      setClaimingLegId(null);
    }
  };

  const isFrameMine = (frame: CargoFleetOut | null) =>
    Boolean(
      frame &&
        currentPilotId != null &&
        (frame.claimed_by_pilot_id === currentPilotId ||
          frame.claimed_by_copilot_id === currentPilotId),
    );

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
      {/* Bold Prominent Header (no clutter subtitle per Stitch comment) */}
      <section className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-4">
          <img
            src="/assets/cargo/QRV_Cargo_Logo.webp"
            alt="Qatari Virtual Cargo"
            className="h-16 w-auto shrink-0 object-contain dark:hidden sm:h-20"
          />
          <img
            src="/assets/cargo/QRV_Cargo_Logo_White.webp"
            alt="Qatari Virtual Cargo"
            className="hidden h-16 w-auto shrink-0 object-contain dark:block sm:h-20"
          />
          <h1 className="text-4xl font-black tracking-tight text-foreground sm:text-5xl">
            Cargo Fleet
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-3 lg:flex-nowrap">
          <div className="w-full sm:w-64">
            <ShimmerInput
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onClear={() => setSearch("")}
              placeholder="Filter reg or ICAO..."
              aria-label="Search cargo fleet"
            />
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() => navigate("/cargo/warehouse")}
            className="shrink-0 gap-2"
          >
            <RiBox3Line size={16} aria-hidden="true" />
            <span>Browse Warehouse</span>
          </Button>
        </div>
      </section>

      {actionError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <RiAlertLine size={16} className="shrink-0" aria-hidden="true" />
          <span>{actionError}</span>
        </div>
      )}

      {/* Master-Detail Split Layout: 8 cols Fleet Ops + 4 cols Reputation & Inspector */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* Left Main Operations Column */}
        <div className="space-y-6 lg:col-span-8">
          {/* Active Cargo Flights Quick Strip */}
          {myActiveFrames.length > 0 && (
            <section aria-label="My Active Cargo Flights" className="space-y-2.5">
              {myActiveFrames.map((frame) => (
                <ActiveCargoFlightCard key={`active-${frame.id}`} frame={frame} />
              ))}
            </section>
          )}

          {isLoading ? (
            <div className="space-y-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <FleetRowSkeleton key={i} />
              ))}
            </div>
          ) : isError ? (
            <Card className="space-y-3 p-8 text-center">
              <RiAlertLine size={24} className="mx-auto text-destructive" aria-hidden="true" />
              <p className="text-sm font-semibold text-foreground">
                Could not load Cargo Fleet.
              </p>
              <Button variant="outline" size="sm" onClick={() => void refetch()}>
                Retry
              </Button>
            </Card>
          ) : filteredFleet.length === 0 ? (
            <Card className="space-y-2 p-10 text-center">
              <RiPlaneLine size={28} className="mx-auto text-muted-foreground" aria-hidden="true" />
              <p className="text-sm font-semibold text-foreground">
                No freighters match your search.
              </p>
              <p className="text-xs text-muted-foreground">
                Try clearing your filter or check Cargo Admin.
              </p>
            </Card>
          ) : (
            <>
              {/* SECTION 1: LIVE FLEET (Distinctly Highlighted — "LIVE" only, no ACARS) */}
              {liveFrames.length > 0 && (
                <section aria-label="LIVE Fleet" className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--status-radar)]/40 bg-[var(--status-radar)]/15 px-3 py-1 font-mono text-[11px] font-bold uppercase tracking-wider text-[var(--status-radar)]">
                        <RiRadarLine size={13} aria-hidden="true" />
                        <span>LIVE</span>
                      </span>
                      <h2 className="text-base font-bold text-foreground">LIVE Fleet</h2>
                    </div>
                    <span className="font-mono text-xs text-muted-foreground tabular-nums">
                      {liveFrames.length} active
                    </span>
                  </div>

                  <div className="space-y-3">
                    {liveFrames.map((frame) => (
                      <FleetRowCard
                        key={frame.id}
                        frame={frame}
                        selected={selectedFrame?.id === frame.id}
                        isMine={isFrameMine(frame)}
                        isClaiming={isClaiming && claimingId === frame.id}
                        photo={photo}
                        onSelect={() => setSelectedId(frame.id)}
                        onClaim={() => void handleClaim(frame)}
                        onOpenDeck={() => navigate(`/cargo/dispatch/${frame.id}`)}
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* SECTION 2: VIRTUAL POOL (Distinctly Separated) */}
              {virtualFrames.length > 0 && (
                <section aria-label="Virtual Dispatch Pool" className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted px-3 py-1 font-mono text-[11px] font-bold uppercase tracking-wider text-foreground">
                        <RiServerLine size={13} aria-hidden="true" />
                        <span>VIRTUAL POOL</span>
                      </span>
                      <h2 className="text-base font-bold text-foreground">
                        Standard Dispatch Frames
                      </h2>
                    </div>
                    <span className="font-mono text-xs text-muted-foreground tabular-nums">
                      {virtualFrames.length} frames &middot;{" "}
                      {virtualFrames.filter((f) => f.status === "READY").length} ready
                    </span>
                  </div>

                  <div className="space-y-3">
                    {virtualFrames.map((frame) => (
                      <FleetRowCard
                        key={frame.id}
                        frame={frame}
                        selected={selectedFrame?.id === frame.id}
                        isMine={isFrameMine(frame)}
                        isClaiming={isClaiming && claimingId === frame.id}
                        photo={photo}
                        onSelect={() => setSelectedId(frame.id)}
                        onClaim={() => void handleClaim(frame)}
                        onOpenDeck={() => navigate(`/cargo/dispatch/${frame.id}`)}
                      />
                    ))}
                  </div>
                </section>
              )}
            </>
          )}

          {/* SECTION 3: OPEN MULTI-LEG HANDOFFS */}
          <section aria-label="Open Multi-Leg Handoffs" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <RiGitMergeLine
                  size={17}
                  className="text-[var(--brand-gold)]"
                  aria-hidden="true"
                />
                <h2 className="text-base font-bold text-foreground">
                  Open Multi-Leg Handoffs
                </h2>
              </div>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                {openLegs.length} {openLegs.length === 1 ? "leg" : "legs"} ready
              </span>
            </div>

            {openLegs.length === 0 ? (
              <Card className="p-5 text-center text-xs text-muted-foreground">
                No open handoff legs right now. When a pilot opens Leg 2 or Leg 3 for
                handoff, it will appear here.
              </Card>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {openLegs.map((leg) => (
                  <Card
                    key={leg.manifest_id}
                    data-testid={`open-leg-card-${leg.manifest_id}`}
                    className="flex items-center justify-between gap-3 border-border bg-card p-4"
                  >
                    <div className="space-y-1">
                      <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--brand-gold)]">
                        Leg {leg.leg_number} &middot; {leg.registration} &middot; {leg.mode}
                      </span>
                      <p className="font-mono text-sm font-bold text-foreground">
                        {leg.origin_icao} &rarr; {leg.destination_icao}
                      </p>
                      <p className="font-mono text-[11px] text-muted-foreground">
                        {leg.type_icao} &middot; {leg.status}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      loading={isClaimingLeg && claimingLegId === leg.manifest_id}
                      onClick={() => void handleClaimOpenLeg(leg.manifest_id)}
                      className="shrink-0 bg-primary text-primary-foreground hover:bg-[var(--brand-dark)]"
                    >
                      Claim Leg
                    </Button>
                  </Card>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right Sticky Column: Cargo Reputation + Selected Airframe Inspector */}
        <aside
          aria-label="Reputation and Selected Aircraft Inspector"
          className="space-y-5 lg:sticky lg:top-20 lg:col-span-4"
        >
          <CargoReputationCard />
          <SelectedAirframeInspector
            frame={selectedFrame}
            isMine={isFrameMine(selectedFrame)}
            isClaiming={isClaiming && selectedFrame != null && claimingId === selectedFrame.id}
            photo={photo}
            onClaim={(f) => void handleClaim(f)}
            onNavigate={(path) => navigate(path)}
          />
        </aside>
      </div>
    </div>
  );
}
