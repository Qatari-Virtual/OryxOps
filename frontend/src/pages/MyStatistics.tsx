import * as React from "react";

import { Page, Section, Stat } from "@/components/layout/Page";
import { RoutePair, routeSplit } from "@/components/ops/RoutePair";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useGetMyStatisticsQuery, type FlightRecord, type MyStatistics } from "@/store/api/myStatisticsApi";

const PERIODS: [string, string][] = [
  ["all", "All time"],
  ["year", "This year"],
  ["last_90_days", "Last 90 days"],
  ["last_30_days", "Last 30 days"],
];

const flights = (count: number) => `${count} ${count === 1 ? "flight" : "flights"}`;

/** A ranked list with a bar showing each entry against the first. */
function Ranking({ title, items }: { title: string; items: { key?: string; label: React.ReactNode; note?: string; flights: number }[] }) {
  if (items.length === 0) return null;
  const most = Math.max(...items.map((item) => item.flights));
  return (
    <Section title={title}>
      <Card className="divide-y divide-border px-4">
        {items.map((item) => (
          <div key={item.key ?? String(item.label)} className="space-y-1.5 py-2.5 text-sm">
            <div className="flex justify-between gap-3">
              <span className="font-bold">{item.label}</span>
              <span className="tabular-nums text-muted-foreground">{flights(item.flights)}</span>
            </div>
            <div aria-hidden="true" className="h-1.5 rounded-full bg-muted">
              <div className="h-full rounded-full bg-primary" style={{ width: `${(item.flights / most) * 100}%` }} />
            </div>
            {item.note && <p className="text-xs tabular-nums text-muted-foreground">{item.note}</p>}
          </div>
        ))}
      </Card>
    </Section>
  );
}

function RecordRow({ label, record }: { label: string; record: FlightRecord }) {
  return (
    <div className="flex flex-wrap justify-between gap-2 py-2.5 text-sm">
      <span className="font-bold">{label}</span>
      <span className="tabular-nums text-muted-foreground">
        {record.departure} to {record.arrival}, {record.hours} h{record.date ? `, ${record.date}` : ""}
      </span>
    </div>
  );
}

function Figures({ data }: { data: MyStatistics }) {
  const named = (items: MyStatistics["top_aircraft"]) => items.map((i) => ({ label: i.name, flights: i.flights }));
  return (
    <>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        <Stat label="Flights" value={data.flights} />
        <Stat label="Credited hours" value={data.credited_hours} />
        <Stat label="Average flight" value={`${data.average_hours} h`} />
        <Stat label="Routes" value={data.routes} />
        <Stat label="Airports" value={data.airports} />
        <Stat label="Fuel used" value={data.fuel_used.toLocaleString("en-GB")} />
      </div>
      <Ranking
        title="Top routes"
        items={data.top_routes.map((r) => ({
          key: `${r.departure}-${r.arrival}`,
          label: <RoutePair departure={r.departure} arrival={r.arrival} />,
          note: routeSplit(r),
          flights: r.flights,
        }))}
      />
      <Ranking title="Top aircraft" items={named(data.top_aircraft)} />
      <Ranking title="Top airports" items={named(data.top_airports)} />
      <Ranking title="Top registrations" items={named(data.top_registrations)} />
      {data.longest && data.shortest && (
        <Section title="Records">
          <Card className="divide-y divide-border px-4">
            <RecordRow label="Longest flight" record={data.longest} />
            <RecordRow label="Shortest flight" record={data.shortest} />
          </Card>
        </Section>
      )}
      <Ranking
        title="By month"
        items={data.months.map((m) => ({
          label: new Date(`${m.month}-01T00:00:00Z`).toLocaleDateString("en-GB", {
            month: "short",
            year: "numeric",
            timeZone: "UTC",
          }),
          flights: m.flights,
        }))}
      />
    </>
  );
}

export default function MyStatisticsPage() {
  const [period, setPeriod] = React.useState("all");
  const { currentData, isError } = useGetMyStatisticsQuery(period);

  return (
    <Page
      title="My Statistics"
      actions={
        <Select value={period} onValueChange={setPeriod}>
          <SelectTrigger aria-label="Period" className="h-9 w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PERIODS.map(([key, text]) => (
              <SelectItem key={key} value={key}>
                {text}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      }
    >
      {isError ? (
        <p role="alert" className="text-sm text-destructive">
          Your statistics could not be loaded.
        </p>
      ) : !currentData ? (
        <Skeleton className="h-40 w-full" />
      ) : currentData.flights === 0 ? (
        <p className="text-sm text-muted-foreground">No approved flights in this period.</p>
      ) : (
        <Figures data={currentData} />
      )}
    </Page>
  );
}
