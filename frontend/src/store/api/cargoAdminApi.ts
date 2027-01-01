import { cleanQueryParams, oryxOpsApi } from "./oryxOpsApi";
import type {
  CargoAdminManifestsQuery,
  CargoAdminOverviewOut,
  CargoAdminPalletsQuery,
  CargoAdminTemplatesQuery,
  CargoAirportCreate,
  CargoAirportOut,
  CargoAirportUpdate,
  CargoAssetOut,
  CargoCleanupRunOut,
  CargoFleetCreate,
  CargoFleetOut,
  CargoFleetUpdate,
  CargoGeneratorRunOut,
  CargoGeneratorRunRequest,
  CargoManifestOut,
  CargoPalletAdminUpdate,
  CargoPalletOut,
  CargoPalletTemplateCreate,
  CargoPalletTemplateOut,
  CargoPalletTemplateUpdate,
  CargoProductTierOut,
  CargoProductTierUpdate,
  CargoSettingOut,
  CargoSettingUpdate,
  CargoWarehouseResponse,
} from "../../types/cargo";

export const cargoAdminApi = oryxOpsApi.injectEndpoints({
  endpoints: (builder) => ({
    getCargoAdminOverview: builder.query<CargoAdminOverviewOut, void>({
      query: () => "/cargo/admin/overview",
      providesTags: [{ type: "CargoAdmin", id: "OVERVIEW" }],
    }),

    runCargoGenerator: builder.mutation<
      CargoGeneratorRunOut,
      CargoGeneratorRunRequest | void
    >({
      query: (body) => ({
        url: "/cargo/admin/generator/run",
        method: "POST",
        body: body ?? undefined,
      }),
      invalidatesTags: [
        { type: "CargoAdmin", id: "OVERVIEW" },
        { type: "CargoAdmin", id: "PALLETS" },
        { type: "CargoWarehouse", id: "LIST" },
      ],
    }),

    runCargoCleanup: builder.mutation<CargoCleanupRunOut, void>({
      query: () => ({
        url: "/cargo/admin/cleanup/run",
        method: "POST",
      }),
      invalidatesTags: [
        { type: "CargoAdmin", id: "OVERVIEW" },
        { type: "CargoAdmin", id: "PALLETS" },
        { type: "CargoAdmin", id: "FLEET" },
        { type: "CargoWarehouse", id: "LIST" },
        { type: "CargoFleet", id: "LIST" },
      ],
    }),

    listCargoSettings: builder.query<CargoSettingOut[], void>({
      query: () => "/cargo/admin/settings",
      providesTags: [{ type: "CargoAdmin", id: "SETTINGS" }],
    }),

    updateCargoSetting: builder.mutation<
      CargoSettingOut,
      { settingKey: string } & CargoSettingUpdate
    >({
      query: ({ settingKey, setting_value }) => ({
        url: `/cargo/admin/settings/${encodeURIComponent(settingKey)}`,
        method: "PATCH",
        body: { setting_value },
      }),
      invalidatesTags: [
        { type: "CargoAdmin", id: "SETTINGS" },
        { type: "CargoAdmin", id: "OVERVIEW" },
      ],
    }),

    listCargoAirports: builder.query<CargoAirportOut[], void>({
      query: () => "/cargo/admin/airports",
      providesTags: [{ type: "CargoAdmin", id: "AIRPORTS" }],
    }),

    createCargoAirport: builder.mutation<CargoAirportOut, CargoAirportCreate>({
      query: (body) => ({
        url: "/cargo/admin/airports",
        method: "POST",
        body,
      }),
      invalidatesTags: [
        { type: "CargoAdmin", id: "AIRPORTS" },
        { type: "CargoAdmin", id: "OVERVIEW" },
      ],
    }),

    updateCargoAirport: builder.mutation<
      CargoAirportOut,
      { icao: string } & CargoAirportUpdate
    >({
      query: ({ icao, ...body }) => ({
        url: `/cargo/admin/airports/${encodeURIComponent(icao)}`,
        method: "PATCH",
        body,
      }),
      invalidatesTags: [
        { type: "CargoAdmin", id: "AIRPORTS" },
        { type: "CargoAdmin", id: "OVERVIEW" },
      ],
    }),

    listCargoProductTiers: builder.query<CargoProductTierOut[], void>({
      query: () => "/cargo/admin/product-tiers",
      providesTags: [{ type: "CargoAdmin", id: "TIERS" }],
    }),

    updateCargoProductTier: builder.mutation<
      CargoProductTierOut,
      { tierId: number } & CargoProductTierUpdate
    >({
      query: ({ tierId, ...body }) => ({
        url: `/cargo/admin/product-tiers/${tierId}`,
        method: "PATCH",
        body,
      }),
      invalidatesTags: [
        { type: "CargoAdmin", id: "TIERS" },
        { type: "CargoAdmin", id: "OVERVIEW" },
      ],
    }),

    listCargoTemplates: builder.query<
      CargoPalletTemplateOut[],
      CargoAdminTemplatesQuery | void
    >({
      query: (params) => ({
        url: "/cargo/admin/templates",
        params: cleanQueryParams(params),
      }),
      providesTags: [{ type: "CargoAdmin", id: "TEMPLATES" }],
    }),

    createCargoTemplate: builder.mutation<
      CargoPalletTemplateOut,
      CargoPalletTemplateCreate
    >({
      query: (body) => ({
        url: "/cargo/admin/templates",
        method: "POST",
        body,
      }),
      invalidatesTags: [
        { type: "CargoAdmin", id: "TEMPLATES" },
        { type: "CargoAdmin", id: "OVERVIEW" },
      ],
    }),

    updateCargoTemplate: builder.mutation<
      CargoPalletTemplateOut,
      { templateId: number } & CargoPalletTemplateUpdate
    >({
      query: ({ templateId, ...body }) => ({
        url: `/cargo/admin/templates/${templateId}`,
        method: "PATCH",
        body,
      }),
      invalidatesTags: [
        { type: "CargoAdmin", id: "TEMPLATES" },
        { type: "CargoAdmin", id: "OVERVIEW" },
      ],
    }),

    deleteCargoTemplate: builder.mutation<void, number>({
      query: (templateId) => ({
        url: `/cargo/admin/templates/${templateId}`,
        method: "DELETE",
      }),
      invalidatesTags: [
        { type: "CargoAdmin", id: "TEMPLATES" },
        { type: "CargoAdmin", id: "OVERVIEW" },
      ],
    }),

    listAdminCargoFleet: builder.query<CargoFleetOut[], void>({
      query: () => "/cargo/admin/fleet",
      providesTags: [{ type: "CargoAdmin", id: "FLEET" }],
    }),

    createAdminCargoFleet: builder.mutation<CargoFleetOut, CargoFleetCreate>({
      query: (body) => ({
        url: "/cargo/admin/fleet",
        method: "POST",
        body,
      }),
      invalidatesTags: [
        { type: "CargoAdmin", id: "FLEET" },
        { type: "CargoAdmin", id: "OVERVIEW" },
        { type: "CargoFleet", id: "LIST" },
      ],
    }),

    updateAdminCargoFleet: builder.mutation<
      CargoFleetOut,
      { fleetId: number } & CargoFleetUpdate
    >({
      query: ({ fleetId, ...body }) => ({
        url: `/cargo/admin/fleet/${fleetId}`,
        method: "PATCH",
        body,
      }),
      invalidatesTags: (_result, _err, { fleetId }) => [
        { type: "CargoAdmin", id: "FLEET" },
        { type: "CargoAdmin", id: "OVERVIEW" },
        { type: "CargoFleet", id: "LIST" },
        { type: "CargoFleet", id: fleetId },
        { type: "CargoDeck", id: fleetId },
      ],
    }),

    forceReleaseAdminCargoFleet: builder.mutation<CargoFleetOut, number>({
      query: (fleetId) => ({
        url: `/cargo/admin/fleet/${fleetId}/force-release`,
        method: "POST",
      }),
      invalidatesTags: (_result, _err, fleetId) => [
        { type: "CargoAdmin", id: "FLEET" },
        { type: "CargoAdmin", id: "PALLETS" },
        { type: "CargoAdmin", id: "MANIFESTS" },
        { type: "CargoAdmin", id: "OVERVIEW" },
        { type: "CargoFleet", id: "LIST" },
        { type: "CargoFleet", id: fleetId },
        { type: "CargoDeck", id: fleetId },
        { type: "CargoWarehouse", id: "LIST" },
      ],
    }),

    listAdminCargoPallets: builder.query<
      CargoWarehouseResponse,
      CargoAdminPalletsQuery | void
    >({
      query: (params) => ({
        url: "/cargo/admin/pallets",
        params: cleanQueryParams(params),
      }),
      providesTags: [{ type: "CargoAdmin", id: "PALLETS" }],
    }),

    updateAdminCargoPallet: builder.mutation<
      CargoPalletOut,
      { palletId: string } & CargoPalletAdminUpdate
    >({
      query: ({ palletId, ...body }) => ({
        url: `/cargo/admin/pallets/${encodeURIComponent(palletId)}`,
        method: "PATCH",
        body,
      }),
      invalidatesTags: (_result, _err, { palletId }) => [
        { type: "CargoAdmin", id: "PALLETS" },
        { type: "CargoAdmin", id: "OVERVIEW" },
        { type: "CargoWarehouse", id: "LIST" },
        { type: "CargoWarehouse", id: palletId },
        { type: "CargoWarehouse", id: `EVENTS-${palletId}` },
      ],
    }),

    deleteAdminCargoPallet: builder.mutation<void, string>({
      query: (palletId) => ({
        url: `/cargo/admin/pallets/${encodeURIComponent(palletId)}`,
        method: "DELETE",
      }),
      invalidatesTags: (_result, _err, palletId) => [
        { type: "CargoAdmin", id: "PALLETS" },
        { type: "CargoAdmin", id: "OVERVIEW" },
        { type: "CargoWarehouse", id: "LIST" },
        { type: "CargoWarehouse", id: palletId },
      ],
    }),

    listAdminCargoManifests: builder.query<
      CargoManifestOut[],
      CargoAdminManifestsQuery | void
    >({
      query: (params) => ({
        url: "/cargo/admin/manifests",
        params: cleanQueryParams(params),
      }),
      providesTags: [{ type: "CargoAdmin", id: "MANIFESTS" }],
    }),

    listCargoAssets: builder.query<CargoAssetOut[], void>({
      query: () => "/cargo/admin/assets",
      providesTags: [{ type: "CargoAdmin", id: "ASSETS" }],
    }),
  }),
});

export const {
  useGetCargoAdminOverviewQuery,
  useRunCargoGeneratorMutation,
  useRunCargoCleanupMutation,
  useListCargoSettingsQuery,
  useUpdateCargoSettingMutation,
  useListCargoAirportsQuery,
  useCreateCargoAirportMutation,
  useUpdateCargoAirportMutation,
  useListCargoProductTiersQuery,
  useUpdateCargoProductTierMutation,
  useListCargoTemplatesQuery,
  useCreateCargoTemplateMutation,
  useUpdateCargoTemplateMutation,
  useDeleteCargoTemplateMutation,
  useListAdminCargoFleetQuery,
  useCreateAdminCargoFleetMutation,
  useUpdateAdminCargoFleetMutation,
  useForceReleaseAdminCargoFleetMutation,
  useListAdminCargoPalletsQuery,
  useUpdateAdminCargoPalletMutation,
  useDeleteAdminCargoPalletMutation,
  useListAdminCargoManifestsQuery,
  useListCargoAssetsQuery,
} = cargoAdminApi;
