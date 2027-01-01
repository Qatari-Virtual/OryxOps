import { useState } from "react";
import { RiAddLine, RiAlertLine, RiFlightTakeoffLine } from "@remixicon/react";
import { HoldToConfirmButton } from "@/components/kokonut/hold-to-confirm";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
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
  useCreateVipFleetMutation,
  useForceReleaseVipFleetMutation,
  useListVipAdminFleetQuery,
  useUpdateVipFleetMutation,
} from "@/store/api/vipAdminApi";
import type { VipDivision, VipFleetMode } from "@/types/vip";

export function VipFleetTab() {
  const { data: fleet, isLoading, isError, refetch } = useListVipAdminFleetQuery();
  const [createFleet, { isLoading: creating }] = useCreateVipFleetMutation();
  const [updateFleet] = useUpdateVipFleetMutation();
  const [forceRelease] = useForceReleaseVipFleetMutation();
  const [actionError, setActionError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [reg, setReg] = useState("");
  const [callsignSuffix, setCallsignSuffix] = useState("");
  const [division, setDivision] = useState<VipDivision>("AMIRI");
  const [typeIcao, setTypeIcao] = useState("A319");
  const [mode, setMode] = useState<VipFleetMode>("VIRTUAL");
  const [currentIcao, setCurrentIcao] = useState("OTHH");

  if (isLoading) {
    return <Skeleton className="h-64 w-full rounded-2xl" />;
  }
  if (isError || !fleet) {
    return (
      <div className="flex items-center gap-3 text-sm">
        <span className="text-muted-foreground">Could not load VIP fleet.</span>
        <button type="button" onClick={() => refetch()} className="font-semibold text-primary underline">
          Retry
        </button>
      </div>
    );
  }

  const handleModeChange = async (fleetId: number, mode: VipFleetMode) => {
    setActionError(null);
    try {
      await updateFleet({ fleetId, body: { mode } }).unwrap();
    } catch {
      setActionError("Failed to update aircraft mode.");
    }
  };

  const handleForceRelease = async (fleetId: number) => {
    setActionError(null);
    try {
      await forceRelease(fleetId).unwrap();
    } catch {
      setActionError("Failed to force-release aircraft.");
    }
  };

  const handleAddTail = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);
    try {
      await createFleet({
        registration: reg.trim().toUpperCase(),
        callsign_suffix: callsignSuffix.trim() || null,
        division,
        type_icao: typeIcao.trim().toUpperCase(),
        mode,
        current_icao: currentIcao.trim().toUpperCase() || "OTHH",
      }).unwrap();
      setReg("");
      setCallsignSuffix("");
      setOpen(false);
    } catch (err: unknown) {
      setActionError((err as { data?: { detail?: string } })?.data?.detail || "Failed to add aircraft.");
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm tabular-nums text-muted-foreground">{fleet.length} aircraft</p>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button size="sm">
              <RiAddLine className="mr-1.5 h-4 w-4" aria-hidden="true" />
              Add Tail
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Add VIP Aircraft</DialogTitle>
              <DialogDescription>Register a new Amiri or Executive tail.</DialogDescription>
            </DialogHeader>
            <form onSubmit={handleAddTail} className="space-y-3 py-1">
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1 text-sm">
                  <span className="font-medium">Registration</span>
                  <Input
                    required
                    value={reg}
                    onChange={(e) => setReg(e.target.value.toUpperCase())}
                    placeholder="A7-VIP"
                  />
                </label>
                <label className="space-y-1 text-sm">
                  <span className="font-medium">Callsign Suffix</span>
                  <Input
                    value={callsignSuffix}
                    onChange={(e) => setCallsignSuffix(e.target.value)}
                    placeholder="AMIRI 11"
                  />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1 text-sm">
                  <span className="font-medium">Division</span>
                  <select
                    value={division}
                    onChange={(e) => setDivision(e.target.value as VipDivision)}
                    className="flex h-10 w-full rounded-xl border border-border bg-background px-2 text-sm"
                  >
                    <option value="AMIRI">AMIRI</option>
                    <option value="EXECUTIVE">EXECUTIVE</option>
                  </select>
                </label>
                <label className="space-y-1 text-sm">
                  <span className="font-medium">Type ICAO</span>
                  <Input
                    required
                    value={typeIcao}
                    onChange={(e) => setTypeIcao(e.target.value.toUpperCase())}
                    placeholder="A319"
                  />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1 text-sm">
                  <span className="font-medium">Mode</span>
                  <select
                    value={mode}
                    onChange={(e) => setMode(e.target.value as VipFleetMode)}
                    className="flex h-10 w-full rounded-xl border border-border bg-background px-2 text-sm"
                  >
                    <option value="VIRTUAL">VIRTUAL</option>
                    <option value="LIVE">LIVE</option>
                  </select>
                </label>
                <label className="space-y-1 text-sm">
                  <span className="font-medium">Current ICAO</span>
                  <Input
                    required
                    minLength={4}
                    maxLength={4}
                    value={currentIcao}
                    onChange={(e) => setCurrentIcao(e.target.value.toUpperCase())}
                    className="tabular-nums"
                  />
                </label>
              </div>
              <DialogFooter className="pt-2">
                <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={creating}>
                  {creating ? "Adding..." : "Add Aircraft"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>
      {actionError && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {actionError}
        </p>
      )}
      <Card className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Tail</TableHead>
              <TableHead>Division</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Parked</TableHead>
              <TableHead>Mode</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {fleet.map((row) => (
              <TableRow key={row.id}>
                <TableCell className="font-bold tabular-nums">{row.registration}</TableCell>
                <TableCell className="text-sm">{row.division}</TableCell>
                <TableCell className="text-sm tabular-nums">{row.type_icao}</TableCell>
                <TableCell className="text-sm font-semibold tabular-nums">{row.current_icao}</TableCell>
                <TableCell>
                  <select
                    value={row.mode}
                    onChange={(e) => handleModeChange(row.id, e.target.value as VipFleetMode)}
                    aria-label={`Mode for ${row.registration}`}
                    className="h-8 rounded-lg border border-border bg-background px-2 text-xs font-medium"
                  >
                    <option value="VIRTUAL">VIRTUAL</option>
                    <option value="LIVE">LIVE</option>
                    <option value="RETIRED">RETIRED</option>
                  </select>
                </TableCell>
                <TableCell className="text-sm">
                  {row.status === "IN_FLIGHT" ? (
                    <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                      <RiFlightTakeoffLine className="h-4 w-4" aria-hidden="true" />
                      Airborne
                    </span>
                  ) : row.status === "CLAIMED" ? (
                    <span className="inline-flex items-center gap-1 font-medium text-amber-600 dark:text-amber-400">
                      <RiAlertLine className="h-4 w-4" aria-hidden="true" />
                      Claimed
                    </span>
                  ) : row.status === "MAINTENANCE" ? (
                    <span className="text-muted-foreground">Maintenance</span>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </TableCell>
                <TableCell className="text-right">
                  {(row.status === "CLAIMED" || row.status === "IN_FLIGHT") && (
                    <HoldToConfirmButton
                      onConfirm={() => handleForceRelease(row.id)}
                      className="h-8 rounded-lg border border-destructive/40 px-2.5 text-xs font-medium text-destructive hover:bg-destructive/10"
                    >
                      Hold to Release
                    </HoldToConfirmButton>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
