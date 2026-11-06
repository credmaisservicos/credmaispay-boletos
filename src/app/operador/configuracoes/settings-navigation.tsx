"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ChevronDown, ChevronRight, SlidersHorizontal } from "lucide-react";
import { SETTINGS_GROUPS, SETTINGS_SECTIONS, legacySettingsSection, settingsHref } from "./sections";

export function SettingsNavigation({ canAdmin }: { canAdmin: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const [expanded, setExpanded] = useState(false);
  const sections = SETTINGS_SECTIONS.filter((section) => canAdmin || section.slug === "feriados");
  const active = sections.find((section) => settingsHref(section.slug) === pathname);

  // Keep bookmarked anchors from the former single settings page working.
  useEffect(() => {
    if (pathname !== "/operador/configuracoes") return;
    const section = legacySettingsSection(window.location.hash.slice(1));
    if (section && (canAdmin || section.slug === "feriados")) router.replace(settingsHref(section.slug));
  }, [pathname, router, canAdmin]);

  return <aside className="settings-sidebar">
    <div className="settings-sidebar-title"><SlidersHorizontal size={17} aria-hidden="true" /><strong>Configurações</strong></div>
    <button className="settings-menu-toggle" type="button" aria-expanded={expanded} aria-controls="settings-submenu" onClick={() => setExpanded(!expanded)}>
      <span><small>Configurações</small><strong>{active?.label ?? "Visão geral"}</strong></span>
      <ChevronDown size={18} aria-hidden="true" className={expanded ? "is-expanded" : undefined} />
    </button>
    <nav id="settings-submenu" className={`settings-submenu${expanded ? " is-expanded" : ""}`} aria-label="Seções das configurações">
      {canAdmin && <Link className="settings-menu-link" href="/operador/configuracoes" aria-current={!active && pathname === "/operador/configuracoes" ? "page" : undefined} onClick={() => setExpanded(false)}>Visão geral<ChevronRight size={14} aria-hidden="true" /></Link>}
      {SETTINGS_GROUPS.map((group) => {
        const items = sections.filter((section) => section.group === group);
        if (!items.length) return null;
        return <div className="settings-menu-group" key={group}>
          <p>{group}</p>
          {items.map((section) => <Link key={section.slug} className="settings-menu-link" href={settingsHref(section.slug)} aria-current={pathname === settingsHref(section.slug) ? "page" : undefined} onClick={() => setExpanded(false)}>
            {section.label}<ChevronRight size={14} aria-hidden="true" />
          </Link>)}
        </div>;
      })}
    </nav>
  </aside>;
}
