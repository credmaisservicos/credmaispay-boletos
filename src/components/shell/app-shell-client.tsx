"use client";

import { isSettingsPath, SettingsFrame } from "@/components/chronicle/settings";
import { addRecent, allowedVisit, readNavigationPreferences } from "@/lib/ui/navigation-preferences.mjs";
import Link from "next/link";
import { SearchForm } from "@/components/search-form";
import { usePathname } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore, type MouseEvent, type ReactNode } from "react";
import { CircleHelp, LogOut, Menu, Pin, Search, X, UserRound, LayoutGrid } from "lucide-react";
import { signOut } from "@/app/actions/auth";
import { CredComprasIdentity } from "@/components/credcompras-identity";
import { PendingFeedback } from "@/components/pending-feedback";
import { RealtimeRefresh } from "@/components/realtime-refresh";
import { ThemeToggle } from "@/components/theme-toggle";
import { CommandPalette, type PaletteEntry } from "@/components/shell/command-palette";
import { NavigationCount } from "@/components/shell/navigation-count";
import type { NavCounts } from "@/lib/nav-counts";
import { clearSettingsDrafts } from "@/lib/operator/settings-drafts";
import { ErpModules, ErpStatus, OpenDocuments } from "@/components/erp/erp-chrome";
import { FeedbackPop } from "@/components/erp/feedback-pop";
import { ButtonColors } from "@/components/erp/button-colors";
import { InlineModals } from "@/components/erp/inline-modals";

