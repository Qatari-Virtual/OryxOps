import { useMemo, useState, type FormEvent } from "react";
import {
  RiAddLine,
  RiAlertLine,
  RiCheckLine,
  RiRefreshLine,
  RiSaveLine,
} from "@remixicon/react";
import { ShimmerInput } from "@/components/kokonut/shimmer-input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  useCreateCargoAirportMutation,
  useListCargoAirportsQuery,
  useUpdateCargoAirportMutation,
} from "@/store/api/cargoAdminApi";
import type { AirportTier, CargoAirportOut } from "@/types/cargo";

type TierFilter = "ALL" | AirportTier;

interface RowDraft {
  tier?: AirportTier;
  pallet_capacity?: string;
}

function extractErrorMessage(err: unknown, fallback: string): string {
  if (err && typeof err === "object") {
    const data = (err as { data?: { detail?: unknown; message?: string } }).data;
    if (typeof data?.detail === "string") return data.detail;
    if (typeof data?.message === "string") return data.message;
  }
  return fallback;
}

export default function AdminAirportsTab() {
  const {
    data: airports = [],
    isLoading,
    isError,
    refetch,
  } = useListCargoAirportsQuery();

  const [createAirport, { isLoading: isCreating }] =
    useCreateCargoAirportMutation();
  const [updateAirport] = useUpdateCargoAirportMutation();

  const [searchTerm, setSearchTerm] = useState("");
  const [tierFilter, setTierFilter] = useState<TierFilter>("ALL");
  const [drafts, setDrafts] = useState<Record<string, RowDraft>>({});
  const [savingIcao, setSavingIcao] = useState<string | null>(null);
  const [togglingIcao, setTogglingIcao] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    kind: "success" | "error";
    message: string;
  } | null>(null);

  // Add Airport modal state
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [newIcao, setNewIcao] = useState("");
  const [newTier, setNewTier] = useState<AirportTier>("SPOKE");
  const [newCapacity, setNewCapacity] = useState("50");
  const [newIsActive, setNewIsActive] = useState(true);
  const [modalError, setModalError] = useState<string | null>(null);

  const filteredAirports = useMemo(() => {
    const q = searchTerm.trim().toUpperCase();
    return airports.filter((airport) => {
      const matchesIcao = !q || airport.icao.includes(q);
      const matchesTier = tierFilter === "ALL" || airport.tier === tierFilter;
      return matchesIcao && matchesTier;
    });
  }, [airports, searchTerm, tierFilter]);

  function updateDraft(
    airport: CargoAirportOut,
    patch: Partial<RowDraft>,
  ) {
    setDrafts((prev) => {
      const nextDraft: RowDraft = { ...prev[airport.icao], ...patch };
      const tierSame = (nextDraft.tier ?? airport.tier) === airport.tier;
      const capSame =
        (nextDraft.pallet_capacity ?? String(airport.pallet_capacity)) ===
        String(airport.pallet_capacity);
      if (tierSame && capSame) {
        const rest = { ...prev };
        delete rest[airport.icao];
        return rest;
      }
      return { ...prev, [airport.icao]: nextDraft };
    });
  }

  async function handleSaveRow(airport: CargoAirportOut) {
    const draft = drafts[airport.icao];
    if (!draft) return;

    const nextTier = draft.tier ?? airport.tier;
    const rawCap = draft.pallet_capacity ?? String(airport.pallet_capacity);
    const parsedCap = Number(rawCap);
    if (!Number.isInteger(parsedCap) || parsedCap < 0 || parsedCap > 2000) {
      setFeedback({
        kind: "error",
        message: `Capacity for ${airport.icao} must be a non-negative whole number up to 2000.`,
      });
      return;
    }

    setSavingIcao(airport.icao);
    setFeedback(null);
    try {
      await updateAirport({
        icao: airport.icao,
        tier: nextTier,
        pallet_capacity: parsedCap,
      }).unwrap();
      setDrafts((prev) => {
        const rest = { ...prev };
        delete rest[airport.icao];
        return rest;
      });
      setFeedback({
        kind: "success",
        message: `Saved ${airport.icao} (${nextTier}, ${parsedCap} pallets).`,
      });
    } catch (err) {
      setFeedback({
        kind: "error",
        message: extractErrorMessage(err, `Failed to update ${airport.icao}.`),
      });
    } finally {
      setSavingIcao(null);
    }
  }

  async function handleToggleActive(airport: CargoAirportOut) {
    setTogglingIcao(airport.icao);
    setFeedback(null);
    try {
      const updated = await updateAirport({
        icao: airport.icao,
        is_active: !airport.is_active,
      }).unwrap();
      setFeedback({
        kind: "success",
        message: `${updated.icao} is now ${updated.is_active ? "Active" : "Paused"}.`,
      });
    } catch (err) {
      setFeedback({
        kind: "error",
        message: extractErrorMessage(err, `Failed to toggle ${airport.icao}.`),
      });
    } finally {
      setTogglingIcao(null);
    }
  }

  async function handleCreateAirport(event: FormEvent) {
    event.preventDefault();
    setModalError(null);

    const normalizedIcao = newIcao.trim().toUpperCase();
    if (!/^[A-Z]{4}$/.test(normalizedIcao)) {
      setModalError("ICAO code must be a 4-letter uppercase code (e.g. EDDF).");
      return;
    }

    const parsedCap = Number(newCapacity);
    if (
      newCapacity.trim() === "" ||
      !Number.isInteger(parsedCap) ||
      parsedCap < 0 ||
      parsedCap > 2000
    ) {
      setModalError(
        "Pallet capacity must be a non-negative whole number between 0 and 2000.",
      );
      return;
    }

    try {
      await createAirport({
        icao: normalizedIcao,
        tier: newTier,
        pallet_capacity: parsedCap,
        is_active: newIsActive,
      }).unwrap();
      setIsAddOpen(false);
      setNewIcao("");
      setNewTier("SPOKE");
      setNewCapacity("50");
      setNewIsActive(true);
      setFeedback({
        kind: "success",
        message: `Added airport ${normalizedIcao} (${newTier}, ${parsedCap} pallets).`,
      });
    } catch (err) {
      setModalError(
        extractErrorMessage(err, `Unable to create airport ${normalizedIcao}.`),
      );
    }
  }

  if (isLoading) {
    return (
      <div className="space-y-4" aria-label="Loading cargo airports">
        <Skeleton className="h-16 w-full rounded-2xl" />
        <Skeleton className="h-80 w-full rounded-2xl" />
      </div>
    );
  }

  if (isError) {
    return (
      <Card variant="accent-stripe">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <RiAlertLine size={18} className="text-destructive" aria-hidden="true" />
            <span>Unable to Load Cargo Airports</span>
          </CardTitle>
          <CardDescription>
            Could not fetch the airport list from the server.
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

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-1 flex-wrap items-center gap-2.5">
            <div className="w-full max-w-xs">
              <ShimmerInput
                mono
                sizeVariant="sm"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value.toUpperCase())}
                onClear={() => setSearchTerm("")}
                placeholder="Search ICAO code (e.g. OTHH)..."
                aria-label="Search airports by ICAO"
                className="uppercase"
              />
            </div>

            <div className="w-36">
              <Select
                value={tierFilter}
                onValueChange={(val) => setTierFilter(val as TierFilter)}
              >
                <SelectTrigger aria-label="Filter by tier" className="h-8 text-xs">
                  <SelectValue placeholder="All Tiers" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Tiers</SelectItem>
                  <SelectItem value="HUB">HUB</SelectItem>
                  <SelectItem value="MAJOR">MAJOR</SelectItem>
                  <SelectItem value="SPOKE">SPOKE</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <Badge variant="burgundy" className="font-mono tabular-nums">
              {filteredAirports.length}{" "}
              {filteredAirports.length === 1 ? "airport" : "airports"}
            </Badge>
          </div>

          <Dialog
            open={isAddOpen}
            onOpenChange={(open) => {
              setIsAddOpen(open);
              if (open) setModalError(null);
            }}
          >
            <DialogTrigger asChild>
              <Button
                type="button"
                size="sm"
                icon={<RiAddLine size={16} aria-hidden="true" />}
              >
                Add Airport
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Add Cargo Airport</DialogTitle>
                <DialogDescription>
                  Enable an airport for automated cargo spawning and route generation.
                </DialogDescription>
              </DialogHeader>

              <form onSubmit={handleCreateAirport} className="space-y-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="cargo-new-icao"
                    className="block text-xs font-semibold text-muted-foreground"
                  >
                    ICAO Code
                  </label>
                  <Input
                    id="cargo-new-icao"
                    mono
                    maxLength={4}
                    placeholder="e.g. EDDF"
                    value={newIcao}
                    onChange={(e) => setNewIcao(e.target.value.toUpperCase())}
                    className="uppercase"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="cargo-new-tier"
                      className="block text-xs font-semibold text-muted-foreground"
                    >
                      Network Tier
                    </label>
                    <Select
                      value={newTier}
                      onValueChange={(val) => setNewTier(val as AirportTier)}
                    >
                      <SelectTrigger id="cargo-new-tier" aria-label="New airport tier">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="HUB">HUB</SelectItem>
                        <SelectItem value="MAJOR">MAJOR</SelectItem>
                        <SelectItem value="SPOKE">SPOKE</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="cargo-new-capacity"
                      className="block text-xs font-semibold text-muted-foreground"
                    >
                      Pallet Capacity
                    </label>
                    <Input
                      id="cargo-new-capacity"
                      mono
                      type="number"
                      value={newCapacity}
                      onChange={(e) => setNewCapacity(e.target.value)}
                    />
                  </div>
                </div>

                <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={newIsActive}
                    onChange={(e) => setNewIsActive(e.target.checked)}
                    className="h-4 w-4 rounded border-border accent-primary"
                  />
                  <span>Active for cargo spawning immediately</span>
                </label>

                {modalError && (
                  <p role="alert" className="text-xs font-medium text-destructive">
                    {modalError}
                  </p>
                )}

                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setIsAddOpen(false)}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" size="sm" loading={isCreating}>
                    Create Airport
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </div>
      </Card>

      {feedback && (
        <div
          role={feedback.kind === "error" ? "alert" : "status"}
          className={
            feedback.kind === "error"
              ? "flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-xs font-medium text-destructive"
              : "flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-xs font-medium text-foreground"
          }
        >
          {feedback.kind === "error" ? (
            <RiAlertLine size={15} className="shrink-0" aria-hidden="true" />
          ) : (
            <RiCheckLine
              size={15}
              className="shrink-0 text-status-airborne"
              aria-hidden="true"
            />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      <Card className="overflow-hidden">
        <Table variant="burgundy" density="compact">
          <TableHeader>
            <TableRow>
              <TableHead>Airport (ICAO)</TableHead>
              <TableHead>Network Tier</TableHead>
              <TableHead>Warehouse Capacity</TableHead>
              <TableHead>Status</TableHead>
              <TableHead align="right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredAirports.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={5}
                  className="py-8 text-center text-xs text-muted-foreground"
                >
                  No airports match your current filter.
                </TableCell>
              </TableRow>
            ) : (
              filteredAirports.map((airport) => {
                const draft = drafts[airport.icao];
                const currentTier = draft?.tier ?? airport.tier;
                const currentCap =
                  draft?.pallet_capacity ?? String(airport.pallet_capacity);
                const isDirty = Boolean(draft);
                const isSaving = savingIcao === airport.icao;
                const isToggling = togglingIcao === airport.icao;

                return (
                  <TableRow
                    key={airport.icao}
                    className={isDirty ? "bg-brand-pale/70" : undefined}
                  >
                    <TableCell mono className="font-bold text-foreground">
                      <div className="flex items-center gap-2">
                        <span>{airport.icao}</span>
                        {isDirty && <Badge variant="tod">Unsaved</Badge>}
                      </div>
                    </TableCell>
                    <TableCell className="w-36">
                      <Select
                        value={currentTier}
                        onValueChange={(val) =>
                          updateDraft(airport, { tier: val as AirportTier })
                        }
                      >
                        <SelectTrigger
                          aria-label={`Tier for ${airport.icao}`}
                          className="h-8 w-28 text-xs"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="HUB">HUB</SelectItem>
                          <SelectItem value="MAJOR">MAJOR</SelectItem>
                          <SelectItem value="SPOKE">SPOKE</SelectItem>
                        </SelectContent>
                      </Select>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <Input
                          mono
                          type="number"
                          min={0}
                          max={2000}
                          value={currentCap}
                          onChange={(e) =>
                            updateDraft(airport, {
                              pallet_capacity: e.target.value,
                            })
                          }
                          aria-label={`Capacity for ${airport.icao}`}
                          className="h-8 w-24 text-xs"
                        />
                        <span className="text-xs text-muted-foreground">
                          pallets
                        </span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={isToggling}
                        onClick={() => handleToggleActive(airport)}
                        aria-label={`Toggle status for ${airport.icao}`}
                        className="h-auto p-0 hover:bg-transparent"
                      >
                        <Badge variant={airport.is_active ? "airborne" : "outline"}>
                          {airport.is_active ? "Active" : "Paused"}
                        </Badge>
                      </Button>
                    </TableCell>
                    <TableCell align="right">
                      <Button
                        type="button"
                        size="sm"
                        variant={isDirty ? "default" : "outline"}
                        disabled={!isDirty || isSaving}
                        loading={isSaving}
                        onClick={() => handleSaveRow(airport)}
                        aria-label={`Save ${airport.icao}`}
                        icon={<RiSaveLine size={14} aria-hidden="true" />}
                      >
                        Save
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
