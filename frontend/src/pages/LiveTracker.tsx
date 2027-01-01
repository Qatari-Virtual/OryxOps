import * as React from "react";
import { RiShieldCheckLine } from "@remixicon/react";

import { OperationalGuardBanner } from "@/components/ops/OperationalGuardBanner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  useForceReleaseAirframeMutation,
  useGetGuardAlertsQuery,
  useSendPilotReminderMutation,
} from "@/store/api/guardsApi";
import type { GuardAlert } from "@/types/ops";

const POLL_MS = 30_000;
const REMINDER_COOLDOWN_SECONDS = 600;

type ConsoleAlert = GuardAlert & { type: "stopped_at_tod" | "takeoff_deadline_expired" };
type Filter = "all" | ConsoleAlert["type"];

const FILTERS: Record<Filter, string> = {
  all: "All Alerts",
  stopped_at_tod: "Stopped at TOD",
  takeoff_deadline_expired: "Takeoff Expiry",
};

/** From the timestamp, so a cached alert does not restart its countdown. Null without one. */
const secondsLeft = (alert: ConsoleAlert) =>
  alert.escalatesAt
    ? Math.max(0, Math.floor((Date.parse(alert.escalatesAt) - Date.now()) / 1000))
    : null;

function cooldownLeft(...remindedAt: (string | null | undefined)[]): number {
  const latest = Math.max(0, ...remindedAt.map((time) => (time ? Date.parse(time) : 0)));
  const left = Math.ceil(REMINDER_COOLDOWN_SECONDS - (Date.now() - latest) / 1000);
  return Math.min(REMINDER_COOLDOWN_SECONDS, Math.max(0, left));
}

function failure(error: unknown, fallback: string): Error {
  const { status, data } = (error ?? {}) as { status?: unknown; data?: { detail?: unknown } };
  if (status === 429) return new Error("A reminder was already sent in the last 10 minutes.");
  return new Error(typeof data?.detail === "string" ? data.detail : fallback);
}

function AlertCard({ alert, onReleased }: { alert: ConsoleAlert; onReleased: () => void }) {
  const [remind, reminder] = useSendPilotReminderMutation();
  const [release] = useForceReleaseAirframeMutation();

  return (
    <article aria-label={alert.registration}>
      <OperationalGuardBanner
        alertType={alert.type}
        aircraftRegistration={alert.registration}
        pilotCallsign={alert.pilotCallsign}
        stoppedMinutes={null}
        escalationSecondsRemaining={secondsLeft(alert)}
        reminderCooldownSeconds={cooldownLeft(alert.lastRemindedAt, reminder.data)}
        onSendReminder={() =>
          remind(alert.alertId)
            .unwrap()
            .catch((error: unknown) => {
              throw failure(error, "The reminder could not be sent. Try again shortly.");
            })
        }
        onForceRelease={() =>
          release(alert.alertId)
            .unwrap()
            .then(onReleased, (error: unknown) => {
              throw failure(error, "The aircraft could not be released. Try again shortly.");
            })
        }
      />
    </article>
  );
}

export default function LiveTracker() {
  const guards = useGetGuardAlertsQuery(undefined, {
    pollingInterval: POLL_MS,
    refetchOnMountOrArgChange: true,
  });
  const [filter, setFilter] = React.useState<Filter>("all");
  const [released, setReleased] = React.useState<string | null>(null);

  const alerts = (guards.data ?? [])
    .filter((alert): alert is ConsoleAlert => alert.type !== "idle_parked")
    // Stopped flights have no countdown and need someone now, so they come first.
    .sort((a, b) => (secondsLeft(a) ?? -1) - (secondsLeft(b) ?? -1) || a.registration.localeCompare(b.registration));
  const matching = (key: Filter) => alerts.filter((alert) => key === "all" || alert.type === key);
  const shown = matching(filter);

  return (
    <div className="mx-auto max-w-4xl space-y-4 px-4 py-6 sm:px-6 sm:py-8">
      <h1 className="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">Guard Console</h1>

      <Tabs variant="underline" value={filter} onValueChange={(value) => setFilter(value as Filter)}>
        <TabsList className="w-full justify-between sm:justify-start">
          {(Object.keys(FILTERS) as Filter[]).map((key) => (
            <TabsTrigger key={key} value={key} className="gap-1 px-0 text-xs sm:gap-1.5 sm:px-1 sm:text-sm">
              {FILTERS[key]}
              <span className="text-xs tabular-nums opacity-70">{matching(key).length}</span>
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <p role="status" className="text-sm font-semibold text-emerald-700 empty:hidden dark:text-emerald-400">
        {released && `${released} has been released.`}
      </p>

      {guards.data ? (
        shown.length > 0 ? (
          <div className="space-y-4">
            {shown.map((alert) => (
              <AlertCard
                key={alert.alertId}
                alert={alert}
                onReleased={() => setReleased(alert.registration)}
              />
            ))}
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2 py-10 text-sm font-semibold text-muted-foreground">
            <RiShieldCheckLine className="size-6" aria-hidden="true" />
            <p>{alerts.length === 0 ? "No active alerts" : "No alerts of this kind"}</p>
          </div>
        )
      ) : guards.isError ? (
        <Card className="space-y-3 p-6 text-center">
          <p className="text-sm font-semibold text-foreground">The alerts could not be loaded.</p>
          <Button variant="outline" onClick={() => guards.refetch()}>
            Retry
          </Button>
        </Card>
      ) : (
        <Skeleton className="h-60 w-full rounded-2xl" />
      )}
    </div>
  );
}