/** Monochrome CredCompras mark (the "C+" of the logo), drawn in the current text color. */
function BrandMark() {
  return <svg className="brand-mark" viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" rx="11" fill="currentColor" /><path d="M27.5 12.6A10.2 10.2 0 1 0 27.5 27.4" fill="none" stroke="var(--surface, #fff)" strokeWidth="5.6" /><path d="M26.5 16.2v7.6M22.7 20h7.6" stroke="currentColor" strokeWidth="6.4" strokeLinecap="round" /><path d="M26.5 16.2v7.6M22.7 20h7.6" stroke="var(--surface, #fff)" strokeWidth="3.2" strokeLinecap="round" /></svg>;
}

const NAVIGATION_CHANGED = "cmp-navigation-changed";
type NavTab = { href: string; label: string; contextual?: boolean; more?: boolean; description?: string };
export type ShellNavGroup = { label: string; tools?: true; focus?: true; collapsible?: true; items: { href: string; label: string; icon: ReactNode; mobileIcon?: ReactNode; tabs: NavTab[] }[] };
const subscribeNavigation = (change: () => void) => {
  window.addEventListener("storage", change);
  window.addEventListener(NAVIGATION_CHANGED, change);
  return () => { window.removeEventListener("storage", change); window.removeEventListener(NAVIGATION_CHANGED, change); };
};
const readNavigation = (key: string) => { try { return key ? window.localStorage.getItem(key) : null; } catch { return null; } };
const saveNavigation = (key: string, value: ReturnType<typeof readNavigationPreferences>) => {
  try { window.localStorage.setItem(key, JSON.stringify(value)); window.dispatchEvent(new Event(NAVIGATION_CHANGED)); } catch { /* Storage blocked. */ }
};

export function AppShellClient({ children, area, storeName, roleLabel, blocked, notice, counts, topbarTools, storeTour, homeHref, groups, helpGroup, mobileHrefs, realtimeStoreId, navigationKey: key }: {
  children: ReactNode;
  area: "operator" | "store";
  storeName?: string;
  roleLabel: string;
  blocked: boolean;
  notice?: string | null;
  counts?: Promise<NavCounts>;
  topbarTools?: ReactNode;
  storeTour?: ReactNode;
  homeHref: string;
  groups: ShellNavGroup[];
  helpGroup: ShellNavGroup | null;
  mobileHrefs: string[];
  realtimeStoreId?: string;
  navigationKey: string;
}) {
  const pathname = usePathname();
  // Mobile: the sidebar becomes a drawer opened from the top bar or the bottom bar.
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileViewport, setMobileViewport] = useState(false);
  const sidebarRef = useRef<HTMLElement>(null);
  const menuTriggerRef = useRef<HTMLButtonElement | null>(null);
  // Phones: the module tab bar scrolls sideways; keep the open tab in view.
  const tabBarRef = useRef<HTMLElement>(null);
  const storeSearchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (area !== "store" || blocked) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey || target?.closest("input, textarea, select, [contenteditable]") || document.querySelector("dialog[open], [aria-modal=true]")) return;
      if (storeSearchRef.current?.offsetParent) { event.preventDefault(); storeSearchRef.current.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [area, blocked]);
  useEffect(() => { tabBarRef.current?.querySelector("[aria-current=page]")?.scrollIntoView({ block: "nearest", inline: "center" }); }, [pathname]);
  useEffect(() => {
    const query = window.matchMedia("(max-width: 850px)");
    const update = () => setMobileViewport(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  const openMenu = (event: MouseEvent<HTMLButtonElement>) => {
    menuTriggerRef.current = event.currentTarget;
    setMenuOpen(true);
  };
  const closeMenu = useCallback(() => {
    setMenuOpen(false);
  }, []);
  useEffect(() => {
    if (!menuOpen) {
      // Restore focus after React has removed inert from the controls behind the drawer.
      menuTriggerRef.current?.focus();
      menuTriggerRef.current = null;
      return;
    }
    if (!mobileViewport) return;
    const sidebar = sidebarRef.current;
    sidebar?.querySelector<HTMLButtonElement>(".sidebar-close")?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeMenu();
        return;
      }
      if (event.key !== "Tab" || !sidebar) return;
      const focusable = [...sidebar.querySelectorAll<HTMLElement>('a[href], summary, button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
        .filter((element) => element.offsetParent !== null);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [menuOpen, mobileViewport, closeMenu]);
  const routeGroups = helpGroup ? [...groups, helpGroup] : groups;
  const storeHelpHref = `/loja/ajuda?tela=${encodeURIComponent(pathname)}`;
  const paletteEntries: PaletteEntry[] = !blocked
    ? [...routeGroups.flatMap((group) => group.items.flatMap((item) => item.tabs.map((tab) => ({ href: tab.href, label: tab.label, group: group.label, moduleLabel: item.label, description: tab.description })))),
      ...(area === "store" ? [{ href: "/loja/modulos", label: "Todos os módulos", group: "Minha loja", description: "Veja as ferramentas disponíveis para esta unidade." }]
        : [{ href: "/operador/conta", label: "Minha conta", group: "Ajustes", description: "Configure a senha, os acessos e a verificação em duas etapas." }])]
      .filter((entry, index, entries) => entries.findIndex(({ href }) => href === entry.href) === index)
    : [];
  const screenPaths = paletteEntries.map(({ href }) => href);
  const saved = useSyncExternalStore(subscribeNavigation, () => readNavigation(key), () => null);
  const preferences = readNavigationPreferences(saved, screenPaths, area);
  const visit = allowedVisit(pathname, screenPaths, area);
  const allowedScreens = screenPaths.join("\n");
  useEffect(() => {
    if (!key || !visit) return;
    const previous = readNavigationPreferences(readNavigation(key), allowedScreens.split("\n"), area);
    if (previous.recent[0] !== visit) saveNavigation(key, { ...previous, recent: addRecent(previous.recent, visit) });
  }, [key, visit, allowedScreens, area]);
  const togglePin = (href: string) => {
    if (!key || !screenPaths.includes(href)) return;
    const previous = readNavigationPreferences(readNavigation(key), screenPaths, area);
    const pinned = previous.pinned.includes(href) ? previous.pinned.filter((item: string) => item !== href) : [...previous.pinned, href];
    saveNavigation(key, { ...previous, pinned });
  };
  const pinnedEntries = preferences.pinned.flatMap((href: string) => paletteEntries.filter((item) => item.href === href));
  const recentEntries = preferences.recent.flatMap((href: string): PaletteEntry[] => {
    const exact = paletteEntries.find((item) => item.href === href);
    if (exact) return [exact];
    const record = paletteEntries.find((item) => href.startsWith(`${item.href}/`) && item.href !== "/loja");
    if (!record) return [];
    const [, , section, id, sale] = href.split("/");
    const label = sale ? "Venda" : ({ solicitacoes: "Solicitação", clientes: "Cliente", lojas: "Loja", suporte: "Chamado" } as Record<string, string>)[section];
    return [{ href, label: `${label} · ${id.slice(-8)}`, group: record.group, description: "Reabra o registro que você visitou." }];
  });
  const badge = (...paths: string[]) => counts ? <NavigationCount counts={counts} paths={paths} /> : null;
  const isActive = (href: string) => pathname === href || (href !== "/loja" && pathname.startsWith(`${href}/`)) || (pathname.startsWith("/crediario/carnes/") && (href === "/operador/cobrancas" || href === "/loja/solicitacoes"));
  // The open module and its tab: the longest matching tab wins (/operador/cobrancas/lembretes over /operador/cobrancas).
  const current = routeGroups.flatMap((group) => group.items).flatMap((item) => item.tabs.filter((tab) => isActive(tab.href)).map((tab) => ({ item, tab })))
    .sort((x, y) => y.tab.href.length - x.tab.href.length)[0];
  const currentGroup = routeGroups.find((group) => current && group.items.some((item) => item === current.item));
  const tabs = mobileHrefs.flatMap((href) => groups.flatMap((group) => group.items.filter((item) => item.href === href)));
  const moreIsCurrent = current && !tabs.includes(current.item);
  const visibleTabs = current?.item.tabs.filter((tab) => (!tab.contextual && !tab.more) || tab === current.tab) ?? [];

  const settings = area === "store" && current?.item.label === "Configurações" && pathname === current.tab.href
    ? { tabs: visibleTabs.map(tab => ({ ...tab, badge: badge(tab.href) })), current: current.tab.href }
    : area === "store" && isSettingsPath(pathname)
      ? { tabs: [], current: pathname }
      : null;

  // Store module pages carry their title in the top bar (one bar, as in the approved mockup); detail pages keep their own heading.
  const barTitle = pathname === "/loja/solicitacoes/nova" || Boolean(current && pathname === current.tab.href);
  const title = settings ? "Configurações" : ({ "/loja/solicitacoes/nova": "Nova solicitação", "/loja/modulos": "Todos os módulos", "/loja/ajuda": "Ajuda", "/loja/conta": "Minha conta", "/loja/busca": "Buscar", "/operador/conta": "Minha conta", "/operador/notificacoes": "Notificações", "/operador/busca": "Buscar" } as Record<string, string>)[pathname]
      ?? (pathname.startsWith("/operador/configuracoes") ? "Configurações" : pathname.startsWith("/operador/cpf/") ? "Ficha do cliente" : pathname.startsWith("/operador/renegociacoes/") ? "Renegociação" : undefined)
      ?? current?.tab.label ?? current?.item.label ?? (area === "operator" ? "Painel do operador" : storeName ?? "Área da loja");

  // Desktop store: ERP module bar in the top bar, open screens and a status bar; phones keep the drawer and the tab bar.
  const erp = area === "store" && !blocked;
  // ERP modules: the daily entries stay direct links, except the sales screens, which share one "Vendas" menu.
  const SALES = ["/loja/solicitacoes", "/loja/fichas", "/loja/pre-aprovados"];
  const erpGroups = routeGroups.flatMap((group) => group.label !== "Dia a dia" ? [group]
    : group.items.flatMap((item, index) => SALES.includes(item.href)
      ? (group.items.findIndex((entry) => SALES.includes(entry.href)) === index ? [{ label: "Vendas", items: group.items.filter((entry) => SALES.includes(entry.href)) }] : [])
      : [{ label: item.label, items: [item] }]));
  const erpTrail = [erpGroups.find((group) => current && group.items.includes(current.item))?.label ?? currentGroup?.label, current?.item.label, current?.tab.label].filter((part, index, all): part is string => Boolean(part) && all.indexOf(part) === index);

  return <div className={`dashboard-shell${area === "store" || area === "operator" ? " orbyn-panel" : ""}${area === "store" ? " store-shell" : area === "operator" ? " operator-shell" : ""}${erp ? " erp-shell" : ""}${menuOpen ? " menu-open" : ""}`} data-bar-title={barTitle ? "" : undefined}>
    <PendingFeedback />
    <a href="#conteudo" className="skip-link">Pular para o conteúdo</a>
    <div className="dashboard-frame">
      {menuOpen && <button type="button" className="sidebar-overlay" aria-label="Fechar menu" onClick={closeMenu} />}
      <aside id="app-navigation" ref={sidebarRef} className={`app-sidebar${menuOpen ? " is-open" : ""}`} inert={mobileViewport && !menuOpen} role={mobileViewport && menuOpen ? "dialog" : undefined} aria-modal={mobileViewport && menuOpen ? true : undefined} aria-label={mobileViewport && menuOpen ? "Menu de navegação" : undefined} onClick={(event) => { if ((event.target as HTMLElement).closest("a")) closeMenu(); }}>
        <button type="button" className="sidebar-close" aria-label="Fechar menu" onClick={closeMenu}><X size={20} /></button>
        <Link href={homeHref} className="sidebar-brand" aria-label={area === "store" ? "CredCompras, início" : "CredCompras, início"}>
          {area === "store" ? <CredComprasIdentity /> : <><BrandMark /><span className="brand-word" aria-hidden="true">cred<b>mais</b>pay</span></>}
        </Link>
        <div className="sidebar-workspace">
          <span className="workspace-avatar">{area === "operator" ? "CP" : (storeName ?? "L").slice(0, 1).toUpperCase()}</span>
          <span className="workspace-copy"><strong>{area === "operator" ? "CredCompras" : storeName ?? "Loja"}</strong><small>{area === "operator" ? "Painel de opera\u00e7\u00e3o" : "Unidade cadastrada"}</small></span>
        </div>
        <nav className="sidebar-nav" data-network={groups.some((group) => group.focus) || undefined} aria-label={area === "operator" ? "Navega\u00e7\u00e3o do operador" : "Navega\u00e7\u00e3o da loja"}>
          {pinnedEntries.length > 0 && <div className="grid gap-px"><span className="sidebar-group-label">Fixados</span>{pinnedEntries.map((item) => <div key={item.href} className="sidebar-tool-row">
            <Link href={item.href} className="rail-button" aria-current={pathname === item.href ? "page" : undefined}><Pin size={16} aria-hidden /><span>{item.label}</span></Link>
            <button type="button" className="sidebar-tool-pin" aria-label={`Desafixar ${item.label}`} onClick={() => togglePin(item.href)}><X size={14} aria-hidden /></button>
          </div>)}</div>}
          {(pathname.startsWith("/unidades") && groups.some((group) => group.focus) ? groups.filter((group) => group.focus)
            // Inside a store, the network administrator needs only the way back to the administration.
            : groups.map((group) => group.focus ? { ...group, items: group.items.slice(0, 1) } : group)).map((group) => {
            const items = group.items.map((item) => {
              const { href, label, icon, tabs: itemTabs } = item;
              const active = current?.item === item;
              const countPaths = itemTabs[0]?.href === "/operador/caixa" ? ["/operador/caixa"] : itemTabs.map((tab) => tab.href);
              const link = <Link key={href} href={href} className="rail-button" title={label} aria-current={active ? "page" : undefined}>{icon}<span>{label}</span>{badge(...countPaths)}</Link>;
              const pinned = preferences.pinned.includes(href);
              return group.tools && key ? <div key={href} className="sidebar-tool-row">{link}<button type="button" className="sidebar-tool-pin" aria-label={`${pinned ? "Desafixar" : "Fixar"} ${label}`} aria-pressed={pinned} onClick={() => togglePin(href)}><Pin size={14} aria-hidden /></button></div> : link;
            });
            if (!group.tools && !group.collapsible) return <div key={group.label} className="grid gap-px"><span className="sidebar-group-label">{group.label}</span>{items}</div>;
            const open = group.label === currentGroup?.label || (group.tools && pathname === "/loja/modulos");
            return <details key={`${group.label}:${open}`} className="sidebar-fold" open={open}>
              <summary className="sidebar-group-label"><span>{group.label}</span>{badge(...group.items.flatMap((item) => item.tabs.map((tab) => tab.href)))}</summary>
              <div className="grid gap-px">{items}
                {area === "store" && group.tools && <Link href="/loja/modulos" className="rail-button" aria-current={pathname === "/loja/modulos" ? "page" : undefined}><LayoutGrid size={16} aria-hidden /><span>Todos os módulos</span></Link>}</div>
            </details>;
          })}
          <span className="rail-spacer" />
        </nav>
        {area === "store" && <div className="store-sidebar-tools"><ThemeToggle className="store-theme-picker" systemLabel="Automático" showChevron /></div>}
        {(area === "operator" || blocked) && <Link href={area === "operator" ? "/operador/conta" : "/loja/conta"} className="sidebar-account" aria-current={pathname.endsWith("/conta") ? "page" : undefined}><span className="sidebar-account-avatar">{roleLabel.slice(0, 1)}</span><span><strong>{roleLabel}</strong><small>Minha conta</small></span></Link>}
        <form action={signOut} onSubmit={clearSettingsDrafts} className="sidebar-signout"><button type="submit" className="rail-button"><LogOut size={16} /><span>Sair</span></button></form>
      </aside>
        <div className="dashboard-main" inert={mobileViewport && menuOpen}>
        <header className="topbar">
          <button type="button" className="mobile-menu-button" aria-label="Abrir menu" aria-controls="app-navigation" aria-expanded={menuOpen} onClick={openMenu}><Menu size={22} /></button>
          {area === "operator" && <Link href={homeHref} className="mobile-brand" aria-label="CredCompras, início"><BrandMark /><span className="brand-word" aria-hidden="true">cred<b>mais</b>pay</span></Link>}
          {erp && <Link href={homeHref} className="erp-brand" aria-label="CredCompras, início"><BrandMark /><span>CredCompras</span></Link>}
          {erp && <ErpModules groups={erpGroups} pathname={pathname} root="/loja" badge={(paths) => badge(...paths)} />}
          <div className="topbar-brand"><span className="topbar-caption">{area === "store" ? "CredCompras" : "CredCompras"}</span><span className="topbar-divider" /><strong suppressHydrationWarning>{title}</strong>{area === "store" && storeName && <span className="topbar-context" title={storeName}>{storeName}</span>}</div>
          <div className="topbar-actions">{topbarTools}
            {area === "store" && !blocked && <SearchForm to="/loja/busca" role="search" className="topbar-search store-topbar-search"><Search size={14} aria-hidden /><label className="screen-reader-only" htmlFor="store-search">Buscar cliente, protocolo ou venda</label><input ref={storeSearchRef} id="store-search" name="q" type="search" placeholder="Cliente, protocolo ou venda" minLength={2} maxLength={100} /></SearchForm>}{paletteEntries.length > 0 && <CommandPalette entries={paletteEntries} pinned={pinnedEntries} recent={recentEntries} onTogglePin={key ? togglePin : undefined} area={area} />}<RealtimeRefresh area={area} storeId={realtimeStoreId} />{area === "store" && <Link href="/loja/conta" className="store-account-button" aria-label="Minha conta"><UserRound size={20} /></Link>}<form action={signOut} onSubmit={clearSettingsDrafts} className="topbar-signout"><button className="button-secondary" type="submit"><LogOut size={14} /> Sair</button></form></div>
        </header>
        {erp && <OpenDocuments pathname={pathname} fallbackLabel={title} storageKey="cc-store-open-documents" />}
        {notice && <p className="platform-notice" role="status">{notice}</p>}
        <main id="conteudo" tabIndex={-1}>
          {!settings && current && visibleTabs.length > 1 && (area === "store" ? pathname === current.tab.href : !pathname.startsWith("/operador/configuracoes")) && <>
            <nav ref={tabBarRef} className="module-tabs" aria-label={current.item.label}>
              {visibleTabs.map((tab) => <Link key={tab.href} href={tab.href} aria-current={tab === current.tab ? "page" : undefined}>{tab.label}{badge(tab.href)}</Link>)}
            </nav>
            {area !== "store" && current.tab.description && <p className="module-purpose">{current.tab.description}</p>}
          </>}
          {settings ? <SettingsFrame {...settings}>{children}</SettingsFrame> : children}
          {area === "store" && !blocked && currentGroup !== helpGroup && <Link href={storeHelpHref} className="store-help-fab" aria-label="Ajuda"><CircleHelp size={20} aria-hidden /><span>Ajuda</span></Link>}
          {storeTour}
        </main>
        <Suspense fallback={null}><FeedbackPop /></Suspense><InlineModals /><ButtonColors />
        {erp && <ErpStatus trail={erpTrail} company={storeName ?? "Loja"} user={roleLabel} area="Loja" />}
      </div>
      {tabs.length > 0 && <nav className="mobile-tabbar" aria-label="Atalhos" inert={mobileViewport && menuOpen} style={{ gridTemplateColumns: `repeat(${tabs.length + 1}, minmax(0, 1fr))` }}>
        {tabs.map((item) => {
          const { href, label, mobileIcon, tabs: moduleTabs } = item;
          const active = moduleTabs.some((tab) => tab === current?.tab) ? "page" : undefined;
          return <Link key={href} href={href} aria-current={active}><i className="tab-icon" aria-hidden="true">{mobileIcon}</i><span>{label}</span>{area === "store" && badge(href)}</Link>;
        })}
        <button type="button" onClick={openMenu} aria-controls="app-navigation" aria-expanded={menuOpen} aria-current={moreIsCurrent ? "location" : undefined}><i className="tab-icon" aria-hidden="true"><Menu size={20} /></i><span>Mais</span></button>
      </nav>}
    </div>
  </div>;
}
