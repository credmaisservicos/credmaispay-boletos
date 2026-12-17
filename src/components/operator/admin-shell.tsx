"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, use, useRef, type ReactNode } from "react";
import { ChevronDown, FileText, Headset, Inbox, LogOut, Menu, Settings, ShieldCheck, UserRound, Wallet, X } from "lucide-react";
import { signOut } from "@/app/actions/auth";
import { AdminSearch } from "@/components/operator/admin-search";
import { AdminRealtime } from "@/components/operator/admin-realtime";
import type { NavCounts } from "@/lib/nav-counts";
import { SETTINGS_SECTIONS, settingsHref } from "@/app/operador/configuracoes/sections";
import { ErpModules, ErpStatus, OpenDocuments } from "@/components/erp/erp-chrome";
import { FeedbackPop } from "@/components/erp/feedback-pop";
import { ButtonColors } from "@/components/erp/button-colors";
import { InlineModals } from "@/components/erp/inline-modals";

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
      <ErpModules groups={groups} pathname={pathname} root="/operador" groupIcon={(group) => GROUP_ICONS[group.label]} badge={(paths) => <Suspense fallback={null}><AdminCount counts={counts} paths={paths} /></Suspense>} />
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

    <OpenDocuments pathname={pathname} fallbackLabel={setting?.label ?? current?.tab.label} storageKey="cc-admin-open-documents" />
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
    <Suspense fallback={null}><FeedbackPop /></Suspense><InlineModals /><ButtonColors />
    <ErpStatus trail={trail as string[]} company="CredCompras" user={roleLabel} area="Administração" />
  </div>;
}
