import * as React from "react";

export interface HeatmapRow {
  label: string;
  /** `null` is unknown and stays blank; it is not zero. */
  cells: { value: number | null; description: string }[];
}

/** A table coloured by value, one hue. Scrolls sideways with the row label kept in view. */
export function Heatmap({ label, columns, rows }: { label: string; columns: string[]; rows: HeatmapRow[] }) {
  const [picked, setPicked] = React.useState("");
  const max = Math.max(0, ...rows.flatMap((row) => row.cells.map((cell) => cell.value ?? 0)));
  return (
    <div className="space-y-1">
      <div className="overflow-x-auto">
        <table aria-label={label} className="border-separate border-spacing-0.5 text-xs tabular-nums">
          <thead>
            <tr>
              <td className="sticky left-0 bg-card" />
              {columns.map((column, index) => (
                <th key={index} scope="col" className="min-w-5 font-normal text-muted-foreground">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label}>
                <th scope="row" className="sticky left-0 whitespace-nowrap bg-card pr-2 text-left font-bold">
                  {row.label}
                </th>
                {row.cells.map((cell, index) => (
                  <td key={index} className="p-0">
                    <button
                      type="button"
                      aria-label={cell.description}
                      title={cell.description}
                      onClick={() => setPicked(cell.description)}
                      onFocus={() => setPicked(cell.description)}
                      onMouseEnter={() => setPicked(cell.description)}
                      className={`block size-5 rounded-sm border border-border focus-visible:outline-2 focus-visible:outline-ring ${
                        cell.value === null ? "border-dashed bg-muted" : ""
                      }`}
                      style={
                        cell.value
                          ? {
                              background: `color-mix(in oklab, var(--primary) ${Math.round(20 + (80 * cell.value) / max)}%, transparent)`,
                            }
                          : undefined
                      }
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="min-h-5 text-sm font-semibold text-foreground">{picked}</p>
    </div>
  );
}
