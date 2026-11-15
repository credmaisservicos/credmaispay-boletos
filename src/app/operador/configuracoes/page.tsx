import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronRight, Search } from "lucide-react";
import { requireOperatorPermission } from "@/lib/operator/context";
import { SETTINGS_GROUPS, findSettings, legacySettingsSection, settingsHref } from "./sections";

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

  const query = typeof params.q === "string" ? params.q.trim() : "";
  const matches = findSettings(query);
  return <>
    <div className="page-heading settings-page-heading"><div>
      <h1>Configurações</h1>
      <p>Encontre o que quer mudar. Abra uma opção para conferir os valores antes de salvar.</p>
    </div></div>
    <div className="settings-index-search">
      <label htmlFor="settings-search">O que você quer configurar?</label>
      <form className="settings-index-search-row" action="/operador/configuracoes" method="get" role="search">
        <input id="settings-search" type="search" name="q" defaultValue={query} placeholder="Ex.: parcelas, cobrança, WhatsApp" />
        <button className="button-primary" type="submit"><Search size={16} aria-hidden="true" />Buscar</button>
        {query && <Link href="/operador/configuracoes" className="settings-clear-link">Limpar</Link>}
      </form>
    </div>
    <p className="settings-search-status" role="status">{query ? `${matches.length} ${matches.length === 1 ? "opção encontrada" : "opções encontradas"}.` : "Escolha uma área abaixo ou busque pelo nome da opção."}</p>
    {matches.length ? <div className="settings-category-grid">
      {SETTINGS_GROUPS.map((group) => {
        const items = matches.filter((section) => section.group === group.label);
        if (!items.length) return null;
        return <details className="settings-category-card" key={group.label} open={Boolean(query)}>
          <summary className="settings-category-summary">
            <span><strong>{group.label}</strong><small>{group.description}</small></span>
            <span className="settings-category-count">{items.length} {items.length === 1 ? "opção" : "opções"}</span>
            <ChevronRight size={17} aria-hidden="true" />
          </summary>
          <ul className="settings-category-list">
            {items.map((item) => <li key={item.slug}><Link href={settingsHref(item.slug)} className="settings-category-link">
              <span><strong>{item.label}</strong><small>{item.description}</small></span><ChevronRight size={17} aria-hidden="true" />
            </Link></li>)}
          </ul>
        </details>;
      })}
    </div> : <div className="settings-empty-result"><strong>Nenhuma opção encontrada.</strong><p>Tente outro termo, como “taxa”, “horário” ou “documentos”.</p></div>}
  </>;
}
