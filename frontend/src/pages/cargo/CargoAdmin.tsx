import {
  RiBox3Line,
  RiFileList3Line,
  RiFlightTakeoffLine,
  RiPlaneLine,
  RiSettings3Line,
  RiStackLine,
  type RemixiconComponentType,
} from "@remixicon/react";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import AdminOverviewTab from "@/components/cargo/admin/AdminOverviewTab";
import AdminSettingsTab from "@/components/cargo/admin/AdminSettingsTab";
import AdminAirportsTab from "@/components/cargo/admin/AdminAirportsTab";
import AdminTiersAndTemplatesTab from "@/components/cargo/admin/AdminTiersAndTemplatesTab";
import AdminFleetTab from "@/components/cargo/admin/AdminFleetTab";

interface AdminTabSpec {
  value: string;
  label: string;
  taskId: string;
  description: string;
  icon: RemixiconComponentType;
}

const ADMIN_TABS: AdminTabSpec[] = [
  {
    value: "overview",
    label: "Overview",
    taskId: "TASK-C3.2",
    description:
      "Active pallet count vs global cap, generator pause/resume, manual batch trigger, and 3-month cleanup controls.",
    icon: RiBox3Line,
  },
  {
    value: "settings",
    label: "Settings",
    taskId: "TASK-C3.3",
    description:
      "Inline editor for all 16 cargo_v2_settings keys including batch sizes, hub bias, modifier chances, and timers.",
    icon: RiSettings3Line,
  },
  {
    value: "airports",
    label: "Airports",
    taskId: "TASK-C3.4",
    description:
      "Search, add, toggle, and adjust tier or pallet capacity across cargo_v2_airports.",
    icon: RiFlightTakeoffLine,
  },
  {
    value: "tiers",
    label: "Tiers & Templates",
    taskId: "TASK-C3.5",
    description:
      "Manage the 12 product tiers (spawn weight, expiry, landing limits) and 24+ pallet templates with optional overrides.",
    icon: RiStackLine,
  },
  {
    value: "fleet",
    label: "Fleet",
    taskId: "TASK-C3.6",
    description:
      "Add VIRTUAL B77F frames, upgrade frames to LIVE with OryxGate UUIDs, set maintenance, and force-release claims.",
    icon: RiPlaneLine,
  },
  {
    value: "pallets",
    label: "Pallets & Events",
    taskId: "TASK-C3.7",
    description:
      "Filter and inspect individual pallets, view their event timeline, or perform safe manual adjustments.",
    icon: RiBox3Line,
  },
  {
    value: "manifests",
    label: "Manifests",
    taskId: "TASK-C3.7",
    description:
      "Browse active and historical flight manifests, loadsheets, NOTOC items, and linked PIREP IDs.",
    icon: RiFileList3Line,
  },
];

export default function CargoAdmin() {
  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
      <header className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <div className="flex items-center gap-2.5">
            <RiBox3Line
              size={28}
              className="flex-shrink-0 text-primary"
              aria-hidden="true"
            />
            <h1 className="text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">
              Cargo Admin
            </h1>
            <Badge variant="burgundy" className="font-mono">
              SANDBOX
            </Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Staff control panel for all isolated{" "}
            <span className="font-mono">cargo_v2_*</span> tables, generator rules, and fleet
            management.
          </p>
        </div>
      </header>

      <Tabs defaultValue="overview" variant="pill" className="space-y-6">
        <div className="overflow-x-auto pb-1">
          <TabsList className="h-auto w-max min-w-full justify-start gap-1 sm:w-auto">
            {ADMIN_TABS.map(({ value, label, icon: Icon }) => (
              <TabsTrigger key={value} value={value} className="gap-1.5 px-3 py-2">
                <Icon size={16} aria-hidden="true" />
                <span>{label}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </div>

        {ADMIN_TABS.map(({ value, label, taskId, description, icon: Icon }) => (
          <TabsContent key={value} value={value} className="mt-0">
            {value === "overview" ? (
              <AdminOverviewTab />
            ) : value === "settings" ? (
              <AdminSettingsTab />
            ) : value === "airports" ? (
              <AdminAirportsTab />
            ) : value === "tiers" ? (
              <AdminTiersAndTemplatesTab />
            ) : value === "fleet" ? (
              <AdminFleetTab />
            ) : (
              <Card variant="accent-stripe">
                <CardHeader>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <CardTitle className="flex items-center gap-2 text-lg">
                      <Icon size={20} className="text-primary" aria-hidden="true" />
                      <span>{label}</span>
                    </CardTitle>
                    <Badge variant="outline" className="font-mono">
                      {taskId}
                    </Badge>
                  </div>
                  <CardDescription>{description}</CardDescription>
                </CardHeader>
                <CardContent>
                  <p className="text-sm text-muted-foreground">
                    This tab slot is ready for <span className="font-mono font-semibold text-foreground">{taskId}</span> to mount directly.
                  </p>
                </CardContent>
              </Card>
            )}
          </TabsContent>
        ))}
      </Tabs>
    </div>
  );
}
