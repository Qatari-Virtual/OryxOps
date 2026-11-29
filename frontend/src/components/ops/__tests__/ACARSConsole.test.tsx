
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import {
  ACARSConsole,
  formatACARSTimestamp,
  type ACARSLogEntry,
} from "../ACARSConsole";

describe("ACARSConsole", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("renders the simulated initial ACARS events", () => {
    render(<ACARSConsole streamIntervalMs={0} />);

    expect(screen.getByText("ACARS DATALINK CONSOLE")).toBeTruthy();
    expect(screen.getByText("Simulated operational event feed")).toBeTruthy();
    expect(screen.getByText("DEPARTURE OUT OF OTHH RWY 34R CONFIRMED")).toBeTruthy();
    expect(screen.getByText("PASSING FL180, ACCELERATING TO 320 KIAS")).toBeTruthy();
    expect(screen.getByText("CRUISE ALTITUDE FL360 REACHED, STEP ADVISORY CALCULATED")).toBeTruthy();
    expect(screen.getByText("SATCOM CONNECTION STABLE (VIA ORYXGATE)")).toBeTruthy();
    expect(screen.getAllByTestId("acars-log-entry")).toHaveLength(4);
  });

  it("formats timestamps using UTC", () => {
    const date = new Date("2026-11-28T14:10:02.000Z");

    expect(formatACARSTimestamp(date)).toBe("14:10:02Z");
  });

  it("renders the correct log levels and syntax colours", () => {
    const logs: ACARSLogEntry[] = [
      {
        id: "info",
        timestamp: "14:10:02Z",
        level: "INFO",
        message: "Information event",
      },
      {
        id: "success",
        timestamp: "14:10:03Z",
        level: "SUCCESS",
        message: "Successful event",
      },
      {
        id: "warning",
        timestamp: "14:10:04Z",
        level: "WARNING",
        message: "Warning event",
      },
    ];

    render(<ACARSConsole initialLogs={logs} streamIntervalMs={0} />);

    expect(screen.getByText("INFO:").className).toContain("text-cyan-400");
    expect(screen.getByText("SUCCESS:").className).toContain("text-emerald-400");
    expect(screen.getByText("WARNING:").className).toContain("text-amber-400");
  });

  it("adds simulated events while the stream is active", () => {
    render(<ACARSConsole streamIntervalMs={1000} />);

    expect(screen.getAllByTestId("acars-log-entry")).toHaveLength(4);

    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(screen.getAllByTestId("acars-log-entry")).toHaveLength(5);
  });

  it("respects the configured maximum number of logs", () => {
    const logs: ACARSLogEntry[] = Array.from({ length: 3 }, (_, index) => ({
      id: `test-${index}`,
      timestamp: "14:10:02Z",
      level: "INFO",
      message: `Test event ${index}`,
    }));

    render(
      <ACARSConsole
        initialLogs={logs}
        streamIntervalMs={1000}
        maxLogs={3}
      />,
    );

    act(() => {
      vi.advanceTimersByTime(3000);
    });

    expect(screen.getAllByTestId("acars-log-entry")).toHaveLength(3);
  });

  it("toggles autoscroll and scrolls to the latest event when enabled", () => {
    render(<ACARSConsole streamIntervalMs={0} />);

    const viewport = screen.getByTestId("acars-log-viewport");
    const autoscrollButton = screen.getByRole("button", {
      name: /Autoscroll On/i,
    });

    Object.defineProperty(viewport, "scrollHeight", {
      configurable: true,
      get: () => 500,
    });

    Object.defineProperty(viewport, "scrollTop", {
      configurable: true,
      writable: true,
      value: 0,
    });

    fireEvent.click(autoscrollButton);

    expect(
      screen.getByRole("button", { name: /Autoscroll Off/i }).getAttribute("aria-pressed"),
    ).toBe("false");

    viewport.scrollTop = 17;

    fireEvent.click(screen.getByRole("button", { name: /Autoscroll Off/i }));

    expect(
      screen.getByRole("button", { name: /Autoscroll On/i }).getAttribute("aria-pressed"),
    ).toBe("true");

    expect(viewport.scrollTop).toBe(500);
  });

  it("copies all log entries to the clipboard", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);

    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    render(<ACARSConsole streamIntervalMs={0} />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Copy All/i }));
    });

    expect(writeText).toHaveBeenCalledOnce();

    const copiedText = writeText.mock.calls[0][0] as string;

    expect(copiedText).toContain(
      "[14:10:02Z] SUCCESS: DEPARTURE OUT OF OTHH RWY 34R CONFIRMED",
    );
    expect(copiedText).toContain(
      "[14:25:15Z] INFO: PASSING FL180, ACCELERATING TO 320 KIAS",
    );

    expect(screen.getByRole("button", { name: /Copied/i })).toBeTruthy();
  });

  it("clears all logs", () => {
    render(<ACARSConsole streamIntervalMs={0} />);

    fireEvent.click(screen.getByRole("button", { name: /Clear Logs/i }));

    expect(screen.getByText("No ACARS events recorded.")).toBeTruthy();
    expect(screen.queryAllByTestId("acars-log-entry")).toHaveLength(0);
  });

  it("keeps 50 or more entries inside a vertically scrollable viewport", () => {
    const logs: ACARSLogEntry[] = Array.from({ length: 60 }, (_, index) => ({
      id: `large-${index}`,
      timestamp: "14:10:02Z",
      level: "INFO",
      message: `Operational event ${index + 1}`,
    }));

    render(
      <ACARSConsole
        initialLogs={logs}
        streamIntervalMs={0}
      />,
    );

    const viewport = screen.getByTestId("acars-log-viewport");

    expect(screen.getAllByTestId("acars-log-entry")).toHaveLength(60);
    expect(viewport.className).toContain("overflow-y-auto");
    expect(viewport.className).toContain("h-72");
    expect(viewport.className).toContain("sm:h-80");
  });
});
