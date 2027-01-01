import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  RiArrowRightLine,
  RiFlightTakeoffLine,
  RiGasStationLine,
  RiLockLine,
  RiVipCrownLine,
} from "@remixicon/react";
import { Page, Section } from "@/components/layout/Page";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { VipConvoyBadge } from "@/components/vip/VipConvoyBadge";
import { useClaimVipContractMutation, useGetVipBoardQuery } from "@/store/api/vipApi";
import type { VipContractOut, VipDivision } from "@/types/vip";

export default function VipBoard() {
  const [division, setDivision] = useState<VipDivision>("AMIRI");
  const navigate = useNavigate();
  const { data: board, isLoading, isError, refetch } = useGetVipBoardQuery({ division });
  const [claimContract, { isLoading: claiming }] = useClaimVipContractMutation();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleClaim = async (contract: VipContractOut, freeMode = false) => {
    setErrorMsg(null);
    try {
      const assignment = await claimContract({
        contractId: contract.id,
        body: {
          type_icao: contract.required_type_icao,
          fleet_id: contract.preferred_fleet_id,
          free_mode: freeMode,
        },
      }).unwrap();
      navigate(`/vip/assignments/${assignment.id}`);
    } catch (err: unknown) {
      const detail =
        (err as { data?: { detail?: string } })?.data?.detail || "Could not claim mission.";
      setErrorMsg(detail);
    }
  };

  return (
    <Page title="VIP Operations">
      {errorMsg && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {errorMsg}
        </p>
      )}

      {board?.active_assignment && (
        <Card className="flex flex-col gap-3 border-[#C5A059]/40 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-0.5">
            <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#C5A059]">
              <RiFlightTakeoffLine className="h-4 w-4" aria-hidden="true" />
              Active Mission
            </p>
            <p className="text-lg font-bold tabular-nums text-foreground">
              {board.active_assignment.flight_number} · {board.active_assignment.callsign_used}
            </p>
            <p className="text-sm tabular-nums text-muted-foreground">
              {board.active_assignment.type_icao} · {board.active_assignment.completed_legs} /{" "}
              {board.active_assignment.total_legs} legs
            </p>
          </div>
          <Link
            to={`/vip/assignments/${board.active_assignment.id}`}
            className={buttonVariants({ size: "sm", className: "max-sm:w-full" })}
          >
            Open Mission
            <RiArrowRightLine className="ml-1.5 h-4 w-4" aria-hidden="true" />
          </Link>
        </Card>
      )}

      <Tabs value={division} onValueChange={(v) => setDivision(v as VipDivision)}>
        <TabsList variant="underline">
          <TabsTrigger value="AMIRI">Amiri Flight</TabsTrigger>
          <TabsTrigger value="EXECUTIVE">Qatar Executive</TabsTrigger>
        </TabsList>

        <TabsContent value={division} className="mt-4 space-y-5">
          {isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-24 w-full rounded-2xl" />
              <Skeleton className="h-24 w-full rounded-2xl" />
            </div>
          ) : isError || !board ? (
            <div className="flex items-center gap-3 text-sm">
              <span className="text-muted-foreground">Could not load VIP contracts.</span>
              <button
                type="button"
                onClick={() => refetch()}
                className="font-semibold text-primary underline"
              >
                Retry
              </button>
            </div>
          ) : (
            <Section
              title={division === "AMIRI" ? "Diplomatic Missions" : "Charter Board"}
              note={`${board.contracts.length} open · Rank: ${board.pilot_rank}`}
            >
              {board.contracts.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No open {division === "AMIRI" ? "Amiri" : "Executive"} contracts right now.
                </p>
              ) : (
                <div className="md:space-y-3">
                  {board.contracts.map((c) => {
                    const totalNm = c.route_json.reduce((acc, l) => acc + l.nm, 0);
                    const routeStr = [
                      c.origin_icao,
                      ...c.route_json.map((l) => l.dest),
                    ].join(" → ");
                    const hasActive = Boolean(board.active_assignment);
                    return (
                      <article
                        key={c.id}
                        className="border-t border-border py-3 md:rounded-2xl md:border-x md:border-b md:bg-card md:px-4"
                      >
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-2xl font-black leading-none tracking-tight tabular-nums text-foreground sm:text-3xl">
                                {c.flight_number}
                              </span>
                              <span className="text-sm font-semibold tabular-nums text-muted-foreground">
                                {c.required_type_icao || "Any"} · {c.multiplier}x
                              </span>
                              <VipConvoyBadge role={c.convoy_role} />
                              {c.suggested_tech_stops && c.suggested_tech_stops.length > 0 && (
                                <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-600 dark:text-amber-400">
                                  <RiGasStationLine className="h-3.5 w-3.5" aria-hidden="true" />
                                  Fuel Stop Suggested
                                </span>
                              )}
                            </div>

                            <p className="text-sm font-semibold text-foreground">{c.title}</p>
                            <p className="text-sm tabular-nums text-muted-foreground">
                              {routeStr} · {totalNm.toLocaleString()} NM · {c.deadline_days}d window
                            </p>
                            <p className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                              {c.mission_type === "EMPTY_LEG" ? (
                                "Empty-Leg Reposition"
                              ) : (
                                <>
                                  <RiVipCrownLine className="h-3.5 w-3.5 text-[#C5A059]" aria-hidden="true" />
                                  {c.vip_persona || c.mission_type}
                                </>
                              )}
                              <span>·</span>
                              <RiLockLine className="h-3.5 w-3.5" aria-hidden="true" />
                              {c.min_rank_name}+
                            </p>
                          </div>

                          <div className="flex flex-col gap-2 sm:items-end">
                            <Button
                              size="sm"
                              disabled={claiming || hasActive}
                              onClick={() => handleClaim(c, false)}
                              className="max-sm:w-full"
                            >
                              Claim Mission
                            </Button>
                            {board.free_mode_overflow_enabled && (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={claiming || hasActive}
                                onClick={() => handleClaim(c, true)}
                                className="max-sm:w-full"
                              >
                                Claim Virtual
                              </Button>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </Section>
          )}
        </TabsContent>
      </Tabs>
    </Page>
  );
}
