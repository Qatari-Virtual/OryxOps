import { useState } from "react";
import { RiPlayLine } from "@remixicon/react";
import { Page, Section, Stat } from "@/components/layout/Page";
import { Button } from "@/components/ui/button";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { VipEventCreatorTab } from "@/components/vip/admin/VipEventCreatorTab";
import { VipFeedbackTab } from "@/components/vip/admin/VipFeedbackTab";
import { VipFleetTab } from "@/components/vip/admin/VipFleetTab";
import { VipSettingsTab } from "@/components/vip/admin/VipSettingsTab";
import {
  useGetVipAdminOverviewQuery,
  useRunVipGeneratorMutation,
} from "@/store/api/vipAdminApi";

export default function VipAdmin() {
  const { data: overview, isLoading, isError, refetch } = useGetVipAdminOverviewQuery();
  const [runGenerator, { isLoading: generating }] = useRunVipGeneratorMutation();
  const [banner, setBanner] = useState<{ kind: "ok" | "err"; msg: string } | null>(null);

  const handleRunGenerator = async () => {
    setBanner(null);
    try {
      const res = await runGenerator().unwrap();
      setBanner({
        kind: "ok",
        msg: `Generated ${res.amiri} Amiri, ${res.executive} Executive, and ${res.empty_legs} Empty-Leg contract(s).`,
      });
    } catch {
      setBanner({ kind: "err", msg: "VIP contract generator failed." });
    }
  };

  return (
    <Page
      title="VIP Admin"
      className="max-w-5xl"
      actions={
        <Button size="sm" onClick={handleRunGenerator} disabled={generating}>
          <RiPlayLine className="mr-1.5 h-4 w-4" aria-hidden="true" />
          {generating ? "Generating..." : "Run Generator Now"}
        </Button>
      }
    >
      {banner && (
        <p
          role={banner.kind === "err" ? "alert" : "status"}
          className={
            banner.kind === "err"
              ? "text-sm font-medium text-destructive"
              : "text-sm font-medium text-emerald-700 dark:text-emerald-400"
          }
        >
          {banner.msg}
        </p>
      )}

      <Tabs defaultValue="overview">
        <TabsList variant="underline">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="creator">Create Event</TabsTrigger>
          <TabsTrigger value="fleet">Fleet</TabsTrigger>
          <TabsTrigger value="settings">Settings</TabsTrigger>
          <TabsTrigger value="feedback">Feedback</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="mt-4 space-y-5">
          {isLoading ? (
            <Skeleton className="h-40 w-full rounded-2xl" />
          ) : isError || !overview ? (
            <div className="flex items-center gap-3 text-sm">
              <span className="text-muted-foreground">Could not load VIP overview.</span>
              <button
                type="button"
                onClick={() => refetch()}
                className="font-semibold text-primary underline"
              >
                Retry
              </button>
            </div>
          ) : (
            <>
              <Card className="grid grid-cols-2 gap-4 p-4 sm:grid-cols-4">
                <Stat label="Open Amiri" value={overview.open_amiri_contracts} />
                <Stat label="Open Executive" value={overview.open_executive_contracts} />
                <Stat label="Active Missions" value={overview.active_assignments} />
                <Stat
                  label="Fleet Ready"
                  value={`${overview.fleet_ready} / ${overview.fleet_total}`}
                />
              </Card>

              <Section
                title="Active Assignments"
                note={`${overview.active_rows.length} open`}
              >
                {overview.active_rows.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No active VIP assignments.</p>
                ) : (
                  <Card className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Flight #</TableHead>
                          <TableHead>Callsign</TableHead>
                          <TableHead>Aircraft</TableHead>
                          <TableHead>Mode</TableHead>
                          <TableHead>Progress</TableHead>
                          <TableHead>Status</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {overview.active_rows.map((a) => (
                          <TableRow key={a.id}>
                            <TableCell className="font-bold tabular-nums">
                              {a.flight_number}
                            </TableCell>
                            <TableCell className="text-sm">{a.callsign_used}</TableCell>
                            <TableCell className="text-sm tabular-nums">{a.type_icao}</TableCell>
                            <TableCell className="text-sm">{a.mode}</TableCell>
                            <TableCell className="text-sm tabular-nums">
                              {a.completed_legs} / {a.total_legs} legs
                            </TableCell>
                            <TableCell className="text-sm">{a.status}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </Card>
                )}
              </Section>
            </>
          )}
        </TabsContent>

        <TabsContent value="creator" className="mt-4">
          <VipEventCreatorTab />
        </TabsContent>

        <TabsContent value="fleet" className="mt-4">
          <VipFleetTab />
        </TabsContent>

        <TabsContent value="settings" className="mt-4">
          <VipSettingsTab />
        </TabsContent>

        <TabsContent value="feedback" className="mt-4">
          <VipFeedbackTab />
        </TabsContent>
      </Tabs>
    </Page>
  );
}
