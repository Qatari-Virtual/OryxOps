import { useMemo, useState, type FormEvent } from "react";
import {
  RiAlertLine,
  RiArrowLeftSLine,
  RiArrowRightSLine,
  RiBox3Line,
  RiCheckLine,
  RiHistoryLine,
  RiRefreshLine,
} from "@remixicon/react";
import { HoldToConfirmButton } from "@/components/kokonut/hold-to-confirm";
import { ShimmerInput } from "@/components/kokonut/shimmer-input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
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
import { TimelineItem, VerticalTimeline } from "@/components/ui/timeline";
import { useGetPalletEventsQuery } from "@/store/api/cargoApi";
import {
  useDeleteAdminCargoPalletMutation,
  useListAdminCargoPalletsQuery,
  useUpdateAdminCargoPalletMutation,
} from "@/store/api/cargoAdminApi";
import type {
  CargoPalletEventOut,
  CargoPalletOut,
  PalletEventType,
  PalletStatus,
} from "@/types/cargo";

type PalletStatusFilter = "ALL" | PalletStatus;

const PAGE_SIZE = 20;

const PALLET_STATUSES: PalletStatus[] = [
  "OPEN",
  "RESERVED",
  "IN_PLANE",
  "DELIVERED",
  "EXPIRED",
];

function palletBadgeVariant(
  status: PalletStatus,
): "airborne" | "tod" | "radar" | "stopped" | "outline" {
  if (status === "OPEN" || status === "DELIVERED") return "airborne";
  if (status === "RESERVED") return "tod";
  if (status === "IN_PLANE") return "radar";
  if (status === "EXPIRED") return "stopped";
  return "outline";
}

function eventTimelineStatus(
  eventType: PalletEventType,
): "completed" | "active" | "pending" | "error" {
  if (eventType === "EXPIRED") return "error";
  if (eventType === "RESERVED") return "active";
  return "completed";
}

function formatUtcTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toISOString().replace("T", " ").slice(0, 16) + "Z";
}

function formatEventLocations(ev: CargoPalletEventOut): string | null {
  if (!ev.from_location && !ev.to_location) return null;
  return `${ev.from_location ?? "—"} -> ${ev.to_location ?? "—"}`;
}

