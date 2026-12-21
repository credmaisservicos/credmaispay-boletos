"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, use, useRef, useSyncExternalStore, type ReactNode } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, CircleHelp, LogOut, Menu, UserRound, X } from "lucide-react";
import { signOut } from "@/app/actions/auth";
import { AdminSearch } from "@/components/operator/admin-search";
import { AdminRealtime } from "@/components/operator/admin-realtime";
import type { NavCounts } from "@/lib/nav-counts";
import { SETTINGS_SECTIONS, settingsHref } from "@/app/operador/configuracoes/sections";
import { FeedbackPop } from "@/components/erp/feedback-pop";
import { ButtonColors } from "@/components/erp/button-colors";
import { InlineModals } from "@/components/erp/inline-modals";

export type AdminNavTab = { href: string; label: string; contextual?: boolean; more?: boolean; description?: string };
export type AdminNavItem = { href: string; label: string; icon: ReactNode; tabs: AdminNavTab[]; more?: boolean };
export type AdminNavGroup = { label: string; collapsible?: boolean; tools?: boolean; items: AdminNavItem[] };

function matchesPath(pathname: string, href: string) {
  return pathname === href || (href !== "/operador" && pathname.startsWith(`${href}/`));
}

function AdminCount({ counts, paths }: { counts: Promise<NavCounts>; paths: string[] }) {
  const values = use(counts);
  const total = paths.reduce((sum, path) => sum + (values[path] ?? 0), 0);
  return total > 0 ? <span className="admin-count" aria-label={`${total} pendente(s)`}>{total > 99 ? "99+" : total}</span> : null;
}

function AdminNavigation({ groups, pathname, counts, closeMenu }: { groups: AdminNavGroup[]; pathname: string; counts: Promise<NavCounts>; closeMenu?: () => void }) {
  const link = (item: AdminNavItem) => {
    const active = item.tabs.some((tab) => matchesPath(pathname, tab.href));
    const countPaths = item.tabs[0]?.href === "/operador/caixa" ? ["/operador/caixa"] : item.tabs.map((tab) => tab.href);
    return <Link key={item.href} href={item.href} className="admin-nav-link" aria-current={active ? "page" : undefined} title={item.label} onClick={closeMenu}>
      <span className="admin-nav-icon" aria-hidden="true">{item.icon}</span>
      <span className="admin-nav-label">{item.label}</span>
      <Suspense fallback={null}><AdminCount counts={counts} paths={countPaths} /></Suspense>
    </Link>;
  };
  return <nav className="admin-nav" aria-label="Navegação administrativa">
    {groups.map((group) => {
      const activeGroup = group.items.some((item) => item.tabs.some((tab) => matchesPath(pathname, tab.href)));
      const main = group.items.filter((item) => !item.more);
      const extra = group.items.filter((item) => item.more);
      const links = <>
        {main.map(link)}
        {extra.length > 0 && <details className="admin-nav-more" open={extra.some((item) => item.tabs.some((tab) => matchesPath(pathname, tab.href)))}>
          <summary><ChevronDown size={15} aria-hidden="true" /><span className="admin-nav-label">Mais ({extra.length})</span></summary>
          {extra.map(link)}
        </details>}
      </>;

      if (group.collapsible || group.tools) return <details className="admin-nav-disclosure" key={group.label} open={activeGroup}>
        <summary><span>{group.label}</span><ChevronDown size={15} aria-hidden="true" /></summary>
        <div className="admin-nav-items">{links}</div>
      </details>;

      return <section className="admin-nav-section" key={group.label} aria-label={group.label}>
        <h2>{group.label}</h2>
        <div className="admin-nav-items">{links}</div>
      </section>;
    })}
  </nav>;
}

const COLLAPSED_KEY = "cc-admin-sidebar-collapsed";
// The collapsed sidebar is a per-browser preference; memory keeps it working when storage is blocked.
const collapsedListeners = new Set<() => void>();
let collapsedMemory: boolean | null = null;
function readCollapsed() {
  if (collapsedMemory !== null) return collapsedMemory;
  try { return localStorage.getItem(COLLAPSED_KEY) === "1"; } catch { return false; }
}
function subscribeCollapsed(listener: () => void) { collapsedListeners.add(listener); return () => { collapsedListeners.delete(listener); }; }
function setCollapsedPreference(value: boolean) {
  collapsedMemory = value;
  try { localStorage.setItem(COLLAPSED_KEY, value ? "1" : "0"); } catch { /* kept only for this page */ }
  collapsedListeners.forEach((listener) => listener());
}

