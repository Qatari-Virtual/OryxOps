/** Pieces the three analytics pages share. */
import * as React from "react";
import { RiArrowDownLine, RiArrowUpLine } from "@remixicon/react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useGetAircraftTypesQuery, type StatsQuery } from "@/store/api/analyticsApi";

const PERIODS: [string, string][] = [
  ["this_week", "This week"],
  ["last_7_days", "Last 7 days"],
  ["this_month", "This month"],
  ["last_30_days", "Last 30 days"],
  ["last_90_days", "Last 90 days"],
  ["year", "This year"],
  ["custom", "Custom dates"],
];

export function Choice({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: [string, string][];
  onChange: (value: string) => void;
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label} className="h-9 min-w-0 px-2 text-xs font-semibold sm:px-3 sm:text-sm">
        <SelectValue placeholder={label} />
      </SelectTrigger>
      <SelectContent>
        {options.map(([key, text]) => (
          <SelectItem key={key} value={key}>
            {text}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Period and filters. `query` is null while custom dates or the airport code are incomplete. */
export function useStatsFilters(grid = "grid grid-cols-2 gap-2 sm:grid-cols-4") {
  const [period, setPeriod] = React.useState("last_30_days");
  const [from, setFrom] = React.useState("");
  const [to, setTo] = React.useState("");
  const [airport, setAirport] = React.useState("");
  const [operation, setOperation] = React.useState("all");
  const [codeshare, setCodeshare] = React.useState("all");
  const [type, setType] = React.useState("all");
  const types = useGetAircraftTypesQuery();

  const query: StatsQuery | null =
    period === "custom" && !(from && to && from <= to)
      ? null
      : {
          period,
          ...(period === "custom" ? { from, to } : {}),
          airport: airport.length === 4 ? airport : undefined,
          operation,
          codeshare,
          aircraft_type_id: type === "all" ? undefined : type,
        };

  const controls = (
    <div className={grid}>
      <Choice label="Period" value={period} options={PERIODS} onChange={setPeriod} />
      <Choice
        label="Operation"
        value={operation}
        options={[["all", "All operations"], ["passenger", "Passenger"], ["cargo", "Cargo"]]}
        onChange={setOperation}
      />
      <Choice
        label="Codeshare"
        value={codeshare}
        options={[["all", "All operators"], ["own", "Qatar only"], ["codeshare", "Codeshare"]]}
        onChange={setCodeshare}
      />
      <Choice
        label="Aircraft type"
        value={type}
        options={[
          ["all", "All types"],
          ...(types.data?.items ?? []).map((item): [string, string] => [String(item.id), item.name]),
        ]}
        onChange={setType}
      />
      <Input
        aria-label="Airport ICAO code"
        placeholder="Airport ICAO"
        maxLength={4}
        value={airport}
        onChange={(event) => setAirport(event.target.value.toUpperCase())}
        className="h-9"
      />
      {period === "custom" && (
        <>
          <Input type="date" aria-label="From" value={from} onChange={(event) => setFrom(event.target.value)} />
          <Input type="date" aria-label="To" value={to} onChange={(event) => setTo(event.target.value)} />
        </>
      )}
    </div>
  );
  return { query, controls };
}

/** Change against the previous period; nothing when the previous one is unknown. */
export function Change({ now, before }: { now: number | null; before: number | null }) {
  if (now === null || before === null || now === before) return null;
  const Icon = now > before ? RiArrowUpLine : RiArrowDownLine;
  return (
    <span className="inline-flex items-center text-muted-foreground">
      <Icon className="size-3.5" aria-label={now > before ? "up" : "down"} />
      {Math.round(Math.abs(now - before) * 10) / 10}
    </span>
  );
}

/** Skeleton, one sentence with Retry, one sentence when empty, else the card. */
export function Loaded<T>({
  query,
  empty,
  children,
}: {
  query: { data?: T; currentData?: T; isError: boolean; refetch: () => unknown };
  empty?: (data: T) => boolean;
  children: (data: T) => React.ReactNode;
}) {
  if (query.isError) {
    return (
      <div className="flex items-center gap-3 text-sm font-semibold">
        <span>This could not be loaded.</span>
        <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
          Retry
        </Button>
      </div>
    );
  }
  if (query.currentData === undefined) return <Skeleton className="h-40 w-full rounded-2xl" />;
  if (empty?.(query.currentData)) return <p className="text-sm text-muted-foreground">Nothing in this period.</p>;
  return <Card className="px-4 py-2">{children(query.currentData)}</Card>;
}
