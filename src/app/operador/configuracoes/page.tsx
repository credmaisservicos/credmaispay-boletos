import { redirect } from "next/navigation";
import { requireOperatorPermission } from "@/lib/operator/context";
import { legacySettingsSection, settingsHref } from "./sections";
import { loadSettingsSummaries } from "./settings-summary";
import { SettingsDirectory } from "./settings-directory";
import { AdminHeading, AdminScreen } from "@/components/operator/admin-ui";

export default async function OperatorSettingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { client } = await requireOperatorPermission("admin");
  const params = await searchParams;
  const key = typeof params.erro === "string" ? params.erro : Object.keys(params).find((item) => legacySettingsSection(item));
  const section = key ? legacySettingsSection(key) : undefined;
  if (section) {
    const query = new URLSearchParams();
    for (const [name, value] of Object.entries(params)) if (typeof value === "string") query.set(name, value);
    redirect(`${settingsHref(section.slug)}?${query}`);
  }
  const summaries = await loadSettingsSummaries(client);
  return (
    <AdminScreen>
      <AdminHeading title="Configurações" description="Regras gerais da operação: prazos, limites e o que acontece sozinho." />
      <SettingsDirectory summaries={summaries} />
    </AdminScreen>
  );
}
