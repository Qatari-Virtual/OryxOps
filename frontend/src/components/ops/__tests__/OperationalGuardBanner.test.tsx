import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  OperationalGuardBanner,
  formatEscalationCountdown,
} from "../OperationalGuardBanner";

describe("formatEscalationCountdown", () => {
  it("formats minutes and seconds with leading zeroes", () => {
    expect(formatEscalationCountdown(732)).toBe("12:12");
    expect(formatEscalationCountdown(9)).toBe("00:09");
    expect(formatEscalationCountdown(0)).toBe("00:00");
  });

  it("adds hours from one hour up", () => {
    expect(formatEscalationCountdown(3599)).toBe("59:59");
    expect(formatEscalationCountdown(5400)).toBe("01:30:00");
  });

  it("does not display negative time", () => {
    expect(formatEscalationCountdown(-10)).toBe("00:00");
  });
});

describe("OperationalGuardBanner", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders the stopped aircraft and escalation countdown", () => {
    render(
      <OperationalGuardBanner
        aircraftRegistration="A7-BAB"
        stoppedMinutes={18}
        escalationSecondsRemaining={732}
      />,
    );

    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByText("A7-BAB")).toBeInTheDocument();
    expect(screen.getByText(/18 minutes/)).toBeInTheDocument();
    expect(screen.getByTestId("escalation-countdown")).toHaveTextContent("12:12");
  });

  it("describes an expired takeoff deadline", () => {
    render(
      <OperationalGuardBanner
        alertType="takeoff_deadline_expired"
        escalationSecondsRemaining={0}
      />,
    );
    expect(screen.getByText("TAKEOFF DEADLINE")).toBeInTheDocument();
    expect(screen.getByText(/did not take off in time/i)).toBeInTheDocument();
    expect(screen.queryByText("STOPPED")).not.toBeInTheDocument();
  });

  it("shows no staff actions without handlers, and no made-up duration", () => {
    render(<OperationalGuardBanner stoppedMinutes={null} />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByText(/is stopped in flight/i)).toBeInTheDocument();
  });

  it("counts down once per second", () => {
    vi.useFakeTimers();

    render(<OperationalGuardBanner escalationSecondsRemaining={60} />);

    expect(screen.getByTestId("escalation-countdown")).toHaveTextContent("01:00");

    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(screen.getByTestId("escalation-countdown")).toHaveTextContent("00:59");
  });

  it("stops the countdown at zero", () => {
    vi.useFakeTimers();

    render(<OperationalGuardBanner escalationSecondsRemaining={1} />);

    act(() => {
      vi.advanceTimersByTime(2000);
    });

    expect(screen.getByTestId("escalation-countdown")).toHaveTextContent("00:00");
  });

  it("sends a reminder and displays feedback", () => {
    const onSendReminder = vi.fn();

    render(
      <OperationalGuardBanner
        aircraftRegistration="A7-BAB"
        onSendReminder={onSendReminder}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: /Send Discord Pilot Reminder/i }),
    );

    expect(onSendReminder).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status")).toHaveTextContent(
      "Discord pilot reminder queued for A7-BAB.",
    );
  });

  it("does not force-release before the 1.5-second hold completes", () => {
    vi.useFakeTimers();
    const onForceRelease = vi.fn();

    render(<OperationalGuardBanner onForceRelease={onForceRelease} />);

    const button = screen.getByRole("button", {
      name: /Hold to Force Release Airframe/i,
    });

    fireEvent.pointerDown(button);

    act(() => {
      vi.advanceTimersByTime(1499);
    });

    expect(onForceRelease).not.toHaveBeenCalled();
  });

  it("force-releases after the full 1.5-second hold", () => {
    vi.useFakeTimers();
    const onForceRelease = vi.fn();

    render(
      <OperationalGuardBanner
        aircraftRegistration="A7-BAB"
        onForceRelease={onForceRelease}
      />,
    );

    const button = screen.getByRole("button", {
      name: /Hold to Force Release Airframe/i,
    });

    fireEvent.pointerDown(button);

    act(() => {
      vi.advanceTimersByTime(1500);
    });

    expect(onForceRelease).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/A7-BAB has been released/)).toBeInTheDocument();
    expect(screen.getByText("RELEASED")).toBeInTheDocument();
  });

  it("cancels force-release when the hold is released early", () => {
    vi.useFakeTimers();
    const onForceRelease = vi.fn();

    render(<OperationalGuardBanner onForceRelease={onForceRelease} />);

    const button = screen.getByRole("button", {
      name: /Hold to Force Release Airframe/i,
    });

    fireEvent.pointerDown(button);

    act(() => {
      vi.advanceTimersByTime(700);
    });

    fireEvent.pointerUp(button);

    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(onForceRelease).not.toHaveBeenCalled();
  });
});
