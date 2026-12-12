
import * as React from "react";
import {
  RiTerminalBoxLine,
  RiFileCopyLine,
  RiCheckLine,
  RiPauseLine,
  RiPlayLine,
  RiDeleteBinLine,
} from "@remixicon/react";

export type ACARSLogLevel = "INFO" | "SUCCESS" | "WARNING";

export interface ACARSLogEntry {
  id: string;
  timestamp: string;
  level: ACARSLogLevel;
  message: string;
}

export interface ACARSConsoleProps {
  initialLogs?: ACARSLogEntry[];
  streamIntervalMs?: number;
  maxLogs?: number;
  className?: string;
}

const INITIAL_EVENTS: Omit<ACARSLogEntry, "id">[] = [
  {
    timestamp: "14:10:02Z",
    level: "SUCCESS",
    message: "DEPARTURE OUT OF OTHH RWY 34R CONFIRMED",
  },
  {
    timestamp: "14:25:15Z",
    level: "INFO",
    message: "PASSING FL180, ACCELERATING TO 320 KIAS",
  },
  {
    timestamp: "14:48:30Z",
    level: "SUCCESS",
    message: "CRUISE ALTITUDE FL360 REACHED, STEP ADVISORY CALCULATED",
  },
  {
    timestamp: "15:12:00Z",
    level: "INFO",
    message: "SATCOM CONNECTION STABLE (VIA ORYXGATE)",
  },
];

const SIMULATED_EVENTS: Omit<ACARSLogEntry, "id" | "timestamp">[] = [
  {
    level: "INFO",
    message: "POSITION REPORT RECEIVED, TRACKING UPDATED",
  },
  {
    level: "SUCCESS",
    message: "FLIGHT MANAGEMENT DATA SYNCHRONIZED",
  },
  {
    level: "WARNING",
    message: "WIND UPDATE RECEIVED, ROUTE REVIEW ADVISED",
  },
  {
    level: "INFO",
    message: "CABIN STATUS REPORT RECEIVED",
  },
  {
    level: "SUCCESS",
    message: "DATALINK CONNECTION VERIFIED",
  },
];

export function formatACARSTimestamp(date: Date): string {
  return `${date.toISOString().slice(11, 19)}Z`;
}

function createInitialLogs(): ACARSLogEntry[] {
  return INITIAL_EVENTS.map((event, index) => ({
    ...event,
    id: `initial-${index}`,
  }));
}

function levelClassName(level: ACARSLogLevel): string {
  switch (level) {
    case "SUCCESS":
      return "text-emerald-400";
    case "WARNING":
      return "text-amber-400";
    default:
      return "text-cyan-400";
  }
}

