"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, use, useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, FileText, Headset, Inbox, LogOut, Menu, Settings, ShieldCheck, UserRound, Wallet, X } from "lucide-react";
import { signOut } from "@/app/actions/auth";
import { AdminSearch } from "@/components/operator/admin-search";
import { AdminRealtime } from "@/components/operator/admin-realtime";
import type { NavCounts } from "@/lib/nav-counts";
import { SETTINGS_SECTIONS, settingsHref } from "@/app/operador/configuracoes/sections";

export type AdminNavTab = { href: string; label: string; contextual?: boolean; more?: boolean; description?: string };
export type AdminNavGroup = { label: string; collapsible?: boolean; tools?: boolean; items: { href: string; label: string; icon: ReactNode; tabs: AdminNavTab[] }[] };

function matchesPath(pathname: string, href: string) {
  return pathname === href || (href !== "/operador" && pathname.startsWith(`${href}/`));
}

function AdminCount({ counts, paths }: { counts: Promise<NavCounts>; paths: string[] }) {
  const values = use(counts);
  const total = paths.reduce((sum, path) => sum + (values[path] ?? 0), 0);
  return total > 0 ? <span className="admin-count" aria-label={`${total} pendente(s)`}>{total > 99 ? "99+" : total}</span> : null;
}

function AdminNavigation({ groups, pathname, counts, closeMenu }: { groups: AdminNavGroup[]; pathname: string; counts: Promise<NavCounts>; closeMenu?: () => void }) {
  return <nav className="admin-nav" aria-label="Navegação administrativa">
    {groups.map((group) => {
      const activeGroup = group.items.some((item) => item.tabs.some((tab) => matchesPath(pathname, tab.href)));
      const links = group.items.map((item) => {
        const active = item.tabs.some((tab) => matchesPath(pathname, tab.href));
        const countPaths = item.tabs[0]?.href === "/operador/caixa" ? ["/operador/caixa"] : item.tabs.map((tab) => tab.href);
        return <Link key={item.href} href={item.href} className="admin-nav-link" aria-current={active ? "page" : undefined} onClick={closeMenu}>
          <span className="admin-nav-icon" aria-hidden="true">{item.icon}</span>
          <span className="admin-nav-label">{item.label}</span>
          <Suspense fallback={null}><AdminCount counts={counts} paths={countPaths} /></Suspense>
        </Link>;
      });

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

const GROUP_ICONS: Record<string, ReactNode> = {
  Mesa: <Inbox size={15} aria-hidden="true" />, "Originação": <FileText size={15} aria-hidden="true" />, Carteira: <Wallet size={15} aria-hidden="true" />,
  Relacionamento: <Headset size={15} aria-hidden="true" />, Controle: <ShieldCheck size={15} aria-hidden="true" />, Ajustes: <Settings size={15} aria-hidden="true" />,
};

/** Module bar: one entry per group of sectors; a group with one sector is a direct link. */
function AdminModules({ groups, pathname, counts }: { groups: AdminNavGroup[]; pathname: string; counts: Promise<NavCounts> }) {
  const bar = useRef<HTMLElement>(null);
  useEffect(() => {
    // Close an open module menu on any click outside of it.
    const close = (event: MouseEvent) => bar.current?.querySelectorAll("details[open]").forEach((menu) => { if (!menu.contains(event.target as Node)) menu.removeAttribute("open"); });
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, []);
  return <nav ref={bar} className="erp-modules" aria-label="Módulos">
    {groups.map((group) => {
      const active = group.items.some((item) => item.tabs.some((tab) => matchesPath(pathname, tab.href)));
      const countPaths = (item: AdminNavGroup["items"][number]) => item.tabs[0]?.href === "/operador/caixa" ? ["/operador/caixa"] : item.tabs.map((tab) => tab.href);
      if (group.items.length === 1) {
        const item = group.items[0];
        return <Link key={group.label} href={item.href} className="erp-module" aria-current={active ? "page" : undefined}>
          {GROUP_ICONS[group.label]}<span>{item.label}</span><Suspense fallback={null}><AdminCount counts={counts} paths={countPaths(item)} /></Suspense>
        </Link>;
      }
      return <details key={`${group.label}:${pathname}`} className="erp-module-menu">
        <summary className="erp-module" aria-current={active ? "page" : undefined}>{GROUP_ICONS[group.label]}<span>{group.label}</span><ChevronDown size={13} aria-hidden="true" /></summary>
        <div className="erp-menu">{group.items.map((item) => <Link key={item.href} href={item.href} aria-current={item.tabs.some((tab) => matchesPath(pathname, tab.href)) ? "page" : undefined}>
          <span className="erp-menu-icon">{item.icon}</span>
          <span className="erp-menu-text"><strong>{item.label}</strong><small>{item.tabs[0]?.description}</small></span>
          <Suspense fallback={null}><AdminCount counts={counts} paths={countPaths(item)} /></Suspense>
        </Link>)}</div>
      </details>;
    })}
  </nav>;
}

type OpenDocument = { href: string; label: string };
const DOCUMENTS_KEY = "cc-admin-open-documents";
const readDocuments = (): OpenDocument[] => {
  try { const value = JSON.parse(localStorage.getItem(DOCUMENTS_KEY) ?? "[]"); return Array.isArray(value) ? value.filter((item) => typeof item?.href === "string" && typeof item?.label === "string").slice(0, 8) : []; }
  catch { return []; }
};

/** Recently opened screens as closable tabs, kept per browser (a convenience, not shared state). */
function OpenDocuments({ pathname, fallbackLabel }: { pathname: string; fallbackLabel?: string }) {
  const [documents, setDocuments] = useState<OpenDocument[]>([]);
  useEffect(() => {
    // The page title is read after it renders; detail pages are named by their own heading.
    const frame = requestAnimationFrame(() => {
      const heading = document.querySelector("#conteudo h1")?.textContent?.trim();
      const label = (heading || fallbackLabel || "Tela").slice(0, 48);
      const next = [{ href: pathname, label }, ...readDocuments().filter((item) => item.href !== pathname)].slice(0, 8);
      try { localStorage.setItem(DOCUMENTS_KEY, JSON.stringify(next)); } catch { /* Private mode keeps the tabs for this page only. */ }
      setDocuments(next);
    });
    return () => cancelAnimationFrame(frame);
  }, [pathname, fallbackLabel]);
  const close = (href: string) => {
    const next = documents.filter((item) => item.href !== href);
    try { localStorage.setItem(DOCUMENTS_KEY, JSON.stringify(next)); } catch { /* ignore */ }
    setDocuments(next);
  };
  if (documents.length < 2) return null;
  return <nav className="erp-docs" aria-label="Telas abertas">
    {documents.map((item) => <span key={item.href} className="erp-doc" data-current={item.href === pathname || undefined}>
      <Link href={item.href} aria-current={item.href === pathname ? "page" : undefined}>{item.label}</Link>
      {item.href !== pathname && <button type="button" aria-label={`Fechar ${item.label}`} onClick={() => close(item.href)}><X size={12} aria-hidden="true" /></button>}
    </span>)}
  </nav>;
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
  const routes = groups.flatMap((group) => group.items.flatMap((item) => item.tabs.map((tab) => ({ group, item, tab }))));
  const current = routes.filter(({ tab }) => matchesPath(pathname, tab.href)).sort((a, b) => b.tab.href.length - a.tab.href.length)[0];
  const open = (tab: AdminNavTab) => tab.href === pathname;
  const tabs = current?.item.tabs.filter((tab) => (!tab.contextual && !tab.more) || open(tab)) ?? [];
  const moreTabs = current?.item.tabs.filter((tab) => tab.more && !open(tab)) ?? [];
  const settingsSection = pathname.startsWith("/operador/configuracoes/");
  const setting = settingsSection ? SETTINGS_SECTIONS.filter((section) => matchesPath(pathname, settingsHref(section.slug))).sort((a, b) => b.slug.length - a.slug.length)[0] : undefined;
  const trail = [setting ? "Ajustes" : current?.group.label ?? "Administração", setting ? undefined : current?.item.label, setting?.label ?? current?.tab.label].filter((part, index, all) => part && all.indexOf(part) === index);

  return <div className="admin-console operator-shell erp-shell">
    <a href="#conteudo" className="admin-skip-link">Pular para o conteúdo</a>
    <header className="erp-bar">
      <button type="button" className="erp-menu-trigger" aria-label="Abrir menu" aria-haspopup="dialog" onClick={() => mobileNavigation.current?.showModal()}><Menu size={19} aria-hidden="true" /></button>
      <Link className="erp-brand" href="/operador/caixa" aria-label="CredCompras, início">
        <Image className="erp-brand-mark" src="/brand/credcompras-192.png" alt="" width={24} height={24} />
        <span>CredCompras</span>
      </Link>
      <AdminModules groups={groups} pathname={pathname} counts={counts} />
      <div className="erp-bar-tools">
        <AdminSearch />
        {tools}
        <AdminRealtime />
        <details className="erp-account">
          <summary aria-label="Conta"><UserRound size={15} aria-hidden="true" /></summary>
          <div><strong>{roleLabel}</strong><Link href="/operador/conta">Minha conta</Link><form action={signOut}><button type="submit"><LogOut size={14} aria-hidden="true" /> Sair</button></form></div>
        </details>
      </div>
    </header>

    <dialog ref={mobileNavigation} className="admin-mobile-dialog" aria-label="Menu administrativo">
      <div className="admin-mobile-heading"><Link className="admin-brand" href="/operador/caixa" onClick={() => mobileNavigation.current?.close()}><Image className="admin-brand-mark" src="/brand/credcompras-192.png" alt="" width={36} height={36} /><span><strong>CredCompras</strong><small>Operação</small></span></Link><button type="button" className="admin-signout" aria-label="Fechar menu" onClick={() => mobileNavigation.current?.close()}><X size={18} /></button></div>
      <AdminNavigation groups={groups} pathname={pathname} counts={counts} closeMenu={() => mobileNavigation.current?.close()} />
      <div className="admin-account"><Link href="/operador/conta" className="admin-account-link" onClick={() => mobileNavigation.current?.close()}><span className="admin-account-avatar"><UserRound size={17} aria-hidden="true" /></span><span><strong>{roleLabel}</strong><small>Minha conta</small></span></Link><form action={signOut}><button type="submit" className="admin-signout" aria-label="Sair"><LogOut size={16} aria-hidden="true" /></button></form></div>
    </dialog>

    <OpenDocuments pathname={pathname} fallbackLabel={setting?.label ?? current?.tab.label} />
    <div className="admin-main">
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
    <footer className="erp-status">
      <span className="erp-trail" aria-label="Você está em">{trail.join(" › ")}</span>
      <span>Empresa: CredCompras</span>
      <span>Usuário: {roleLabel}</span>
      {/* The date is read on each side; a midnight crossing between server and browser is harmless. */}
      <span suppressHydrationWarning>Data base: {new Date().toLocaleDateString("pt-BR")}</span>
      <span>Administração</span>
    </footer>
  </div>;
}
