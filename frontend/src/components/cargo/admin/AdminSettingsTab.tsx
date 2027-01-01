import { useMemo, useState } from "react";
import {
  RiAlertLine,
  RiCheckLine,
  RiRefreshLine,
  RiSaveLine,
  RiSearchLine,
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
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  useListCargoSettingsQuery,
  useUpdateCargoSettingMutation,
} from "@/store/api/cargoAdminApi";

const SETTING_LABELS: Record<string, string> = {
  generation_enabled: "Auto Generation",
  generation_interval_minutes: "Spawn Interval (min)",
  batch_size_min: "Min Pallets / Batch",
  batch_size_max: "Max Pallets / Batch",
  max_batches_per_run: "Max Batches / Run",
  global_active_pallet_cap: "Global Active Cap",
  hub_destination_weight: "Doha (OTHH) Return Bias",
  min_route_distance_nm: "Min Distance (NM)",
  max_route_distance_nm: "Max Distance (NM)",
  max_reserved_pallets_per_pilot: "Max Reserved / Pilot",
  reservation_ttl_days: "Reservation Hold (days)",
  claim_timeout_othh_hours: "Doha Claim Timeout (hr)",
  claim_timeout_outstation_hours: "Outstation Timeout (hr)",
  retention_months: "Record Retention (mo)",
  q_prime_spawn_chance: "Q-Prime Rush Chance",
  dg_spawn_chance: "Dangerous Goods Chance",
};

const DEPRECATED_SETTING_KEYS = new Set([
  "claim_timeout_othh_hours",
  "claim_timeout_outstation_hours",
]);

