import { useState } from "react";
import { RiAlertLine, RiFlightTakeoffLine } from "@remixicon/react";
import { HoldToConfirmButton } from "@/components/kokonut/hold-to-confirm";
import { Card } from "@/components/ui/card";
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
  useForceReleaseVipFleetMutation,
  useListVipAdminFleetQuery,
  useUpdateVipFleetMutation,
} from "@/store/api/vipAdminApi";
import type { VipFleetMode } from "@/types/vip";

export function VipFleetTab() {
  const { data: fleet, isLoading, isError, refetch } = useListVipAdminFleetQuery();
  const [updateFleet] = useUpdateVipFleetMutation();
  const [forceRelease] = useForceReleaseVipFleetMutation();
  const [actionError, setActionError] = useState<string | null>(null);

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

  return (
    <div className="space-y-3">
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
