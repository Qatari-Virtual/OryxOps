import * as React from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  RiAlertLine,
  RiArrowRightLine,
  RiBox3Line,
  RiFlightTakeoffLine,
  RiMapPin2Line,
  RiPlaneLine,
  RiRouteLine,
  RiTimeLine,
} from "@remixicon/react";

import { BentoCard, BentoGrid } from "@/components/kokonut/bento-grid";
import { ShimmerInput } from "@/components/kokonut/shimmer-input";
import { aircraftPhoto } from "@/components/ops/FlightAssignment";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusPill, type FlightStatus } from "@/components/ui/status-pill";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  useClaimCargoFleetMutation,
  useClaimOpenCargoLegMutation,
  useGetCargoDeckQuery,
  useListCargoFleetQuery,
  useListOpenCargoLegsQuery,
} from "@/store/api/cargoApi";
import { useAppSelector } from "@/store/hooks";
import type { CargoFleetOut } from "@/types/cargo";

const FILTERS = ["All", "Ready", "LIVE", "VIRTUAL", "Open Legs"] as const;
type Filter = (typeof FILTERS)[number];

function matchesFilter(frame: CargoFleetOut, filter: Filter): boolean {
  if (filter === "Ready") return frame.status === "READY";
  if (filter === "LIVE") return frame.mode === "LIVE";
  if (filter === "VIRTUAL") return frame.mode === "VIRTUAL";
  return true;
}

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

function FleetCardSkeleton() {
  return (
    <Card className="p-5 space-y-4">
      <div className="flex items-center justify-between">
        <Skeleton className="h-6 w-28" />
        <Skeleton className="h-5 w-16 rounded-full" />
      </div>
      <Skeleton className="h-24 w-full rounded-xl" />
      <div className="flex items-center justify-between">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-9 w-32 rounded-lg" />
      </div>
    </Card>
  );
}

function ActiveCargoFlightCard({ frame }: { frame: CargoFleetOut }) {
  const { data: deck } = useGetCargoDeckQuery(frame.id);
  const manifest = deck?.manifest;

  // Claimed aircraft with no manifest yet — let pilot resume loading
  if (!manifest) {
    if (frame.status !== "CLAIMED") return null;
    return (
      <Card
        data-testid={`active-cargo-claim-${frame.id}`}
        className="flex flex-col gap-3 border-brand/35 bg-card p-4 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <RiRouteLine size={16} className="text-brand" aria-hidden="true" />
            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Claimed Aircraft
            </span>
            <Badge variant="outline" className="font-mono text-[10px]">
              {frame.registration} &middot; {frame.current_icao}
            </Badge>
            <Badge variant="tod" className="font-mono text-[10px]">
              READY TO LOAD
            </Badge>
          </div>
          <p className="font-mono text-sm font-bold text-foreground">
            0 pallets loaded &middot; Open Load Bay to start loading
          </p>
        </div>
        <Link
          to={`/cargo/dispatch/${frame.id}`}
          className={cn(
            buttonVariants({ variant: "default", size: "sm" }),
            "gap-1.5 bg-brand text-white hover:bg-brand-dark",
          )}
        >
          <RiArrowRightLine size={15} aria-hidden="true" />
          <span>Resume Loading</span>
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
    manifest.status === "LOADING" &&
    manifest.destination_icao === manifest.origin_icao
      ? "TBD"
      : manifest.destination_icao;

  // Manifest snapshot columns are only frozen on depart — use live deck totals while LOADING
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
      className="flex flex-col gap-3 border-brand/35 bg-card p-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <RiRouteLine size={16} className="text-brand" aria-hidden="true" />
          <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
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

        <div className="flex flex-wrap items-center gap-3 font-mono text-sm font-bold text-foreground">
          <span>
            {manifest.origin_icao} &rarr; {destLabel}
          </span>
          <span className="text-xs font-normal text-muted-foreground">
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
            "gap-1.5 bg-brand text-white hover:bg-brand-dark",
          )}
        >
          <RiFlightTakeoffLine size={15} aria-hidden="true" />
          <span>Open Dispatch Center</span>
        </Link>
      </div>
    </Card>
  );
}

