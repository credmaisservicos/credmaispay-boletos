import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { requireOperatorPermission } from "@/lib/operator/context";
import { SETTINGS_GROUPS, SETTINGS_SECTIONS, legacySettingsSection, settingsHref } from "./sections";

export default async function OperatorSettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireOperatorPermission("admin");
  const params = await searchParams;
  // Old action redirects and saved links still open the corresponding section.
  const key = typeof params.erro === "string" ? params.erro : Object.keys(params).find((key) => legacySettingsSection(key));
  const section = key ? legacySettingsSection(key) : undefined;
  if (section) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) if (typeof value === "string") query.set(key, value);
    redirect(`${settingsHref(section.slug)}?${query}`);
  }

  return <>
    <div className="page-heading settings-page-heading"><div>
      <p className="eyebrow">Sua plataforma</p>
      <h1>Configurações</h1>
      <p>Tudo no seu lugar. Escolha uma seção para consultar ou ajustar as regras da plataforma.</p>
    </div></div>
    {SETTINGS_GROUPS.map((group) => <section className="settings-overview-group" key={group} aria-labelledby={`settings-group-${group}`}>
      <h2 id={`settings-group-${group}`}>{group}</h2>
      <div className="settings-overview-grid">
        {SETTINGS_SECTIONS.filter((section) => section.group === group).map((section) => <Link className="settings-overview-card" key={section.slug} href={settingsHref(section.slug)}>
          <div><strong>{section.label}</strong><p>{section.description}</p></div>
          <ChevronRight size={18} aria-hidden="true" />
        </Link>)}
      </div>
    </section>)}
  </>;
}
