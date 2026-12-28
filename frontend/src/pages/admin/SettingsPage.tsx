import InfiniteFlightSection from "@/components/admin/InfiniteFlightSection";
import { SettingsTab } from "../Admin";

export default function AdminSettings() {
  return (
    <div className="mx-auto max-w-4xl space-y-8 px-4 py-6 sm:px-6 sm:py-8">
      <h1 className="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">Settings</h1>
      <InfiniteFlightSection />
      <SettingsTab />
    </div>
  );
}
