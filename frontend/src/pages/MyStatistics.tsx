import * as React from "react";

import { CountBars } from "@/components/charts/CountBars";
import { Heatmap } from "@/components/charts/Heatmap";
import { Page, Section, Stat } from "@/components/layout/Page";
import { RoutePair, routeSplit } from "@/components/ops/RoutePair";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { calendar, streaks, weekdayTotals, type ActivityDay } from "@/lib/activity";
import { useGetMyStatisticsQuery, type FlightRecord, type MyStatistics } from "@/store/api/myStatisticsApi";

// The flight log is not read further back than 180 days.
const PERIODS: [string, string][] = [
  ["last_180_days", "Last 180 days"],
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

/** Every day of the period as a square, darker with more flights. */
function Activity({ days }: { days: ActivityDay[] }) {
  const { columns, rows } = calendar(days);
  const { active, longest } = streaks(days);
  return (
    <Section title="Activity" note={`${active} active days, best streak ${longest}`}>
      <Card className="px-4 py-3">
        <Heatmap
          label="Flights by day (UTC)"
          startAtEnd
          // A month name runs over the next weeks and does not widen its own.
          columns={columns.map((month, week) => (
            <span key={week} className="block w-5 whitespace-nowrap text-left">
              {month}
            </span>
          ))}
          rows={rows.map((row) => ({
            label: row.label,
            cells: row.cells.map(
              (day) => day && { value: day.flights, description: `${day.date}: ${flights(day.flights)}, ${day.hours} h` },
            ),
          }))}
        />
      </Card>
    </Section>
  );
}

function Chart({ title, note, ...bars }: { title: string; note?: string } & React.ComponentProps<typeof CountBars>) {
  return (
    <Section title={title} note={note}>
      <Card className="px-4 py-3">
        <CountBars {...bars} />
      </Card>
    </Section>
  );
}

function Figures({ data }: { data: MyStatistics }) {
  const named = (items: MyStatistics["top_aircraft"]) => items.map((i) => ({ label: i.name, flights: i.flights }));
  return (
    <>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        <Stat label="Flights" value={data.flights} />
        <Stat label="Flight hours" value={data.hours} />
        <Stat label="Average flight" value={`${data.average_hours} h`} />
        <Stat label="Routes" value={data.routes} />
        <Stat label="Airports" value={data.airports} />
        <Stat label="Aircraft types" value={data.aircraft_types} />
      </div>
      <Activity days={data.days} />
      <Chart
        title="Flight hours by month"
        categoryLabel="Month"
        valueLabel="Hours"
        data={data.months.map((m) => ({
          label: new Date(`${m.month}-01T00:00:00Z`).toLocaleDateString("en-GB", {
            month: "short",
            year: "2-digit",
            timeZone: "UTC",
          }),
          value: m.hours,
        }))}
      />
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
      <Chart
        title="Flights by weekday"
        note="UTC"
        categoryLabel="Weekday"
        valueLabel="Flights"
        data={weekdayTotals(data.days)}
      />
      <Chart
        title="Departure times"
        note="UTC"
        categoryLabel="Hour"
        valueLabel="Departures"
        data={data.departure_hours.map((value, hour) => ({ label: `${String(hour).padStart(2, "0")}h`, value }))}
      />
      {data.longest && data.shortest && (
        <Section title="Records">
          <Card className="divide-y divide-border px-4">
            <RecordRow label="Longest flight" record={data.longest} />
            <RecordRow label="Shortest flight" record={data.shortest} />
          </Card>
        </Section>
      )}
    </>
  );
}

export default function MyStatisticsPage() {
  const [period, setPeriod] = React.useState("last_180_days");
  const { currentData, isError, refetch } = useGetMyStatisticsQuery(period);

  // Infinite Flight figures may not be shown once they are an hour old.
  const expires = currentData?.expires_at;
  React.useEffect(() => {
    if (!expires) return;
    const timer = setTimeout(refetch, Math.max(10_000, Date.parse(expires) - Date.now()));
    return () => clearTimeout(timer);
  }, [expires, refetch]);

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
      ) : !currentData.linked ? (
        <p className="text-sm text-muted-foreground">
          Your Infinite Flight account is not linked to your Crew Center profile.
        </p>
      ) : (
        <>
          {!currentData.complete && (
            <p className="text-sm text-amber-600 dark:text-amber-400">
              Some aircraft logs could not be read, so figures may be low.
            </p>
          )}
          {currentData.flights === 0 ? (
            <p className="text-sm text-muted-foreground">No Live Fleet flights in this period.</p>
          ) : (
            <Figures data={currentData} />
          )}
        </>
      )}
    </Page>
  );
}
