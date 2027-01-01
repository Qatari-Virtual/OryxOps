import InfiniteFlightSection from "@/components/admin/InfiniteFlightSection";
import { Page } from "@/components/layout/Page";
import { SettingsTab } from "../Admin";

export default function AdminSettings() {
  return (
    <Page title="Settings" className="space-y-8">
      <InfiniteFlightSection />
      <SettingsTab />
    </Page>
  );
}
