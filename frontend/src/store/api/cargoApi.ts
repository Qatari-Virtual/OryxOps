import { cleanQueryParams, oryxOpsApi } from "./oryxOpsApi";
import type { CargoAirportMeta } from "../../lib/cargoAirports";

const CARGO_ASSET_BASE = `${import.meta.env.VITE_API_URL || "/api"}/cargo/assets`;
import type {
  CargoClaimRequest,
  CargoCompleteRequest,
  CargoDeckOut,
  CargoDepartRequest,
  CargoFleetOut,
  CargoFleetQuery,
  CargoLandingCheckOut,
  CargoLoadRequest,
  CargoManifestDetailOut,
  CargoManifestOut,
  CargoManifestRouteOptionsOut,
  CargoMoveSlotRequest,
  CargoOpenLegOut,
  CargoPalletEventOut,
  CargoPalletOut,
  CargoPirepSubmitOut,
  CargoPirepSubmitRequest,
  CargoPirepSuggestionOut,
  CargoPlanLegInput,
  CargoReputationOut,
  CargoUnloadToWarehouseRequest,
  CargoWarehouseQuery,
  CargoWarehouseResponse,
} from "../../types/cargo";

/** Returns the image URL for a cargo pallet/template asset served by `/api/cargo/assets/{image_id}`. */
export function getCargoAssetUrl(imageId: string): string {
  return `${CARGO_ASSET_BASE}/${encodeURIComponent(imageId)}`;
}

