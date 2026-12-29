import * as React from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  RiAlertLine,
  RiArrowRightLine,
  RiBox3Line,
  RiFlightTakeoffLine,
  RiPlaneLine,
  RiTimeLine,
  RiToolsLine,
  type RemixiconComponentType,
} from "@remixicon/react";

import { ShimmerInput } from "@/components/kokonut/shimmer-input";
import { Page, Section, Stat } from "@/components/layout/Page";
import { aircraftPhoto } from "@/components/ops/FlightAssignment";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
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

type State = { label: string; icon: RemixiconComponentType; tone: string };

const AMBER = "text-amber-600 dark:text-amber-400";

/** Ready and on the ground are the normal state, so they have no label. */
function stateOf(frame: CargoFleetOut): State | null {
  if (frame.live_status?.is_stopped) return { label: "Stopped", icon: RiAlertLine, tone: AMBER };
  if (frame.status === "IN_FLIGHT" || frame.live_status?.is_actively_flying) {
    return { label: "Airborne", icon: RiFlightTakeoffLine, tone: "text-emerald-700 dark:text-emerald-400" };
  }
  if (frame.status === "CLAIMED") return { label: "Claimed", icon: RiTimeLine, tone: AMBER };
  if (frame.status === "MAINTENANCE") return { label: "Maintenance", icon: RiToolsLine, tone: AMBER };
  return null;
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

function ActiveCargoFlightCard({ frame }: { frame: CargoFleetOut }) {
  const { data: deck } = useGetCargoDeckQuery(frame.id);
  const manifest = deck?.manifest;

  if (!manifest) {
    if (frame.status !== "CLAIMED") return null;
    return (
      <Card
        data-testid={`active-cargo-claim-${frame.id}`}
        className="flex flex-col gap-3 rounded-2xl border-primary bg-card p-4 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-primary">
              Claimed aircraft
            </span>
            <span className="text-sm font-bold text-foreground">
              {frame.registration} &middot; {frame.current_icao}
            </span>
          </div>
          <p className="text-sm text-muted-foreground">
            Nothing loaded yet
          </p>
        </div>
        <Link
          to={`/cargo/dispatch/${frame.id}`}
          className={cn(
            buttonVariants({ variant: "default", size: "sm" }),
            "gap-1.5",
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
      className="flex flex-col gap-3 rounded-2xl border-primary bg-card p-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="space-y-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-primary">
            My active cargo flight
          </span>
          <span className="text-sm font-bold text-foreground">{frame.registration}</span>
          <span className="text-sm text-muted-foreground">
            {manifest.status === "LOADING" ? "Loading" : manifest.status === "IN_FLIGHT" ? "In flight" : "Awaiting PIREP"}
          </span>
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
            "gap-1.5",
          )}
        >
          <RiFlightTakeoffLine size={15} aria-hidden="true" />
          <span>Open Dispatch Center</span>
        </Link>
      </div>
    </Card>
  );
}

function FleetRow({
  frame,
  isMine,
  isClaiming,
  photo,
  onClaim,
  onOpenDeck,
}: {
  frame: CargoFleetOut;
  isMine: boolean;
  isClaiming: boolean;
  photo?: string;
  onClaim: () => void;
  onOpenDeck: () => void;
}) {
  const { data: deck } = useGetCargoDeckQuery(frame.id);
  const state = stateOf(frame);
  const expiry = frame.status === "CLAIMED" ? formatClaimExpiry(frame.claim_expires_at) : null;
  const city = getCargoAirportMeta(frame.current_icao)?.city;
  const flagUrl = getCargoFlagUrl(frame.current_icao);

  const totalSlots = (frame.profile?.main_deck_slots ?? 27) + (frame.profile?.lower_deck_slots ?? 10);
  const usedSlots = deck
    ? deck.loaded_pallets.reduce((sum, p) => sum + Math.max(1, p.slots_required || 1), 0)
    : 0;
  const manifest = deck?.manifest;
  const destination =
    manifest && manifest.status === "LOADING" && manifest.destination_icao === manifest.origin_icao
      ? "TBD"
      : manifest?.destination_icao;
  const inFlightManifestId = frame.status === "IN_FLIGHT" ? manifest?.id : undefined;
  const pilot = frame.live_status?.pilot_username;

  return (
    <article
      data-testid={`fleet-row-${frame.registration}`}
      aria-label={frame.registration}
      className="border-t border-border py-3 md:rounded-2xl md:border-x md:border-b md:bg-card md:px-4"
    >
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="whitespace-nowrap text-2xl font-black leading-none tracking-tight text-foreground sm:text-3xl">
            {frame.registration}
          </p>
          <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm">
            <span className="inline-flex items-center gap-1.5 font-bold text-foreground">
              {flagUrl && <img src={flagUrl} alt="" className="h-3 w-4 rounded-[2px] object-cover" />}
              {frame.current_icao}
              {city && <span className="font-normal text-primary [font-family:var(--font-artistic)]">{city}</span>}
            </span>
            {state && (
              <span className={cn("inline-flex items-center gap-1 font-semibold", state.tone)}>
                <state.icon className="size-4" aria-hidden="true" />
                {state.label}
                {expiry && ` \u00b7 ${expiry}`}
              </span>
            )}
          </p>
          <p className="mt-0.5 text-sm tabular-nums text-muted-foreground">
            {manifest && !isMine && `${manifest.origin_icao} \u2192 ${destination} \u00b7 `}
            {usedSlots > 0 && deck
              ? `${usedSlots} of ${totalSlots} slots \u00b7 ${(deck.total_weight_kg / 1000).toFixed(1)} t`
              : "Empty"}
          </p>
          {pilot && (
            <p className="truncate text-sm text-muted-foreground">
              {pilot}
              {frame.live_status?.callsign ? ` (${frame.live_status.callsign})` : ""}
            </p>
          )}
        </div>
        <span className="w-36 shrink-0 sm:w-52">
          {photo ? (
            <img src={photo} alt="" loading="lazy" className="w-full drop-shadow-md" />
          ) : (
            <RiPlaneLine className="mx-auto size-6 text-muted-foreground" aria-hidden="true" />
          )}
        </span>
      </div>

      {(frame.status === "READY" || isMine) && (
        <div className="mt-2 flex justify-end">
          {frame.status === "READY" ? (
            <Button type="button" size="sm" loading={isClaiming} onClick={onClaim} className="gap-1.5 max-sm:w-full">
              Claim &amp; Load
              <RiArrowRightLine size={15} aria-hidden="true" />
            </Button>
          ) : frame.status === "IN_FLIGHT" ? (
            <Link
              to={inFlightManifestId ? `/cargo/flights/${inFlightManifestId}` : `/cargo/dispatch/${frame.id}`}
              className={cn(buttonVariants({ size: "sm" }), "gap-1.5 max-sm:w-full")}
            >
              Open Dispatch
              <RiArrowRightLine size={15} aria-hidden="true" />
            </Link>
          ) : (
            <Button type="button" variant="outline" size="sm" onClick={onOpenDeck} className="gap-1.5 max-sm:w-full">
              Open Deck
              <RiArrowRightLine size={15} aria-hidden="true" />
            </Button>
          )}
        </div>
      )}
    </article>
  );
}

function CargoReputation() {
  const { data: rep, isLoading } = useGetCargoReputationQuery();
  const score = (value: number | null | undefined) => (value == null ? "\u2014" : value.toFixed(2));
  const passed = (rate: number | null | undefined) => (rate == null ? "of 2.50" : `of 2.50 \u00b7 ${rate}% pass`);

  return (
    <Card data-testid="cargo-reputation-card" className="p-4">
      {isLoading ? (
        <Skeleton className="h-14 w-full" />
      ) : (
        <div className="flex flex-wrap gap-x-10 gap-y-3">
          <Stat
            label="Cargo reputation"
            value={score(rep?.airline_reputation)}
            note={`of 5.00 \u00b7 ${rep?.scored_manifests ?? 0} of ${rep?.completed_manifests ?? 0} flights scored`}
          />
          <Stat label="Landing rate" value={score(rep?.avg_landing_score)} note={passed(rep?.landing_pass_rate)} />
          <Stat label="On time" value={score(rep?.avg_time_score)} note={passed(rep?.time_pass_rate)} />
          <Stat
            label="Deliver within"
            value={`${rep?.qprime_sla_days ?? 3} days`}
            note={`Q-Prime \u00b7 standard ${rep?.standard_sla_days ?? 7} days`}
          />
        </div>
      )}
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

  const isFrameMine = (frame: CargoFleetOut) =>
    currentPilotId != null &&
    (frame.claimed_by_pilot_id === currentPilotId || frame.claimed_by_copilot_id === currentPilotId);

  const rows = (frames: CargoFleetOut[]) => (
    <div className="md:space-y-3">
      {frames.map((frame) => (
        <FleetRow
          key={frame.id}
          frame={frame}
          isMine={isFrameMine(frame)}
          isClaiming={isClaiming && claimingId === frame.id}
          photo={photo}
          onClaim={() => void handleClaim(frame)}
          onOpenDeck={() => navigate(`/cargo/dispatch/${frame.id}`)}
        />
      ))}
    </div>
  );

  return (
    <Page
      title="Cargo Fleet"
      actions={
        <Button type="button" variant="outline" size="sm" onClick={() => navigate("/cargo/warehouse")} className="gap-2">
          <RiBox3Line size={16} aria-hidden="true" />
          Browse Warehouse
        </Button>
      }
    >
      {actionError && (
        <p role="alert" className="flex items-center gap-2 text-sm font-semibold text-destructive">
          <RiAlertLine className="size-4 shrink-0" aria-hidden="true" />
          {actionError}
        </p>
      )}

      {myActiveFrames.length > 0 && (
        <section aria-label="My Active Cargo Flights" className="space-y-3">
          {myActiveFrames.map((frame) => (
            <ActiveCargoFlightCard key={`active-${frame.id}`} frame={frame} />
          ))}
        </section>
      )}

      <CargoReputation />

      <ShimmerInput
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        onClear={() => setSearch("")}
        placeholder="Filter reg or ICAO..."
        aria-label="Search cargo fleet"
      />

      {isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-28 w-full rounded-2xl" />
          ))}
        </div>
      ) : isError ? (
        <div className="space-y-3 py-8 text-center">
          <p className="text-sm font-semibold text-foreground">Could not load Cargo Fleet.</p>
          <Button variant="outline" size="sm" onClick={() => void refetch()}>
            Retry
          </Button>
        </div>
      ) : filteredFleet.length === 0 ? (
        <p className="py-8 text-center text-sm font-semibold text-muted-foreground">No freighters match your search.</p>
      ) : (
        <>
          {liveFrames.length > 0 && (
            <Section title="LIVE Fleet" note={`${liveFrames.length} aircraft`}>
              {rows(liveFrames)}
            </Section>
          )}
          {virtualFrames.length > 0 && (
            <Section
              title="Virtual pool"
              note={`${virtualFrames.filter((f) => f.status === "READY").length} of ${virtualFrames.length} ready`}
            >
              {rows(virtualFrames)}
            </Section>
          )}
        </>
      )}

      {openLegs.length > 0 && (
        <Section title="Open handoff legs" note={`${openLegs.length} ready`}>
          <Card className="divide-y divide-border px-4">
            {openLegs.map((leg) => (
              <div
                key={leg.manifest_id}
                data-testid={`open-leg-card-${leg.manifest_id}`}
                className="flex items-center justify-between gap-3 py-3"
              >
                <div>
                  <p className="text-lg font-bold text-foreground">
                    {leg.origin_icao} &rarr; {leg.destination_icao}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    Leg {leg.leg_number} &middot; {leg.registration} &middot; {leg.mode === "LIVE" ? "LIVE" : "Virtual"}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  loading={isClaimingLeg && claimingLegId === leg.manifest_id}
                  onClick={() => void handleClaimOpenLeg(leg.manifest_id)}
                >
                  Claim Leg
                </Button>
              </div>
            ))}
          </Card>
        </Section>
      )}
    </Page>
  );
}