export function AdminShell({ children, groups, counts, roleLabel, notice, tools }: {
  children: ReactNode;
  groups: AdminNavGroup[];
  counts: Promise<NavCounts>;
  roleLabel: string;
  notice?: string | null;
  tools?: ReactNode;
}) {
  const pathname = usePathname();
  const mobileNavigation = useRef<HTMLDialogElement>(null);
  const collapsed = useSyncExternalStore(subscribeCollapsed, readCollapsed, () => false);
  const toggleCollapsed = () => setCollapsedPreference(!collapsed);
  const routes = groups.flatMap((group) => group.items.flatMap((item) => item.tabs.map((tab) => ({ group, item, tab }))));
  const current = routes.filter(({ tab }) => matchesPath(pathname, tab.href)).sort((a, b) => b.tab.href.length - a.tab.href.length)[0];
  const open = (tab: AdminNavTab) => tab.href === pathname;
  const tabs = current?.item.tabs.filter((tab) => (!tab.contextual && !tab.more) || open(tab)) ?? [];
  const moreTabs = current?.item.tabs.filter((tab) => tab.more && !open(tab)) ?? [];
  const settingsSection = pathname.startsWith("/operador/configuracoes/");
  const setting = settingsSection ? SETTINGS_SECTIONS.filter((section) => matchesPath(pathname, settingsHref(section.slug))).sort((a, b) => b.slug.length - a.slug.length)[0] : undefined;
  const area = setting ? "Ajustes" : current?.group.label ?? "Operação";
  const page = setting?.label ?? (current && current.tab.label !== current.item.label ? `${current.item.label} · ${current.tab.label}` : current?.item.label) ?? "Painel do Operador";

  return <div className={`admin-console operator-shell erp-shell op-shell${collapsed ? " is-collapsed" : ""}`}>
    <a href="#conteudo" className="admin-skip-link">Pular para o conteúdo</a>
    <aside className="op-sidebar" aria-label="Menu do operador">
      <Link className="op-brand" href="/operador/caixa" aria-label="CredCompras, início">
        <Image className="op-brand-mark" src="/brand/credcompras-192.png" alt="" width={34} height={34} />
        <span className="op-brand-text"><strong>CredCompras</strong><small>Painel do Operador</small></span>
      </Link>
      <AdminNavigation groups={groups} pathname={pathname} counts={counts} />
      <div className="op-sidebar-foot">
        <Link href="/operador/conta" className="op-account" title="Minha conta"><span className="op-avatar"><UserRound size={15} aria-hidden="true" /></span><span className="op-account-text"><strong>{roleLabel}</strong><small>Minha conta</small></span></Link>
        <form action={signOut} className="op-signout"><button type="submit" className="op-foot-button" aria-label="Sair" title="Sair"><LogOut size={15} aria-hidden="true" /></button></form>
        <button type="button" className="op-foot-button" onClick={toggleCollapsed} aria-label={collapsed ? "Expandir menu" : "Recolher menu"} aria-pressed={collapsed} title={collapsed ? "Expandir menu" : "Recolher menu"}>{collapsed ? <ChevronRight size={15} aria-hidden="true" /> : <ChevronLeft size={15} aria-hidden="true" />}</button>
      </div>
    </aside>

    <dialog ref={mobileNavigation} className="admin-mobile-dialog" aria-label="Menu administrativo">
      <div className="admin-mobile-heading"><Link className="admin-brand" href="/operador/caixa" onClick={() => mobileNavigation.current?.close()}><Image className="admin-brand-mark" src="/brand/credcompras-192.png" alt="" width={36} height={36} /><span><strong>CredCompras</strong><small>Operação</small></span></Link><button type="button" className="admin-signout" aria-label="Fechar menu" onClick={() => mobileNavigation.current?.close()}><X size={18} /></button></div>
      <AdminNavigation groups={groups} pathname={pathname} counts={counts} closeMenu={() => mobileNavigation.current?.close()} />
      <div className="admin-account"><Link href="/operador/conta" className="admin-account-link" onClick={() => mobileNavigation.current?.close()}><span className="admin-account-avatar"><UserRound size={17} aria-hidden="true" /></span><span><strong>{roleLabel}</strong><small>Minha conta</small></span></Link><form action={signOut}><button type="submit" className="admin-signout" aria-label="Sair"><LogOut size={16} aria-hidden="true" /></button></form></div>
    </dialog>

    <div className="op-main">
      <header className="op-topbar">
        <button type="button" className="op-menu-trigger" aria-label="Abrir menu" aria-haspopup="dialog" onClick={() => mobileNavigation.current?.showModal()}><Menu size={19} aria-hidden="true" /></button>
        <nav className="op-crumb" aria-label="Você está em"><span className="op-crumb-root">{area}</span><ChevronRight size={14} aria-hidden="true" /><span className="op-crumb-current" aria-current="page">{page}</span></nav>
        <div className="op-topbar-tools">
          <AdminSearch />
          {tools}
          <AdminRealtime />
          <Link className="op-icon-button" href="/operador/ajuda" aria-label="Ajuda" title="Ajuda"><CircleHelp size={17} aria-hidden="true" /></Link>
        </div>
      </header>
      {notice && <div className="admin-notice" role="status">{notice}</div>}
      {tabs.length + moreTabs.length > 1 && !pathname.startsWith("/operador/configuracoes") && <div className="admin-tabs-bar">
        <nav className="admin-tabs" aria-label={current?.item.label}>{tabs.map((tab) => <Link key={tab.href} href={tab.href} aria-current={pathname === tab.href ? "page" : undefined}>{tab.label}</Link>)}</nav>
        {moreTabs.length > 0 && <details className="admin-tabs-more" key={pathname}>
          <summary>Mais <ChevronDown size={14} aria-hidden="true" /></summary>
          <div>{moreTabs.map((tab) => <Link key={tab.href} href={tab.href}>{tab.label}{tab.description && <small>{tab.description}</small>}</Link>)}</div>
        </details>}
      </div>}
      <main id="conteudo" className={`admin-content${settingsSection ? " is-settings" : ""}`} tabIndex={-1}>
        {children}
      </main>
    </div>
    <Suspense fallback={null}><FeedbackPop /></Suspense><InlineModals /><ButtonColors />
  </div>;
}
