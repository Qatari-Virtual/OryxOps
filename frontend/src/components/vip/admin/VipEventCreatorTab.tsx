import { useState } from "react";
import { RiAddLine, RiDeleteBinLine, RiSparklingLine } from "@remixicon/react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useCreateVipContractMutation } from "@/store/api/vipAdminApi";
import type { VipDivision, VipMissionType, VipRouteLeg } from "@/types/vip";

export function VipEventCreatorTab() {
  const [createContract, { isLoading }] = useCreateVipContractMutation();
  const [division, setDivision] = useState<VipDivision>("AMIRI");
  const [missionType, setMissionType] = useState<VipMissionType>("EVENT");
  const [title, setTitle] = useState("");
  const [vipPersona, setVipPersona] = useState("Office of the Amiri Diwan");
  const [briefingText, setBriefingText] = useState("");
  const [requiredType, setRequiredType] = useState("B748");
  const [minRank, setMinRank] = useState("Sapphire");
  const [deadlineDays, setDeadlineDays] = useState(7);
  const [multiplier, setMultiplier] = useState(1.5);
  const [convoyEnabled, setConvoyEnabled] = useState(false);
  const [escortType, setEscortType] = useState("A319");
  const [useAi, setUseAi] = useState(false);
  const [legs, setLegs] = useState<VipRouteLeg[]>([
    { leg: 1, origin: "OTHH", dest: "LSGG", nm: 2590 },
    { leg: 2, origin: "LSGG", dest: "OTHH", nm: 2590 },
  ]);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; msg: string } | null>(null);

  const updateLeg = (idx: number, field: keyof VipRouteLeg, value: string) => {
    setLegs((prev) =>
      prev.map((l, i) =>
        i === idx
          ? {
              ...l,
              [field]: field === "nm" || field === "leg" ? Number(value) || 0 : value.toUpperCase(),
            }
          : l,
      ),
    );
  };

  const addLeg = () => {
    const prevDest = legs[legs.length - 1]?.dest || "OTHH";
    setLegs((prev) => [
      ...prev,
      { leg: prev.length + 1, origin: prevDest, dest: "OTHH", nm: 1500 },
    ]);
  };

  const removeLeg = (idx: number) => {
    if (legs.length <= 1) return;
    setLegs((prev) => prev.filter((_, i) => i !== idx).map((l, i) => ({ ...l, leg: i + 1 })));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      const created = await createContract({
        use_ai: useAi,
        body: {
          division,
          mission_type: convoyEnabled ? "CONVOY" : missionType,
          title: title.trim(),
          briefing_text: briefingText.trim(),
          required_type_icao: requiredType.trim().toUpperCase() || null,
          min_rank_name: minRank,
          route_json: legs,
          convoy_enabled: convoyEnabled,
          escort_type_icao: convoyEnabled ? escortType : null,
          vip_persona: vipPersona.trim() || null,
          deadline_days: Number(deadlineDays) || 7,
          multiplier: Number(multiplier) || 1.5,
        },
      }).unwrap();
      setFeedback({
        kind: "ok",
        msg: `Created ${created.map((c) => c.flight_number).join(" & ")}.`,
      });
      setTitle("");
      setBriefingText("");
    } catch (err: unknown) {
      const detail =
        (err as { data?: { detail?: string } })?.data?.detail || "Could not create VIP contract.";
      setFeedback({ kind: "err", msg: detail });
    }
  };

  return (
    <Card>
      <CardContent className="p-4 sm:p-5">
        <form onSubmit={handleSubmit} className="space-y-4">
          {feedback && (
            <p
              role={feedback.kind === "err" ? "alert" : "status"}
              className={
                feedback.kind === "err"
                  ? "text-sm font-medium text-destructive"
                  : "text-sm font-medium text-emerald-700 dark:text-emerald-400"
              }
            >
              {feedback.msg}
            </p>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="space-y-1 text-sm">
              <span className="font-medium text-foreground">Division</span>
              <select
                value={division}
                onChange={(e) => setDivision(e.target.value as VipDivision)}
                className="flex h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
              >
                <option value="AMIRI">Amiri Flight</option>
                <option value="EXECUTIVE">Qatar Executive</option>
              </select>
            </label>

            <label className="space-y-1 text-sm">
              <span className="font-medium text-foreground">Mission Type</span>
              <select
                value={missionType}
                onChange={(e) => setMissionType(e.target.value as VipMissionType)}
                className="flex h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
              >
                <option value="EVENT">State Event</option>
                <option value="STATE_TOUR">State Tour</option>
                <option value="ROUND_TRIP">Round Trip</option>
                <option value="CHARTER">Executive Charter</option>
                <option value="EMPTY_LEG">Empty-Leg Ferry</option>
              </select>
            </label>

            <label className="space-y-1 text-sm">
              <span className="font-medium text-foreground">Lead Aircraft</span>
              <Input
                value={requiredType}
                onChange={(e) => setRequiredType(e.target.value.toUpperCase())}
                placeholder="B748"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-sm">
              <span className="font-medium text-foreground">Title</span>
              <Input
                required
                minLength={3}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Geneva UN Summit State Visit"
              />
            </label>
            <label className="space-y-1 text-sm">
              <span className="font-medium text-foreground">Delegation / Client Persona</span>
              <Input
                value={vipPersona}
                onChange={(e) => setVipPersona(e.target.value)}
                placeholder="Office of the Amiri Diwan"
              />
            </label>
          </div>

          <label className="block space-y-1 text-sm">
            <span className="font-medium text-foreground">Briefing Dossier</span>
            <Textarea
              required
              minLength={10}
              rows={3}
              value={briefingText}
              onChange={(e) => setBriefingText(e.target.value)}
              placeholder="Diplomatic mission brief, VIP ramp notes, and arrival timing."
            />
          </label>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-foreground">Route Legs</span>
              <Button type="button" variant="outline" size="sm" onClick={addLeg}>
                <RiAddLine className="mr-1 h-4 w-4" aria-hidden="true" />
                Add Leg
              </Button>
            </div>
            <div className="space-y-2">
              {legs.map((leg, idx) => (
                <div key={idx} className="grid grid-cols-12 items-center gap-2">
                  <span className="col-span-1 text-sm font-semibold tabular-nums text-muted-foreground">
                    #{leg.leg}
                  </span>
                  <Input
                    className="col-span-4 tabular-nums"
                    maxLength={4}
                    value={leg.origin}
                    onChange={(e) => updateLeg(idx, "origin", e.target.value)}
                    aria-label={`Leg ${leg.leg} origin`}
                  />
                  <Input
                    className="col-span-4 tabular-nums"
                    maxLength={4}
                    value={leg.dest}
                    onChange={(e) => updateLeg(idx, "dest", e.target.value)}
                    aria-label={`Leg ${leg.leg} destination`}
                  />
                  <Input
                    className="col-span-2 tabular-nums"
                    type="number"
                    min={0}
                    value={leg.nm}
                    onChange={(e) => updateLeg(idx, "nm", e.target.value)}
                    aria-label={`Leg ${leg.leg} distance NM`}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="col-span-1 px-0"
                    disabled={legs.length <= 1}
                    onClick={() => removeLeg(idx)}
                    aria-label={`Remove leg ${leg.leg}`}
                  >
                    <RiDeleteBinLine className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <label className="space-y-1 text-sm">
              <span className="font-medium text-foreground">Min Rank</span>
              <select
                value={minRank}
                onChange={(e) => setMinRank(e.target.value)}
                className="flex h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
              >
                <option value="Ruby">Ruby+</option>
                <option value="Sapphire">Sapphire+</option>
                <option value="Oryx">Oryx</option>
              </select>
            </label>
            <label className="space-y-1 text-sm">
              <span className="font-medium text-foreground">Deadline (days)</span>
              <Input
                type="number"
                min={1}
                max={30}
                value={deadlineDays}
                onChange={(e) => setDeadlineDays(Number(e.target.value))}
                className="tabular-nums"
              />
            </label>
            <label className="space-y-1 text-sm">
              <span className="font-medium text-foreground">Multiplier</span>
              <Input
                type="number"
                step="0.1"
                min={1}
                max={3}
                value={multiplier}
                onChange={(e) => setMultiplier(Number(e.target.value))}
                className="tabular-nums"
              />
            </label>
            <label className="space-y-1 text-sm">
              <span className="font-medium text-foreground">Escort Type</span>
              <Input
                disabled={!convoyEnabled}
                value={escortType}
                onChange={(e) => setEscortType(e.target.value.toUpperCase())}
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-4 text-sm">
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={convoyEnabled}
                  onChange={(e) => setConvoyEnabled(e.target.checked)}
                  className="h-4 w-4 accent-[#6A0C2C]"
                />
                <span>Twin-Ship Convoy (Lead + Escort)</span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={useAi}
                  onChange={(e) => setUseAi(e.target.checked)}
                  className="h-4 w-4 accent-[#6A0C2C]"
                />
                <span className="inline-flex items-center gap-1">
                  <RiSparklingLine className="h-4 w-4 text-[#C5A059]" aria-hidden="true" />
                  AI Brief Polish
                </span>
              </label>
            </div>
            <Button type="submit" disabled={isLoading}>
              {isLoading ? "Publishing..." : "Publish Contract"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
