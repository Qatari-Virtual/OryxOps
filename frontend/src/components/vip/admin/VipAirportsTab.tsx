import { useState } from "react";
import { RiAddLine, RiGasStationLine } from "@remixicon/react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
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
  useCreateVipAirportMutation,
  useListVipAdminAirportsQuery,
  useUpdateVipAirportMutation,
} from "@/store/api/vipAdminApi";
import type { VipAirportCategory, VipAirportRegion } from "@/types/vip";

export function VipAirportsTab() {
  const { data: airports, isLoading, isError, refetch } = useListVipAdminAirportsQuery();
  const [createAirport, { isLoading: creating }] = useCreateVipAirportMutation();
  const [updateAirport] = useUpdateVipAirportMutation();

  const [open, setOpen] = useState(false);
  const [icao, setIcao] = useState("");
  const [category, setCategory] = useState<VipAirportCategory>("DIPLOMATIC");
  const [region, setRegion] = useState<VipAirportRegion>("EU");
  const [fboName, setFboName] = useState("");
  const [parkingNotes, setParkingNotes] = useState("");
  const [isTechStop, setIsTechStop] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await createAirport({
        icao: icao.trim().toUpperCase(),
        category,
        region,
        fbo_name: fboName.trim() || null,
        parking_notes: parkingNotes.trim() || null,
        is_tech_stop: isTechStop || category === "TECH_STOP",
        supports_amiri: true,
        supports_executive: true,
        is_active: true,
      }).unwrap();
      setIcao("");
      setFboName("");
      setParkingNotes("");
      setIsTechStop(false);
      setOpen(false);
    } catch (err: unknown) {
      setError((err as { data?: { detail?: string } })?.data?.detail || "Could not add airport.");
    }
  };

  if (isLoading) return <Skeleton className="h-64 w-full rounded-2xl" />;
  if (isError || !airports) {
    return (
      <div className="flex items-center gap-3 text-sm">
        <span className="text-muted-foreground">Could not load VIP airports.</span>
        <button type="button" onClick={() => refetch()} className="font-semibold text-primary underline">
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm tabular-nums text-muted-foreground">{airports.length} airports</p>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button size="sm">
              <RiAddLine className="mr-1.5 h-4 w-4" aria-hidden="true" />
              Add Airport
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Add VIP / FBO Airport</DialogTitle>
              <DialogDescription>Add a diplomatic ramp, FBO hub, or refueling tech stop.</DialogDescription>
            </DialogHeader>
            <form onSubmit={handleCreate} className="space-y-3 py-1">
              {error && (
                <p role="alert" className="text-sm font-medium text-destructive">
                  {error}
                </p>
              )}
              <div className="grid grid-cols-3 gap-2">
                <label className="space-y-1 text-sm">
                  <span className="font-medium">ICAO</span>
                  <Input
                    required
                    minLength={4}
                    maxLength={4}
                    value={icao}
                    onChange={(e) => setIcao(e.target.value.toUpperCase())}
                    placeholder="EGKK"
                    className="tabular-nums"
                  />
                </label>
                <label className="space-y-1 text-sm">
                  <span className="font-medium">Category</span>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as VipAirportCategory)}
                    className="flex h-10 w-full rounded-xl border border-border bg-background px-2 text-sm"
                  >
                    <option value="AMIRI_HUB">AMIRI_HUB</option>
                    <option value="FBO_HUB">FBO_HUB</option>
                    <option value="DIPLOMATIC">DIPLOMATIC</option>
                    <option value="TECH_STOP">TECH_STOP</option>
                  </select>
                </label>
                <label className="space-y-1 text-sm">
                  <span className="font-medium">Region</span>
                  <select
                    value={region}
                    onChange={(e) => setRegion(e.target.value as VipAirportRegion)}
                    className="flex h-10 w-full rounded-xl border border-border bg-background px-2 text-sm"
                  >
                    <option value="ME">ME</option>
                    <option value="EU">EU</option>
                    <option value="NA">NA</option>
                    <option value="SA">SA</option>
                    <option value="APAC">APAC</option>
                    <option value="AF">AF</option>
                  </select>
                </label>
              </div>
              <label className="block space-y-1 text-sm">
                <span className="font-medium">FBO / Terminal Name</span>
                <Input
                  value={fboName}
                  onChange={(e) => setFboName(e.target.value)}
                  placeholder="Jetex VIP Terminal"
                />
              </label>
              <label className="block space-y-1 text-sm">
                <span className="font-medium">Parking Notes</span>
                <Input
                  value={parkingNotes}
                  onChange={(e) => setParkingNotes(e.target.value)}
                  placeholder="Use VIP / remote apron — never main gates."
                />
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={isTechStop}
                  onChange={(e) => setIsTechStop(e.target.checked)}
                  className="h-4 w-4 accent-[#6A0C2C]"
                />
                <span>Available as Tech / Fuel Stop</span>
              </label>
              <DialogFooter className="pt-2">
                <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={creating}>
                  {creating ? "Saving..." : "Save Airport"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      <Card className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>ICAO</TableHead>
              <TableHead>Category</TableHead>
              <TableHead>Region</TableHead>
              <TableHead>FBO / Terminal</TableHead>
              <TableHead>Tech Stop</TableHead>
              <TableHead className="text-right">Active</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {airports.map((a) => (
              <TableRow key={a.icao}>
                <TableCell className="font-bold tabular-nums">{a.icao}</TableCell>
                <TableCell className="text-sm">{a.category}</TableCell>
                <TableCell className="text-sm">{a.region}</TableCell>
                <TableCell className="text-sm text-muted-foreground">{a.fbo_name || "—"}</TableCell>
                <TableCell className="text-sm">
                  {a.is_tech_stop ? (
                    <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                      <RiGasStationLine className="h-4 w-4" aria-hidden="true" />
                      Yes
                    </span>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </TableCell>
                <TableCell className="text-right">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => updateAirport({ icao: a.icao, body: { is_active: !a.is_active } })}
                  >
                    {a.is_active ? "Disable" : "Enable"}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
