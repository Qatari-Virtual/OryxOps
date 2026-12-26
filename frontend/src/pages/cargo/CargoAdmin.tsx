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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAppSelector } from "@/store/hooks";
import AdminOverviewTab from "@/components/cargo/admin/AdminOverviewTab";
import AdminSettingsTab from "@/components/cargo/admin/AdminSettingsTab";
import AdminAirportsTab from "@/components/cargo/admin/AdminAirportsTab";
import AdminTiersAndTemplatesTab from "@/components/cargo/admin/AdminTiersAndTemplatesTab";
import AdminFleetTab from "@/components/cargo/admin/AdminFleetTab";
import AdminPalletsTab from "@/components/cargo/admin/AdminPalletsTab";
import AdminManifestsTab from "@/components/cargo/admin/AdminManifestsTab";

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

const CARGO_FULL_ADMIN_CALLSIGNS = new Set([
  "QRV001",
  "QRV002",
  "QRV003",
  "QRV004",
  "QRV005",
]);

const STAFF_ALLOWED_TABS = new Set(["airports", "tiers"]);

export default function CargoAdmin() {
  const user = useAppSelector((state) => state.auth.user);
  const callsign = (user?.callsign ?? "").trim().toUpperCase();
  const isFullCargoAdmin = CARGO_FULL_ADMIN_CALLSIGNS.has(callsign);
  const visibleTabs = isFullCargoAdmin
    ? ADMIN_TABS
    : ADMIN_TABS.filter((tab) => STAFF_ALLOWED_TABS.has(tab.value));
  const defaultTab = isFullCargoAdmin ? "overview" : "airports";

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
            {isFullCargoAdmin ? (
              <>
                Staff control panel for all isolated{" "}
                <span className="font-mono">cargo_v2_*</span> tables, generator rules, and fleet
                management.
              </>
            ) : (
              "Staff editor for cargo airports, product tiers, and pallet templates."
            )}
          </p>
        </div>
      </header>

      <Tabs
        key={isFullCargoAdmin ? "full" : "staff"}
        defaultValue={defaultTab}
        variant="pill"
        className="space-y-6"
      >
        <div className="overflow-x-auto pb-1">
          <TabsList className="h-auto w-max min-w-full justify-start gap-1 sm:w-auto">
            {visibleTabs.map(({ value, label, icon: Icon }) => (
              <TabsTrigger key={value} value={value} className="gap-1.5 px-3 py-2">
                <Icon size={16} aria-hidden="true" />
                <span>{label}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </div>

        {visibleTabs.map(({ value }) => (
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
            ) : value === "pallets" ? (
              <AdminPalletsTab />
            ) : (
              <AdminManifestsTab />
            )}
          </TabsContent>
        ))}
      </Tabs>
    </div>
  );
}
