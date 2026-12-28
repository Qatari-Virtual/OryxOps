import * as React from "react";

import { cn } from "@/lib/utils";
import {
  errorText,
  HISTORY_RANGES,
  useGetIfRequestHistoryQuery,
  type HistoryRange,
} from "@/store/api/infiniteFlightApi";

const REFRESH_MS = 60_000;

function label(iso: string, bucketSeconds: number): string {
  const date = new Date(iso);
  const day = `${date.getUTCDate()} ${date.toLocaleString("en", { month: "short", timeZone: "UTC" })}`;
  const time = `${date.toISOString().slice(11, 16)}z`;
  if (bucketSeconds >= 86_400) return day;
  return bucketSeconds >= 1800 ? `${day} ${time}` : time;
}

const requestsText = (count: number) => `${count.toLocaleString("en")} ${count === 1 ? "request" : "requests"}`;

/** Requests to Infinite Flight over time. */
export default function RequestChart({ limit }: { limit: number }) {
  const [range, setRange] = React.useState<HistoryRange>("30m");
  const [active, setActive] = React.useState<number | null>(null);
  const { currentData: data, error } = useGetIfRequestHistoryQuery(range, { pollingInterval: REFRESH_MS });

  const points = data?.points ?? [];
  const perMinute = data?.bucket_seconds === 60;
  const showLimit = perMinute && limit > 0;
  const top = Math.max(1, showLimit ? limit : 0, ...points.map((p) => p.requests));
  const total = points.reduce((sum, p) => sum + p.requests, 0);
  const busiest = Math.max(0, ...points.map((p) => p.peak));
  const point = active === null ? undefined : points[active];
  const since = data?.recorded_since;
  const startsLate = since && points.length > 0 && Date.parse(since) > Date.parse(points[0].start);

  return (
    <div className="min-w-0 flex-1">
      <div role="group" aria-label="Chart range" className="flex flex-wrap gap-1">
        {HISTORY_RANGES.map(([value, name]) => (
          <button
            key={value}
            type="button"
            aria-pressed={range === value}
            onClick={() => {
              setRange(value);
              setActive(null);
            }}
            className={cn(
              "rounded-lg px-2 py-1 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-ring",
              range === value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted",
            )}
          >
            {name}
          </button>
        ))}
      </div>

      {error && !data ? (
        <p role="alert" className="mt-3 text-sm text-muted-foreground">{errorText(error)}</p>
      ) : (
        <>
          <div aria-hidden="true" className="relative mt-5 h-24 border-b border-border" onPointerLeave={() => setActive(null)}>
            {showLimit && (
              <div className="absolute inset-x-0 border-t border-dashed border-muted-foreground/60" style={{ bottom: `${(limit / top) * 100}%` }}>
                <span className="absolute right-0 bottom-0.5 text-[10px] text-muted-foreground">Limit {limit}</span>
              </div>
            )}
            <div className="flex h-full items-end gap-0.5">
              {points.map((p, index) => (
                <div
                  key={p.start}
                  className="flex h-full min-w-0 flex-1 items-end"
                  onPointerEnter={() => setActive(index)}
                  onPointerDown={() => setActive(index)}
                >
                  <div
                    className={cn("w-full rounded-t-[4px] bg-primary", active !== null && active !== index && "opacity-40")}
                    style={{ height: `${(p.requests / top) * 100}%`, minHeight: p.requests > 0 ? 2 : 0 }}
                  />
                </div>
              ))}
            </div>
          </div>
          {data && (
            <>
              <div className="mt-1 flex justify-between font-mono text-[10px] text-muted-foreground">
                <span>{label(points[0].start, data.bucket_seconds)}</span>
                <span>{label(points[points.length - 1].start, data.bucket_seconds)}</span>
              </div>
              <p className="mt-1 text-xs text-foreground">
                {point
                  ? `${label(point.start, data.bucket_seconds)}: ${requestsText(point.requests)}${perMinute ? "" : `, busiest minute ${point.peak}`}`
                  : `${requestsText(total)}, busiest minute ${busiest}`}
              </p>
              {startsLate && (
                <p className="text-xs text-muted-foreground">Counting since {label(since, 1800)}</p>
              )}
              <table className="sr-only">
                <caption>Requests to Infinite Flight</caption>
                <tbody>
                  {points.map((p) => (
                    <tr key={p.start}>
                      <th scope="row">{label(p.start, data.bucket_seconds)}</th>
                      <td>{p.requests}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </>
      )}
    </div>
  );
}
