import { useMemo, useState, type FormEvent } from "react";
import {
  RiAddLine,
  RiAlertLine,
  RiBox3Line,
  RiCheckLine,
  RiDeleteBinLine,
  RiEditLine,
  RiRefreshLine,
  RiSaveLine,
} from "@remixicon/react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { getCargoAssetUrl } from "@/store/api/cargoApi";
import {
  useCreateCargoTemplateMutation,
  useDeleteCargoTemplateMutation,
  useListCargoAssetsQuery,
  useListCargoProductTiersQuery,
  useListCargoTemplatesQuery,
  useUpdateCargoProductTierMutation,
  useUpdateCargoTemplateMutation,
} from "@/store/api/cargoAdminApi";
import type {
  CargoPalletTemplateOut,
  CargoProductTierOut,
  DeckRule,
} from "@/types/cargo";

interface TierDraft {
  deck_rule?: DeckRule;
  min_weight_kg?: string;
  max_weight_kg?: string;
  expiry_days?: string;
  max_landing_fpm?: string;
  spawn_weight?: string;
}

interface TemplateFormState {
  product_id: string;
  display_name: string;
  image_id: string;
  deck_rule: "INHERIT" | DeckRule;
  slots_required: string;
  min_weight_kg: string;
  max_weight_kg: string;
  export_icaos: string;
  is_active: boolean;
}

function emptyTemplateForm(defaultProductId: number): TemplateFormState {
  return {
    product_id: String(defaultProductId),
    display_name: "",
    image_id: "",
    deck_rule: "INHERIT",
    slots_required: "",
    min_weight_kg: "",
    max_weight_kg: "",
    export_icaos: "",
    is_active: true,
  };
}

function templateToForm(tpl: CargoPalletTemplateOut): TemplateFormState {
  return {
    product_id: String(tpl.product_id),
    display_name: tpl.display_name,
    image_id: tpl.image_id,
    deck_rule: tpl.deck_rule ?? "INHERIT",
    slots_required: tpl.slots_required !== null ? String(tpl.slots_required) : "",
    min_weight_kg: tpl.min_weight_kg !== null ? String(tpl.min_weight_kg) : "",
    max_weight_kg: tpl.max_weight_kg !== null ? String(tpl.max_weight_kg) : "",
    export_icaos: tpl.export_icaos ? tpl.export_icaos.join(", ") : "",
    is_active: tpl.is_active,
  };
}

function parseOptionalInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isInteger(n) ? n : null;
}

function parseOptionalIcaos(raw: string): string[] | null {
  const list = raw
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  return list.length > 0 ? list : null;
}

function extractErrorMessage(err: unknown, fallback: string): string {
  if (err && typeof err === "object") {
    const data = (err as { data?: { detail?: unknown; message?: string } }).data;
    if (typeof data?.detail === "string") return data.detail;
    if (typeof data?.message === "string") return data.message;
  }
  return fallback;
}

function TemplateThumbnail({
  imageId,
  alt,
}: {
  imageId: string;
  alt: string;
}) {
  const [failed, setFailed] = useState(false);

  if (failed || !imageId) {
    return (
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-muted/50 text-primary">
        <RiBox3Line size={16} aria-hidden="true" />
      </span>
    );
  }

  return (
    <img
      src={getCargoAssetUrl(imageId)}
      alt={alt}
      onError={() => setFailed(true)}
      className="h-9 w-9 shrink-0 rounded-lg border border-border bg-muted/30 object-cover"
    />
  );
}

