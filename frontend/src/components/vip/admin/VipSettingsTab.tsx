import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useListVipSettingsQuery, useUpdateVipSettingMutation } from "@/store/api/vipAdminApi";

export function VipSettingsTab() {
  const { data: settings, isLoading, isError, refetch } = useListVipSettingsQuery();
  const [updateSetting, { isLoading: saving }] = useUpdateVipSettingMutation();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  if (isLoading) return <Skeleton className="h-64 w-full rounded-2xl" />;
  if (isError || !settings) {
    return (
      <div className="flex items-center gap-3 text-sm">
        <span className="text-muted-foreground">Could not load VIP settings.</span>
        <button type="button" onClick={() => refetch()} className="font-semibold text-primary underline">
          Retry
        </button>
      </div>
    );
  }

  const handleSave = async (key: string, currentValue: string) => {
    const nextVal = (drafts[key] ?? currentValue).trim();
    if (!nextVal) return;
    setStatusMsg(null);
    await updateSetting({ settingKey: key, body: { setting_value: nextVal } }).unwrap();
    setStatusMsg(`Saved ${key} = ${nextVal}`);
  };

  return (
    <div className="space-y-2">
      {statusMsg && (
        <p role="status" className="text-sm font-medium text-emerald-700 dark:text-emerald-400">
          {statusMsg}
        </p>
      )}
      <Card className="divide-y divide-border px-4">
        {settings.map((s) => {
          const val = drafts[s.setting_key] ?? s.setting_value;
          const dirty = val !== s.setting_value;
          return (
            <div
              key={s.setting_key}
              className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground">{s.setting_key}</p>
                {s.description && (
                  <p className="text-xs text-muted-foreground">{s.description}</p>
                )}
              </div>
              <div className="flex items-center gap-2">
                <Input
                  value={val}
                  onChange={(e) =>
                    setDrafts((prev) => ({ ...prev, [s.setting_key]: e.target.value }))
                  }
                  aria-label={s.setting_key}
                  className="h-9 w-28 tabular-nums"
                />
                <Button
                  size="sm"
                  variant={dirty ? "default" : "outline"}
                  disabled={!dirty || saving}
                  onClick={() => handleSave(s.setting_key, s.setting_value)}
                >
                  Save
                </Button>
              </div>
            </div>
          );
        })}
      </Card>
    </div>
  );
}
