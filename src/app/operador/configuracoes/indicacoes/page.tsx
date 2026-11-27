import { ReferralSettingsSection } from "@/components/operator/referral-settings";
import { OperatorRelatedNav } from "@/components/operator/related-nav";
import { requireOperatorPermission } from "@/lib/operator/context";
import { SettingsPageHeading, type SettingsSearchParams } from "../settings-page-heading";
import { ReferralPreview } from "../live-previews";

export default async function SettingsPage({ searchParams }: { searchParams: SettingsSearchParams }) {
  const { client, membership } = await requireOperatorPermission("admin");
  const params = await searchParams;
  const { data: settings } = await client.from("platform_settings").select("referral_enabled, referral_benefit_text").eq("singleton", true).maybeSingle();
  return <>
    <SettingsPageHeading section="indicacoes" />
    <OperatorRelatedNav current="beneficio" role={membership.operator_role} />

    <div className="settings-section-body">
<ReferralSettingsSection client={client} status={params.indicacao} />
      <ReferralPreview initial={{ enabled: Boolean(settings?.referral_enabled), benefit: settings?.referral_benefit_text ?? "" }} />
    </div>
  </>;
}
