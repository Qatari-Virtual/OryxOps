import { oryxOpsApi } from "./oryxOpsApi";
import type { GuardAlert, GuardAlertType } from "../../types/ops";

interface GuardAlertOut {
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
}

export const guardsApi = oryxOpsApi.injectEndpoints({
  endpoints: (builder) => ({
    getGuardAlerts: builder.query<GuardAlert[], void>({
      query: () => "/v1/guards/alerts",
      transformResponse: (response: { alerts: GuardAlertOut[] }) =>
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
    /** Resolves to when the reminder was sent (ISO 8601). */
    sendPilotReminder: builder.mutation<string, string>({
      query: (alertId) => ({
        url: `/v1/guards/${encodeURIComponent(alertId)}/remind`,
        method: "POST",
      }),
      transformResponse: (response: { reminded_at: string }) => response.reminded_at,
      // Also after a 429: the list then shows when the other reminder was sent.
      invalidatesTags: ["GuardAlerts"],
    }),
    forceReleaseAirframe: builder.mutation<void, string>({
      query: (alertId) => ({
        url: `/v1/guards/${encodeURIComponent(alertId)}/force-release`,
        method: "POST",
      }),
      transformResponse: () => undefined,
      invalidatesTags: ["GuardAlerts", "AvailableFleet", "ActiveBooking"],
    }),
  }),
});

export const {
  useGetGuardAlertsQuery,
  useSendPilotReminderMutation,
  useForceReleaseAirframeMutation,
} = guardsApi;
