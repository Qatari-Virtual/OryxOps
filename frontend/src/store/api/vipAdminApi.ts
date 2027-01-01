import { cleanQueryParams, oryxOpsApi } from "./oryxOpsApi";
import type {
  VipAdminOverviewOut,
  VipContractCreate,
  VipContractOut,
  VipDivision,
  VipFboAirportCreate,
  VipFboAirportOut,
  VipFboAirportUpdate,
  VipFeedbackSummaryOut,
  VipFleetCreate,
  VipFleetOut,
  VipFleetUpdate,
  VipSettingOut,
  VipSettingUpdate,
} from "../../types/vip";

export const vipAdminApi = oryxOpsApi.injectEndpoints({
  endpoints: (builder) => ({
    getVipAdminOverview: builder.query<VipAdminOverviewOut, void>({
      query: () => "/vip/admin/overview",
      providesTags: ["VipAdmin"],
    }),

    runVipGenerator: builder.mutation<
      { amiri: number; executive: number; empty_legs: number },
      { use_ai?: boolean } | void
    >({
      query: (params) => ({
        url: "/vip/admin/generator/run",
        method: "POST",
        params: cleanQueryParams(params),
      }),
      invalidatesTags: ["VipAdmin", "VipBoard"],
    }),

    runVipCleanup: builder.mutation<
      { deleted_contracts: number; retention_months: number },
      void
    >({
      query: () => ({
        url: "/vip/admin/cleanup/run",
        method: "POST",
      }),
      invalidatesTags: ["VipAdmin", "VipBoard"],
    }),

    createVipContract: builder.mutation<
      VipContractOut[],
      { body: VipContractCreate; use_ai?: boolean }
    >({
      query: ({ body, use_ai }) => ({
        url: "/vip/admin/contracts",
        method: "POST",
        params: cleanQueryParams({ use_ai }),
        body,
      }),
      invalidatesTags: ["VipAdmin", "VipBoard"],
    }),

    listVipAdminFleet: builder.query<VipFleetOut[], void>({
      query: () => "/vip/admin/fleet",
      providesTags: ["VipFleet", "VipAdmin"],
    }),

    createVipFleet: builder.mutation<VipFleetOut, VipFleetCreate>({
      query: (body) => ({
        url: "/vip/admin/fleet",
        method: "POST",
        body,
      }),
      invalidatesTags: ["VipFleet", "VipAdmin", "VipBoard"],
    }),

    updateVipFleet: builder.mutation<
      VipFleetOut,
      { fleetId: number; body: VipFleetUpdate }
    >({
      query: ({ fleetId, body }) => ({
        url: `/vip/admin/fleet/${fleetId}`,
        method: "PATCH",
        body,
      }),
      invalidatesTags: ["VipFleet", "VipAdmin", "VipBoard"],
    }),

    forceReleaseVipFleet: builder.mutation<VipFleetOut, number>({
      query: (fleetId) => ({
        url: `/vip/admin/fleet/${fleetId}/force-release`,
        method: "POST",
      }),
      invalidatesTags: ["VipFleet", "VipAdmin", "VipBoard"],
    }),

    listVipAdminAirports: builder.query<VipFboAirportOut[], void>({
      query: () => "/vip/admin/airports",
      providesTags: ["VipAdmin"],
    }),

    createVipAirport: builder.mutation<VipFboAirportOut, VipFboAirportCreate>({
      query: (body) => ({
        url: "/vip/admin/airports",
        method: "POST",
        body,
      }),
      invalidatesTags: ["VipAdmin", "VipBoard"],
    }),

    updateVipAirport: builder.mutation<
      VipFboAirportOut,
      { icao: string; body: VipFboAirportUpdate }
    >({
      query: ({ icao, body }) => ({
        url: `/vip/admin/airports/${encodeURIComponent(icao)}`,
        method: "PATCH",
        body,
      }),
      invalidatesTags: ["VipAdmin", "VipBoard"],
    }),

    listVipSettings: builder.query<VipSettingOut[], void>({
      query: () => "/vip/admin/settings",
      providesTags: ["VipAdmin"],
    }),

    updateVipSetting: builder.mutation<
      VipSettingOut,
      { settingKey: string; body: VipSettingUpdate }
    >({
      query: ({ settingKey, body }) => ({
        url: `/vip/admin/settings/${encodeURIComponent(settingKey)}`,
        method: "PATCH",
        body,
      }),
      invalidatesTags: ["VipAdmin", "VipBoard"],
    }),

    getVipFeedbackSummary: builder.query<
      VipFeedbackSummaryOut,
      { division?: VipDivision } | void
    >({
      query: (params) => ({
        url: "/vip/admin/feedback",
        params: cleanQueryParams(params),
      }),
      providesTags: ["VipAdmin"],
    }),
  }),
});

export const {
  useGetVipAdminOverviewQuery,
  useRunVipGeneratorMutation,
  useRunVipCleanupMutation,
  useCreateVipContractMutation,
  useListVipAdminFleetQuery,
  useCreateVipFleetMutation,
  useUpdateVipFleetMutation,
  useForceReleaseVipFleetMutation,
  useListVipAdminAirportsQuery,
  useCreateVipAirportMutation,
  useUpdateVipAirportMutation,
  useListVipSettingsQuery,
  useUpdateVipSettingMutation,
  useGetVipFeedbackSummaryQuery,
} = vipAdminApi;
