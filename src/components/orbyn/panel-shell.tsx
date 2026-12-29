"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Bell, ChevronDown, ChevronRight, CircleHelp, LayoutDashboard, LogOut, Menu, PanelLeft, UserRound, X } from "lucide-react";
import { signOut } from "@/app/actions/auth";
import { clearSettingsDrafts } from "@/lib/operator/settings-drafts";
import { ThemeToggle } from "@/components/theme-toggle";
import { NavigationCount } from "@/components/shell/navigation-count";
import type { NavCounts } from "@/lib/nav-counts";
import { activePanelItem } from "./navigation.mjs";
import { hasPreviewBrowserMarker } from "@/lib/preview/policy.mjs";
import "./orbyn.css";

export type OrbynNavItem = { href: string; label: string; icon?: ReactNode; also?: string[]; countPaths?: string[]; children?: { href: string; label: string }[] };
export type OrbynNavGroup = { label: string; items: OrbynNavItem[] };

// OrbynAdmin app-sidebar/app-header/(app)/layout composition, adapted to the
// existing permission-filtered navigation and session. See docs/design/orbyn.
export function OrbynPanelShell({ children, area, groups, homeHref, userName, roleLabel, counts, tools, navigationTools, accountHref, notices, mobileHrefs, notificationBadge, tabs }: {
  children: ReactNode;
  area: "store" | "operator";
  groups: OrbynNavGroup[];
  homeHref: string;
  userName: string;
  roleLabel: string;
  counts?: Promise<NavCounts>;
  tools?: ReactNode;
  navigationTools?: ReactNode;
  accountHref: string;
  notices?: ReactNode;
  mobileHrefs: string[];
  notificationBadge?: ReactNode;
  tabs?: ReactNode;
}) {
  const pathname = usePathname();
  const demo = useSyncExternalStore(() => () => undefined, () => hasPreviewBrowserMarker(document.cookie), () => false);
  const [collapsed, setCollapsed] = useState(false);
  const drawer = useRef<HTMLDialogElement>(null);
  const drawerId = useId();
  const items = groups.flatMap(group => group.items);
  const current = activePanelItem(items, pathname);
  const group = groups.find(entry => entry.items.includes(current!));
  const currentChild = current?.children?.find(item => item.href === pathname);
  const title = currentChild?.label ?? current?.label ?? "Detalhes";
  const root = area === "store" ? "/loja" : "/operador";
  const initials = userName.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase();
  const close = () => drawer.current?.close();
  const open = () => { if (!drawer.current?.open) drawer.current?.showModal(); };
  const badge = (item: OrbynNavItem) => counts && item.countPaths?.length ? <NavigationCount counts={counts} paths={item.countPaths} /> : null;
  const navigation = (mobile: boolean) => <>
    <Link className="ob-workspace" href={homeHref} onClick={close} aria-label="CredCompras, início">
      <span className="ob-workspace-mark" aria-hidden><LayoutDashboard size={21} /></span>
      <span className="ob-nav-copy"><strong>CredCompras</strong><small>{area === "store" ? userName : "Administração"}</small></span>
      {!mobile && <ChevronDown size={14} className="ob-nav-copy" aria-hidden />}
    </Link>
    <nav className="ob-navigation" data-panel-navigation aria-label={area === "store" ? "Navegação da loja" : "Navegação do administrador"} onClick={event => { if ((event.target as HTMLElement).closest("a[href]")) close(); }}>
      {groups.map(section => <div className="ob-nav-group" key={section.label}>
        <span className="ob-group-label">{section.label}</span>
        {section.items.map(item => <div className="ob-nav-entry" key={item.href}>
          <Link className="ob-nav-link" href={item.href} title={item.label} aria-current={current === item ? "page" : undefined} onClick={close}>
            {item.icon ?? <LayoutDashboard size={17} />}<span className="ob-nav-copy">{item.label}</span>{badge(item)}
          </Link>
          {item.children && item.children.length > 1 && <details className="ob-submenu" key={`${item.href}:${current === item}`} open={current === item}>
            <summary aria-label={`Seções de ${item.label}`}><ChevronRight size={14} /><span className="screen-reader-only">Seções de {item.label}</span></summary>
            <div>{item.children.map(child => <Link key={child.href} href={child.href} aria-current={pathname === child.href ? "page" : undefined} onClick={close}>{child.label}</Link>)}</div>
          </details>}
        </div>)}
      </div>)}
      {navigationTools}
    </nav>
    <div className="ob-sidebar-footer">
      <Link href={accountHref} className="ob-user" onClick={close}><span className="ob-avatar" aria-hidden>{initials || "CC"}</span><span className="ob-nav-copy"><strong>{userName}</strong><small>{roleLabel}</small></span></Link>
      {demo ? <Link href="/previa?sair=1" className="ob-icon-button" aria-label="Sair da demonstração" title="Sair"><LogOut size={18} /></Link>
        : <form action={signOut} onSubmit={clearSettingsDrafts}><button type="submit" className="ob-icon-button" aria-label="Sair da conta" title="Sair"><LogOut size={18} /></button></form>}
    </div>
  </>;
  const mobileItems = mobileHrefs.flatMap(href => items.filter(item => item.href === href)).slice(0, 4);
  return <div className={`orbyn-app ob-panel ${area === "store" ? "store-shell" : "op-proto"}${collapsed ? " ob-collapsed" : ""}`}>
    <a className="ob-skip" href="#conteudo">Pular para o conteúdo</a>
    <aside className="ob-sidebar">{navigation(false)}</aside>
    <dialog id={drawerId} className="ob-drawer" ref={drawer} aria-label="Menu de navegação" onClick={event => { if (event.target === event.currentTarget) close(); }}>
      <div className="ob-drawer-body"><button autoFocus type="button" className="ob-icon-button ob-close" aria-label="Fechar menu" onClick={close}><X size={20} /></button>{navigation(true)}</div>
    </dialog>
    <div className="ob-inset">
      <header className="ob-topbar">
        <button className="ob-icon-button ob-desktop-toggle" type="button" aria-label={collapsed ? "Expandir menu" : "Recolher menu"} aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}><PanelLeft size={19} /></button>
        <button className="ob-icon-button ob-mobile-toggle" data-panel-menu-trigger type="button" aria-label="Abrir menu" aria-haspopup="dialog" aria-controls={drawerId} onClick={open}><Menu size={20} /></button>
        <div className="ob-breadcrumb"><span>{group?.label ?? (area === "store" ? "Minha loja" : "Administração")}</span><ChevronRight size={13} aria-hidden /><strong>{title}</strong></div>
        <div className="ob-topbar-tools">{tools}{area === "operator" && <Link className="ob-icon-button" href={`${root}/notificacoes`} aria-label="Notificações"><Bell size={18} />{notificationBadge}</Link>}<ThemeToggle className="ob-theme" /><Link className="ob-icon-button ob-account" href={accountHref} aria-label="Minha conta"><UserRound size={18} /></Link></div>
      </header>
      <main id="conteudo" className="ob-content content" tabIndex={-1}>{notices}{tabs}{children}</main>
      <footer className="ob-footer"><span>CredCompras · {area === "store" ? "Painel da loja" : "Administração"}</span><Link href={area === "store" ? `/loja/ajuda?tela=${encodeURIComponent(pathname)}` : `${root}/ajuda`}><CircleHelp size={14} />Central de ajuda</Link></footer>
    </div>
    <nav className="ob-mobile-nav" data-panel-mobile-navigation aria-label="Atalhos do painel">
      {mobileItems.map(item => <Link key={item.href} href={item.href} aria-current={current === item ? "page" : undefined}>{item.icon}<span>{item.label}</span></Link>)}
      <button type="button" onClick={open} aria-haspopup="dialog" aria-controls={drawerId} aria-current={current && !mobileItems.includes(current) ? "location" : undefined}><Menu size={20} /><span>Menu</span></button>
    </nav>
  </div>;
}
