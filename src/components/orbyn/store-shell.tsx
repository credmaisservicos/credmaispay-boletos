"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, useSyncExternalStore, type ComponentProps } from "react";
import { Pin } from "lucide-react";
import type { AppShellClient } from "@/components/shell/app-shell-client";
import { CommandPalette } from "@/components/shell/command-palette";
import { isSettingsPath, SettingsFrame } from "@/components/chronicle/settings";
import { NavigationCount } from "@/components/shell/navigation-count";
import { RealtimeRefresh } from "@/components/realtime-refresh";
import { PendingFeedback } from "@/components/pending-feedback";
import { FeedbackPop } from "@/components/erp/feedback-pop";
import { InlineModals } from "@/components/erp/inline-modals";
import { addRecent, allowedVisit, readNavigationPreferences } from "@/lib/ui/navigation-preferences.mjs";
import { OrbynPanelShell } from "./panel-shell";

const changed = "cmp-navigation-changed";
function subscribe(callback: () => void) {
  window.addEventListener("storage", callback); window.addEventListener(changed, callback);
  return () => { window.removeEventListener("storage", callback); window.removeEventListener(changed, callback); };
}
function read(key: string) { try { return key ? localStorage.getItem(key) : null; } catch { return null; } }
function save(key: string, value: ReturnType<typeof readNavigationPreferences>) {
  try { localStorage.setItem(key, JSON.stringify(value)); window.dispatchEvent(new Event(changed)); } catch { /* Navigation remains usable without storage. */ }
}

export function OrbynStoreShell({ children, area, storeName, roleLabel, blocked, notice, counts, topbarTools, storeTour, homeHref, groups, helpGroup, mobileHrefs, realtimeStoreId, navigationKey: key }: ComponentProps<typeof AppShellClient>) {
  const pathname = usePathname();
  const routeGroups = helpGroup ? [...groups, helpGroup] : groups;
  const entries = blocked ? [] : routeGroups.flatMap(group => group.items.flatMap(item => item.tabs.map(tab => ({ href: tab.href, label: tab.label, group: group.label, moduleLabel: item.label, description: tab.description }))))
    .filter((item, index, all) => all.findIndex(entry => entry.href === item.href) === index);
  const screenPaths = entries.map(item => item.href);
  const saved = useSyncExternalStore(subscribe, () => read(key), () => null);
  const preferences = readNavigationPreferences(saved, screenPaths, area);
  const visit = allowedVisit(pathname, screenPaths, area);
  const allowed = screenPaths.join("\n");
  useEffect(() => {
    if (!key || !visit) return;
    const previous = readNavigationPreferences(read(key), allowed.split("\n"), area);
    if (previous.recent[0] !== visit) save(key, { ...previous, recent: addRecent(previous.recent, visit) });
  }, [key, visit, allowed, area]);
  const togglePin = (href: string) => {
    if (key && screenPaths.includes(href)) save(key, { ...preferences, pinned: preferences.pinned.includes(href) ? preferences.pinned.filter(item => item !== href) : [...preferences.pinned, href] });
  };
  const pinned = preferences.pinned.flatMap(href => entries.filter(item => item.href === href));
  const recent = preferences.recent.flatMap(href => {
    const exact = entries.find(item => item.href === href);
    if (exact) return [exact];
    const record = entries.find(item => item.href !== "/loja" && href.startsWith(`${item.href}/`));
    if (!record) return [];
    const [, , section, id, sale] = href.split("/");
    const label = sale ? "Venda" : ({ solicitacoes: "Solicitação", clientes: "Cliente", lojas: "Loja", suporte: "Chamado" } as Record<string, string>)[section] ?? "Registro";
    return [{ ...record, href, label: `${label} · ${id.slice(-8)}`, description: "Reabra o registro que você visitou." }];
  });
  const current = routeGroups.flatMap(group => group.items.flatMap(item => item.tabs.filter(tab => pathname === tab.href || (tab.href !== "/loja" && pathname.startsWith(`${tab.href}/`))).map(tab => ({ item, tab }))))
    .sort((a, b) => b.tab.href.length - a.tab.href.length)[0];
  const tabs = current?.item.tabs.filter(tab => (!tab.contextual && !tab.more) || tab === current.tab) ?? [];
  const settings = area === "store" && isSettingsPath(pathname);
  const visibleGroups = pathname.startsWith("/unidades") && groups.some(group => group.focus)
    ? groups.filter(group => group.focus)
    : routeGroups.map(group => group.focus ? { ...group, items: group.items.slice(0, 1) } : group);
  const navGroups = visibleGroups.map(group => ({ label: group.label, items: group.items.map(item => ({
    href: item.href, label: item.label, icon: item.icon, countPaths: item.tabs.map(tab => tab.href),
    also: item.tabs.map(tab => tab.href), children: item.tabs.filter(tab => !tab.contextual).map(({ href, label }) => ({ href, label })),
  })) }));
  return <OrbynPanelShell area={area} groups={navGroups} homeHref={homeHref} accountHref={area === "store" ? "/loja/conta" : "/operador/conta"} userName={storeName ?? "CredCompras"} roleLabel={roleLabel} counts={counts} mobileHrefs={mobileHrefs}
    tools={<>{topbarTools}{entries.length > 0 && <CommandPalette entries={entries} pinned={pinned} recent={recent} onTogglePin={key ? togglePin : undefined} area={area} label="Buscar…" />}<RealtimeRefresh area={area} storeId={realtimeStoreId} /></>}
    navigationTools={pinned.length > 0 && <div className="ob-nav-group"><span className="ob-group-label">Fixados</span>{pinned.map(item => <Link key={item.href} href={item.href} className="ob-nav-link"><Pin size={16} /><span>{item.label}</span></Link>)}</div>}
    notices={notice && <p className="platform-notice" role="status">{notice}</p>}
    tabs={!settings && current && pathname === current.tab.href && tabs.length > 1 && <nav className="ob-section-tabs" aria-label={current.item.label}>{tabs.map(tab => <Link key={tab.href} href={tab.href} aria-current={pathname === tab.href ? "page" : undefined}>{tab.label}{counts && <NavigationCount counts={counts} paths={[tab.href]} />}</Link>)}</nav>}>
    <PendingFeedback />
    {settings ? <SettingsFrame tabs={tabs} current={pathname}>{children}</SettingsFrame> : children}
    {storeTour}
    <Suspense fallback={null}><FeedbackPop /></Suspense><InlineModals />
  </OrbynPanelShell>;
}
