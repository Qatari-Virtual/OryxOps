import { useState } from "react";
import { RiGasStationLine } from "@remixicon/react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useAddVipFuelStopMutation } from "@/store/api/vipApi";
import type { VipAssignmentLegOut, VipFboAirportOut } from "@/types/vip";

interface VipFuelStopDialogProps {
  assignmentId: number;
  leg: VipAssignmentLegOut;
  techStops: VipFboAirportOut[];
  triggerLabel?: string;
}

export function VipFuelStopDialog({
  assignmentId,
  leg,
  techStops,
  triggerLabel = "Add Fuel Stop",
}: VipFuelStopDialogProps) {
  const [open, setOpen] = useState(false);
  const [selectedIcao, setSelectedIcao] = useState(techStops[0]?.icao || "");
  const [error, setError] = useState<string | null>(null);
  const [addFuelStop, { isLoading }] = useAddVipFuelStopMutation();

  const availableStops = techStops.filter(
    (s) => s.icao !== leg.origin_icao && s.icao !== leg.destination_icao,
  );

  const handleConfirm = async () => {
    const icao = selectedIcao || availableStops[0]?.icao;
    if (!icao) return;
    setError(null);
    try {
      await addFuelStop({
        assignmentId,
        body: { after_leg_number: leg.leg_number, tech_stop_icao: icao },
      }).unwrap();
      setOpen(false);
    } catch (err: unknown) {
      const detail =
        (err as { data?: { detail?: string } })?.data?.detail || "Could not add fuel stop.";
      setError(detail);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" disabled={availableStops.length === 0}>
          <RiGasStationLine className="mr-1.5 h-4 w-4" aria-hidden="true" />
          {triggerLabel}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Insert Tech / Fuel Stop</DialogTitle>
          <DialogDescription>
            Split leg #{leg.leg_number} ({leg.origin_icao} → {leg.destination_icao}) with an
            approved refueling stop under the same flight number.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 py-2">
          {error && (
            <p role="alert" className="text-sm font-medium text-destructive">
              {error}
            </p>
          )}
          <label className="block space-y-1 text-sm">
            <span className="font-medium text-foreground">Tech-Stop Airport</span>
            <select
              value={selectedIcao || availableStops[0]?.icao || ""}
              onChange={(e) => setSelectedIcao(e.target.value)}
              className="flex h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
            >
              {availableStops.map((stop) => (
                <option key={stop.icao} value={stop.icao}>
                  {stop.icao} — {stop.fbo_name || "Tech Stop"} ({stop.region})
                </option>
              ))}
            </select>
          </label>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button onClick={handleConfirm} disabled={isLoading || availableStops.length === 0}>
            {isLoading ? "Adding..." : "Insert Stop"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
