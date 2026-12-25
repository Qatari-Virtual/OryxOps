import { useMemo, useState, type FormEvent } from "react";
import {
  RiAddLine,
  RiAlertLine,
  RiCheckLine,
  RiEditLine,
  RiRefreshLine,
} from "@remixicon/react";
import { HoldToConfirmButton } from "@/components/kokonut/hold-to-confirm";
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
import { StatusPill, type FlightStatus } from "@/components/ui/status-pill";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  useCreateAdminCargoFleetMutation,
  useForceReleaseAdminCargoFleetMutation,
  useListAdminCargoFleetQuery,
  useUpdateAdminCargoFleetMutation,
} from "@/store/api/cargoAdminApi";
import type { CargoFleetOut, FleetMode, FleetStatus } from "@/types/cargo";

type ModeFilter = "ALL" | FleetMode;

interface FleetFormState {
  registration: string;
  type_icao: string;
  mode: FleetMode;
  current_icao: string;
  live_aircraft_id: string;
  status: FleetStatus;
}

function emptyFleetForm(): FleetFormState {
  return {
    registration: "",
    type_icao: "B77F",
    mode: "VIRTUAL",
    current_icao: "OTHH",
    live_aircraft_id: "",
    status: "READY",
  };
}

function fleetToForm(frame: CargoFleetOut): FleetFormState {
  return {
    registration: frame.registration,
    type_icao: frame.type_icao,
    mode: frame.mode,
    current_icao: frame.current_icao,
    live_aircraft_id: frame.live_aircraft_id ?? "",
    status: frame.status,
  };
}

function mapFleetStatusToPill(status: FleetStatus): FlightStatus {
  switch (status) {
    case "IN_FLIGHT":
      return "airborne";
    case "CLAIMED":
      return "tod";
    case "MAINTENANCE":
      return "stopped";
    case "READY":
    default:
      return "parked";
  }
}

function formatUtcShort(iso: string | null): string {
  if (!iso) return "";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toISOString().slice(0, 16).replace("T", " ") + "Z";
}

function extractErrorMessage(err: unknown, fallback: string): string {
  if (err && typeof err === "object") {
    const data = (err as { data?: { detail?: unknown; message?: string } }).data;
    if (typeof data?.detail === "string") return data.detail;
    if (typeof data?.message === "string") return data.message;
  }
  return fallback;
}

