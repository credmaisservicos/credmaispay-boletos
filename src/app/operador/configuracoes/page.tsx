import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { requireOperatorPermission } from "@/lib/operator/context";
import { SETTINGS_GROUPS, SETTINGS_SECTIONS, legacySettingsSection, settingsHref } from "./sections";
import { loadSettingsSummaries } from "./settings-summary";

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
  return <>
    <div className="page-heading settings-page-heading"><div>
      <h1>Configurações</h1>
      <p>Valores em vigor de cada área. Abra uma seção no menu ou no cartão para alterar.</p>
    </div></div>
    <div className="settings-overview">
      {SETTINGS_GROUPS.map((group) => <section key={group.label} className="settings-overview-group" aria-label={group.label}>
        <h2>{group.label}</h2>
        <div className="settings-overview-grid">
          {SETTINGS_SECTIONS.filter((section) => section.group === group.label).map((section) => <Link key={section.slug} href={settingsHref(section.slug)} className="settings-overview-card">
            <span>{section.label}</span>
            {summaries[section.slug] ? <strong>{summaries[section.slug]}</strong> : <small>{section.description}</small>}
            <ChevronRight size={16} aria-hidden="true" />
          </Link>)}
        </div>
      </section>)}
    </div>
  </>;
}
