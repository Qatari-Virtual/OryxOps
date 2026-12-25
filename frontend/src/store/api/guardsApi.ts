import type { GuardAlert, GuardAlertType } from "@/types/ops";
import { oryxOpsApi } from "./oryxOpsApi";

/** `GuardAlertOut` from TASK-6.8. */
interface GuardAlertsResponse {
  alerts: {
    alert_id: string;
    alert_type: GuardAlertType;
    aircraft_id: string;
    registration: string;
    pilot_id: number | null;
    pilot_callsign: string | null;
    status: string;
    escalates_at: string | null;
    seconds_remaining: number;
    last_reminded_at: string | null;
  }[];
}

export const guardsApi = oryxOpsApi.injectEndpoints({
  endpoints: (build) => ({
    getGuardAlerts: build.query<GuardAlert[], void>({
      query: () => "/v1/guards/alerts",
      transformResponse: (response: GuardAlertsResponse) =>
        response.alerts.map((alert) => ({
          alertId: alert.alert_id,
          type: alert.alert_type,
          aircraftId: alert.aircraft_id,
          registration: alert.registration,
          pilotId: alert.pilot_id,
          pilotCallsign: alert.pilot_callsign,
          status: alert.status,
          escalatesAt: alert.escalates_at,
          secondsRemaining: alert.seconds_remaining,
          lastRemindedAt: alert.last_reminded_at,
        })),
      providesTags: ["GuardAlerts"],
    }),
  }),
});

export const { useGetGuardAlertsQuery } = guardsApi;