export default function AdminFleetTab() {
  const {
    data: fleet = [],
    isLoading,
    isError,
    refetch,
  } = useListAdminCargoFleetQuery();

  const [createFleet, { isLoading: isCreating }] =
    useCreateAdminCargoFleetMutation();
  const [updateFleet, { isLoading: isUpdating }] =
    useUpdateAdminCargoFleetMutation();
  const [forceReleaseFleet] = useForceReleaseAdminCargoFleetMutation();

  const [searchTerm, setSearchTerm] = useState("");
  const [modeFilter, setModeFilter] = useState<ModeFilter>("ALL");
  const [releasingId, setReleasingId] = useState<number | null>(null);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingFrame, setEditingFrame] = useState<CargoFleetOut | null>(null);
  const [form, setForm] = useState<FleetFormState>(emptyFleetForm);
  const [modalError, setModalError] = useState<string | null>(null);

  const [feedback, setFeedback] = useState<{
    kind: "success" | "error";
    message: string;
  } | null>(null);

  const filteredFleet = useMemo(() => {
    const q = searchTerm.trim().toUpperCase();
    return fleet.filter((frame) => {
      const matchesSearch =
        !q ||
        frame.registration.toUpperCase().includes(q) ||
        frame.current_icao.toUpperCase().includes(q);
      const matchesMode = modeFilter === "ALL" || frame.mode === modeFilter;
      return matchesSearch && matchesMode;
    });
  }, [fleet, searchTerm, modeFilter]);

  function openAddModal() {
    setEditingFrame(null);
    setModalError(null);
    setForm(emptyFleetForm());
    setIsModalOpen(true);
  }

  function openEditModal(frame: CargoFleetOut) {
    setEditingFrame(frame);
    setModalError(null);
    setForm(fleetToForm(frame));
    setIsModalOpen(true);
  }

  async function handleSubmitModal(event: FormEvent) {
    event.preventDefault();
    setModalError(null);

    const reg = form.registration.trim().toUpperCase();
    const typeIcao = form.type_icao.trim().toUpperCase();
    const icao = form.current_icao.trim().toUpperCase();
    const liveId = form.live_aircraft_id.trim() || null;

    if (!editingFrame && (reg.length < 2 || reg.length > 12)) {
      setModalError("Registration must be 2–12 characters (e.g. A7-VFA).");
      return;
    }
    if (!editingFrame && (typeIcao.length < 2 || typeIcao.length > 8)) {
      setModalError("Aircraft type ICAO must be 2–8 characters (e.g. B77F).");
      return;
    }
    if (!/^[A-Z]{4}$/.test(icao)) {
      setModalError("Current airport must be a 4-letter ICAO code (e.g. OTHH).");
      return;
    }

    try {
      if (editingFrame) {
        await updateFleet({
          fleetId: editingFrame.id,
          mode: form.mode,
          current_icao: icao,
          live_aircraft_id: liveId,
          status: form.status,
        }).unwrap();
        setFeedback({
          kind: "success",
          message: `Updated ${editingFrame.registration} (${form.mode} at ${icao}).`,
        });
      } else {
        await createFleet({
          registration: reg,
          type_icao: typeIcao,
          mode: form.mode,
          current_icao: icao,
          live_aircraft_id: liveId,
        }).unwrap();
        setFeedback({
          kind: "success",
          message: `Added ${reg} (${form.mode} ${typeIcao} at ${icao}).`,
        });
      }
      setIsModalOpen(false);
    } catch (err) {
      setModalError(
        extractErrorMessage(err, "Unable to save freighter aircraft."),
      );
    }
  }

  async function handleForceRelease(frame: CargoFleetOut) {
    setReleasingId(frame.id);
    setFeedback(null);
    try {
      await forceReleaseFleet(frame.id).unwrap();
      setFeedback({
        kind: "success",
        message: `Force-released ${frame.registration} back to READY.`,
      });
    } catch (err) {
      setFeedback({
        kind: "error",
        message: extractErrorMessage(
          err,
          `Failed to force-release ${frame.registration}.`,
        ),
      });
    } finally {
      setReleasingId(null);
    }
  }

  if (isLoading) {
    return (
      <div className="space-y-4" aria-label="Loading cargo fleet">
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
            <span>Unable to Load Cargo Fleet</span>
          </CardTitle>
          <CardDescription>
            Could not fetch cargo aircraft records from the server.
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
                placeholder="Search tail or airport (e.g. A7-BFA)..."
                aria-label="Search cargo fleet"
                className="uppercase"
              />
            </div>

            <div className="w-36">
              <Select
                value={modeFilter}
                onValueChange={(val) => setModeFilter(val as ModeFilter)}
              >
                <SelectTrigger aria-label="Filter by mode" className="h-8 text-xs">
                  <SelectValue placeholder="All Modes" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Modes</SelectItem>
                  <SelectItem value="LIVE">LIVE</SelectItem>
                  <SelectItem value="VIRTUAL">VIRTUAL</SelectItem>
                  <SelectItem value="RETIRED">RETIRED</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <Badge variant="burgundy" className="font-mono tabular-nums">
              {filteredFleet.length} aircraft
            </Badge>
          </div>

          <Button
            type="button"
            size="sm"
            onClick={openAddModal}
            icon={<RiAddLine size={16} aria-hidden="true" />}
          >
            Add Aircraft
          </Button>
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
              <TableHead>Registration</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Mode</TableHead>
              <TableHead>Parked At</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Claimed Pilot / Expiry</TableHead>
              <TableHead align="right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredFleet.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={7}
                  className="py-8 text-center text-xs text-muted-foreground"
                >
                  No cargo aircraft match your current filter.
                </TableCell>
              </TableRow>
            ) : (
              filteredFleet.map((frame) => {
                const isClaimed =
                  frame.claimed_by_pilot_id !== null ||
                  frame.status === "CLAIMED" ||
                  frame.status === "IN_FLIGHT";

                return (
                  <TableRow key={frame.id}>
                    <TableCell mono className="font-bold text-foreground">
                      {frame.registration}
                    </TableCell>
                    <TableCell mono>{frame.type_icao}</TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          frame.mode === "LIVE"
                            ? "burgundy"
                            : frame.mode === "VIRTUAL"
                              ? "outline"
                              : "stopped"
                        }
                        className="font-mono"
                      >
                        {frame.mode}
                      </Badge>
                    </TableCell>
                    <TableCell mono>{frame.current_icao}</TableCell>
                    <TableCell>
                      <StatusPill
                        status={mapFleetStatusToPill(frame.status)}
                        label={frame.status}
                      />
                    </TableCell>
                    <TableCell mono className="text-xs text-muted-foreground">
                      {frame.claimed_by_pilot_id !== null ? (
                        <span>
                          Pilot #{frame.claimed_by_pilot_id}
                          {frame.claim_expires_at
                            ? ` · ${formatUtcShort(frame.claim_expires_at)}`
                            : ""}
                        </span>
                      ) : (
                        <span className="font-sans">Unclaimed</span>
                      )}
                    </TableCell>
                    <TableCell align="right">
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => openEditModal(frame)}
                          aria-label={`Edit ${frame.registration}`}
                          icon={<RiEditLine size={14} aria-hidden="true" />}
                        >
                          Edit
                        </Button>
                        {isClaimed && (
                          <HoldToConfirmButton
                            duration={1500}
                            disabled={releasingId === frame.id}
                            onConfirm={() => handleForceRelease(frame)}
                            aria-label={`Force release ${frame.registration}`}
                            className="min-h-9 px-3 py-1.5 text-xs text-destructive"
                          >
                            {releasingId === frame.id
                              ? "Releasing..."
                              : "Force Release"}
                          </HoldToConfirmButton>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </Card>

      <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editingFrame
                ? `Edit ${editingFrame.registration}`
                : "Add Freighter Aircraft"}
            </DialogTitle>
            <DialogDescription>
              Add VIRTUAL B77Fs at OTHH or upgrade a frame to LIVE by attaching its OryxGate aircraft UUID.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmitModal} className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="fleet-reg"
                  className="block text-xs font-semibold text-muted-foreground"
                >
                  Registration
                </label>
                <Input
                  id="fleet-reg"
                  mono
                  maxLength={12}
                  disabled={Boolean(editingFrame)}
                  placeholder="e.g. A7-VFA"
                  value={form.registration}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      registration: e.target.value.toUpperCase(),
                    }))
                  }
                  className="uppercase"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="fleet-type"
                  className="block text-xs font-semibold text-muted-foreground"
                >
                  Type ICAO
                </label>
                <Input
                  id="fleet-type"
                  mono
                  maxLength={8}
                  disabled={Boolean(editingFrame)}
                  value={form.type_icao}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      type_icao: e.target.value.toUpperCase(),
                    }))
                  }
                  className="uppercase"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="fleet-mode"
                  className="block text-xs font-semibold text-muted-foreground"
                >
                  Mode
                </label>
                <Select
                  value={form.mode}
                  onValueChange={(val) =>
                    setForm((f) => ({ ...f, mode: val as FleetMode }))
                  }
                >
                  <SelectTrigger id="fleet-mode" aria-label="Aircraft mode">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="VIRTUAL">VIRTUAL</SelectItem>
                    <SelectItem value="LIVE">LIVE</SelectItem>
                    <SelectItem value="RETIRED">RETIRED</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="fleet-icao"
                  className="block text-xs font-semibold text-muted-foreground"
                >
                  Current Airport
                </label>
                <Input
                  id="fleet-icao"
                  mono
                  maxLength={4}
                  value={form.current_icao}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      current_icao: e.target.value.toUpperCase(),
                    }))
                  }
                  className="uppercase"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="fleet-live-id"
                className="block text-xs font-semibold text-muted-foreground"
              >
                Live Aircraft UUID (optional)
              </label>
              <Input
                id="fleet-live-id"
                mono
                maxLength={36}
                placeholder="Optional OryxGate / Infinite Flight UUID"
                value={form.live_aircraft_id}
                onChange={(e) =>
                  setForm((f) => ({ ...f, live_aircraft_id: e.target.value }))
                }
              />
            </div>

            {editingFrame && (
              <div className="space-y-1.5">
                <label
                  htmlFor="fleet-status"
                  className="block text-xs font-semibold text-muted-foreground"
                >
                  Operational Status
                </label>
                <Select
                  value={form.status}
                  onValueChange={(val) =>
                    setForm((f) => ({ ...f, status: val as FleetStatus }))
                  }
                >
                  <SelectTrigger id="fleet-status" aria-label="Operational status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="READY">READY</SelectItem>
                    <SelectItem value="MAINTENANCE">MAINTENANCE</SelectItem>
                    <SelectItem value="CLAIMED">CLAIMED</SelectItem>
                    <SelectItem value="IN_FLIGHT">IN_FLIGHT</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}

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
                onClick={() => setIsModalOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                loading={isCreating || isUpdating}
              >
                {editingFrame ? "Save Aircraft" : "Create Aircraft"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
