import * as React from "react";

import { Heatmap } from "@/components/charts/Heatmap";
import { Page, Section } from "@/components/layout/Page";
import { Change, Choice, Loaded, useStatsFilters } from "@/components/staff/stats";
import { RoutePair, routeSplit } from "@/components/ops/RoutePair";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  hoursOf,
  useGetInactivePilotsQuery,
  useGetPilotDetailQuery,
  useGetPilotLeaderboardQuery,
  type StatsQuery,
} from "@/store/api/analyticsApi";

const ORDERS: [string, string][] = [
  ["flights", "By flights"],
  ["hours", "By hours"],
  ["routes", "By routes"],
  ["aircraft_types", "By aircraft types"],
];

const who = (pilot: { callsign: string | null; name: string | null }) =>
  [pilot.callsign, pilot.name].filter(Boolean).join(" ") || "Unknown pilot";

function Detail({ query, pilotId }: { query: StatsQuery; pilotId: number }) {
  const detail = useGetPilotDetailQuery({ ...query, pilotId });
  return (
    <Loaded query={detail}>
      {(data) => {
        // One row per week, Monday first.
        const weeks = new Map<string, (typeof data.days)[number][]>();
        for (const day of data.days) {
          const date = new Date(`${day.date}T00:00:00Z`);
          date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
          const monday = date.toISOString().slice(0, 10);
          weeks.set(monday, [...(weeks.get(monday) ?? []), day]);
        }
        return (
          <div className="space-y-2 text-sm">
            <Heatmap
              label={`Activity of ${who(data)}`}
              columns={["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]}
              rows={[...weeks].map(([monday, days]) => ({
                label: monday,
                cells: [0, 1, 2, 3, 4, 5, 6].map((weekday) => {
                  const day = days.find((d) => (new Date(`${d.date}T00:00:00Z`).getUTCDay() + 6) % 7 === weekday);
                  return day
                    ? { value: day.flights, description: `${day.date}: ${day.flights} flights, ${day.credited_hours} h` }
                    : { value: null, description: "Outside the period" };
                }),
              }))}
            />
            <p>
              <span className="font-bold">Favourite routes: </span>
              {data.routes.length === 0 && "none"}
              {data.routes.map((r, i) => (
                <React.Fragment key={`${r.departure}-${r.arrival}`}>
                  {i > 0 && ", "}
                  <RoutePair departure={r.departure} arrival={r.arrival} /> ({r.flights}: {routeSplit(r)})
                </React.Fragment>
              ))}
            </p>
            <p>
              <span className="font-bold">Aircraft: </span>
              {data.aircraft_types.map((a) => `${a.name} (${a.flights})`).join(", ") || "none"}
            </p>
          </div>
        );
      }}
    </Loaded>
  );
}

/** Who to reward and who to encourage, against the period before. */
function Picks({ query }: { query: StatsQuery }) {
  const board = useGetPilotLeaderboardQuery({ ...query, order_by: "hours", page_size: 100 });
  const data = board.currentData;
  if (!data) return null;
  const top = [...data.items].sort((a, b) => (hoursOf(b) ?? 0) - (hoursOf(a) ?? 0)).slice(0, 3);
  const gain = (pilot: (typeof data.items)[number]) => pilot.flights - (pilot.prev_flights ?? pilot.flights);
  const improved = data.items
    .filter((pilot) => pilot.prev_flights && gain(pilot) > 0)
    .sort((a, b) => gain(b) - gain(a))
    .slice(0, 3);
  const fresh = data.items.filter((pilot) => pilot.newly_active);
  const slowing = data.items.filter(
    (pilot) => pilot.prev_flights !== null && pilot.prev_flights >= 2 && pilot.flights * 2 <= pilot.prev_flights,
  );
  const reward: [string, string[]][] = [
    ["Most hours", top.map((pilot) => `${who(pilot)} (${hoursOf(pilot)} h)`)],
    ["Most improved", improved.map((pilot) => `${who(pilot)} (+${gain(pilot)} flights)`)],
    ["Newly active", fresh.map(who)],
  ];
  return (
    <>
      {(!data.complete || data.total > data.items.length) && (
        <p className="text-sm text-muted-foreground">
          {!data.complete && "These figures can still change: there are pending PIREPs. "}
          {data.total > data.items.length && `Picks come from the ${data.items.length} pilots with most hours.`}
        </p>
      )}
      <Section title="To reward">
        {data.items.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing in this period.</p>
        ) : (
          <Card className="divide-y divide-border px-4 text-sm">
            {reward
              .filter(([, names]) => names.length > 0)
              .map(([label, names]) => (
                <p key={label} className="py-2">
                  <span className="font-bold">{label}: </span>
                  {names.join(", ")}
                </p>
              ))}
          </Card>
        )}
      </Section>
      <Section title="To encourage">
        {slowing.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nobody who flew has slowed down by half or more.</p>
        ) : (
          <Card className="px-4">
            <ul className="divide-y divide-border text-sm">
              {slowing.map((pilot) => (
                <li key={pilot.pilot_id} className="flex flex-wrap gap-x-3 py-2">
                  <span className="font-bold">{who(pilot)}</span>
                  <span className="tabular-nums text-muted-foreground">
                    {pilot.flights} flights, {pilot.prev_flights} the period before
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </Section>
    </>
  );
}

function Figures({ query }: { query: StatsQuery }) {
  const [order, setOrder] = React.useState("flights");
  const [open, setOpen] = React.useState<number | null>(null);
  const board = useGetPilotLeaderboardQuery({ ...query, order_by: order, page_size: 100 });
  const inactive = useGetInactivePilotsQuery(query);

  return (
    <>
      <Picks query={query} />
      <Section title="Leaderboard" note={<Choice label="Ranking" value={order} options={ORDERS} onChange={setOrder} />}>
        <Loaded query={board} empty={(data) => data.items.length === 0}>
          {(data) => (
            <ol className="divide-y divide-border">
              {data.items.map((pilot, index) => (
                <li key={pilot.pilot_id} className="space-y-2 py-2 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex flex-wrap items-center gap-x-3">
                      <span className="w-6 tabular-nums text-muted-foreground">{index + 1}</span>
                      <span className="font-bold">{who(pilot)}</span>
                      <span className="tabular-nums">
                        {pilot.flights} flights <Change now={pilot.flights} before={pilot.prev_flights} />
                      </span>
                      <span className="tabular-nums text-muted-foreground">
                        {hoursOf(pilot)} h, {pilot.routes} routes, {pilot.aircraft_types} types
                      </span>
                      {pilot.newly_active && <span className="font-semibold">Newly active</span>}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      aria-expanded={open === pilot.pilot_id}
                      aria-label={`Details of ${who(pilot)}`}
                      onClick={() => setOpen(open === pilot.pilot_id ? null : pilot.pilot_id)}
                    >
                      Details
                    </Button>
                  </div>
                  {open === pilot.pilot_id && <Detail query={query} pilotId={pilot.pilot_id} />}
                </li>
              ))}
            </ol>
          )}
        </Loaded>
      </Section>

      <Section title="Stopped flying">
        <Loaded query={inactive} empty={(data) => data.items.length === 0}>
          {(data) => (
            <ul className="divide-y divide-border">
              {data.items.map((pilot) => (
                <li key={pilot.pilot_id} className="flex flex-wrap gap-x-3 py-2 text-sm">
                  <span className="font-bold">{who(pilot)}</span>
                  <span className="tabular-nums text-muted-foreground">
                    {pilot.prev_flights} flights, {pilot.prev_credited_hours} h the period before
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Loaded>
      </Section>
    </>
  );
}

export default function PilotAnalytics() {
  const { query, controls } = useStatsFilters();
  return (
    <Page title="Pilot Activity" className="max-w-6xl space-y-4">
      {controls}
      {query ? <Figures query={query} /> : <p className="text-sm text-muted-foreground">Pick both dates.</p>}
    </Page>
  );
}
