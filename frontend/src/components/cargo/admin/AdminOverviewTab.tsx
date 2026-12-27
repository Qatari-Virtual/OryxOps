import { useState, type FormEvent } from "react";
import {
  RiAlertLine,
  RiBox3Line,
  RiCheckLine,
  RiDeleteBinLine,
  RiFlightTakeoffLine,
  RiPauseLine,
  RiPlaneLine,
  RiPlayLine,
  RiRefreshLine,
} from "@remixicon/react";
import { BentoCard, BentoGrid } from "@/components/kokonut/bento-grid";
import { GlowCard } from "@/components/kokonut/glow-card";
import { HoldToConfirmButton } from "@/components/kokonut/hold-to-confirm";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import {
  useGetCargoAdminOverviewQuery,
  useRunCargoCleanupMutation,
  useRunCargoGeneratorMutation,
  useUpdateCargoSettingMutation,
} from "@/store/api/cargoAdminApi";
import type { CargoCleanupRunOut, CargoGeneratorRunOut } from "@/types/cargo";

function extractErrorMessage(err: unknown, fallback: string): string {
  if (err && typeof err === "object") {
    const data = (err as { data?: { detail?: unknown; message?: string } }).data;
    if (typeof data?.detail === "string") return data.detail;
    if (typeof data?.message === "string") return data.message;
  }
  return fallback;
}

