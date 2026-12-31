import { useEffect, useState } from "react";
import { RiFileCheckLine, RiRefreshLine } from "@remixicon/react";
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
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  useGetVipPirepSuggestionQuery,
  useSubmitVipPirepMutation,
  useSyncVipPirepMutation,
} from "@/store/api/vipApi";
import type { VipAssignmentLegOut } from "@/types/vip";

interface VipPirepDialogProps {
  assignmentId: number;
  leg: VipAssignmentLegOut;
}

export function VipPirepDialog({ assignmentId, leg }: VipPirepDialogProps) {
  const [open, setOpen] = useState(false);
  const { data: suggestion } = useGetVipPirepSuggestionQuery(
    { assignmentId, legId: leg.id },
    { skip: !open },
  );
  const [submitPirep, { isLoading: submitting }] = useSubmitVipPirepMutation();
  const [syncPirep, { isLoading: syncing }] = useSyncVipPirepMutation();

  const [durationMinutes, setDurationMinutes] = useState("60");
  const [landingFpm, setLandingFpm] = useState("");
  const [flightDate, setFlightDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [comments, setComments] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!suggestion) return;
    setDurationMinutes(String(suggestion.suggested_duration_minutes));
    if (suggestion.suggested_landing_fpm != null) {
      setLandingFpm(String(suggestion.suggested_landing_fpm));
    }
    if (suggestion.suggested_date) {
      setFlightDate(suggestion.suggested_date);
    }
  }, [suggestion]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const mins = Number(durationMinutes);
    if (!Number.isFinite(mins) || mins < 1) {
      setError("Enter a valid flight duration in minutes.");
      return;
    }
    try {
      await submitPirep({
        assignmentId,
        body: {
          leg_id: leg.id,
          duration_minutes: Math.round(mins),
          landing_fpm: landingFpm.trim() ? Math.abs(Math.round(Number(landingFpm))) : null,
          flight_date: flightDate || null,
          comments: comments.trim() || null,
        },
      }).unwrap();
      setOpen(false);
    } catch (err: unknown) {
      setError(
        (err as { data?: { detail?: string } })?.data?.detail || "Could not submit PIREP.",
      );
    }
  };

  if (leg.status === "AWAITING_PIREP") {
    return (
      <Button
        variant="outline"
        size="sm"
        disabled={syncing}
        onClick={() => syncPirep(assignmentId)}
      >
        <RiRefreshLine className="mr-1.5 h-4 w-4" aria-hidden="true" />
        {syncing ? "Syncing..." : "Sync PIREP"}
      </Button>
    );
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm">
          <RiFileCheckLine className="mr-1.5 h-4 w-4" aria-hidden="true" />
          File PIREP
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>File VIP PIREP — Leg {leg.leg_number}</DialogTitle>
          <DialogDescription>
            {leg.origin_icao} → {leg.destination_icao}
            {suggestion
              ? ` · ${suggestion.flight_number} · ${suggestion.multiplier}x multiplier`
              : ""}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-3 py-1">
          {error && (
            <p role="alert" className="text-sm font-medium text-destructive">
              {error}
            </p>
          )}
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1 text-sm">
              <span className="font-medium text-foreground">Duration (min)</span>
              <Input
                type="number"
                min={1}
                max={1800}
                required
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(e.target.value)}
                className="tabular-nums"
              />
            </label>
            <label className="space-y-1 text-sm">
              <span className="font-medium text-foreground">Touchdown (fpm)</span>
              <Input
                type="number"
                min={0}
                max={3000}
                placeholder="e.g. 145"
                value={landingFpm}
                onChange={(e) => setLandingFpm(e.target.value)}
                className="tabular-nums"
              />
            </label>
          </div>
          <label className="block space-y-1 text-sm">
            <span className="font-medium text-foreground">Flight Date</span>
            <Input
              type="date"
              value={flightDate}
              onChange={(e) => setFlightDate(e.target.value)}
              className="tabular-nums"
            />
          </label>
          <label className="block space-y-1 text-sm">
            <span className="font-medium text-foreground">Notes (optional)</span>
            <Textarea
              rows={2}
              value={comments}
              onChange={(e) => setComments(e.target.value)}
              placeholder="VIP ramp / ATC notes"
            />
          </label>
          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? "Submitting..." : "Submit PIREP"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
