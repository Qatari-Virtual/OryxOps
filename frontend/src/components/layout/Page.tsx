import * as React from "react";

import { cn } from "@/lib/utils";

/** The frame every page shares: width, padding and title (design spec 3.2). */
export function Page({
  title,
  actions,
  className,
  children,
}: {
  title: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("mx-auto max-w-4xl space-y-5 px-4 py-6 sm:px-6 sm:py-8", className)}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">{title}</h1>
        {actions}
      </div>
      {children}
    </div>
  );
}

/** A titled group within a page, with an optional short note beside the title. */
export function Section({
  title,
  note,
  className,
  children,
}: {
  title: string;
  note?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  const id = React.useId();
  return (
    <section aria-labelledby={id} className={cn("space-y-2", className)}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 id={id} className="text-lg font-bold text-foreground">
          {title}
        </h2>
        {note && <span className="text-sm tabular-nums text-muted-foreground">{note}</span>}
      </div>
      {children}
    </section>
  );
}

/** A label over a big number. */
export function Stat({ label, value, note }: { label: string; value: React.ReactNode; note?: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs font-semibold text-muted-foreground">{label}</p>
      <p className="font-mono text-2xl font-bold tabular-nums text-foreground">{value}</p>
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}
