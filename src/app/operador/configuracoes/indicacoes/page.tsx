import { ReferralSettingsSection } from "@/components/operator/referral-settings";
import { requireOperatorPermission } from "@/lib/operator/context";
import { SettingsPageHeading, type SettingsSearchParams } from "../settings-page-heading";

export default async function SettingsPage({ searchParams }: { searchParams: SettingsSearchParams }) {
  const { client } = await requireOperatorPermission("admin");
  const params = await searchParams;
  return <>
    <SettingsPageHeading section="indicacoes" />

    <div className="settings-section-body">
<ReferralSettingsSection client={client} status={params.indicacao} />
    </div>
  </>;
}
