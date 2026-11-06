import { BureauSettingsSection } from "@/components/operator/bureau-settings";
import { requireOperatorPermission } from "@/lib/operator/context";
import { SettingsPageHeading, type SettingsSearchParams } from "../settings-page-heading";

export default async function SettingsPage({ searchParams }: { searchParams: SettingsSearchParams }) {
  const { client } = await requireOperatorPermission("admin");
  const params = await searchParams;
  return <>
    <SettingsPageHeading section="consultas" />

    <div className="settings-section-body">
<BureauSettingsSection client={client} saved={Boolean(params.bureau)} error={params.erro === "bureau"} />
    </div>
  </>;
}
