import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";

import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";

/** One series of bars, with the same values as a table. */
export function CountBars({
  data,
  valueLabel,
  categoryLabel,
}: {
  data: { label: string; value: number }[];
  valueLabel: string;
  categoryLabel: string;
}) {
  const config = { value: { label: valueLabel, color: "var(--primary)" } } satisfies ChartConfig;
  return (
    <div className="space-y-2">
      <ChartContainer config={config} className="h-48 w-full">
        <BarChart data={data} accessibilityLayer margin={{ left: 0, right: 8 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="label" minTickGap={8} tickLine={false} />
          <YAxis width={32} tickLine={false} axisLine={false} />
          <ChartTooltip content={<ChartTooltipContent />} />
          <Bar dataKey="value" fill="var(--color-value)" radius={[4, 4, 0, 0]} maxBarSize={32} />
        </BarChart>
      </ChartContainer>
      <details className="text-sm">
        <summary className="cursor-pointer font-semibold">Show as table</summary>
        <div className="max-h-64 overflow-auto">
          <table className="w-full tabular-nums">
            <thead>
              <tr className="text-left text-muted-foreground">
                <th>{categoryLabel}</th>
                <th>{valueLabel}</th>
              </tr>
            </thead>
            <tbody>
              {data.map((row) => (
                <tr key={row.label}>
                  <td>{row.label}</td>
                  <td>{row.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