export default function AdminTiersAndTemplatesTab() {
  const {
    data: tiers = [],
    isLoading: tiersLoading,
    isError: tiersError,
    refetch: refetchTiers,
  } = useListCargoProductTiersQuery();

  const {
    data: templates = [],
    isLoading: templatesLoading,
    isError: templatesError,
    refetch: refetchTemplates,
  } = useListCargoTemplatesQuery();
  const { data: cargoAssets = [] } = useListCargoAssetsQuery();

  const [updateTier] = useUpdateCargoProductTierMutation();
  const [createTemplate, { isLoading: isCreatingTemplate }] =
    useCreateCargoTemplateMutation();
  const [updateTemplate, { isLoading: isUpdatingTemplate }] =
    useUpdateCargoTemplateMutation();
  const [deleteTemplate, { isLoading: isDeletingTemplate }] =
    useDeleteCargoTemplateMutation();

  const [tierDrafts, setTierDrafts] = useState<Record<number, TierDraft>>({});
  const [savingTierId, setSavingTierId] = useState<number | null>(null);
  const [togglingTierId, setTogglingTierId] = useState<number | null>(null);

  const [tierFilter, setTierFilter] = useState<string>("ALL");
  const [editingTemplate, setEditingTemplate] =
    useState<CargoPalletTemplateOut | null>(null);
  const [isTemplateModalOpen, setIsTemplateModalOpen] = useState(false);
  const [templateForm, setTemplateForm] = useState<TemplateFormState>(() =>
    emptyTemplateForm(1),
  );
  const [modalError, setModalError] = useState<string | null>(null);
  const [confirmDeleteTarget, setConfirmDeleteTarget] =
    useState<CargoPalletTemplateOut | null>(null);
  const [previewTarget, setPreviewTarget] =
    useState<CargoPalletTemplateOut | null>(null);

  const [feedback, setFeedback] = useState<{
    kind: "success" | "error";
    message: string;
  } | null>(null);

  const tierMap = useMemo(() => {
    return new Map(tiers.map((t) => [t.id, t]));
  }, [tiers]);

  const totalActiveSpawnWeight = useMemo(() => {
    return tiers.reduce((sum, tier) => {
      if (!tier.is_active) return sum;
      const draftWeight = tierDrafts[tier.id]?.spawn_weight;
      const weight =
        draftWeight !== undefined ? Number(draftWeight) : tier.spawn_weight;
      return sum + (Number.isFinite(weight) && weight > 0 ? weight : 0);
    }, 0);
  }, [tiers, tierDrafts]);

  const filteredTemplates = useMemo(() => {
    if (tierFilter === "ALL") return templates;
    const pid = Number(tierFilter);
    return templates.filter((t) => t.product_id === pid);
  }, [templates, tierFilter]);

  function updateTierDraft(tier: CargoProductTierOut, patch: Partial<TierDraft>) {
    setTierDrafts((prev) => {
      const next: TierDraft = { ...prev[tier.id], ...patch };
      const isSame =
        (next.deck_rule ?? tier.deck_rule) === tier.deck_rule &&
        (next.min_weight_kg ?? String(tier.min_weight_kg)) ===
          String(tier.min_weight_kg) &&
        (next.max_weight_kg ?? String(tier.max_weight_kg)) ===
          String(tier.max_weight_kg) &&
        (next.expiry_days ?? (tier.expiry_days !== null ? String(tier.expiry_days) : "")) ===
          (tier.expiry_days !== null ? String(tier.expiry_days) : "") &&
        (next.max_landing_fpm ??
          (tier.max_landing_fpm !== null ? String(tier.max_landing_fpm) : "")) ===
          (tier.max_landing_fpm !== null ? String(tier.max_landing_fpm) : "") &&
        (next.spawn_weight ?? String(tier.spawn_weight)) ===
          String(tier.spawn_weight);

      if (isSame) {
        const rest = { ...prev };
        delete rest[tier.id];
        return rest;
      }
      return { ...prev, [tier.id]: next };
    });
  }

  async function handleSaveTier(tier: CargoProductTierOut) {
    const draft = tierDrafts[tier.id];
    if (!draft) return;

    const minW = Number(draft.min_weight_kg ?? tier.min_weight_kg);
    const maxW = Number(draft.max_weight_kg ?? tier.max_weight_kg);
    const spawnW = Number(draft.spawn_weight ?? tier.spawn_weight);

    if (!Number.isInteger(minW) || !Number.isInteger(maxW) || minW < 50 || maxW < minW) {
      setFeedback({
        kind: "error",
        message: `Weight range for ${tier.name} must be valid integers (>= 50 kg and max >= min).`,
      });
      return;
    }
    if (!Number.isInteger(spawnW) || spawnW < 0 || spawnW > 1000) {
      setFeedback({
        kind: "error",
        message: `Spawn weight for ${tier.name} must be an integer between 0 and 1000.`,
      });
      return;
    }

    setSavingTierId(tier.id);
    setFeedback(null);
    try {
      await updateTier({
        tierId: tier.id,
        deck_rule: draft.deck_rule ?? tier.deck_rule,
        min_weight_kg: minW,
        max_weight_kg: maxW,
        expiry_days:
          draft.expiry_days !== undefined
            ? parseOptionalInt(draft.expiry_days)
            : tier.expiry_days,
        max_landing_fpm:
          draft.max_landing_fpm !== undefined
            ? parseOptionalInt(draft.max_landing_fpm)
            : tier.max_landing_fpm,
        spawn_weight: spawnW,
      }).unwrap();

      setTierDrafts((prev) => {
        const rest = { ...prev };
        delete rest[tier.id];
        return rest;
      });
      setFeedback({
        kind: "success",
        message: `Saved ${tier.name} tier configuration.`,
      });
    } catch (err) {
      setFeedback({
        kind: "error",
        message: extractErrorMessage(err, `Failed to update ${tier.name}.`),
      });
    } finally {
      setSavingTierId(null);
    }
  }

  async function handleToggleTierActive(tier: CargoProductTierOut) {
    setTogglingTierId(tier.id);
    setFeedback(null);
    try {
      await updateTier({
        tierId: tier.id,
        is_active: !tier.is_active,
      }).unwrap();
      setFeedback({
        kind: "success",
        message: `${tier.name} is now ${!tier.is_active ? "Active" : "Paused"}.`,
      });
    } catch (err) {
      setFeedback({
        kind: "error",
        message: extractErrorMessage(err, `Failed to toggle ${tier.name}.`),
      });
    } finally {
      setTogglingTierId(null);
    }
  }

  function openAddTemplateModal() {
    setEditingTemplate(null);
    setModalError(null);
    setTemplateForm(
      emptyTemplateForm(
        tierFilter !== "ALL" ? Number(tierFilter) : (tiers[0]?.id ?? 1),
      ),
    );
    setIsTemplateModalOpen(true);
  }

  function openEditTemplateModal(tpl: CargoPalletTemplateOut) {
    setEditingTemplate(tpl);
    setModalError(null);
    setTemplateForm(templateToForm(tpl));
    setIsTemplateModalOpen(true);
  }

  async function handleSubmitTemplate(event: FormEvent) {
    event.preventDefault();
    setModalError(null);

    const displayName = templateForm.display_name.trim();
    const imageId = templateForm.image_id.trim();
    if (!displayName) {
      setModalError("Display name is required.");
      return;
    }
    if (!imageId) {
      setModalError("Image ID is required.");
      return;
    }

    const deckOverride: DeckRule | null =
      templateForm.deck_rule === "INHERIT" ? null : templateForm.deck_rule;
    const slotsOverride = parseOptionalInt(templateForm.slots_required);
    const minWOverride = parseOptionalInt(templateForm.min_weight_kg);
    const maxWOverride = parseOptionalInt(templateForm.max_weight_kg);
    const exportIcaosOverride = parseOptionalIcaos(templateForm.export_icaos);

    if (
      templateForm.slots_required.trim() !== "" &&
      (slotsOverride === null ||
        slotsOverride < 1 ||
        slotsOverride > 10 ||
        (slotsOverride > 1 && slotsOverride % 2 !== 0))
    ) {
      setModalError(
        "Slots override must be 1 (standard) or an even number (2, 4, 6, 8, 10), or blank to inherit.",
      );
      return;
    }
    if (
      minWOverride !== null &&
      maxWOverride !== null &&
      maxWOverride < minWOverride
    ) {
      setModalError("Max weight override cannot be less than min weight override.");
      return;
    }

    try {
      if (editingTemplate) {
        await updateTemplate({
          templateId: editingTemplate.id,
          display_name: displayName,
          image_id: imageId,
          deck_rule: deckOverride,
          slots_required: slotsOverride,
          min_weight_kg: minWOverride,
          max_weight_kg: maxWOverride,
          export_icaos: exportIcaosOverride,
          is_active: templateForm.is_active,
        }).unwrap();
        setFeedback({
          kind: "success",
          message: `Updated template "${displayName}".`,
        });
      } else {
        await createTemplate({
          product_id: Number(templateForm.product_id),
          display_name: displayName,
          image_id: imageId,
          deck_rule: deckOverride,
          slots_required: slotsOverride,
          min_weight_kg: minWOverride,
          max_weight_kg: maxWOverride,
          export_icaos: exportIcaosOverride,
          is_active: templateForm.is_active,
        }).unwrap();
        setFeedback({
          kind: "success",
          message: `Created template "${displayName}".`,
        });
      }
      setIsTemplateModalOpen(false);
    } catch (err) {
      setModalError(
        extractErrorMessage(err, "Unable to save pallet template."),
      );
    }
  }

  async function handleConfirmDeleteTemplate() {
    if (!confirmDeleteTarget) return;
    const target = confirmDeleteTarget;
    setFeedback(null);
    try {
      await deleteTemplate(target.id).unwrap();
      setConfirmDeleteTarget(null);
      setFeedback({
        kind: "success",
        message: `Deleted template "${target.display_name}".`,
      });
    } catch (err) {
      setFeedback({
        kind: "error",
        message: extractErrorMessage(
          err,
          `Unable to delete "${target.display_name}".`,
        ),
      });
      setConfirmDeleteTarget(null);
    }
  }

  if (tiersLoading || templatesLoading) {
    return (
      <div className="space-y-4" aria-label="Loading tiers and templates">
        <Skeleton className="h-12 w-72 rounded-xl" />
        <Skeleton className="h-80 w-full rounded-2xl" />
      </div>
    );
  }

  if (tiersError || templatesError) {
    return (
      <Card variant="accent-stripe">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <RiAlertLine size={18} className="text-destructive" aria-hidden="true" />
            <span>Unable to Load Tiers &amp; Templates</span>
          </CardTitle>
          <CardDescription>
            Could not fetch cargo product tiers or pallet templates from the server.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              refetchTiers();
              refetchTemplates();
            }}
            icon={<RiRefreshLine size={16} aria-hidden="true" />}
          >
            Retry
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <Tabs defaultValue="tiers" variant="underline" className="space-y-4">
        <TabsList>
          <TabsTrigger value="tiers">
            Product Tiers ({tiers.length})
          </TabsTrigger>
          <TabsTrigger value="templates">
            Pallet Templates ({templates.length})
          </TabsTrigger>
        </TabsList>

        {feedback && (
          <div
            role={feedback.kind === "error" ? "alert" : "status"}
            className={
              feedback.kind === "error"
                ? "flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-xs font-medium text-destructive"
                : "flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-xs font-medium text-foreground"
            }
          >
            {feedback.kind === "error" ? (
              <RiAlertLine size={15} className="shrink-0" aria-hidden="true" />
            ) : (
              <RiCheckLine
                size={15}
                className="shrink-0 text-status-airborne"
                aria-hidden="true"
              />
            )}
            <span>{feedback.message}</span>
          </div>
        )}

        <TabsContent value="tiers" className="mt-0">
          <Card className="overflow-hidden">
            <Table variant="burgundy" density="compact">
              <TableHeader>
                <TableRow>
                  <TableHead>Product Tier</TableHead>
                  <TableHead>Deck Rule</TableHead>
                  <TableHead>Weight (kg)</TableHead>
                  <TableHead>Expiry (d)</TableHead>
                  <TableHead>Max FPM</TableHead>
                  <TableHead>Spawn Weight / Share</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead align="right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {tiers.map((tier) => {
                  const draft = tierDrafts[tier.id];
                  const isDirty = Boolean(draft);
                  const deckRule = draft?.deck_rule ?? tier.deck_rule;
                  const minW = draft?.min_weight_kg ?? String(tier.min_weight_kg);
                  const maxW = draft?.max_weight_kg ?? String(tier.max_weight_kg);
                  const expiry =
                    draft?.expiry_days ??
                    (tier.expiry_days !== null ? String(tier.expiry_days) : "");
                  const maxFpm =
                    draft?.max_landing_fpm ??
                    (tier.max_landing_fpm !== null ? String(tier.max_landing_fpm) : "");
                  const spawnRaw = draft?.spawn_weight ?? String(tier.spawn_weight);
                  const spawnNum = Number(spawnRaw);
                  const sharePct =
                    tier.is_active &&
                    totalActiveSpawnWeight > 0 &&
                    Number.isFinite(spawnNum) &&
                    spawnNum > 0
                      ? ((spawnNum / totalActiveSpawnWeight) * 100).toFixed(1)
                      : "0.0";

                  const isSaving = savingTierId === tier.id;
                  const isToggling = togglingTierId === tier.id;

                  return (
                    <TableRow
                      key={tier.id}
                      className={isDirty ? "bg-brand-pale/70" : undefined}
                    >
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-foreground">
                            {tier.name}
                          </span>
                          {tier.notoc_code && (
                            <Badge variant="gold" className="font-mono">
                              {tier.notoc_code}
                            </Badge>
                          )}
                          {isDirty && <Badge variant="tod">Unsaved</Badge>}
                        </div>
                        <div className="font-mono text-[11px] text-muted-foreground">
                          {tier.id_prefix}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Select
                          value={deckRule}
                          onValueChange={(val) =>
                            updateTierDraft(tier, { deck_rule: val as DeckRule })
                          }
                        >
                          <SelectTrigger
                            aria-label={`Deck rule for ${tier.id_prefix}`}
                            className="h-8 w-28 text-xs"
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="ANY">ANY</SelectItem>
                            <SelectItem value="MAIN_ONLY">MAIN_ONLY</SelectItem>
                          </SelectContent>
                        </Select>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1">
                          <Input
                            mono
                            type="number"
                            value={minW}
                            onChange={(e) =>
                              updateTierDraft(tier, { min_weight_kg: e.target.value })
                            }
                            aria-label={`Min weight for ${tier.id_prefix}`}
                            className="h-8 w-18 text-xs"
                          />
                          <span className="text-muted-foreground">–</span>
                          <Input
                            mono
                            type="number"
                            value={maxW}
                            onChange={(e) =>
                              updateTierDraft(tier, { max_weight_kg: e.target.value })
                            }
                            aria-label={`Max weight for ${tier.id_prefix}`}
                            className="h-8 w-18 text-xs"
                          />
                        </div>
                      </TableCell>
                      <TableCell>
                        <Input
                          mono
                          type="number"
                          placeholder="Never"
                          value={expiry}
                          onChange={(e) =>
                            updateTierDraft(tier, { expiry_days: e.target.value })
                          }
                          aria-label={`Expiry days for ${tier.id_prefix}`}
                          className="h-8 w-18 text-xs"
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          mono
                          type="number"
                          placeholder="None"
                          value={maxFpm}
                          onChange={(e) =>
                            updateTierDraft(tier, {
                              max_landing_fpm: e.target.value,
                            })
                          }
                          aria-label={`Max FPM for ${tier.id_prefix}`}
                          className="h-8 w-18 text-xs"
                        />
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Input
                            mono
                            type="number"
                            min={0}
                            max={1000}
                            value={spawnRaw}
                            onChange={(e) =>
                              updateTierDraft(tier, {
                                spawn_weight: e.target.value,
                              })
                            }
                            aria-label={`Spawn weight for ${tier.id_prefix}`}
                            className="h-8 w-16 text-xs"
                          />
                          <Badge variant="burgundy" className="font-mono tabular-nums">
                            {sharePct}%
                          </Badge>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={isToggling}
                          onClick={() => handleToggleTierActive(tier)}
                          aria-label={`Toggle status for ${tier.id_prefix}`}
                          className="h-auto p-0 hover:bg-transparent"
                        >
                          <Badge variant={tier.is_active ? "airborne" : "outline"}>
                            {tier.is_active ? "Active" : "Paused"}
                          </Badge>
                        </Button>
                      </TableCell>
                      <TableCell align="right">
                        <Button
                          type="button"
                          size="sm"
                          variant={isDirty ? "default" : "outline"}
                          disabled={!isDirty || isSaving}
                          loading={isSaving}
                          onClick={() => handleSaveTier(tier)}
                          aria-label={`Save ${tier.id_prefix}`}
                          icon={<RiSaveLine size={14} aria-hidden="true" />}
                        >
                          Save
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>

        <TabsContent value="templates" className="mt-0 space-y-4">
          <Card className="p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="w-52">
                  <Select value={tierFilter} onValueChange={setTierFilter}>
                    <SelectTrigger
                      aria-label="Filter templates by tier"
                      className="h-8 text-xs"
                    >
                      <SelectValue placeholder="All Product Tiers" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ALL">All Product Tiers</SelectItem>
                      {tiers.map((t) => (
                        <SelectItem key={t.id} value={String(t.id)}>
                          {t.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <Badge variant="burgundy" className="font-mono tabular-nums">
                  {filteredTemplates.length}{" "}
                  {filteredTemplates.length === 1 ? "template" : "templates"}
                </Badge>
              </div>

              <Button
                type="button"
                size="sm"
                onClick={openAddTemplateModal}
                icon={<RiAddLine size={16} aria-hidden="true" />}
              >
                Add Template
              </Button>
            </div>
          </Card>

          <Card className="overflow-hidden">
            <Table variant="burgundy" density="compact">
              <TableHeader>
                <TableRow>
                  <TableHead>Item &amp; Preview</TableHead>
                  <TableHead>Parent Tier</TableHead>
                  <TableHead>Deck Override</TableHead>
                  <TableHead>Weight Override</TableHead>
                  <TableHead>Slots</TableHead>
                  <TableHead>Export ICAOs</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead align="right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredTemplates.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={8}
                      className="py-8 text-center text-xs text-muted-foreground"
                    >
                      No pallet templates match the selected tier.
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredTemplates.map((tpl) => {
                    const parentTier = tierMap.get(tpl.product_id);
                    const hasWeightOverride =
                      tpl.min_weight_kg !== null || tpl.max_weight_kg !== null;

                    return (
                      <TableRow key={tpl.id}>
                        <TableCell>
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => setPreviewTarget(tpl)}
                              className="cursor-zoom-in rounded-lg focus:outline-none focus:ring-2 focus:ring-ring"
                              aria-label={`Preview ${tpl.display_name} image`}
                              title="Click to enlarge"
                            >
                              <TemplateThumbnail
                                imageId={tpl.image_id}
                                alt={tpl.display_name}
                              />
                            </button>
                            <div>
                              <div className="font-semibold text-foreground">
                                {tpl.display_name}
                              </div>
                              <div className="font-mono text-[11px] text-muted-foreground">
                                {tpl.image_id}
                              </div>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="text-xs font-medium">
                          {parentTier ? parentTier.name : `Tier #${tpl.product_id}`}
                        </TableCell>
                        <TableCell>
                          {tpl.deck_rule ? (
                            <Badge variant="outline" className="font-mono">
                              {tpl.deck_rule}
                            </Badge>
                          ) : (
                            <span className="text-xs italic text-muted-foreground">
                              Inherit
                            </span>
                          )}
                        </TableCell>
                        <TableCell mono className="text-xs">
                          {hasWeightOverride ? (
                            `${tpl.min_weight_kg ?? "—"}–${tpl.max_weight_kg ?? "—"} kg`
                          ) : (
                            <span className="font-sans italic text-muted-foreground">
                              Inherit
                            </span>
                          )}
                        </TableCell>
                        <TableCell mono className="text-xs">
                          {tpl.slots_required !== null ? (
                            tpl.slots_required
                          ) : (
                            <span className="font-sans italic text-muted-foreground">
                              Inherit
                            </span>
                          )}
                        </TableCell>
                        <TableCell mono className="text-xs">
                          {tpl.export_icaos && tpl.export_icaos.length > 0 ? (
                            tpl.export_icaos.join(", ")
                          ) : (
                            <span className="font-sans italic text-muted-foreground">
                              Inherit
                            </span>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge variant={tpl.is_active ? "airborne" : "outline"}>
                            {tpl.is_active ? "Active" : "Paused"}
                          </Badge>
                        </TableCell>
                        <TableCell align="right">
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => openEditTemplateModal(tpl)}
                              aria-label={`Edit ${tpl.display_name}`}
                              icon={<RiEditLine size={14} aria-hidden="true" />}
                            >
                              Edit
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="destructive"
                              onClick={() => setConfirmDeleteTarget(tpl)}
                              aria-label={`Delete ${tpl.display_name}`}
                              icon={<RiDeleteBinLine size={14} aria-hidden="true" />}
                            >
                              Delete
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Add / Edit Template Dialog */}
      <Dialog open={isTemplateModalOpen} onOpenChange={setIsTemplateModalOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {editingTemplate ? "Edit Pallet Template" : "Add Pallet Template"}
            </DialogTitle>
            <DialogDescription>
              Leave optional override fields blank to inherit defaults from the parent product tier.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmitTemplate} className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <label
                  htmlFor="tpl-display-name"
                  className="block text-xs font-semibold text-muted-foreground"
                >
                  Display Name
                </label>
                <Input
                  id="tpl-display-name"
                  placeholder="e.g. Rolls-Royce Trent 7000"
                  value={templateForm.display_name}
                  onChange={(e) =>
                    setTemplateForm((f) => ({ ...f, display_name: e.target.value }))
                  }
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="tpl-product-id"
                  className="block text-xs font-semibold text-muted-foreground"
                >
                  Parent Product Tier
                </label>
                <Select
                  value={templateForm.product_id}
                  disabled={Boolean(editingTemplate)}
                  onValueChange={(val) =>
                    setTemplateForm((f) => ({ ...f, product_id: val }))
                  }
                >
                  <SelectTrigger id="tpl-product-id" aria-label="Parent product tier">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {tiers.map((t) => (
                      <SelectItem key={t.id} value={String(t.id)}>
                        {t.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <label
                  htmlFor="tpl-image-id"
                  className="block text-xs font-semibold text-muted-foreground"
                >
                  Image ID / Asset File
                </label>
                <Input
                  id="tpl-image-id"
                  mono
                  placeholder="e.g. qr_aerospace_01.webp"
                  value={templateForm.image_id}
                  onChange={(e) =>
                    setTemplateForm((f) => ({ ...f, image_id: e.target.value }))
                  }
                />
                {cargoAssets.length > 0 && (
                  <div className="pt-1.5">
                    <p className="mb-1.5 text-[11px] font-medium text-muted-foreground">
                      Pick from <span className="font-mono">backend/app/assets/cargo/</span>:
                    </p>
                    <div className="grid max-h-40 grid-cols-3 gap-2 overflow-y-auto rounded-lg border border-border bg-muted/30 p-2 sm:grid-cols-4">
                      {cargoAssets.map((asset) => {
                        const selected =
                          templateForm.image_id === asset.filename ||
                          templateForm.image_id === asset.image_id;
                        return (
                          <button
                            key={asset.filename}
                            type="button"
                            onClick={() =>
                              setTemplateForm((f) => ({
                                ...f,
                                image_id: asset.filename,
                              }))
                            }
                            className={`flex flex-col items-center gap-1 rounded-lg border p-1.5 text-center transition-colors ${
                              selected
                                ? "border-primary bg-primary/10 ring-1 ring-primary"
                                : "border-border bg-card hover:border-primary/50"
                            }`}
                          >
                            <img
                              src={getCargoAssetUrl(asset.filename)}
                              alt={asset.filename}
                              className="h-12 w-12 object-contain"
                            />
                            <span className="w-full truncate font-mono text-[10px] text-foreground">
                              {asset.filename}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="tpl-deck-rule"
                  className="block text-xs font-semibold text-muted-foreground"
                >
                  Deck Override (optional)
                </label>
                <Select
                  value={templateForm.deck_rule}
                  onValueChange={(val) =>
                    setTemplateForm((f) => ({
                      ...f,
                      deck_rule: val as "INHERIT" | DeckRule,
                    }))
                  }
                >
                  <SelectTrigger id="tpl-deck-rule" aria-label="Deck override">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="INHERIT">Inherit from tier</SelectItem>
                    <SelectItem value="ANY">ANY</SelectItem>
                    <SelectItem value="MAIN_ONLY">MAIN_ONLY</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="tpl-slots"
                  className="block text-xs font-semibold text-muted-foreground"
                >
                  Slots Override (optional)
                </label>
                <Input
                  id="tpl-slots"
                  mono
                  type="number"
                  min={1}
                  max={10}
                  placeholder="Inherit (1 or even: 2, 4, 6, 8, 10)"
                  value={templateForm.slots_required}
                  onChange={(e) =>
                    setTemplateForm((f) => ({
                      ...f,
                      slots_required: e.target.value,
                    }))
                  }
                />
                <p className="text-[11px] text-muted-foreground">
                  Must be <span className="font-mono">1</span> (standard) or an even number (
                  <span className="font-mono">2, 4, 6, 8, 10</span>).
                </p>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="tpl-min-weight"
                  className="block text-xs font-semibold text-muted-foreground"
                >
                  Min Weight kg (optional)
                </label>
                <Input
                  id="tpl-min-weight"
                  mono
                  type="number"
                  placeholder="Inherit"
                  value={templateForm.min_weight_kg}
                  onChange={(e) =>
                    setTemplateForm((f) => ({
                      ...f,
                      min_weight_kg: e.target.value,
                    }))
                  }
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="tpl-max-weight"
                  className="block text-xs font-semibold text-muted-foreground"
                >
                  Max Weight kg (optional)
                </label>
                <Input
                  id="tpl-max-weight"
                  mono
                  type="number"
                  placeholder="Inherit"
                  value={templateForm.max_weight_kg}
                  onChange={(e) =>
                    setTemplateForm((f) => ({
                      ...f,
                      max_weight_kg: e.target.value,
                    }))
                  }
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <label
                  htmlFor="tpl-export-icaos"
                  className="block text-xs font-semibold text-muted-foreground"
                >
                  Export ICAOs Override (comma-separated, optional)
                </label>
                <Input
                  id="tpl-export-icaos"
                  mono
                  placeholder="Inherit (or e.g. EHAM, EGLL)"
                  value={templateForm.export_icaos}
                  onChange={(e) =>
                    setTemplateForm((f) => ({
                      ...f,
                      export_icaos: e.target.value.toUpperCase(),
                    }))
                  }
                />
              </div>
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={templateForm.is_active}
                onChange={(e) =>
                  setTemplateForm((f) => ({ ...f, is_active: e.target.checked }))
                }
                className="h-4 w-4 rounded border-border accent-primary"
              />
              <span>Active for cargo generation</span>
            </label>

            {modalError && (
              <p role="alert" className="text-xs font-medium text-destructive">
                {modalError}
              </p>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsTemplateModalOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                loading={isCreatingTemplate || isUpdatingTemplate}
              >
                {editingTemplate ? "Save Template" : "Create Template"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Large Image Preview Dialog */}
      <Dialog
        open={Boolean(previewTarget)}
        onOpenChange={(open) => {
          if (!open) setPreviewTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{previewTarget?.display_name}</DialogTitle>
            <DialogDescription>
              {previewTarget
                ? `${tierMap.get(previewTarget.product_id)?.name ?? `Tier #${previewTarget.product_id}`} • ${previewTarget.image_id}`
                : ""}
            </DialogDescription>
          </DialogHeader>
          {previewTarget && (
            <div className="flex items-center justify-center rounded-xl border border-border bg-white p-4">
              <img
                src={getCargoAssetUrl(previewTarget.image_id)}
                alt={previewTarget.display_name}
                className="max-h-[65vh] w-full max-w-md object-contain"
              />
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog
        open={Boolean(confirmDeleteTarget)}
        onOpenChange={(open) => {
          if (!open) setConfirmDeleteTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Pallet Template</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete{" "}
              <strong className="text-foreground">
                {confirmDeleteTarget?.display_name}
              </strong>
              ? Existing spawned pallets remain unaffected.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setConfirmDeleteTarget(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              loading={isDeletingTemplate}
              onClick={handleConfirmDeleteTemplate}
            >
              Confirm Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
