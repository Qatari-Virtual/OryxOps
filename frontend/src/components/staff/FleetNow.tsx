import { STATE_ICONS } from "@/components/ops/stateIcons";
import { Section } from "@/components/layout/Page";
import { Loaded } from "@/components/staff/stats";
import { DESCRIPTIONS, STATES, stateOf, type AircraftState } from "@/lib/tracker";
import { useGetLiveFleetQuery, type FleetAircraft } from "@/store/api/fleetApi";

const ORDER: AircraftState[] = ["flying", "stopped", "waiting", "available", "parked"];

function Split({ fleet }: { fleet: FleetAircraft[] }) {
  const counts = ORDER.map((state) => {
    const count = fleet.filter((item) => stateOf(item) === state).length;
    return { state, count, share: Math.round((count / fleet.length) * 100) };
  });
  return (
    <div className="space-y-3 py-2">
      <div aria-hidden="true" className="flex h-4 gap-0.5 overflow-hidden rounded-full">
        {counts
          .filter((item) => item.count > 0)
          .map((item) => (
            <div key={item.state} style={{ flexGrow: item.count, background: `var(--state-${item.state})` }} />
          ))}
      </div>
      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
        {counts.map(({ state, count, share }) => {
          const Icon = STATE_ICONS[state];
          return (
            <li
              key={state}
              aria-label={`${STATES[state]}: ${count} aircraft, ${share}%`}
              title={DESCRIPTIONS[state]}
              className="flex items-center gap-1.5 tabular-nums"
            >
              <Icon className="size-4" style={{ color: `var(--state-${state})` }} aria-hidden="true" />
              <span className="font-semibold">{STATES[state]}</span>
              <span>{count}</span>
              <span className="text-muted-foreground">{share}%</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** The fleet by state at this moment. Infinite Flight data is not stored, so there is no history of it. */
export function FleetNow() {
  const fleet = useGetLiveFleetQuery(undefined, { refetchOnMountOrArgChange: true });
  return (
    <Section title="Fleet right now" note={fleet.data && `${fleet.data.length} aircraft`}>
      <Loaded query={fleet} empty={(data) => data.length === 0}>
        {(data) => <Split fleet={data} />}
      </Loaded>
    </Section>
  );
}
