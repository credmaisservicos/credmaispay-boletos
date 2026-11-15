"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ChevronDown, ChevronRight, Search, SlidersHorizontal } from "lucide-react";
import { SETTINGS_GROUPS, SETTINGS_SECTIONS, legacySettingsSection, settingsHref } from "./sections";

export function SettingsNavigation({ canAdmin }: { canAdmin: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState("");
  const sections = SETTINGS_SECTIONS.filter((section) => canAdmin || section.slug === "feriados");
  const active = sections.find((section) => settingsHref(section.slug) === pathname);
  const normalize = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const matches = sections.filter((section) => normalize(`${section.label} ${section.description} ${section.group} ${section.keywords}`).includes(normalize(query.trim())));
  const closeMenu = () => { setExpanded(false); setQuery(""); };

  // Keep bookmarked anchors from the former single settings page working.
  useEffect(() => {
    if (pathname !== "/operador/configuracoes") return;
    const section = legacySettingsSection(window.location.hash.slice(1));
    if (section && (canAdmin || section.slug === "feriados")) router.replace(settingsHref(section.slug));
  }, [pathname, router, canAdmin]);

  return <aside className="settings-sidebar">
    <div className="settings-navigation-head">
      <div className="settings-sidebar-title"><SlidersHorizontal size={18} aria-hidden="true" /><span><small>Configurações</small><strong>{active?.label ?? "Visão geral"}</strong></span></div>
      <button className="settings-menu-toggle" type="button" aria-expanded={expanded} aria-controls="settings-submenu" onClick={() => setExpanded(!expanded)}>
        <Search size={15} aria-hidden="true" />{expanded ? "Fechar menu" : "Buscar ou trocar seção"}
        <ChevronDown size={18} aria-hidden="true" className={expanded ? "is-expanded" : undefined} />
      </button>
    </div>
    <nav id="settings-submenu" className={`settings-submenu${expanded ? " is-expanded" : ""}`} aria-label="Seções das configurações">
      {canAdmin && <div className="settings-menu-search"><Search size={15} aria-hidden="true" /><input type="search" aria-label="Buscar configuração" placeholder="Buscar configuração…" value={query} onChange={(event) => setQuery(event.target.value)} /></div>}
      {canAdmin && !query.trim() && <Link className="settings-menu-link" href="/operador/configuracoes" aria-current={!active && pathname === "/operador/configuracoes" ? "page" : undefined} onClick={closeMenu}>Visão geral<ChevronRight size={14} aria-hidden="true" /></Link>}
      {query.trim() && <p className="settings-search-result" role="status">{matches.length ? `${matches.length} ${matches.length === 1 ? "seção encontrada" : "seções encontradas"}` : "Nenhuma seção encontrada."}</p>}
      {query.trim() && !matches.length && <button type="button" className="settings-clear-search" onClick={() => setQuery("")}>Limpar busca</button>}
      {SETTINGS_GROUPS.map((group) => {
        const items = matches.filter((section) => section.group === group);
        if (!items.length) return null;
        return <div className="settings-menu-group" key={group}>
          <p>{group}</p>
          {items.map((section) => <Link key={section.slug} className="settings-menu-link" href={settingsHref(section.slug)} aria-current={pathname === settingsHref(section.slug) ? "page" : undefined} onClick={closeMenu}>
            {section.label}<ChevronRight size={14} aria-hidden="true" />
          </Link>)}
        </div>;
      })}
    </nav>
  </aside>;
}
