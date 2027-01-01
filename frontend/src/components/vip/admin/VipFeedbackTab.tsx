import { useState } from "react";
import { RiStarFill } from "@remixicon/react";
import { Stat } from "@/components/layout/Page";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useGetVipFeedbackSummaryQuery } from "@/store/api/vipAdminApi";
import type { VipDivision } from "@/types/vip";

export function VipFeedbackTab() {
  const [division, setDivision] = useState<VipDivision | "ALL">("ALL");
  const { data, isLoading, isError, refetch } = useGetVipFeedbackSummaryQuery(
    division === "ALL" ? undefined : { division },
  );

  if (isLoading) return <Skeleton className="h-48 w-full rounded-2xl" />;
  if (isError || !data) {
    return (
      <div className="flex items-center gap-3 text-sm">
        <span className="text-muted-foreground">Could not load pilot feedback.</span>
        <button type="button" onClick={() => refetch()} className="font-semibold text-primary underline">
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <select
          value={division}
          onChange={(e) => setDivision(e.target.value as VipDivision | "ALL")}
          aria-label="Filter feedback by division"
          className="h-9 rounded-xl border border-border bg-background px-3 text-sm"
        >
          <option value="ALL">All Divisions</option>
          <option value="AMIRI">Amiri Flight</option>
          <option value="EXECUTIVE">Qatar Executive</option>
        </select>
        <span className="text-sm tabular-nums text-muted-foreground">
          {data.total_count} {data.total_count === 1 ? "response" : "responses"}
        </span>
      </div>

      <Card className="grid grid-cols-3 gap-4 p-4">
        <Stat
          label="Route Realism"
          value={data.avg_route_realism != null ? `${data.avg_route_realism.toFixed(1)} / 5` : "—"}
        />
        <Stat
          label="Briefing Accuracy"
          value={
            data.avg_briefing_accuracy != null ? `${data.avg_briefing_accuracy.toFixed(1)} / 5` : "—"
          }
        />
        <Stat
          label="Fuel Stops"
          value={
            data.avg_fuel_stop_suitability != null
              ? `${data.avg_fuel_stop_suitability.toFixed(1)} / 5`
              : "—"
          }
        />
      </Card>

      {data.items.length === 0 ? (
        <p className="text-sm text-muted-foreground">No post-flight feedback submitted yet.</p>
      ) : (
        <Card className="divide-y divide-border px-4">
          {data.items.map((item) => (
            <div key={item.id} className="space-y-1 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="font-semibold text-foreground">{item.division}</span>
                <span className="inline-flex items-center gap-1 tabular-nums text-[#C5A059]">
                  <RiStarFill className="h-4 w-4" aria-hidden="true" />
                  {item.route_realism} / {item.briefing_accuracy}
                  {item.fuel_stop_suitability != null ? ` / ${item.fuel_stop_suitability}` : ""}
                </span>
              </div>
              {item.comment && <p className="text-sm text-muted-foreground">{item.comment}</p>}
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}
