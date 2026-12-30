import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";

import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";

const config = {
  flights: { label: "This period", color: "var(--primary)" },
  prev_flights: { label: "Previous period", color: "var(--muted-foreground)" },
} satisfies ChartConfig;

/** Flights per day against the previous period, with the same values as a table. */
export function TrendChart({ data }: { data: { date: string; flights: number; prev_flights: number | null }[] }) {
  const compared = data.some((row) => row.prev_flights !== null);
  return (
    <div className="space-y-2">
      <ChartContainer config={config} className="h-56 w-full">
        <LineChart data={data} accessibilityLayer margin={{ left: 0, right: 8 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="date" tickFormatter={(value: string) => value.slice(5)} minTickGap={24} tickLine={false} />
          <YAxis width={28} allowDecimals={false} tickLine={false} axisLine={false} />
          <ChartTooltip content={<ChartTooltipContent />} />
          {compared && <ChartLegend content={<ChartLegendContent />} />}
          {compared && (
            <Line dataKey="prev_flights" stroke="var(--color-prev_flights)" strokeDasharray="4 4" strokeWidth={2} dot={false} />
          )}
          <Line dataKey="flights" stroke="var(--color-flights)" strokeWidth={2} dot={false} />
        </LineChart>
      </ChartContainer>
      <details className="text-sm">
        <summary className="cursor-pointer font-semibold">Show as table</summary>
        <div className="max-h-64 overflow-auto">
          <table className="w-full tabular-nums">
            <thead>
              <tr className="text-left text-muted-foreground">
                <th>Date</th>
                <th>Flights</th>
                <th>Previous</th>
              </tr>
            </thead>
            <tbody>
              {data.map((row) => (
                <tr key={row.date}>
                  <td>{row.date}</td>
                  <td>{row.flights}</td>
                  <td>{row.prev_flights ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
