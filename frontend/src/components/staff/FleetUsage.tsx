import * as React from "react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";

import { Section, Stat } from "@/components/layout/Page";
import { Choice } from "@/components/staff/stats";
import { Card } from "@/components/ui/card";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { buckets, idleAircraft, typeShares, type Unit } from "@/lib/usage";
import type { AircraftDays } from "@/store/api/analyticsApi";

const UNITS: [string, string][] = [
  ["day", "By day"],
  ["week", "By week"],
  ["month", "By month"],
];

const config = {
  share: { label: "Flying %", color: "var(--state-flying)" },
  onGround: { label: "On the ground %", color: "var(--state-parked)" },
} satisfies ChartConfig;

function Usage({ fleet }: { fleet: AircraftDays[] }) {
  const now = new Date();
  const [chosen, setUnit] = React.useState<Unit | null>(null);
  const days = Math.max(0, ...fleet.map((item) => item.days?.length ?? 0));
  const unit = chosen ?? (days > 31 ? "week" : "day");
  const [total] = buckets(fleet, "period", now);
  if (!total) return <p className="text-sm text-muted-foreground">No aircraft could be read.</p>;
  const rows = buckets(fleet, unit, now).map((row) => ({ ...row, onGround: 100 - row.share }));
  return (
    <Card className="space-y-3 px-4 py-3">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Time flying" value={`${total.share}%`} />
        <Stat label="Flying per aircraft per day" value={`${Math.round((total.flying / total.aircraftDays) * 10) / 10} h`} />
        <Stat label="Flying" value={`${total.flying} h`} />
        <Stat label="On the ground" value={`${total.ground} h`} />
      </div>
      <Choice label="Group by" value={unit} options={UNITS} onChange={(value) => setUnit(value as Unit)} />
      <ChartContainer config={config} className="h-56 w-full">
        <BarChart data={rows} accessibilityLayer margin={{ left: 0, right: 8 }}>
          <CartesianGrid vertical={false} />
          <XAxis
            dataKey="key"
            tickFormatter={(value: string) => (unit === "month" ? value : value.slice(5))}
            minTickGap={16}
            tickLine={false}
          />
          <YAxis width={32} domain={[0, 100]} tickLine={false} axisLine={false} />
          <ChartTooltip content={<ChartTooltipContent />} />
          <ChartLegend content={<ChartLegendContent />} />
          {/* The card-coloured stroke is the gap between the two parts. */}
          <Bar dataKey="share" stackId="time" fill="var(--color-share)" stroke="var(--card)" strokeWidth={1} />
          <Bar
            dataKey="onGround"
            stackId="time"
            fill="var(--color-onGround)"
            stroke="var(--card)"
            strokeWidth={1}
            radius={[4, 4, 0, 0]}
          />
        </BarChart>
      </ChartContainer>
      <p className="text-xs text-muted-foreground">
        A flight counts on the day it took off. Stopped and waiting time are not kept by Infinite Flight's flight log.
      </p>
      <details className="text-sm">
        <summary className="cursor-pointer font-semibold">Show as table</summary>
        <div className="max-h-64 overflow-auto">
          <table className="w-full tabular-nums">
            <thead>
              <tr className="text-left text-muted-foreground">
                <th>{unit === "week" ? "Week from" : unit === "month" ? "Month" : "Date"}</th>
                <th>Flying</th>
                <th>On the ground</th>
                <th>Time flying</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.key}>
                  <td>{row.key}</td>
                  <td>{row.flying} h</td>
                  <td>{row.ground} h</td>
                  <td>{row.share}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </Card>
  );
}

function Improve({ fleet }: { fleet: AircraftDays[] }) {
  const idle = idleAircraft(fleet);
  const types = typeShares(fleet, new Date());
  if (!idle.length && types.length < 2) return null;
  return (
    <Section title="Where to improve">
      <Card className="divide-y divide-border px-4 text-sm">
        {idle.length > 0 && (
          <p className="py-2">
            <span className="font-bold">No flights in this period ({idle.length}): </span>
            {idle.join(", ")}
          </p>
        )}
        {types.length > 1 && (
          <p className="py-2">
            <span className="font-bold">Least used type: </span>
            {types[0].name}, {types[0].share}% of the time flying
          </p>
        )}
      </Card>
    </Section>
  );
}

/** `filtered`: a filter hides some flying, which would then read as time on the ground. */
export function FleetUsage({ fleet, filtered }: { fleet: AircraftDays[]; filtered: boolean }) {
  return (
    <>
      <Section title="Flying and on the ground">
        {filtered ? (
          <p className="text-sm text-muted-foreground">
            Clear the airport, operation and codeshare filters to see ground time.
          </p>
        ) : (
          <Usage fleet={fleet} />
        )}
      </Section>
      {!filtered && <Improve fleet={fleet} />}
    </>
  );
}
