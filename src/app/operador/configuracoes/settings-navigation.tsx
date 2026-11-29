"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { ChevronLeft } from "lucide-react";
import { SETTINGS_SECTIONS, legacySettingsSection, settingsHref } from "./sections";

/** Keeps old links and focus working; the breadcrumb shows only when there is no settings menu (non-admins). */
export function SettingsNavigation({ canAdmin, withMenu = false }: { canAdmin: boolean; withMenu?: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const home = canAdmin ? "/operador/configuracoes" : "/operador/configuracoes/feriados";
  const active = SETTINGS_SECTIONS.find((section) => settingsHref(section.slug) === pathname);
  const previousPath = useRef(pathname);

  // Keep bookmarked anchors from the former single settings page working.
  useEffect(() => {
    if (pathname !== "/operador/configuracoes") return;
    const section = legacySettingsSection(window.location.hash.slice(1));
    if (section && (canAdmin || section.slug === "feriados")) router.replace(settingsHref(section.slug));
  }, [pathname, router, canAdmin]);

  useEffect(() => {
    const changed = previousPath.current !== pathname;
    previousPath.current = pathname;
    if (changed && active) document.querySelector<HTMLElement>(".settings-page-heading h1[tabindex='-1']")?.focus();
  }, [pathname, active]);

  if (withMenu || pathname === home) return null;
  return <nav className="settings-return" aria-label="Navegação das configurações">
    <Link href={home}><ChevronLeft size={16} aria-hidden="true" />Todas as configurações</Link>
    {active && <span aria-current="page">{active.label}</span>}
  </nav>;
}
