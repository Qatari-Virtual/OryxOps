import { cleanQueryParams, oryxOpsApi } from "./oryxOpsApi";
import type {
  VipAssignmentOut,
  VipBoardOut,
  VipClaimRequest,
  VipDivision,
  VipFeedbackCreate,
  VipFeedbackOut,
  VipFuelStopAddRequest,
  VipPirepSubmitRequest,
  VipPirepSuggestionOut,
} from "../../types/vip";

export const vipApi = oryxOpsApi.injectEndpoints({
  endpoints: (builder) => ({
    getVipBoard: builder.query<VipBoardOut, { division?: VipDivision } | void>({
      query: (params) => ({
        url: "/vip/board",
        params: cleanQueryParams(params),
      }),
      providesTags: ["VipBoard", "VipFleet"],
    }),

    claimVipContract: builder.mutation<
      VipAssignmentOut,
      { contractId: number; body: VipClaimRequest }
    >({
      query: ({ contractId, body }) => ({
        url: `/vip/contracts/${contractId}/claim`,
        method: "POST",
        body,
      }),
      invalidatesTags: ["VipBoard", "VipFleet", "VipAssignment", "VipAdmin"],
    }),

    getVipAssignment: builder.query<VipAssignmentOut, number>({
      query: (assignmentId) => `/vip/assignments/${assignmentId}`,
      providesTags: (_res, _err, id) => [{ type: "VipAssignment", id }],
    }),

    addVipFuelStop: builder.mutation<
      VipAssignmentOut,
      { assignmentId: number; body: VipFuelStopAddRequest }
    >({
      query: ({ assignmentId, body }) => ({
        url: `/vip/assignments/${assignmentId}/fuel-stops`,
        method: "POST",
        body,
      }),
      invalidatesTags: (_res, _err, { assignmentId }) => [
        { type: "VipAssignment", id: assignmentId },
        "VipBoard",
      ],
    }),

    removeVipFuelStop: builder.mutation<
      VipAssignmentOut,
      { assignmentId: number; legId: number }
    >({
      query: ({ assignmentId, legId }) => ({
        url: `/vip/assignments/${assignmentId}/fuel-stops/${legId}`,
        method: "DELETE",
      }),
      invalidatesTags: (_res, _err, { assignmentId }) => [
        { type: "VipAssignment", id: assignmentId },
        "VipBoard",
      ],
    }),

    departVipAssignment: builder.mutation<VipAssignmentOut, number>({
      query: (assignmentId) => ({
        url: `/vip/assignments/${assignmentId}/depart`,
        method: "POST",
      }),
      invalidatesTags: (_res, _err, id) => [
        { type: "VipAssignment", id },
        "VipBoard",
        "VipFleet",
        "VipAdmin",
      ],
    }),

    cancelVipAssignment: builder.mutation<VipAssignmentOut, number>({
      query: (assignmentId) => ({
        url: `/vip/assignments/${assignmentId}/cancel`,
        method: "POST",
      }),
      invalidatesTags: (_res, _err, id) => [
        { type: "VipAssignment", id },
        "VipBoard",
        "VipFleet",
        "VipAdmin",
      ],
    }),

    getVipPirepSuggestion: builder.query<
      VipPirepSuggestionOut,
      { assignmentId: number; legId: number }
    >({
      query: ({ assignmentId, legId }) => ({
        url: `/vip/assignments/${assignmentId}/pirep-suggestion`,
        params: { leg_id: legId },
      }),
    }),

    submitVipPirep: builder.mutation<
      VipAssignmentOut,
      { assignmentId: number; body: VipPirepSubmitRequest }
    >({
      query: ({ assignmentId, body }) => ({
        url: `/vip/assignments/${assignmentId}/pirep`,
        method: "POST",
        body,
      }),
      invalidatesTags: (_res, _err, { assignmentId }) => [
        { type: "VipAssignment", id: assignmentId },
        "VipBoard",
        "VipAdmin",
      ],
    }),

    syncVipPirep: builder.mutation<VipAssignmentOut, number>({
      query: (assignmentId) => ({
        url: `/vip/assignments/${assignmentId}/sync`,
        method: "POST",
      }),
      invalidatesTags: (_res, _err, id) => [
        { type: "VipAssignment", id },
        "VipBoard",
        "VipFleet",
        "VipAdmin",
      ],
    }),

    submitVipFeedback: builder.mutation<
      VipFeedbackOut,
      { assignmentId: number; body: VipFeedbackCreate }
    >({
      query: ({ assignmentId, body }) => ({
        url: `/vip/assignments/${assignmentId}/feedback`,
        method: "POST",
        body,
      }),
      invalidatesTags: ["VipAdmin"],
    }),
  }),
});

export const {
  useGetVipBoardQuery,
  useClaimVipContractMutation,
  useGetVipAssignmentQuery,
  useAddVipFuelStopMutation,
  useRemoveVipFuelStopMutation,
  useDepartVipAssignmentMutation,
  useCancelVipAssignmentMutation,
  useGetVipPirepSuggestionQuery,
  useSubmitVipPirepMutation,
  useSyncVipPirepMutation,
  useSubmitVipFeedbackMutation,
} = vipApi;
