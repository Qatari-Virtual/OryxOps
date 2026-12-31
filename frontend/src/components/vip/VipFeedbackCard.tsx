import { useState } from "react";
import { RiCheckLine, RiStarFill, RiStarLine } from "@remixicon/react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { useSubmitVipFeedbackMutation } from "@/store/api/vipApi";

interface StarRowProps {
  label: string;
  value: number;
  onChange: (n: number) => void;
}

function StarRow({ label, value, onChange }: StarRowProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-sm font-medium text-foreground">{label}</span>
      <div className="flex items-center gap-1" role="group" aria-label={label}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => onChange(n)}
            aria-label={`${label} ${n} out of 5`}
            className="rounded p-1 text-[#C5A059] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {n <= value ? (
              <RiStarFill className="h-5 w-5" aria-hidden="true" />
            ) : (
              <RiStarLine className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
            )}
          </button>
        ))}
      </div>
    </div>
  );
}

export function VipFeedbackCard({
  assignmentId,
  usedFuelStop,
}: {
  assignmentId: number;
  usedFuelStop: boolean;
}) {
  const [submitFeedback, { isLoading }] = useSubmitVipFeedbackMutation();
  const [routeRealism, setRouteRealism] = useState(5);
  const [briefingAccuracy, setBriefingAccuracy] = useState(5);
  const [fuelStopFit, setFuelStopFit] = useState(5);
  const [comment, setComment] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (submitted) {
    return (
      <Card className="flex items-center gap-2 p-4 text-sm font-medium text-emerald-700 dark:text-emerald-400">
        <RiCheckLine className="h-5 w-5" aria-hidden="true" />
        Thank you — your feedback was saved for VIP Ops.
      </Card>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await submitFeedback({
        assignmentId,
        body: {
          route_realism: routeRealism,
          briefing_accuracy: briefingAccuracy,
          fuel_stop_suitability: usedFuelStop ? fuelStopFit : null,
          comment: comment.trim() || null,
        },
      }).unwrap();
      setSubmitted(true);
    } catch (err: unknown) {
      setError(
        (err as { data?: { detail?: string } })?.data?.detail || "Could not submit feedback.",
      );
    }
  };

  return (
    <Card className="p-4">
      <form onSubmit={handleSubmit} className="space-y-3">
        {error && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {error}
          </p>
        )}
        <StarRow label="Route Realism" value={routeRealism} onChange={setRouteRealism} />
        <StarRow
          label="Briefing Quality"
          value={briefingAccuracy}
          onChange={setBriefingAccuracy}
        />
        {usedFuelStop && (
          <StarRow label="Fuel-Stop Fit" value={fuelStopFit} onChange={setFuelStopFit} />
        )}
        <Textarea
          rows={2}
          maxLength={500}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="Optional quick note about this mission..."
        />
        <div className="flex justify-end">
          <Button type="submit" size="sm" disabled={isLoading}>
            {isLoading ? "Saving..." : "Send Feedback"}
          </Button>
        </div>
      </form>
    </Card>
  );
}
