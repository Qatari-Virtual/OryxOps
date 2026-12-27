import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { configureStore } from "@reduxjs/toolkit";
import { api } from "../../api/client";
import aircraftReducer from "../../store/slices/aircraftSlice";
import authReducer from "../../store/slices/authSlice";
import bookingReducer from "../../store/slices/bookingSlice";
import pilotReducer from "../../store/slices/pilotSlice";
import scheduleReducer from "../../store/slices/scheduleSlice";
import Calendar from "../Calendar";

vi.mock("../../api/client", () => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));

const airframe = {
  id: 1,
  registration: "A7-ANG",
  aircraft_type_id: 5,
  aircraft_type_name: "A350-1000",
  current_airport: "OTHH",
  home_base: "OTHH",
  status: "parked",
};

const pilot = { id: 50, callsign: "QRV500", name: "Pilot", has_pilot_access: true, is_staff: false };
const scheduler = { ...pilot, id: 52, callsign: "QRV502", is_staff: true };

function flight(status: string) {
  const day = new Date().toISOString().slice(0, 10);
  return {
    id: 10,
    aircraft_id: 1,
    aircraft_registration: "A7-ANG",
    departure: "OTHH",
    arrival: "EGLL",
    flight_number: "QR777",
    scheduled_departure: `${day}T20:00:00`,
    scheduled_arrival: `${day}T23:00:00`,
    ground_time_minutes: 60,
    status,
    created_by: 1,
    created_by_name: "QRV001",
    approved_by: null,
  };
}

function renderCalendar(user: typeof pilot, status = "approved") {
  vi.mocked(api.get).mockImplementation(async (url: string) => {
    if (url.startsWith("/schedules?")) return [flight(status)];
    if (url.startsWith("/schedules/waves")) return [];
    if (url.startsWith("/aircraft/types")) return [{ id: 5, name: "A350-1000", icao: "A35K" }];
    if (url.startsWith("/aircraft")) return [airframe];
    if (url.startsWith("/pilots/me")) return user;
    return [];
  });
  const store = configureStore({
    reducer: {
      auth: authReducer,
      aircraft: aircraftReducer,
      booking: bookingReducer,
      pilot: pilotReducer,
      schedule: scheduleReducer,
    },
    preloadedState: { auth: { user, token: "t", loading: false, error: null } },
  });
  return render(
    <Provider store={store}>
      <MemoryRouter>
        <Calendar />
      </MemoryRouter>
    </Provider>,
  );
}

async function openFlight() {
  fireEvent.click((await screen.findAllByText(/QR777/))[0]);
  await screen.findByRole("button", { name: "Close" });
}

const button = (name: string | RegExp) => screen.queryByRole("button", { name });

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});

describe("Calendar for pilots", () => {
  it("shows schedules without a way to add one", async () => {
    const { container } = renderCalendar(pilot);
    await screen.findAllByText(/QR777/);
    expect(button(/add flight/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /calendar/i }));
    await screen.findAllByText(/QR777/);
    expect(container.querySelector('[draggable="true"]')).toBeNull();
    const cells = container.querySelectorAll("div.border-b.border-r");
    expect(cells.length).toBeGreaterThan(24 * 7);
    cells.forEach((cell) => fireEvent.click(cell));
    expect(screen.queryByText(/^New Flight/)).not.toBeInTheDocument();
  });

  it("lets pilots book an approved schedule but not change it", async () => {
    renderCalendar(pilot);
    await openFlight();
    expect(button("Book Full Flight")).toBeInTheDocument();
    expect(button("Delete")).not.toBeInTheDocument();
    expect(button("Save Shifted Times")).not.toBeInTheDocument();
  });

  it.each(["draft", "proposed"])("has no staff actions on a %s schedule", async (status) => {
    renderCalendar(pilot, status);
    await openFlight();
    for (const name of ["Propose", "Approve", "Reject", "Delete"]) {
      expect(button(name)).not.toBeInTheDocument();
    }
  });
});

describe("Calendar for staff", () => {
  it("can add, move and delete schedules", async () => {
    const { container } = renderCalendar(scheduler);
    await openFlight();
    expect(button("Delete")).toBeInTheDocument();
    expect(button("Save Shifted Times")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    fireEvent.click(screen.getAllByRole("button", { name: /add flight/i })[0]);
    expect(await screen.findByText(/^New Flight/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /calendar/i }));
    expect(container.querySelector('[draggable="true"]')).not.toBeNull();
  });

  it("can propose a draft without a quota or token", async () => {
    renderCalendar(scheduler, "draft");
    await openFlight();
    expect(button("Propose")).toBeEnabled();
    expect(screen.queryByText(/quota|token|shop/i)).not.toBeInTheDocument();
    expect(vi.mocked(api.get).mock.calls.flat().join()).not.toContain("proposal-quota");
  });

  it("can approve or reject a proposed schedule", async () => {
    renderCalendar(scheduler, "proposed");
    await openFlight();
    expect(button("Approve")).toBeInTheDocument();
    expect(button("Reject")).toBeInTheDocument();
  });
});
