"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { ChevronLeft, Search } from "lucide-react";
import { SETTINGS_GROUPS, findSettings, settingsHref, type SettingsSection } from "./sections";

/**
 * Settings menu: every section grouped, with its current value, always beside the open section.
 * On small screens it is the index page itself; inside a section it collapses to a back link.
 */
export function SettingsSidebar({ summaries }: { summaries: Partial<Record<SettingsSection, string>> }) {
  const pathname = usePathname();
  const [query, setQuery] = useState("");
  const matches = findSettings(query);
  const onIndex = pathname === "/operador/configuracoes";
  return <aside className={`settings-sidebar${onIndex ? " is-index" : ""}`} aria-label="Seções das configurações">
    {!onIndex && <Link className="settings-sidebar-back" href="/operador/configuracoes"><ChevronLeft size={16} aria-hidden="true" />Todas as configurações</Link>}
    <div className="settings-sidebar-panel">
      <label className="settings-sidebar-search"><Search size={15} aria-hidden="true" /><span className="screen-reader-only">Buscar configuração</span>
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} maxLength={120} placeholder="Buscar configuração" autoComplete="off" />
      </label>
      {matches.length === 0 && <p className="settings-sidebar-empty" role="status">Nenhuma opção encontrada.</p>}
      <nav aria-label="Configurações">
        {SETTINGS_GROUPS.map((group) => {
          const items = matches.filter((section) => section.group === group.label);
          if (!items.length) return null;
          return <section key={group.label} className="settings-sidebar-group">
            <h2>{group.label}</h2>
            <ul>{items.map((item) => {
              const href = settingsHref(item.slug);
              const current = pathname === href;
              return <li key={item.slug}><Link href={href} aria-current={current ? "page" : undefined} className={current ? "is-on" : undefined}>
                <span>{item.label}</span>{summaries[item.slug] && <small>{summaries[item.slug]}</small>}
              </Link></li>;
            })}</ul>
          </section>;
        })}
      </nav>
    </div>
  </aside>;
}