export const cargoApi = oryxOpsApi.injectEndpoints({
  endpoints: (builder) => ({
    getCargoAirportsMeta: builder.query<CargoAirportMeta[], void>({
      query: () => "/cargo/airports/meta",
      providesTags: [{ type: "CargoAdmin", id: "AIRPORTS" }],
    }),

    listWarehousePallets: builder.query<CargoWarehouseResponse, CargoWarehouseQuery | void>({
      query: (params) => ({
        url: "/cargo/warehouse",
        params: cleanQueryParams(params),
      }),
      providesTags: (result) =>
        result
          ? [
              { type: "CargoWarehouse", id: "LIST" },
              ...result.items.map((pallet) => ({
                type: "CargoWarehouse" as const,
                id: pallet.pallet_id,
              })),
            ]
          : [{ type: "CargoWarehouse", id: "LIST" }],
    }),

    reservePallet: builder.mutation<CargoPalletOut, string>({
      query: (palletId) => ({
        url: `/cargo/pallets/${encodeURIComponent(palletId)}/reserve`,
        method: "POST",
      }),
      invalidatesTags: (_result, _err, palletId) => [
        { type: "CargoWarehouse", id: "LIST" },
        { type: "CargoWarehouse", id: palletId },
        { type: "CargoWarehouse", id: `EVENTS-${palletId}` },
        { type: "CargoAdmin", id: "PALLETS" },
        { type: "CargoAdmin", id: "OVERVIEW" },
      ],
    }),

    unreservePallet: builder.mutation<CargoPalletOut, string>({
      query: (palletId) => ({
        url: `/cargo/pallets/${encodeURIComponent(palletId)}/unreserve`,
        method: "POST",
      }),
      invalidatesTags: (_result, _err, palletId) => [
        { type: "CargoWarehouse", id: "LIST" },
        { type: "CargoWarehouse", id: palletId },
        { type: "CargoWarehouse", id: `EVENTS-${palletId}` },
        { type: "CargoAdmin", id: "PALLETS" },
        { type: "CargoAdmin", id: "OVERVIEW" },
      ],
    }),

    getPalletEvents: builder.query<CargoPalletEventOut[], string>({
      query: (palletId) => `/cargo/pallets/${encodeURIComponent(palletId)}/events`,
      providesTags: (_result, _err, palletId) => [
        { type: "CargoWarehouse", id: `EVENTS-${palletId}` },
      ],
    }),

    listCargoFleet: builder.query<CargoFleetOut[], CargoFleetQuery | void>({
      query: (params) => ({
        url: "/cargo/fleet",
        params: cleanQueryParams(params),
      }),
      providesTags: (result) =>
        result
          ? [
              { type: "CargoFleet", id: "LIST" },
              ...result.map((frame) => ({ type: "CargoFleet" as const, id: frame.id })),
            ]
          : [{ type: "CargoFleet", id: "LIST" }],
    }),

    claimCargoFleet: builder.mutation<
      CargoFleetOut,
      { fleetId: number } & CargoClaimRequest
    >({
      query: ({ fleetId, copilot_pilot_id }) => ({
        url: `/cargo/fleet/${fleetId}/claim`,
        method: "POST",
        body: copilot_pilot_id !== undefined ? { copilot_pilot_id } : undefined,
      }),
      invalidatesTags: (_result, _err, { fleetId }) => [
        { type: "CargoFleet", id: "LIST" },
        { type: "CargoFleet", id: fleetId },
        { type: "CargoDeck", id: fleetId },
        { type: "CargoAdmin", id: "FLEET" },
        { type: "CargoAdmin", id: "OVERVIEW" },
      ],
    }),

    releaseCargoFleet: builder.mutation<CargoFleetOut, number>({
      query: (fleetId) => ({
        url: `/cargo/fleet/${fleetId}/release`,
        method: "POST",
      }),
      invalidatesTags: (_result, _err, fleetId) => [
        { type: "CargoFleet", id: "LIST" },
        { type: "CargoFleet", id: fleetId },
        { type: "CargoDeck", id: fleetId },
        { type: "CargoWarehouse", id: "LIST" },
        { type: "CargoAdmin", id: "FLEET" },
        { type: "CargoAdmin", id: "PALLETS" },
        { type: "CargoAdmin", id: "MANIFESTS" },
        { type: "CargoAdmin", id: "OVERVIEW" },
      ],
    }),

    getCargoDeck: builder.query<CargoDeckOut, number>({
      query: (fleetId) => `/cargo/fleet/${fleetId}/deck`,
      providesTags: (_result, _err, fleetId) => [{ type: "CargoDeck", id: fleetId }],
    }),

    loadCargoOntoDeck: builder.mutation<
      CargoDeckOut,
      { fleetId: number } & CargoLoadRequest
    >({
      query: ({ fleetId, ...body }) => ({
        url: `/cargo/fleet/${fleetId}/load`,
        method: "POST",
        body,
      }),
      invalidatesTags: (result, _err, { fleetId }) => [
        { type: "CargoDeck", id: fleetId },
        { type: "CargoWarehouse", id: "LIST" },
        { type: "CargoFleet", id: "LIST" },
        ...(result?.manifest
          ? [{ type: "CargoManifest" as const, id: result.manifest.id }]
          : []),
        { type: "CargoAdmin", id: "PALLETS" },
        { type: "CargoAdmin", id: "MANIFESTS" },
        { type: "CargoAdmin", id: "OVERVIEW" },
      ],
    }),

    moveCargoSlot: builder.mutation<
      CargoDeckOut,
      { fleetId: number } & CargoMoveSlotRequest
    >({
      query: ({ fleetId, ...body }) => ({
        url: `/cargo/fleet/${fleetId}/move-slot`,
        method: "POST",
        body,
      }),
      invalidatesTags: (result, _err, { fleetId, pallet_id }) => [
        { type: "CargoDeck", id: fleetId },
        { type: "CargoWarehouse", id: `EVENTS-${pallet_id}` },
        ...(result?.manifest
          ? [{ type: "CargoManifest" as const, id: result.manifest.id }]
          : []),
      ],
    }),

    unloadCargoToWarehouse: builder.mutation<
      CargoDeckOut,
      { fleetId: number } & CargoUnloadToWarehouseRequest
    >({
      query: ({ fleetId, ...body }) => ({
        url: `/cargo/fleet/${fleetId}/unload-to-warehouse`,
        method: "POST",
        body,
      }),
      invalidatesTags: (result, _err, { fleetId }) => [
        { type: "CargoDeck", id: fleetId },
        { type: "CargoWarehouse", id: "LIST" },
        ...(result?.manifest
          ? [{ type: "CargoManifest" as const, id: result.manifest.id }]
          : []),
        { type: "CargoAdmin", id: "PALLETS" },
        { type: "CargoAdmin", id: "MANIFESTS" },
        { type: "CargoAdmin", id: "OVERVIEW" },
      ],
    }),

    openCargoManifest: builder.mutation<CargoManifestOut, number>({
      query: (fleetId) => ({
        url: `/cargo/fleet/${fleetId}/open-manifest`,
        method: "POST",
      }),
      invalidatesTags: (result, _err, fleetId) => [
        { type: "CargoDeck", id: fleetId },
        { type: "CargoFleet", id: fleetId },
        ...(result
          ? [
              { type: "CargoManifest" as const, id: result.id },
              { type: "CargoManifest" as const, id: `CHAIN-${result.id}` },
            ]
          : []),
      ],
    }),

    departCargoManifest: builder.mutation<
      CargoManifestOut,
      { manifestId: number } & CargoDepartRequest
    >({
      query: ({ manifestId, ...body }) => ({
        url: `/cargo/manifests/${manifestId}/depart`,
        method: "POST",
        body,
      }),
      invalidatesTags: (result, _err, { manifestId }) => [
        { type: "CargoManifest", id: manifestId },
        { type: "CargoFleet", id: "LIST" },
        ...(result
          ? [
              { type: "CargoFleet" as const, id: result.fleet_id },
              { type: "CargoDeck" as const, id: result.fleet_id },
            ]
          : []),
        { type: "CargoAdmin", id: "FLEET" },
        { type: "CargoAdmin", id: "MANIFESTS" },
        { type: "CargoAdmin", id: "OVERVIEW" },
      ],
    }),

    completeCargoManifest: builder.mutation<
      CargoManifestOut,
      { manifestId: number } & CargoCompleteRequest
    >({
      query: ({ manifestId, ...body }) => ({
        url: `/cargo/manifests/${manifestId}/complete`,
        method: "POST",
        body,
      }),
      invalidatesTags: (result, _err, { manifestId }) => [
        { type: "CargoManifest", id: manifestId },
        { type: "CargoFleet", id: "LIST" },
        { type: "CargoWarehouse", id: "LIST" },
        ...(result
          ? [
              { type: "CargoFleet" as const, id: result.fleet_id },
              { type: "CargoDeck" as const, id: result.fleet_id },
            ]
          : []),
        { type: "CargoAdmin", id: "FLEET" },
        { type: "CargoAdmin", id: "PALLETS" },
        { type: "CargoAdmin", id: "MANIFESTS" },
        { type: "CargoAdmin", id: "OVERVIEW" },
      ],
    }),

    getCargoManifestDetail: builder.query<CargoManifestDetailOut, number>({
      query: (manifestId) => `/cargo/manifests/${manifestId}`,
      providesTags: (_result, _err, manifestId) => [
        { type: "CargoManifest", id: manifestId },
      ],
    }),

    getCargoManifestRouteOptions: builder.query<CargoManifestRouteOptionsOut, number>({
      query: (manifestId) => `/cargo/manifests/${manifestId}/route-options`,
      providesTags: (_result, _err, manifestId) => [
        { type: "CargoManifest", id: manifestId },
      ],
    }),

    listOpenCargoLegs: builder.query<CargoOpenLegOut[], void>({
      query: () => "/cargo/open-legs",
      providesTags: [{ type: "CargoManifest", id: "OPEN_LEGS" }],
    }),

    getCargoManifestChain: builder.query<CargoManifestOut[], number>({
      query: (manifestId) => `/cargo/manifests/${manifestId}/chain`,
      providesTags: (_result, _err, manifestId) => [
        { type: "CargoManifest", id: `CHAIN-${manifestId}` },
        { type: "CargoManifest", id: manifestId },
      ],
    }),

    planCargoFutureLegs: builder.mutation<
      CargoManifestOut[],
      { manifestId: number; legs: CargoPlanLegInput[] }
    >({
      query: ({ manifestId, legs }) => ({
        url: `/cargo/manifests/${manifestId}/plan-legs`,
        method: "POST",
        body: { legs },
      }),
      invalidatesTags: (_result, _err, { manifestId }) => [
        { type: "CargoManifest", id: `CHAIN-${manifestId}` },
        { type: "CargoManifest", id: "OPEN_LEGS" },
      ],
    }),

    toggleCargoLegHandoff: builder.mutation<
      CargoManifestOut,
      { manifestId: number; open_for_handoff: boolean }
    >({
      query: ({ manifestId, open_for_handoff }) => ({
        url: `/cargo/manifests/${manifestId}/handoff`,
        method: "POST",
        body: { open_for_handoff },
      }),
      invalidatesTags: (_result, _err, { manifestId }) => [
        { type: "CargoManifest", id: manifestId },
        { type: "CargoManifest", id: `CHAIN-${manifestId}` },
        { type: "CargoManifest", id: "OPEN_LEGS" },
        { type: "CargoFleet", id: "LIST" },
      ],
    }),

    claimOpenCargoLeg: builder.mutation<CargoManifestOut, number>({
      query: (manifestId) => ({
        url: `/cargo/manifests/${manifestId}/claim-leg`,
        method: "POST",
      }),
      invalidatesTags: (_result, _err, manifestId) => [
        { type: "CargoManifest", id: manifestId },
        { type: "CargoManifest", id: `CHAIN-${manifestId}` },
        { type: "CargoManifest", id: "OPEN_LEGS" },
        { type: "CargoFleet", id: "LIST" },
      ],
    }),

    cancelPlannedCargoLeg: builder.mutation<CargoManifestOut, number>({
      query: (manifestId) => ({
        url: `/cargo/manifests/${manifestId}/leg`,
        method: "DELETE",
      }),
      invalidatesTags: (_result, _err, manifestId) => [
        { type: "CargoManifest", id: manifestId },
        { type: "CargoManifest", id: `CHAIN-${manifestId}` },
        { type: "CargoManifest", id: "OPEN_LEGS" },
      ],
    }),

    getCargoPirepSuggestion: builder.query<CargoPirepSuggestionOut, number>({
      query: (manifestId) => `/cargo/manifests/${manifestId}/pirep-suggestion`,
    }),

    getCargoManifestLandingCheck: builder.query<CargoLandingCheckOut, number>({
      query: (manifestId) => `/cargo/manifests/${manifestId}/landing-check`,
    }),

    getCargoReputation: builder.query<CargoReputationOut, void>({
      query: () => "/cargo/reputation",
      providesTags: [{ type: "CargoManifest", id: "REPUTATION" }],
    }),

    submitCargoManifestPirep: builder.mutation<
      CargoPirepSubmitOut,
      { manifestId: number } & CargoPirepSubmitRequest
    >({
      query: ({ manifestId, ...body }) => ({
        url: `/cargo/manifests/${manifestId}/pirep`,
        method: "POST",
        body,
      }),
      invalidatesTags: (_result, _err, { manifestId }) => [
        { type: "CargoManifest", id: manifestId },
        { type: "CargoManifest", id: `CHAIN-${manifestId}` },
        { type: "CargoFleet", id: "LIST" },
        { type: "CargoDeck" },
      ],
    }),
  }),
});

