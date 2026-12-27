import { useMemo, useState } from "react";
import { Link, useInRouterContext } from "react-router-dom";
import {
  RiAlertLine,
  RiExternalLinkLine,
  RiFileList3Line,
  RiFlightTakeoffLine,
  RiPlaneLine,
  RiRefreshLine,
} from "@remixicon/react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useGetCargoManifestDetailQuery } from "@/store/api/cargoApi";
import {
  useListAdminCargoFleetQuery,
  useListAdminCargoManifestsQuery,
} from "@/store/api/cargoAdminApi";
import type {
  CargoManifestItemOut,
  LandingCheck,
  ManifestStatus,
} from "@/types/cargo";

type ManifestStatusFilter = "ALL" | ManifestStatus;

const MANIFEST_STATUSES: ManifestStatus[] = [
  "LOADING",
  "IN_FLIGHT",
  "AWAITING_PIREP",
  "COMPLETED",
  "CANCELLED",
];

function manifestBadgeVariant(
  status: ManifestStatus,
): "airborne" | "tod" | "radar" | "stopped" | "outline" {
  if (status === "COMPLETED") return "airborne";
  if (status === "LOADING" || status === "AWAITING_PIREP") return "tod";
  if (status === "IN_FLIGHT") return "radar";
  if (status === "CANCELLED") return "stopped";
  return "outline";
}

function landingCheckBadgeVariant(
  check: LandingCheck,
): "airborne" | "tod" | "stopped" | "outline" {
  if (check === "PASS") return "airborne";
  if (check === "FAIL") return "stopped";
  if (check === "PENDING") return "tod";
  return "outline";
}

function formatManifestDestination(manifest: {
  origin_icao: string;
  destination_icao: string;
  status: ManifestStatus;
}): string {
  if (
    manifest.status === "LOADING" &&
    manifest.destination_icao === manifest.origin_icao
  ) {
    return "TBD";
  }
  return manifest.destination_icao;
}

function DispatchCenterLink({ manifestId }: { manifestId: number }) {
  const inRouter = useInRouterContext();
  const to = `/cargo/flights/${manifestId}`;
  const linkClass = cn(
    buttonVariants({ variant: "outline", size: "sm" }),
    "w-full gap-2",
  );
  const content = (
    <>
      <RiFlightTakeoffLine size={15} aria-hidden="true" />
      <span>Open Dispatch Center</span>
      <RiExternalLinkLine size={14} aria-hidden="true" />
    </>
  );

  return inRouter ? (
    <Link to={to} className={linkClass}>
      {content}
    </Link>
  ) : (
    <a href={to} className={linkClass}>
      {content}
    </a>
  );
}

function ManifestItemRow({ item }: { item: CargoManifestItemOut }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-3 py-2 text-xs">
      <div>
        <div className="font-mono font-bold text-foreground">
          {item.pallet_id}
        </div>
        <div className="font-mono text-muted-foreground">
          Slot {item.slot_code} ({item.slots_required}u) &middot;{" "}
          {item.unloaded_action}
        </div>
      </div>
      <Badge variant={landingCheckBadgeVariant(item.landing_check)} className="font-mono">
        {item.landing_check}
      </Badge>
    </div>
  );
}