function InFlightDispatchButton({ fleetId }: { fleetId: number }) {
  const navigate = useNavigate();
  const { data: deck } = useGetCargoDeckQuery(fleetId);
  const target = deck?.manifest?.id
    ? `/cargo/flights/${deck.manifest.id}`
    : `/cargo/dispatch/${fleetId}`;

  return (
    <Button
      variant="secondary"
      className="w-full gap-2"
      onClick={() => navigate(target)}
    >
      <span>Open Dispatch</span>
      <RiArrowRightLine size={16} aria-hidden="true" />
    </Button>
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

  const [filter, setFilter] = React.useState<Filter>("All");
  const [search, setSearch] = React.useState("");
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [claimingId, setClaimingId] = React.useState<number | null>(null);

  const needle = search.trim().toLowerCase();
  const visible = React.useMemo(
    () =>
      fleet.filter(
        (frame) => matchesFilter(frame, filter) && matchesSearch(frame, needle),
      ),
    [fleet, filter, needle],
  );

  const counts = React.useMemo(
    () => ({
      total: fleet.length,
      ready: fleet.filter((f) => f.status === "READY").length,
      claimed: fleet.filter((f) => f.status === "CLAIMED").length,
      inFlight: fleet.filter((f) => f.status === "IN_FLIGHT").length,
      live: fleet.filter((f) => f.mode === "LIVE").length,
    }),
    [fleet],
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

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
      <header className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <img
              src="/assets/cargo/QRV_Cargo_Logo.webp"
              alt="Qatari Virtual Cargo"
              className="h-11 w-auto shrink-0 object-contain dark:hidden"
            />
            <img
              src="/assets/cargo/QRV_Cargo_Logo_White.webp"
              alt="Qatari Virtual Cargo"
              className="hidden h-11 w-auto shrink-0 object-contain dark:block"
            />
            <h1 className="text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">
              Cargo Fleet
            </h1>
            <Badge variant="burgundy" className="font-mono">
              B77F
            </Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Pick a ready <span className="font-mono">LIVE</span> or{" "}
            <span className="font-mono">VIRTUAL</span> freighter to claim and load pallets.
          </p>
        </div>

        <Button
          variant="outline"
          onClick={() => navigate("/cargo/warehouse")}
          className="gap-2 self-start md:self-auto"
        >
          <span>Browse Warehouse</span>
          <RiArrowRightLine size={16} aria-hidden="true" />
        </Button>
      </header>

      <BentoGrid cols={4} className="grid-cols-2 lg:grid-cols-4">
        <BentoCard
          title="Ready"
          value={counts.ready}
          description="Available to claim"
          icon={<RiPlaneLine size={16} aria-hidden="true" />}
        />
        <BentoCard
          title="Claimed"
          value={counts.claimed}
          description="Loading at stand"
          icon={<RiTimeLine size={16} aria-hidden="true" />}
        />
        <BentoCard
          title="In Flight"
          value={counts.inFlight}
          description="Active cargo legs"
          icon={<RiFlightTakeoffLine size={16} aria-hidden="true" />}
        />
        <BentoCard
          title="LIVE Frames"
          value={counts.live}
          description={`Of ${counts.total} total B77Fs`}
          icon={<RiBox3Line size={16} aria-hidden="true" />}
        />
      </BentoGrid>

      {myActiveFrames.length > 0 && (
        <section
          aria-label="My Active Cargo Flights"
          className="space-y-2.5"
        >
          {myActiveFrames.map((frame) => (
            <ActiveCargoFlightCard key={`active-${frame.id}`} frame={frame} />
          ))}
        </section>
      )}

      {actionError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <RiAlertLine size={16} className="flex-shrink-0" aria-hidden="true" />
          <span>{actionError}</span>
        </div>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs
          value={filter}
          onValueChange={(value) => setFilter(value as Filter)}
          className="w-auto"
        >
          <TabsList>
            {FILTERS.map((f) => (
              <TabsTrigger key={f} value={f}>
                {f === "Open Legs" && openLegs.length > 0
                  ? `Open Legs (${openLegs.length})`
                  : f}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value={filter} className="sr-only" />
        </Tabs>

        <div className="w-full sm:w-72">
          <ShimmerInput
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onClear={() => setSearch("")}
            placeholder="Search reg or ICAO (e.g. A7-BFA, OTHH)..."
            aria-label="Search cargo fleet"
          />
        </div>
      </div>

      {filter === "Open Legs" ? (
        openLegs.length === 0 ? (
          <Card className="p-10 text-center space-y-2">
            <RiRouteLine size={28} className="mx-auto text-muted-foreground" aria-hidden="true" />
            <p className="text-sm font-semibold text-foreground">No open handoff legs right now.</p>
            <p className="text-xs text-muted-foreground">
              When a pilot marks Leg 2 or Leg 3 open for handoff, it will appear here to claim.
            </p>
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {openLegs.map((leg) => (
              <Card
                key={leg.manifest_id}
                data-testid={`open-leg-card-${leg.manifest_id}`}
                className="flex flex-col justify-between gap-3 p-4"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-base font-extrabold text-foreground">
                      {leg.registration}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Badge variant={leg.mode === "LIVE" ? "airborne" : "burgundy"} className="font-mono text-[10px]">
                        {leg.mode}
                      </Badge>
                      <Badge variant="outline" className="font-mono text-[10px]">
                        Leg {leg.leg_number}
                      </Badge>
                    </div>
                  </div>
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
                  className="w-full gap-1.5"
                >
                  <RiFlightTakeoffLine size={15} aria-hidden="true" />
                  <span>Claim Leg</span>
                </Button>
              </Card>
            ))}
          </div>
        )
      ) : isLoading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <FleetCardSkeleton key={i} />
          ))}
        </div>
      ) : isError ? (
        <Card className="p-8 text-center space-y-3">
          <RiAlertLine size={24} className="mx-auto text-destructive" aria-hidden="true" />
          <p className="text-sm font-semibold text-foreground">
            Could not load Cargo Fleet.
          </p>
          <Button variant="outline" size="sm" onClick={() => void refetch()}>
            Retry
          </Button>
        </Card>
      ) : visible.length === 0 ? (
        <Card className="p-10 text-center space-y-2">
          <RiPlaneLine
            size={28}
            className="mx-auto text-muted-foreground"
            aria-hidden="true"
          />
          <p className="text-sm font-semibold text-foreground">
            No freighters match your filter.
          </p>
          <p className="text-xs text-muted-foreground">
            Try switching tabs or ask staff to add VIRTUAL B77F frames in Cargo Admin.
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {visible.map((frame) => {
            const pill = statusPillFor(frame);
            const expiry = formatClaimExpiry(frame.claim_expires_at);
            const isMine =
              currentPilotId != null &&
              (frame.claimed_by_pilot_id === currentPilotId ||
                frame.claimed_by_copilot_id === currentPilotId);
            const slotsLabel = frame.profile
              ? `${frame.profile.main_deck_slots}+${frame.profile.lower_deck_slots} slots`
              : "27+10 slots";

            return (
              <Card
                key={frame.id}
                variant="fleet"
                watermark={frame.type_icao}
                className="flex flex-col justify-between gap-4 p-5"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xl font-black tracking-tight text-white">
                          {frame.registration}
                        </span>
                        <Badge
                          variant={frame.mode === "LIVE" ? "gold" : "outline"}
                          className={
                            frame.mode === "VIRTUAL"
                              ? "border-white/30 bg-white/10 font-mono text-[10px] text-white"
                              : "font-mono text-[10px]"
                          }
                        >
                          {frame.mode}
                        </Badge>
                      </div>
                      <p className="mt-0.5 text-xs text-white/75">
                        {frame.profile?.display_name ?? "Boeing 777F"} · {slotsLabel}
                      </p>
                    </div>
                    <StatusPill status={pill.status} label={pill.label} />
                  </div>

                  {photo && (
                    <div className="flex h-24 items-center justify-center rounded-xl bg-black/20 px-4">
                      <img
                        src={photo}
                        alt={frame.registration}
                        className="max-h-20 w-auto object-contain drop-shadow-md"
                      />
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-white/85">
                    <span className="inline-flex items-center gap-1 font-mono font-semibold">
                      <RiMapPin2Line size={14} aria-hidden="true" />
                      {frame.current_icao}
                    </span>
                    {expiry && frame.status === "CLAIMED" && (
                      <span className="inline-flex items-center gap-1 font-mono">
                        <RiTimeLine size={14} aria-hidden="true" />
                        {expiry}
                      </span>
                    )}
                    {frame.live_status?.state && (
                      <span className="inline-flex items-center gap-1 font-mono text-white/75">
                        {frame.live_status.state.replace(/_/g, " ")}
                      </span>
                    )}
                  </div>

                  {frame.live_status?.pilot_username && (
                    <p className="text-[11px] text-white/70">
                      IF Live pilot:{" "}
                      <span className="font-semibold text-white">
                        {frame.live_status.pilot_username}
                      </span>
                      {frame.live_status.callsign ? ` (${frame.live_status.callsign})` : ""}
                    </p>
                  )}
                </div>

                <div className="pt-1">
                  {frame.status === "READY" ? (
                    <Button
                      variant="gold"
                      className="w-full gap-2"
                      loading={isClaiming && claimingId === frame.id}
                      onClick={() => void handleClaim(frame)}
                    >
                      <span>Claim &amp; Load</span>
                      <RiArrowRightLine size={16} aria-hidden="true" />
                    </Button>
                  ) : isMine && frame.status === "IN_FLIGHT" ? (
                    <InFlightDispatchButton fleetId={frame.id} />
                  ) : isMine ? (
                    <Button
                      variant="secondary"
                      className="w-full gap-2"
                      onClick={() => navigate(`/cargo/dispatch/${frame.id}`)}
                    >
                      <span>Open Deck</span>
                      <RiArrowRightLine size={16} aria-hidden="true" />
                    </Button>
                  ) : (
                    <Button variant="outline" className="w-full border-white/20 text-white/70" disabled>
                      {frame.status === "IN_FLIGHT" ? "In Flight" : "Unavailable"}
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
