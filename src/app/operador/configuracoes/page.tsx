import { redirect } from "next/navigation";
import { requireOperatorPermission } from "@/lib/operator/context";
import { SETTINGS_SECTIONS, legacySettingsSection, settingsHref, type SettingsSection } from "./sections";
import { loadSettingsSummaries } from "./settings-summary";
import { SettingsDirectory } from "./settings-directory";
import { AdminScreen } from "@/components/operator/admin-ui";
import { SettingsScreenHead } from "@/components/op/settings-proto";

export default async function OperatorSettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { client } = await requireOperatorPermission("admin");
  const params = await searchParams;
  // Old action redirects and saved links still open the corresponding section.
  const key = typeof params.erro === "string" ? params.erro : Object.keys(params).find((key) => legacySettingsSection(key));
  const section = key ? legacySettingsSection(key) : undefined;
  if (section) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) if (typeof value === "string") query.set(key, value);
    redirect(`${settingsHref(section.slug)}?${query}`);
  }

  const summaries = await loadSettingsSummaries(client);
  const visibleSummaries = Object.fromEntries(SETTINGS_SECTIONS.map(({ slug }) => [slug, summaries[slug]])) as Partial<Record<SettingsSection, string>>;
  return <AdminScreen>
    <SettingsScreenHead title="Configurações" description="Regras gerais da operação: prazos, limites e o que acontece sozinho." />
    <SettingsDirectory summaries={visibleSummaries} />
  </AdminScreen>;
}