function formatLabel(settingKey: string): string {
  if (SETTING_LABELS[settingKey]) return SETTING_LABELS[settingKey];
  return settingKey
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function formatUtcTimestamp(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toISOString().slice(0, 16).replace("T", " ") + "Z";
}

function extractErrorMessage(err: unknown): string {
  if (err && typeof err === "object") {
    const data = (err as { data?: { detail?: unknown; message?: string } }).data;
    if (typeof data?.detail === "string") return data.detail;
    if (typeof data?.message === "string") return data.message;
  }
  return "Failed to save setting.";
}

export default function AdminSettingsTab() {
  const {
    data: settings = [],
    isLoading,
    isError,
    refetch,
  } = useListCargoSettingsQuery();

  const [updateSetting] = useUpdateCargoSettingMutation();

  const [draftValues, setDraftValues] = useState<Record<string, string>>({});
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [savedKeys, setSavedKeys] = useState<Record<string, boolean>>({});
  const [searchTerm, setSearchTerm] = useState("");
  const [feedback, setFeedback] = useState<{
    kind: "success" | "error";
    message: string;
  } | null>(null);

  const filteredSettings = useMemo(() => {
    const active = settings.filter(
      (item) => !DEPRECATED_SETTING_KEYS.has(item.setting_key),
    );
    const q = searchTerm.trim().toLowerCase();
    if (!q) return active;
    return active.filter((item) => {
      const label = formatLabel(item.setting_key).toLowerCase();
      return (
        item.setting_key.toLowerCase().includes(q) ||
        label.includes(q) ||
        (item.description ?? "").toLowerCase().includes(q)
      );
    });
  }, [settings, searchTerm]);

  const unsavedCount = useMemo(() => {
    return settings.filter((item) => {
      const draft = draftValues[item.setting_key];
      return draft !== undefined && draft !== item.setting_value;
    }).length;
  }, [settings, draftValues]);

  function handleDraftChange(settingKey: string, value: string, original: string) {
    setSavedKeys((prev) => {
      if (!prev[settingKey]) return prev;
      const next = { ...prev };
      delete next[settingKey];
      return next;
    });
    setDraftValues((prev) => {
      if (value === original) {
        const next = { ...prev };
        delete next[settingKey];
        return next;
      }
      return { ...prev, [settingKey]: value };
    });
  }

  async function handleSaveRow(settingKey: string, originalValue: string) {
    const nextValue = (draftValues[settingKey] ?? originalValue).trim();
    if (!nextValue) {
      setFeedback({
        kind: "error",
        message: `Value for ${formatLabel(settingKey)} cannot be empty.`,
      });
      return;
    }

    setSavingKey(settingKey);
    setFeedback(null);
    try {
      await updateSetting({ settingKey, setting_value: nextValue }).unwrap();
      setDraftValues((prev) => {
        const next = { ...prev };
        delete next[settingKey];
        return next;
      });
      setSavedKeys((prev) => ({ ...prev, [settingKey]: true }));
      setFeedback({
        kind: "success",
        message: `Saved ${formatLabel(settingKey)} (${nextValue}).`,
      });
    } catch (err) {
      setFeedback({
        kind: "error",
        message: extractErrorMessage(err),
      });
    } finally {
      setSavingKey(null);
    }
  }

  if (isLoading) {
    return (
      <div className="space-y-4" aria-label="Loading cargo settings">
        <Skeleton className="h-16 w-full rounded-2xl" />
        <Skeleton className="h-80 w-full rounded-2xl" />
      </div>
    );
  }

  if (isError) {
    return (
      <Card variant="accent-stripe">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <RiAlertLine size={18} className="text-destructive" aria-hidden="true" />
            <span>Unable to Load Cargo Settings</span>
          </CardTitle>
          <CardDescription>
            Could not load the Cargo configuration table from the server.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => refetch()}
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
      <Card className="p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-1 flex-wrap items-center gap-2.5">
            <div className="relative w-full max-w-sm">
              <RiSearchLine
                size={15}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Filter settings (e.g. Doha, batch, timer, chance)..."
                aria-label="Filter cargo settings"
                className="h-9 pl-9 text-xs"
              />
            </div>
            <Badge variant="burgundy" className="font-mono tabular-nums">
              {filteredSettings.length}{" "}
              {filteredSettings.length === 1 ? "setting" : "settings"}
            </Badge>
          </div>

          {unsavedCount > 0 && (
            <Badge variant="tod" className="font-mono tabular-nums">
              {unsavedCount} unsaved {unsavedCount === 1 ? "change" : "changes"}
            </Badge>
          )}
        </div>
      </Card>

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

      <Card className="overflow-hidden">
        <Table variant="burgundy" density="compact">
          <TableHeader>
            <TableRow>
              <TableHead>Setting</TableHead>
              <TableHead>What It Controls</TableHead>
              <TableHead>Value</TableHead>
              <TableHead>Last Updated</TableHead>
              <TableHead align="right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredSettings.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={5}
                  className="py-8 text-center text-xs text-muted-foreground"
                >
                  No settings match "{searchTerm}".
                </TableCell>
              </TableRow>
            ) : (
              filteredSettings.map((setting) => {
                const draft = draftValues[setting.setting_key];
                const currentValue = draft ?? setting.setting_value;
                const isDirty = draft !== undefined && draft !== setting.setting_value;
                const isSaving = savingKey === setting.setting_key;
                const isJustSaved = !isDirty && Boolean(savedKeys[setting.setting_key]);

                return (
                  <TableRow
                    key={setting.setting_key}
                    className={isDirty ? "bg-brand-pale/70" : undefined}
                  >
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-foreground">
                          {formatLabel(setting.setting_key)}
                        </span>
                        {isDirty && <Badge variant="tod">Unsaved</Badge>}
                        {isJustSaved && <Badge variant="airborne">Saved</Badge>}
                      </div>
                      <div className="font-mono text-[11px] text-muted-foreground">
                        {setting.setting_key}
                      </div>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {setting.description || "No description"}
                    </TableCell>
                    <TableCell className="w-32">
                      <Input
                        mono
                        value={currentValue}
                        onChange={(e) =>
                          handleDraftChange(
                            setting.setting_key,
                            e.target.value,
                            setting.setting_value,
                          )
                        }
                        aria-label={`Value for ${setting.setting_key}`}
                        className="h-8 w-28 text-xs"
                      />
                    </TableCell>
                    <TableCell mono className="whitespace-nowrap text-xs text-muted-foreground">
                      {formatUtcTimestamp(setting.updated_at)}
                    </TableCell>
                    <TableCell align="right">
                      <Button
                        type="button"
                        size="sm"
                        variant={isDirty ? "default" : "outline"}
                        disabled={!isDirty || currentValue.trim() === "" || isSaving}
                        loading={isSaving}
                        onClick={() =>
                          handleSaveRow(setting.setting_key, setting.setting_value)
                        }
                        aria-label={`Save ${setting.setting_key}`}
                        icon={<RiSaveLine size={14} aria-hidden="true" />}
                      >
                        Save
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