export const {
  useGetCargoAirportsMetaQuery,
  useListWarehousePalletsQuery,
  useLazyListWarehousePalletsQuery,
  useReservePalletMutation,
  useUnreservePalletMutation,
  useGetPalletEventsQuery,
  useLazyGetPalletEventsQuery,
  useListCargoFleetQuery,
  useLazyListCargoFleetQuery,
  useClaimCargoFleetMutation,
  useReleaseCargoFleetMutation,
  useGetCargoDeckQuery,
  useLazyGetCargoDeckQuery,
  useLoadCargoOntoDeckMutation,
  useMoveCargoSlotMutation,
  useOpenCargoManifestMutation,
  useUnloadCargoToWarehouseMutation,
  useDepartCargoManifestMutation,
  useCompleteCargoManifestMutation,
  useGetCargoManifestDetailQuery,
  useLazyGetCargoManifestDetailQuery,
  useGetCargoManifestRouteOptionsQuery,
  useListOpenCargoLegsQuery,
  useGetCargoManifestChainQuery,
  usePlanCargoFutureLegsMutation,
  useToggleCargoLegHandoffMutation,
  useClaimOpenCargoLegMutation,
  useCancelPlannedCargoLegMutation,
  useGetCargoPirepSuggestionQuery,
  useGetCargoManifestLandingCheckQuery,
  useGetCargoReputationQuery,
  useSubmitCargoManifestPirepMutation,
} = cargoApi;