export function ACARSConsole({
  initialLogs,
  streamIntervalMs = 5000,
  maxLogs = 200,
  className = "",
}: ACARSConsoleProps) {
  const [logs, setLogs] = React.useState<ACARSLogEntry[]>(
    () => initialLogs ? [...initialLogs] : createInitialLogs(),
  );
  const [autoscroll, setAutoscroll] = React.useState(true);
  const [copied, setCopied] = React.useState(false);
  const [copyError, setCopyError] = React.useState(false);
  const viewportRef = React.useRef<HTMLDivElement>(null);
  const eventIndex = React.useRef(0);
  const nextId = React.useRef(0);

  React.useEffect(() => {
    if (streamIntervalMs <= 0) return;

    const interval = window.setInterval(() => {
      const event = SIMULATED_EVENTS[
        eventIndex.current % SIMULATED_EVENTS.length
      ];

      eventIndex.current += 1;

      const newLog: ACARSLogEntry = {
        ...event,
        id: `stream-${nextId.current++}`,
        timestamp: formatACARSTimestamp(new Date()),
      };

      setLogs((current) => [...current, newLog].slice(-Math.max(1, maxLogs)));
    }, streamIntervalMs);

    return () => window.clearInterval(interval);
  }, [streamIntervalMs, maxLogs]);

  React.useEffect(() => {
    if (!autoscroll || !viewportRef.current) return;

    const viewport = viewportRef.current;
    viewport.scrollTop = viewport.scrollHeight;
  }, [logs, autoscroll]);

  const handleClear = () => {
    setLogs([]);
    setCopied(false);
    setCopyError(false);
  };

  const handleCopy = async () => {
    const content = logs
      .map((log) => `[${log.timestamp}] ${log.level}: ${log.message}`)
      .join("\n");

    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setCopyError(false);
    } catch {
      setCopied(false);
      setCopyError(true);
    }
  };

  return (
    <section
      className={`overflow-hidden rounded-xl border border-[#30343D] bg-[#0D0E12] text-slate-200 shadow-lg ${className}`}
      aria-label="Live ACARS console"
    >
      <header className="flex flex-col gap-3 border-b border-[#30343D] bg-[#161920] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-slate-700 bg-[#0D0E12] text-cyan-400">
            <RiTerminalBoxLine className="size-5" aria-hidden="true" />
          </span>

          <div className="min-w-0">
            <h3 className="text-sm font-bold tracking-wide text-slate-100">
              ACARS DATALINK CONSOLE
            </h3>
            <p className="text-xs text-slate-500">
              Simulated operational event feed
            </p>
          </div>
        </div>

        <span className="inline-flex w-fit items-center gap-2 rounded-full border border-emerald-500/20 bg-emerald-500/5 px-2.5 py-1 text-[10px] font-semibold tracking-widest text-emerald-400">
          <span
            className="size-1.5 rounded-full bg-emerald-400"
            aria-hidden="true"
          />
          LIVE
        </span>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#252A33] px-4 py-3">
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <span className="font-mono tabular-nums">
            {logs.length.toString().padStart(2, "0")}
          </span>
          <span>EVENTS</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={autoscroll}
            onClick={() => setAutoscroll((current) => !current)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-cyan-500/50 hover:text-cyan-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
          >
            {autoscroll ? (
              <RiPauseLine className="size-4" aria-hidden="true" />
            ) : (
              <RiPlayLine className="size-4" aria-hidden="true" />
            )}
            Autoscroll {autoscroll ? "On" : "Off"}
          </button>

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-cyan-500/50 hover:text-cyan-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
          >
            {copied ? (
              <RiCheckLine className="size-4" aria-hidden="true" />
            ) : (
              <RiFileCopyLine className="size-4" aria-hidden="true" />
            )}
            {copied ? "Copied" : "Copy All"}
          </button>

          <button
            type="button"
            onClick={handleClear}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-amber-500/50 hover:text-amber-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
          >
            <RiDeleteBinLine className="size-4" aria-hidden="true" />
            Clear Logs
          </button>
        </div>
      </div>

      <div
        ref={viewportRef}
        data-testid="acars-log-viewport"
        role="log"
        aria-label="ACARS event messages"
        aria-live="off"
        className="h-72 overflow-y-auto overscroll-contain bg-[#0D0E12] px-4 py-4 font-mono text-xs leading-6 [scrollbar-color:#475569_#161920] [scrollbar-width:thin] sm:h-80"
      >
        {logs.length === 0 ? (
          <p className="py-8 text-center text-slate-600">
            No ACARS events recorded.
          </p>
        ) : (
          <div className="space-y-1">
            {logs.map((log) => (
              <div
                key={log.id}
                className="grid grid-cols-[auto_auto_minmax(0,1fr)] gap-x-2 break-words"
                data-testid="acars-log-entry"
              >
                <span className="shrink-0 text-slate-500">
                  [{log.timestamp}]
                </span>
                <span className={`shrink-0 font-bold ${levelClassName(log.level)}`}>
                  {log.level}:
                </span>
                <span className="min-w-0 text-slate-300">
                  {log.message}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[#252A33] bg-[#161920] px-4 py-2.5">
        <span className="text-[10px] tracking-wider text-slate-500">
          ORYXOPS // ACARS SIMULATION
        </span>
        <span className="text-[10px] text-slate-600">
          UTC · MONITORED FEED
        </span>
      </footer>

      {copyError && (
        <p role="status" className="sr-only">
          Clipboard access failed. Please check browser permissions.
        </p>
      )}
    </section>
  );
}

export default ACARSConsole;