export default function AdminPalletsTab() {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<PalletStatusFilter>("ALL");
  const [icaoFilter, setIcaoFilter] = useState("");
  const [page, setPage] = useState(1);

  const [selectedPalletId, setSelectedPalletId] = useState<string | null>(null);
  const [editStatus, setEditStatus] = useState<PalletStatus>("OPEN");
  const [editIcao, setEditIcao] = useState("");
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [sheetMessage, setSheetMessage] = useState<string | null>(null);

  const normalizedIcao = icaoFilter.trim().toUpperCase();
  const normalizedSearch = search.trim();

  const queryArgs = useMemo(
    () => ({
      status: statusFilter === "ALL" ? undefined : statusFilter,
      current_icao: normalizedIcao || undefined,
      search: normalizedSearch || undefined,
      page,
      page_size: PAGE_SIZE,
    }),
    [statusFilter, normalizedIcao, normalizedSearch, page],
  );

  const { data, isLoading, isFetching, isError, refetch } =
    useListAdminCargoPalletsQuery(queryArgs);

  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const selectedPallet: CargoPalletOut | null = useMemo(
    () => items.find((p) => p.pallet_id === selectedPalletId) ?? null,
    [items, selectedPalletId],
  );

  const {
    data: events,
    isLoading: isEventsLoading,
    isError: isEventsError,
  } = useGetPalletEventsQuery(selectedPalletId ?? "", {
    skip: !selectedPalletId,
  });

  const [updatePallet, { isLoading: isSaving }] =
    useUpdateAdminCargoPalletMutation();
  const [deletePallet, { isLoading: isDeleting }] =
    useDeleteAdminCargoPalletMutation();

  const handleOpenPallet = (pallet: CargoPalletOut) => {
    setSelectedPalletId(pallet.pallet_id);
    setEditStatus(pallet.status);
    setEditIcao(pallet.current_icao ?? "");
    setSheetError(null);
    setSheetMessage(null);
  };

  const handleCloseSheet = (open: boolean) => {
    if (!open) {
      setSelectedPalletId(null);
      setSheetError(null);
      setSheetMessage(null);
    }
  };

  const handleSaveOverride = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedPalletId) return;
    setSheetError(null);
    setSheetMessage(null);

    const cleanedIcao = editIcao.trim().toUpperCase();
    try {
      await updatePallet({
        palletId: selectedPalletId,
        status: editStatus,
        current_icao: cleanedIcao || null,
      }).unwrap();
      setSheetMessage("Pallet updated.");
    } catch {
      setSheetError("Failed to update pallet. Verify ICAO code and try again.");
    }
  };

  const handleDeletePallet = async () => {
    if (!selectedPalletId) return;
    setSheetError(null);
    try {
      await deletePallet(selectedPalletId).unwrap();
      setSelectedPalletId(null);
    } catch {
      setSheetError("Could not delete this pallet. It may be linked to an active manifest.");
    }
  };

  const startRow = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const endRow = Math.min(total, page * PAGE_SIZE);

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-1 flex-wrap items-center gap-2.5">
            <div className="w-full sm:max-w-xs">
              <ShimmerInput
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search Pallet ID or ICAO..."
                aria-label="Search pallets"
              />
            </div>

            <Select
              value={statusFilter}
              onValueChange={(value) => {
                setStatusFilter(value as PalletStatusFilter);
                setPage(1);
              }}
            >
              <SelectTrigger className="w-40" aria-label="Filter pallet status">
                <SelectValue placeholder="All Statuses" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Statuses</SelectItem>
                {PALLET_STATUSES.map((status) => (
                  <SelectItem key={status} value={status}>
                    {status}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Input
              value={icaoFilter}
              onChange={(e) => {
                setIcaoFilter(e.target.value.toUpperCase());
                setPage(1);
              }}
              placeholder="Current ICAO (e.g. OTHH)"
              aria-label="Filter current ICAO"
              maxLength={4}
              className="w-44 font-mono uppercase"
            />
          </div>

          <div className="flex items-center gap-2">
            <Badge variant="outline" className="font-mono">
              {total} {total === 1 ? "pallet" : "pallets"}
            </Badge>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => refetch()}
              disabled={isFetching}
              aria-label="Refresh pallets"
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
            <span>Failed to load admin pallet inventory.</span>
          </div>
        </Card>
      )}

      <Card className="overflow-hidden">
        <Table variant="burgundy" density="compact">
          <TableHeader>
            <TableRow>
              <TableHead>Pallet &amp; Item</TableHead>
              <TableHead>Tier</TableHead>
              <TableHead>Route &amp; Location</TableHead>
              <TableHead>Weight &amp; Deck</TableHead>
              <TableHead>Flags</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              Array.from({ length: 5 }).map((_, idx) => (
                <TableRow key={`skeleton-${idx}`}>
                  <TableCell colSpan={6}>
                    <Skeleton className="h-8 w-full" />
                  </TableCell>
                </TableRow>
              ))
            ) : items.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={6}
                  className="py-10 text-center text-sm text-muted-foreground"
                >
                  No pallets match the current filters.
                </TableCell>
              </TableRow>
            ) : (
              items.map((pallet) => (
                <TableRow
                  key={pallet.pallet_id}
                  onClick={() => handleOpenPallet(pallet)}
                  className="cursor-pointer transition-colors hover:bg-muted/50"
                >
                  <TableCell>
                    <div className="font-mono font-bold text-foreground">
                      {pallet.pallet_id}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {pallet.display_name}
                    </div>
                  </TableCell>
                  <TableCell className="text-xs font-medium">
                    {pallet.tier_name}
                  </TableCell>
                  <TableCell mono className="text-xs">
                    <div className="font-semibold text-foreground">
                      {pallet.origin_icao} &rarr; {pallet.destination_icao}
                    </div>
                    <div className="text-muted-foreground">
                      At:{" "}
                      {pallet.current_icao
                        ? pallet.current_icao
                        : pallet.current_fleet_id
                          ? `Fleet #${pallet.current_fleet_id}${pallet.current_slot_code ? ` (${pallet.current_slot_code})` : ""}`
                          : "Delivered"}
                    </div>
                  </TableCell>
                  <TableCell mono className="text-xs">
                    <div>{pallet.weight_kg.toLocaleString()} kg</div>
                    <div className="text-muted-foreground">
                      {pallet.slots_required}{" "}
                      {pallet.slots_required === 1 ? "slot" : "slots"} &middot;{" "}
                      {pallet.effective_deck_rule}
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {pallet.is_q_prime && (
                        <Badge variant="burgundy" className="font-mono">
                          Q-PRIME
                        </Badge>
                      )}
                      {pallet.notoc_code && (
                        <Badge variant="tod" className="font-mono">
                          NOTOC {pallet.notoc_code}
                        </Badge>
                      )}
                      {!pallet.is_q_prime && !pallet.notoc_code && (
                        <span className="text-xs text-muted-foreground">
                          Standard
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={palletBadgeVariant(pallet.status)}
                      className="font-mono"
                    >
                      {pallet.status}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3 text-xs text-muted-foreground">
          <span>
            Showing {startRow}&ndash;{endRow} of {total} pallets (Page {page} of{" "}
            {totalPages})
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={page <= 1 || isFetching}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              <RiArrowLeftSLine size={15} aria-hidden="true" />
              <span>Previous</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={page >= totalPages || isFetching}
              onClick={() => setPage((p) => p + 1)}
            >
              <span>Next</span>
              <RiArrowRightSLine size={15} aria-hidden="true" />
            </Button>
          </div>
        </div>
      </Card>

      <Sheet open={selectedPalletId !== null} onOpenChange={handleCloseSheet}>
        <SheetContent
          side="right"
          className="flex w-full flex-col gap-5 overflow-y-auto sm:max-w-lg"
        >
          <SheetHeader>
            <SheetTitle className="flex items-center gap-2 font-mono">
              <RiBox3Line size={18} className="text-primary" aria-hidden="true" />
              <span>{selectedPalletId ?? "Pallet Inspector"}</span>
            </SheetTitle>
            <SheetDescription>
              {selectedPallet
                ? `${selectedPallet.display_name} (${selectedPallet.tier_name}) — ${selectedPallet.origin_icao} to ${selectedPallet.destination_icao}`
                : "Inspect pallet audit trail and apply safe admin overrides."}
            </SheetDescription>
          </SheetHeader>

          {selectedPallet && (
            <div className="space-y-4">
              <div className="rounded-xl border border-border bg-muted/30 p-4">
                <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Admin Override &amp; Safety Controls
                </h3>

                <form onSubmit={handleSaveOverride} className="space-y-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <label
                        htmlFor="admin-pallet-status"
                        className="text-xs font-medium text-muted-foreground"
                      >
                        Pallet Status
                      </label>
                      <Select
                        value={editStatus}
                        onValueChange={(value) =>
                          setEditStatus(value as PalletStatus)
                        }
                      >
                        <SelectTrigger id="admin-pallet-status">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {PALLET_STATUSES.map((st) => (
                            <SelectItem key={st} value={st}>
                              {st}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1">
                      <label
                        htmlFor="admin-pallet-icao"
                        className="text-xs font-medium text-muted-foreground"
                      >
                        Current Airport ICAO
                      </label>
                      <Input
                        id="admin-pallet-icao"
                        value={editIcao}
                        onChange={(e) => setEditIcao(e.target.value.toUpperCase())}
                        placeholder="OTHH"
                        maxLength={4}
                        className="font-mono uppercase"
                      />
                    </div>
                  </div>

                  {sheetError && (
                    <p className="text-xs font-medium text-red-600 dark:text-red-400">
                      {sheetError}
                    </p>
                  )}
                  {sheetMessage && (
                    <p className="flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                      <RiCheckLine size={14} aria-hidden="true" />
                      <span>{sheetMessage}</span>
                    </p>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <Button type="submit" size="sm" disabled={isSaving}>
                      {isSaving ? "Saving..." : "Save Changes"}
                    </Button>

                    <HoldToConfirmButton
                      duration={1500}
                      disabled={isDeleting}
                      onConfirm={handleDeletePallet}
                      className="bg-red-600 text-white hover:bg-red-700"
                    >
                      Delete Test Pallet
                    </HoldToConfirmButton>
                  </div>
                </form>
              </div>

              <div className="space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  <RiHistoryLine size={15} aria-hidden="true" />
                  <span>Event Timeline</span>
                </div>

                {isEventsLoading ? (
                  <div className="space-y-2">
                    <Skeleton className="h-16 w-full" />
                    <Skeleton className="h-16 w-full" />
                  </div>
                ) : isEventsError ? (
                  <p className="text-xs text-red-600 dark:text-red-400">
                    Failed to load event history for this pallet.
                  </p>
                ) : !events || events.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No events recorded for this pallet yet.
                  </p>
                ) : (
                  <VerticalTimeline>
                    {events.map((ev) => {
                      const locations = formatEventLocations(ev);
                      return (
                        <TimelineItem
                          key={ev.id}
                          title={ev.event_type}
                          description={ev.note ?? undefined}
                          timestamp={formatUtcTimestamp(ev.created_at)}
                          status={eventTimelineStatus(ev.event_type)}
                        >
                          {locations && (
                            <span className="font-mono text-xs text-muted-foreground">
                              {locations}
                            </span>
                          )}
                        </TimelineItem>
                      );
                    })}
                  </VerticalTimeline>
                )}
              </div>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