export default function AdminOverviewTab() {
  const {
    data: overview,
    isLoading,
    isFetching,
    isError,
    refetch,
  } = useGetCargoAdminOverviewQuery();

  const [updateSetting, { isLoading: isTogglingGenerator }] =
    useUpdateCargoSettingMutation();
  const [runGenerator, { isLoading: isRunningGenerator }] =
    useRunCargoGeneratorMutation();
  const [runCleanup, { isLoading: isRunningCleanup }] =
    useRunCargoCleanupMutation();

  const [originIcao, setOriginIcao] = useState("");
  const [batchesInput, setBatchesInput] = useState("");
  const [ignorePaused, setIgnorePaused] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [generatorOutcome, setGeneratorOutcome] =
    useState<CargoGeneratorRunOut | null>(null);
  const [cleanupOutcome, setCleanupOutcome] =
    useState<CargoCleanupRunOut | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  async function handleToggleGenerator(enable: boolean) {
    setActionError(null);
    try {
      await updateSetting({
        settingKey: "generation_enabled",
        setting_value: enable ? "1" : "0",
      }).unwrap();
    } catch (err) {
      setActionError(
        extractErrorMessage(err, "Unable to update generator schedule state."),
      );
    }
  }

  async function handleRunGenerator(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    setActionError(null);

    const trimmedIcao = originIcao.trim().toUpperCase();
    if (trimmedIcao && !/^[A-Z]{4}$/.test(trimmedIcao)) {
      setFormError("Departure airport must be a 4-letter ICAO code (e.g. OTHH).");
      return;
    }

    let parsedBatches: number | undefined;
    if (batchesInput.trim() !== "") {
      const n = Number(batchesInput);
      if (!Number.isInteger(n) || n < 1 || n > 20) {
        setFormError("Number of batches must be a whole number between 1 and 20.");
        return;
      }
      parsedBatches = n;
    }

    try {
      const result = await runGenerator({
        origin_icao: trimmedIcao || undefined,
        batches: parsedBatches,
        ignore_paused: ignorePaused,
      }).unwrap();
      setGeneratorOutcome(result);
    } catch (err) {
      setActionError(
        extractErrorMessage(err, "Failed to run manual cargo batch."),
      );
    }
  }

  async function handleRunCleanup() {
    setActionError(null);
    try {
      const result = await runCleanup().unwrap();
      setCleanupOutcome(result);
    } catch (err) {
      setActionError(
        extractErrorMessage(err, "Failed to run warehouse cleanup."),
      );
    }
  }

  if (isLoading) {
    return (
      <div className="space-y-4" aria-label="Loading cargo overview">
        <Skeleton className="h-20 w-full rounded-xl" />
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <Skeleton className="h-44 w-full rounded-2xl" />
          <Skeleton className="h-44 w-full rounded-2xl" />
          <Skeleton className="h-44 w-full rounded-2xl" />
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Skeleton className="h-56 w-full rounded-2xl" />
          <Skeleton className="h-56 w-full rounded-2xl" />
        </div>
      </div>
    );
  }

  if (isError || !overview) {
    return (
      <Card variant="accent-stripe">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <RiAlertLine size={18} className="text-destructive" aria-hidden="true" />
            <span>Unable to Load Cargo Overview</span>
          </CardTitle>
          <CardDescription>
            Could not fetch live cargo capacity and fleet totals from the server.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => refetch()}
            icon={<RiRefreshLine size={16} aria-hidden="true" />}
          >
            Retry
          </Button>
        </CardContent>
      </Card>
    );
  }

  const capacityPercent =
    overview.global_active_pallet_cap > 0
      ? Math.min(
          100,
          (overview.active_pallets / overview.global_active_pallet_cap) * 100,
        )
      : 0;

  return (
    <div className="space-y-6">
      {/* Generator Status Banner */}
      {!overview.generation_enabled ? (
        <GlowCard variant="escalation" intensity="normal" role="status">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <RiAlertLine
                  size={16}
                  className="text-status-tod"
                  aria-hidden="true"
                />
                <p className="text-sm font-bold text-foreground">
                  Automatic Pallet Generation is Paused
                </p>
              </div>
              <p className="text-xs text-muted-foreground">
                New cargo batches will not spawn automatically until resumed. You can still trigger a manual batch below.
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              loading={isTogglingGenerator}
              onClick={() => handleToggleGenerator(true)}
              icon={<RiPlayLine size={15} aria-hidden="true" />}
              className="shrink-0"
            >
              Resume Generation
            </Button>
          </div>
        </GlowCard>
      ) : (
        <Card className="px-5 py-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs">
              <span
                className="h-2.5 w-2.5 rounded-full bg-status-airborne"
                aria-hidden="true"
              />
              <span className="font-bold text-foreground">
                Automatic Pallet Generation Active
              </span>
              <span className="text-muted-foreground">
                Spawning scheduled cargo batches across active hubs and outstations.
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                loading={isFetching}
                onClick={() => refetch()}
                icon={<RiRefreshLine size={14} aria-hidden="true" />}
              >
                Refresh
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                loading={isTogglingGenerator}
                onClick={() => handleToggleGenerator(false)}
                icon={<RiPauseLine size={14} aria-hidden="true" />}
              >
                Pause
              </Button>
            </div>
          </div>
        </Card>
      )}

      {actionError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-xs text-destructive"
        >
          <RiAlertLine size={16} className="shrink-0" aria-hidden="true" />
          <span>{actionError}</span>
        </div>
      )}

      {/* KPI Bento Grid */}
      <BentoGrid cols={3}>
        <BentoCard
          title="Warehouse Load"
          icon={<RiBox3Line size={18} aria-hidden="true" />}
          badge={
            <Badge variant="burgundy" className="font-mono tabular-nums">
              {capacityPercent.toFixed(1)}% full
            </Badge>
          }
          value={
            <div className="flex items-baseline gap-2">
              <span>{overview.active_pallets.toLocaleString()}</span>
              <span className="text-xs font-medium font-sans text-muted-foreground">
                of{" "}
                <span className="font-mono">
                  {overview.global_active_pallet_cap.toLocaleString()}
                </span>{" "}
                max pallets
              </span>
            </div>
          }
          trend={
            <div className="pt-2">
              <Progress
                value={overview.active_pallets}
                max={overview.global_active_pallet_cap || 1}
                aria-label="Warehouse pallet capacity"
              />
            </div>
          }
          footer={
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <span>
                <strong className="font-mono text-foreground">
                  {overview.open_pallets}
                </strong>{" "}
                available
              </span>
              <span aria-hidden="true">·</span>
              <span>
                <strong className="font-mono text-foreground">
                  {overview.reserved_pallets}
                </strong>{" "}
                reserved
              </span>
              <span aria-hidden="true">·</span>
              <span>
                <strong className="font-mono text-foreground">
                  {overview.in_plane_pallets}
                </strong>{" "}
                onboard
              </span>
            </div>
          }
        />

        <BentoCard
          title="Freighter Fleet"
          icon={<RiPlaneLine size={18} aria-hidden="true" />}
          badge={<Badge variant="outline">Boeing 777F</Badge>}
          value={
            <div className="flex items-baseline gap-2">
              <span>{overview.ready_fleet}</span>
              <span className="text-xs font-medium font-sans text-muted-foreground">
                aircraft ready for dispatch
              </span>
            </div>
          }
          description="Unclaimed freighters parked at Doha and outstations, ready for pilots to load and fly."
          footer={
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <span>
                <strong className="font-mono text-foreground">
                  {overview.claimed_fleet}
                </strong>{" "}
                loading at gate
              </span>
              <span aria-hidden="true">·</span>
              <span>
                <strong className="font-mono text-foreground">
                  {overview.in_flight_fleet}
                </strong>{" "}
                airborne
              </span>
            </div>
          }
        />

        <BentoCard
          title="Network & Catalog"
          icon={<RiFlightTakeoffLine size={18} aria-hidden="true" />}
          badge={
            <Badge variant="outline" className="font-mono">
              {overview.active_airports} Airports
            </Badge>
          }
          value={
            <div className="flex items-baseline gap-2">
              <span>{overview.active_tiers}</span>
              <span className="text-xs font-medium font-sans text-muted-foreground">
                product tiers ·{" "}
                <strong className="font-mono text-foreground">
                  {overview.active_templates}
                </strong>{" "}
                cargo items
              </span>
            </div>
          }
          description="Active product types and templates eligible for automated cargo spawning."
          footer={
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <span>
                <strong className="font-mono text-foreground">
                  {overview.delivered_pallets}
                </strong>{" "}
                delivered
              </span>
              <span aria-hidden="true">·</span>
              <span>
                <strong className="font-mono text-foreground">
                  {overview.expired_pallets}
                </strong>{" "}
                expired
              </span>
            </div>
          }
        />
      </BentoGrid>

      {/* Action Controls Row */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card variant="accent-stripe">
          <CardHeader>
            <CardTitle className="text-base">Spawn Cargo Manually</CardTitle>
            <CardDescription>
              Generate fresh pallets right away without waiting for the scheduled timer.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleRunGenerator} className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label
                    htmlFor="cargo-gen-origin"
                    className="block text-xs font-semibold text-muted-foreground"
                  >
                    Departure Airport (optional)
                  </label>
                  <Input
                    id="cargo-gen-origin"
                    mono
                    maxLength={4}
                    placeholder="Any airport (e.g. OTHH)"
                    value={originIcao}
                    onChange={(e) => setOriginIcao(e.target.value.toUpperCase())}
                    className="uppercase"
                  />
                </div>
                <div className="space-y-1.5">
                  <label
                    htmlFor="cargo-gen-batches"
                    className="block text-xs font-semibold text-muted-foreground"
                  >
                    Number of Batches (optional)
                  </label>
                  <Input
                    id="cargo-gen-batches"
                    mono
                    type="number"
                    min={1}
                    max={20}
                    placeholder="Default (1–20)"
                    value={batchesInput}
                    onChange={(e) => setBatchesInput(e.target.value)}
                  />
                </div>
              </div>

              {formError && (
                <p role="alert" className="text-xs font-medium text-destructive">
                  {formError}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={ignorePaused}
                    onChange={(e) => setIgnorePaused(e.target.checked)}
                    className="h-4 w-4 rounded border-border accent-primary"
                  />
                  <span>Spawn even while paused</span>
                </label>

                <Button
                  type="submit"
                  size="sm"
                  loading={isRunningGenerator}
                  icon={<RiPlayLine size={15} aria-hidden="true" />}
                >
                  Run Batch Now
                </Button>
              </div>

              {generatorOutcome && (
                <div
                  role="status"
                  className="rounded-xl border border-border bg-muted/40 p-3 text-xs"
                >
                  {generatorOutcome.skipped_reason ? (
                    <div className="flex items-start gap-2 text-status-tod">
                      <RiAlertLine
                        size={15}
                        className="mt-0.5 shrink-0"
                        aria-hidden="true"
                      />
                      <span>
                        <strong className="font-semibold">Skipped:</strong>{" "}
                        {generatorOutcome.skipped_reason}
                      </span>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <div className="flex items-center gap-1.5 font-semibold text-foreground">
                        <RiCheckLine
                          size={15}
                          className="text-status-airborne"
                          aria-hidden="true"
                        />
                        <span>
                          Created{" "}
                          <span className="font-mono">
                            {generatorOutcome.pallets_created}
                          </span>{" "}
                          pallets across{" "}
                          <span className="font-mono">
                            {generatorOutcome.batches_created}
                          </span>{" "}
                          batch(es).
                        </span>
                      </div>
                      {generatorOutcome.pallet_ids.length > 0 && (
                        <p className="font-mono text-muted-foreground">
                          {generatorOutcome.pallet_ids.slice(0, 6).join(", ")}
                          {generatorOutcome.pallet_ids.length > 6
                            ? ` +${generatorOutcome.pallet_ids.length - 6} more`
                            : ""}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </form>
          </CardContent>
        </Card>

        <Card className="flex flex-col justify-between">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <RiDeleteBinLine
                size={18}
                className="text-primary"
                aria-hidden="true"
              />
              <span>Warehouse Cleanup &amp; Expiry</span>
            </CardTitle>
            <CardDescription>
              Clears expired 7-day pilot reservations, marks overdue perishable cargo as expired, releases idle aircraft claims, and purges finished records older than 3 months.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <HoldToConfirmButton
              duration={1500}
              disabled={isRunningCleanup}
              onConfirm={handleRunCleanup}
              className="w-full"
            >
              {isRunningCleanup
                ? "Running Cleanup..."
                : "Hold 1.5s to Run Cleanup Now"}
            </HoldToConfirmButton>

            {cleanupOutcome && (
              <div
                role="status"
                className="rounded-xl border border-border bg-muted/40 p-3 text-xs text-muted-foreground"
              >
                <span className="font-semibold text-foreground">
                  Cleanup finished:
                </span>{" "}
                <span className="font-mono text-foreground">
                  {cleanupOutcome.reservations_released}
                </span>{" "}
                expired reservations cleared ·{" "}
                <span className="font-mono text-foreground">
                  {cleanupOutcome.pallets_expired}
                </span>{" "}
                perishable pallets expired ·{" "}
                <span className="font-mono text-foreground">
                  {cleanupOutcome.claims_auto_released}
                </span>{" "}
                idle aircraft released ·{" "}
                <span className="font-mono text-foreground">
                  {cleanupOutcome.old_pallets_deleted}
                </span>{" "}
                old records purged.
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
