import * as React from "react";
import { RiAlertLine, RiCheckLine, RiTimeLine } from "@remixicon/react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import RequestChart from "@/components/admin/RequestChart";
import { cn } from "@/lib/utils";
import {
  errorText,
  useGetIfLoginsQuery,
  useStartIfLoginMutation,
  type IfAdmin,
} from "@/store/api/infiniteFlightApi";

const POLL_MS = 30_000;

function zulu(iso: string): string {
  return `${new Date(iso).toISOString().slice(11, 16)}z`;
}

function when(iso: string): string {
  const date = new Date(iso);
  return `${date.getUTCDate()} ${date.toLocaleString("en", { month: "short", timeZone: "UTC" })} ${zulu(iso)}`;
}

function stateOf(admin: IfAdmin) {
  if (admin.is_pending) return { label: "Waiting for login", icon: RiTimeLine, tone: "text-amber-600 dark:text-amber-400" };
  if (!admin.is_valid) return { label: "Login needed", icon: RiAlertLine, tone: "text-rose-600 dark:text-rose-400" };
  return { label: "Connected", icon: RiCheckLine, tone: "text-emerald-700 dark:text-emerald-400" };
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs font-semibold text-muted-foreground">{label}</p>
      <p className="font-mono text-2xl font-bold text-foreground">{value}</p>
    </div>
  );
}

/** API Access in Settings: the Infinite Flight logins. */
export default function InfiniteFlightSection() {
  const { data, error, isLoading } = useGetIfLoginsQuery(undefined, { pollingInterval: POLL_MS });
  const [startLogin, start] = useStartIfLoginMutation();

  const signIn = async () => {
    const result = await startLogin();
    if (result.data) window.location.assign(result.data.authorization_url);
  };

  const mine = data?.admins.find((admin) => admin.pilot_id === data.you);
  const signInButton = (label: string) => (
    <Button size="sm" disabled={start.isLoading} onClick={signIn}>
      {label}
    </Button>
  );
  const problem = start.error ? errorText(start.error) : error && !data ? errorText(error) : null;

  return (
    <section aria-labelledby="api-access" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="api-access" className="text-lg font-bold text-foreground">API Access</h2>
        {data && !mine && signInButton("Connect my account")}
      </div>

      {problem && (
        <p role="alert" className="flex items-start gap-2 text-sm font-semibold text-rose-600 dark:text-rose-400">
          <RiAlertLine className="size-4 shrink-0" aria-hidden="true" />
          {problem}
        </p>
      )}

      {isLoading && <Skeleton className="h-40 w-full rounded-2xl" />}

      {data && (
        <>
          {data.valid_admins === 0 && (
            <p role="alert" className="flex items-start gap-2 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm font-semibold text-rose-700 dark:text-rose-300">
              <RiAlertLine className="size-5 shrink-0" aria-hidden="true" />
              Nobody has a working login, so live fleet data cannot be read.
            </p>
          )}

          <Card className="flex flex-col gap-4 p-4 sm:flex-row sm:gap-8">
            <div className="flex flex-wrap gap-x-10 gap-y-3 sm:flex-col">
              <Stat label="Working logins" value={`${data.valid_admins} of ${data.admins.length}`} />
              <Stat label="Requests in the last minute" value={`${data.requests_last_minute} of ${data.effective_rpm_limit}`} />
            </div>
            <RequestChart limit={data.effective_rpm_limit} />
          </Card>

          <Card className="divide-y divide-border px-4">
            {data.admins.length === 0 && <p className="py-6 text-sm text-muted-foreground">Nobody has signed in yet.</p>}
            {data.admins.map((admin) => {
              const state = stateOf(admin);
              const broken = admin.is_pending || !admin.is_valid;
              const cooling = admin.cooldown_until && Date.parse(admin.cooldown_until) > Date.now();
              return (
                <div key={admin.pilot_id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-4">
                  <div className="min-w-0 flex-1">
                    <p className="flex items-baseline gap-2">
                      <span className="font-mono font-bold text-foreground">{admin.callsign ?? `Pilot ${admin.pilot_id}`}</span>
                      <span className="truncate text-sm text-muted-foreground">
                        {admin.pilot_id === data.you ? "You" : admin.name}
                      </span>
                    </p>
                    <p className={cn("mt-1 flex items-center gap-1 text-sm font-semibold", state.tone)}>
                      <state.icon className="size-4" aria-hidden="true" />
                      {state.label}
                    </p>
                    {!admin.is_valid && admin.invalid_reason && (
                      <p className="mt-0.5 [overflow-wrap:anywhere] text-sm text-muted-foreground">{admin.invalid_reason}</p>
                    )}
                  </div>
                  <div className={cn("text-xs text-muted-foreground", broken ? "w-full sm:w-auto sm:text-right" : "text-right")}>
                    {cooling && (
                      <p className="font-semibold text-amber-600 dark:text-amber-400">Rate limited until {zulu(admin.cooldown_until!)}</p>
                    )}
                    {!broken && admin.requests_last_minute > 0 && <p>{admin.requests_last_minute} requests a minute</p>}
                    {!broken && admin.expires_at && <p>Token until {zulu(admin.expires_at)}</p>}
                    {admin.updated_at && <p>Updated {when(admin.updated_at)}</p>}
                  </div>
                  {broken && admin.pilot_id === data.you && (
                    <div className="w-full sm:w-auto [&>button]:w-full">{signInButton("Sign in again")}</div>
                  )}
                </div>
              );
            })}
          </Card>
        </>
      )}
    </section>
  );
}
