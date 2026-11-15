"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { ChevronLeft } from "lucide-react";
import { SETTINGS_SECTIONS, legacySettingsSection, settingsHref } from "./sections";

export function SettingsNavigation({ canAdmin }: { canAdmin: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const home = canAdmin ? "/operador/configuracoes" : "/operador/configuracoes/feriados";
  const active = SETTINGS_SECTIONS.find((section) => settingsHref(section.slug) === pathname);

  // Keep bookmarked anchors from the former single settings page working.
  useEffect(() => {
    if (pathname !== "/operador/configuracoes") return;
    const section = legacySettingsSection(window.location.hash.slice(1));
    if (section && (canAdmin || section.slug === "feriados")) router.replace(settingsHref(section.slug));
  }, [pathname, router, canAdmin]);

  if (pathname === home) return null;
  return <nav className="settings-return" aria-label="Navegação das configurações">
    <Link href={home}><ChevronLeft size={16} aria-hidden="true" />Todas as configurações</Link>
    {active && <span aria-current="page">{active.label}</span>}
  </nav>;
}