export default function AdminManifestsTab() {
  const [statusFilter, setStatusFilter] = useState<ManifestStatusFilter>("ALL");
  const [fleetFilter, setFleetFilter] = useState<string>("ALL");
  const [selectedManifestId, setSelectedManifestId] = useState<number | null>(
    null,
  );

  const queryArgs = useMemo(
    () => ({
      status: statusFilter === "ALL" ? undefined : statusFilter,
      fleet_id: fleetFilter === "ALL" ? undefined : Number(fleetFilter),
      limit: 50,
    }),
    [statusFilter, fleetFilter],
  );

  const {
    data: manifests = [],
    isLoading,
    isFetching,
    isError,
    refetch,
  } = useListAdminCargoManifestsQuery(queryArgs);

  const { data: fleet = [] } = useListAdminCargoFleetQuery();

  const fleetLabelMap = useMemo(() => {
    const map = new Map<number, string>();
    for (const f of fleet) {
      map.set(f.id, f.registration);
    }
    return map;
  }, [fleet]);

  const {
    data: manifestDetail,
    isLoading: isDetailLoading,
    isError: isDetailError,
  } = useGetCargoManifestDetailQuery(selectedManifestId ?? 0, {
    skip: selectedManifestId === null,
  });

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-1 flex-wrap items-center gap-2.5">
            <Select
              value={statusFilter}
              onValueChange={(value) =>
                setStatusFilter(value as ManifestStatusFilter)
              }
            >
              <SelectTrigger className="w-44" aria-label="Filter manifest status">
                <SelectValue placeholder="All Statuses" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Statuses</SelectItem>
                {MANIFEST_STATUSES.map((status) => (
                  <SelectItem key={status} value={status}>
                    {status}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={fleetFilter} onValueChange={setFleetFilter}>
              <SelectTrigger className="w-48" aria-label="Filter manifest aircraft">
                <SelectValue placeholder="All Freighters" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Freighters</SelectItem>
                {fleet.map((frame) => (
                  <SelectItem key={frame.id} value={String(frame.id)}>
                    {frame.registration} (#{frame.id})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center gap-2">
            <Badge variant="outline" className="font-mono">
              {manifests.length} {manifests.length === 1 ? "manifest" : "manifests"}
            </Badge>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => refetch()}
              disabled={isFetching}
              aria-label="Refresh manifests"
            >
              <RiRefreshLine
                size={15}
                className={isFetching ? "animate-spin" : ""}
                aria-hidden="true"
              />
              <span>Refresh</span>
            </Button>
          </div>
        </div>
      </Card>

      {isError && (
        <Card className="border-red-500/40 bg-red-500/5 p-4 text-sm text-red-600 dark:text-red-400">
          <div className="flex items-center gap-2">
            <RiAlertLine size={16} aria-hidden="true" />
            <span>Failed to load cargo manifests.</span>
          </div>
        </Card>
      )}

      <Card className="overflow-hidden">
        <Table variant="burgundy" density="compact">
          <TableHeader>
            <TableRow>
              <TableHead>Manifest &amp; Schedule</TableHead>
              <TableHead>Aircraft &amp; Mode</TableHead>
              <TableHead>Route</TableHead>
              <TableHead>Pilots</TableHead>
              <TableHead>Load &amp; NOTOC</TableHead>
              <TableHead>Landing &amp; PIREPs</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              Array.from({ length: 4 }).map((_, idx) => (
                <TableRow key={`skeleton-${idx}`}>
                  <TableCell colSpan={7}>
                    <Skeleton className="h-8 w-full" />
                  </TableCell>
                </TableRow>
              ))
            ) : manifests.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={7}
                  className="py-10 text-center text-sm text-muted-foreground"
                >
                  No manifests match the current filters.
                </TableCell>
              </TableRow>
            ) : (
              manifests.map((manifest) => {
                const reg = fleetLabelMap.get(manifest.fleet_id);
                return (
                  <TableRow
                    key={manifest.id}
                    onClick={() => setSelectedManifestId(manifest.id)}
                    className="cursor-pointer transition-colors hover:bg-muted/50"
                  >
                    <TableCell mono className="font-bold text-foreground">
                      #{manifest.id} &middot; {manifest.schedule_id}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1.5 font-mono text-xs font-semibold text-foreground">
                        <RiPlaneLine size={14} aria-hidden="true" />
                        <span>{reg ?? `Fleet #${manifest.fleet_id}`}</span>
                      </div>
                      <Badge
                        variant={manifest.mode === "LIVE" ? "burgundy" : "outline"}
                        className="mt-1 font-mono"
                      >
                        {manifest.mode}
                      </Badge>
                    </TableCell>
                    <TableCell mono className="text-xs font-semibold">
                      {manifest.origin_icao} &rarr; {formatManifestDestination(manifest)}
                    </TableCell>
                    <TableCell mono className="text-xs text-muted-foreground">
                      <div>Dep #{manifest.departure_pilot_id}</div>
                      <div>Arr #{manifest.arrival_pilot_id}</div>
                    </TableCell>
                    <TableCell mono className="text-xs">
                      <div>
                        {manifest.total_pallets} pallets &middot;{" "}
                        {manifest.total_weight_kg.toLocaleString()} kg
                      </div>
                      {manifest.has_notoc ? (
                        <Badge variant="tod" className="mt-1 font-mono">
                          NOTOC
                        </Badge>
                      ) : (
                        <span className="text-muted-foreground">Standard load</span>
                      )}
                    </TableCell>
                    <TableCell mono className="text-xs text-muted-foreground">
                      <div>
                        {manifest.landing_fpm !== null
                          ? `${manifest.landing_fpm} fpm`
                          : "Pending arrival"}
                      </div>
                      <div>
                        PIREPs: {manifest.departure_pirep_id ?? "—"} /{" "}
                        {manifest.arrival_pirep_id ?? "—"}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={manifestBadgeVariant(manifest.status)}
                        className="font-mono"
                      >
                        {manifest.status}
                      </Badge>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </Card>

      <Sheet
        open={selectedManifestId !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedManifestId(null);
        }}
      >
        <SheetContent
          side="right"
          className="flex w-full flex-col gap-5 overflow-y-auto sm:max-w-lg"
        >
          <SheetHeader>
            <SheetTitle className="flex items-center gap-2 font-mono">
              <RiFileList3Line
                size={18}
                className="text-primary"
                aria-hidden="true"
              />
              <span>
                {manifestDetail
                  ? `Manifest #${manifestDetail.id} · ${manifestDetail.schedule_id}`
                  : `Manifest #${selectedManifestId ?? ""}`}
              </span>
            </SheetTitle>
            <SheetDescription>
              {manifestDetail
                ? `${manifestDetail.origin_icao} -> ${formatManifestDestination(manifestDetail)} (${manifestDetail.mode})`
                : "Inspect frozen manifest items, special-load NOTOC declarations, and linked PIREPs."}
            </SheetDescription>
          </SheetHeader>

          {isDetailLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-32 w-full" />
            </div>
          ) : isDetailError ? (
            <p className="text-sm text-red-600 dark:text-red-400">
              Failed to load manifest details.
            </p>
          ) : manifestDetail ? (
            <div className="space-y-4">
              <DispatchCenterLink manifestId={manifestDetail.id} />

              <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-muted/30 p-4 font-mono text-xs">
                <div>
                  <div className="text-muted-foreground">Total Pallets</div>
                  <div className="font-bold text-foreground">
                    {manifestDetail.total_pallets}
                  </div>
                </div>
                <div>
                  <div className="text-muted-foreground">Frozen Weight</div>
                  <div className="font-bold text-foreground">
                    {manifestDetail.total_weight_kg.toLocaleString()} kg (
                    {manifestDetail.total_weight_lbs.toLocaleString()} lbs)
                  </div>
                </div>
                <div>
                  <div className="text-muted-foreground">Departure PIREP</div>
                  <div className="font-bold text-foreground">
                    {manifestDetail.departure_pirep_id
                      ? `#${manifestDetail.departure_pirep_id}`
                      : "Pending"}
                  </div>
                </div>
                <div>
                  <div className="text-muted-foreground">Arrival PIREP / FPM</div>
                  <div className="font-bold text-foreground">
                    {manifestDetail.arrival_pirep_id
                      ? `#${manifestDetail.arrival_pirep_id}`
                      : "Pending"}{" "}
                    ({manifestDetail.landing_fpm ?? "—"} fpm)
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  NOTOC Items ({manifestDetail.notoc_items.length})
                </h3>
                {manifestDetail.notoc_items.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No special-load or dangerous-goods items on this manifest.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {manifestDetail.notoc_items.map((item) => (
                      <ManifestItemRow key={`notoc-${item.id}`} item={item} />
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Manifest Items ({manifestDetail.items.length})
                </h3>
                {manifestDetail.items.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No manifest items recorded.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {manifestDetail.items.map((item) => (
                      <ManifestItemRow key={item.id} item={item} />
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}
