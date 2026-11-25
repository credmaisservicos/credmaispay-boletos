"use client";

import { storeCan, type StaffPermissions, type StoreCapability } from "@/lib/store/permissions";
import { storeNavigation } from "@/lib/store/navigation";
import { operatorCan, type OperatorRole } from "@/lib/operator/permissions";
import { operatorHomeHref } from "@/lib/operator/navigation";
import Link from "next/link";
import { SearchForm } from "@/components/search-form";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { ChevronDown, Headset, Wallet, History as HistoryIcon, Inbox, PhoneCall, Megaphone, Sparkles, CircleHelp, ShoppingBag, Mail, ShieldAlert, Banknote, LineChart, Scale, ScrollText, SearchCheck, FilePlus2, FileText, LogOut, Menu, Percent, Search, X, Store, UserRound, Users, LayoutGrid, type LucideIcon } from "lucide-react";
import { signOut } from "@/app/actions/auth";
import { PendingFeedback } from "@/components/pending-feedback";
import { RealtimeRefresh } from "@/components/realtime-refresh";
import { TopbarTools } from "@/components/shell/topbar-tools";
import { ThemeToggle } from "@/components/theme-toggle";
import { CommandPalette } from "@/components/shell/command-palette";
import { InstallApp } from "@/app/cliente/install-app";
import { StoreTour } from "@/components/store/store-tour";
import { NavigationCount } from "@/components/shell/navigation-count";
import type { NavCounts } from "@/lib/nav-counts";
import { clearSettingsDrafts } from "@/lib/operator/settings-drafts";

/** Monochrome CredMaisPay mark (the "C+" of the logo), drawn in the current text color. */
function BrandMark() {
  return <svg className="brand-mark" viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" rx="11" fill="currentColor" /><path d="M27.5 12.6A10.2 10.2 0 1 0 27.5 27.4" fill="none" stroke="var(--surface, #fff)" strokeWidth="5.6" /><path d="M26.5 16.2v7.6M22.7 20h7.6" stroke="currentColor" strokeWidth="6.4" strokeLinecap="round" /><path d="M26.5 16.2v7.6M22.7 20h7.6" stroke="var(--surface, #fff)" strokeWidth="3.2" strokeLinecap="round" /></svg>;
}

const ROLE_LABELS = { operator: "Operador", store_admin: "Responsável da loja", store_staff: "Funcionário da loja", field_agent: "Equipe de rua" } as const;

export function AppShell({ children, area, storeName, role, staffProfile = null, staffPermissions = null, blocked = false, operatorRole = "admin", notice = null, counts, unitSwitcher = null }: {
  children: ReactNode;
  area: "operator" | "store";
  /** Accounts with several units: current unit and the others, in the top bar. */
  unitSwitcher?: ReactNode;
  storeName?: string;
  role?: keyof typeof ROLE_LABELS;
  /** Store staff profile: hides the sections the profile can't use (pages and database re-check). */
  staffProfile?: string | null;
  /** Store staff adjustments over the profile (same rule as storeCan; pages and database re-check). */
  staffPermissions?: StaffPermissions | null;
  /** Store blocked for overdue setup: only the fee page is reachable (the context redirects the rest). */
  blocked?: boolean;
  /** Operator role: admin-only entries are hidden for analysts and finance. */
  operatorRole?: string | null;
  /** Maintenance or service notice set by an admin (shown on every page until it expires). */
  notice?: string | null;
  /** Pending items per page href, shown as badges on the menu and the tabs. */
  counts?: Promise<NavCounts>;
}) {
  const pathname = usePathname();
  // Mobile: the sidebar becomes a drawer opened from the top bar or the bottom bar.
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileViewport, setMobileViewport] = useState(false);
  const sidebarRef = useRef<HTMLElement>(null);
  const menuTriggerRef = useRef<HTMLButtonElement | null>(null);
  // Phones: the module tab bar scrolls sideways; keep the open tab in view.
  const tabBarRef = useRef<HTMLElement>(null);
  useEffect(() => { tabBarRef.current?.querySelector("[aria-current=page]")?.scrollIntoView({ block: "nearest", inline: "center" }); }, [pathname]);
  // Store tabs: the open tab's place and width feed the sliding indicator (the motion itself is CSS).
  useEffect(() => {
    const bar = tabBarRef.current;
    if (area !== "store" || !bar) return;
    const place = () => {
      const tab = bar.querySelector<HTMLElement>("[aria-current=page]");
      if (!tab) { delete bar.dataset.slide; return; }
      bar.style.setProperty("--tab-x", `${tab.offsetLeft}px`);
      bar.style.setProperty("--tab-y", `${tab.offsetTop}px`);
      bar.style.setProperty("--tab-w", `${tab.offsetWidth}px`);
      bar.style.setProperty("--tab-h", `${tab.offsetHeight}px`);
      bar.dataset.slide = "";
    };
    place();
    // The bar and each tab: fonts and late count badges change the widths after the first paint.
    const observer = new ResizeObserver(place);
    [bar, ...bar.querySelectorAll("a")].forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [area, pathname]);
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
  const roleLabel = ROLE_LABELS[role ?? (area === "operator" ? "operator" : "store_staff")];
  const storeMember = { role: role ?? "store_staff", staff_profile: staffProfile, staff_permissions: staffPermissions };
  const can = (capability: StoreCapability) => area === "store" && storeCan(storeMember, capability);
  const canSell = can("propostas_criar");
  type Item = { href: string; label: string; icon: LucideIcon };
  type Tab = { href: string; label: string; admin?: boolean; contextual?: boolean; description?: string };
  /** A menu entry; with several tabs it is a module whose pages share a tab bar (each page keeps its URL and role checks). */
  type Module = Item & { tabs: Tab[] };
  type NavGroup = { label: string; items: Module[] };
  const canAdmin = area === "operator" ? operatorRole === "admin" : role === "store_admin";
  const canReview = operatorCan(operatorRole as OperatorRole, "credit");
  const canManageFinance = operatorCan(operatorRole as OperatorRole, "finance");
  const operatorHome = operatorHomeHref(operatorRole);
  const mod = (label: string, icon: LucideIcon, ...all: Tab[]): Module[] => {
    const tabs = all.filter((tab) => !tab.admin || canAdmin);
    return tabs.length ? [{ href: tabs[0].href, label, icon, tabs }] : [];
  };
  const page = (href: string, label: string, icon: LucideIcon, admin = false) => mod(label, icon, { href, label, admin });
  const navigationGroups: NavGroup[] = area === "store"
    ? storeNavigation(storeMember, { blocked, multiUnit: Boolean(unitSwitcher) })
    : [
      { label: "Hoje", items: [
        ...mod("Caixa de entrada", Inbox, { href: "/operador/caixa", label: "Caixa de entrada" }, { href: "/operador/pendencias", label: "Fila de pendências" }, { href: "/operador/tarefas", label: "Lembretes" }),
        ...mod("Atendimento e suporte", Headset, { href: "/operador/atendimentos", label: "Atendimento ao cliente" }, { href: "/operador/suporte", label: "Suporte às lojas" }),
      ] },
      { label: "Crédito", items: [
        ...mod("Crédito", FileText, { href: "/operador/fila", label: "Fila de análise" }, { href: "/operador/solicitacoes", label: "Todas as solicitações" }, { href: "/operador/analise", label: "Analisar em sequência", contextual: true }),
        ...page("/operador/restricoes", "Restrições de CPF", ShieldAlert),
        ...page("/operador/consultas", "Consultas de crédito", SearchCheck),
        ...page("/operador/pre-aprovados", "Crédito pré-aprovado", Sparkles),
      ] },
      { label: "Cobrança", items: [
        ...mod("Cobrança", PhoneCall, { href: "/operador/cobranca-hoje", label: "Cobrança de hoje" }, { href: "/operador/vencidas", label: "Carteira e recuperação" }, { href: "/operador/cobrancas", label: "Parcelas e boletos" }, { href: "/operador/cobrancas/lote", label: "Em lote" }, { href: "/operador/cobrancas/lembretes", label: "Avisos automáticos" }),
      ] },
      { label: "Financeiro", items: [
        ...page("/operador/financeiro", "Visão financeira", Wallet),
        ...(canManageFinance ? page("/operador/movimentacoes", "Movimentações", HistoryIcon) : []),
        ...page("/operador/repasses", "Antecipações", Banknote),
        ...page("/operador/conciliacao", "Conciliação", Scale),
        ...mod("Fechamento e custos", ScrollText, { href: "/operador/fechamento", label: "Fechamento do mês" }, ...(["admin", "finance"].includes(operatorRole ?? "") ? [{ href: "/operador/custos", label: "Custos e resultado" }, { href: "/operador/tesouraria", label: "Tesouraria Asaas" }] : [])),
      ] },
      { label: "Rede e vendas", items: [
        ...mod("Lojas", Store, { href: "/operador/lojas", label: "Lojas" }, { href: "/operador/lojas/cadastros", label: "Cadastros de lojas", admin: true }, { href: "/operador/prospeccao", label: "Prospecção", admin: true }, { href: "/operador/mensalidades", label: "Mensalidades" }),
        ...mod("Vendas", ShoppingBag, { href: "/operador/vendas", label: "Vendas" }, { href: "/operador/contratos", label: "Aguardando aceite" }, { href: "/operador/cancelamentos", label: "Cancelamentos" }, { href: "/operador/pos-venda", label: "Pós-venda" }),
        ...mod("Clientes", UserRound, { href: "/operador/clientes", label: "Clientes" }, { href: "/operador/contatos-invalidos", label: "Contatos inválidos" }, { href: "/operador/cadastros-parecidos", label: "Cadastros parecidos" }),
        ...mod("Comunicados", Megaphone, { href: "/operador/comunicados", label: "Para as lojas" }, { href: "/operador/avisos-clientes", label: "No app do cliente" }),
        ...mod("Captação", Users, { href: "/operador/rua", label: "Equipe de rua" }, { href: "/operador/indicacoes", label: "Indique e ganhe" }, { href: "/operador/demonstracao", label: "Link de demonstração" }, { href: "/operador/materiais", label: "Materiais" }),
      ] },
      { label: "Resultados", items: [
        ...mod("Relatórios", LineChart, { href: "/operador/painel", label: "Painel gerencial" }, { href: "/operador/relatorios", label: "Financeiro" }, { href: "/operador/safra", label: "Safra" }, { href: "/operador/saude-lojas", label: "Saúde das lojas" }, { href: "/operador/indicadores", label: "Indicadores" }, ...(["admin", "finance"].includes(operatorRole ?? "") ? [{ href: "/operador/funil-comercial", label: "Funil comercial" }] : []), { href: "/operador/relatorios/atendimentos", label: "Atendimento" }, { href: "/operador/avaliacoes", label: "Avaliações" }, { href: "/operador/relatorios/montar", label: "Montar relatório" }),
      ] },
      { label: "Ajustes", items: [
        ...mod("Configurações", Percent, { href: "/operador/configuracoes", label: "Visão geral", admin: true }, { href: "/operador/configuracoes/feriados", label: "Feriados" }),
        ...mod("Mensagens", Mail, { href: "/operador/mensagens", label: "Automáticas", admin: true }, { href: "/operador/entregas", label: "Entregas e recuperação" }, { href: "/operador/whatsapp", label: "WhatsApp", admin: true }, { href: "/operador/respostas", label: "Respostas prontas" }),
        ...page("/operador/equipe", "Equipe", Users, true),
        ...mod("Auditoria e segurança", ScrollText, { href: "/operador/auditoria", label: "Auditoria" }, { href: "/operador/seguranca", label: "Segurança" }, { href: "/operador/lgpd", label: "LGPD" }, { href: "/operador/saude", label: "Saúde do sistema" }),
        ...page("/operador/ajuda", "Ajuda", CircleHelp),
      ] },
    ];
  // Routines appear first for the role that uses them. Destinations with read access remain available.
  const priority = operatorRole === "finance" ? ["Financeiro", "Cobrança"] : operatorRole === "analyst" ? ["Crédito"] : [];
  const groups = area === "operator"
    ? [...priority.flatMap((label) => navigationGroups.filter((group) => group.label === label)), ...navigationGroups.filter((group) => !priority.includes(group.label))]
    : navigationGroups;

  const paletteEntries = !blocked
    ? [...(canSell ? [{ href: "/loja/solicitacoes/nova", label: "Nova solicitação", group: "Balcão" }] : []),
      ...groups.flatMap((group) => group.items.flatMap((item) => item.tabs.map((tab) => ({ href: tab.href, label: tab.label, group: group.label, moduleLabel: item.label, description: tab.description })))),
      ...(area === "store" ? [{ href: "/loja/modulos", label: "Todos os módulos", group: "Minha loja" }] : [])]
    : [];
  const badge = (...paths: string[]) => counts ? <NavigationCount counts={counts} paths={paths} /> : null;
  const isActive = (href: string) => pathname === href || (href !== "/loja" && pathname.startsWith(`${href}/`)) || (pathname.startsWith("/crediario/carnes/") && (href === "/operador/cobrancas" || href === "/loja/solicitacoes"));
  // The open module and its tab: the longest matching tab wins (/operador/cobrancas/lembretes over /operador/cobrancas).
  const current = groups.flatMap((group) => group.items).flatMap((item) => item.tabs.filter((tab) => isActive(tab.href)).map((tab) => ({ item, tab })))
    .sort((x, y) => y.tab.href.length - x.tab.href.length)[0];
  const currentGroup = groups.find((group) => current && group.items.includes(current.item));
  const openGroup = (currentGroup ?? groups[0])?.label;
  const storeShortcuts = ["Balcão", "Vendas", "Clientes"];
  const mobileHrefs = blocked
    ? ["/loja/mensalidade", "/loja/suporte"]
    : area === "store" ? storeShortcuts.map((label) => groups.find((group) => group.label === label)?.items[0]?.href)
    : canManageFinance && !canReview ? ["/operador/financeiro", "/operador/conciliacao", "/operador/cobranca-hoje"]
    : canManageFinance ? ["/operador/caixa", "/operador/fila", "/operador/conciliacao"]
    : ["/operador/fila", "/operador/caixa", "/operador/cobranca-hoje"];
  const tabs = mobileHrefs.flatMap((href) => groups.flatMap((group) => group.items.filter((item) => item.href === href)));
  const storeShortcutCurrent = area === "store" && !blocked && tabs.some((item) => currentGroup?.items.includes(item));
  const moreIsCurrent = current && !tabs.includes(current.item) && !storeShortcutCurrent;
  const moreTabs = current?.item.tabs.filter((tab, index, all) => all.length > 4 && !tab.contextual && index >= 3 && tab !== current.tab) ?? [];
  const visibleTabs = current?.item.tabs.filter((tab, index, all) => (!tab.contextual || tab === current.tab) && (all.length <= 4 || index < 3 || tab === current.tab)) ?? [];

  // Store module pages carry their title in the top bar (one bar, as in the approved mockup); detail pages keep their own heading.
  const barTitle = pathname === "/loja/solicitacoes/nova" || Boolean(current && pathname === current.tab.href);
  const title = ({ "/loja/solicitacoes/nova": "Nova solicitação", "/loja/modulos": "Todos os módulos", "/loja/conta": "Minha conta", "/loja/busca": "Buscar", "/operador/conta": "Minha conta", "/operador/notificacoes": "Notificações", "/operador/busca": "Buscar" } as Record<string, string>)[pathname]
      ?? (pathname.startsWith("/operador/configuracoes") ? "Configurações" : pathname.startsWith("/operador/cpf/") ? "Ficha do cliente" : pathname.startsWith("/operador/renegociacoes/") ? "Renegociação" : undefined)
      ?? current?.tab.label ?? current?.item.label ?? (area === "operator" ? "Painel do operador" : storeName ?? "Área da loja");

  return <div className={`dashboard-shell${area === "store" ? " store-shell" : area === "operator" ? " operator-shell" : ""}${menuOpen ? " menu-open" : ""}`} data-bar-title={barTitle ? "" : undefined}>
    <PendingFeedback />
    <a href="#conteudo" className="skip-link">Pular para o conteúdo</a>
    <div className="dashboard-frame">
      {menuOpen && <button type="button" className="sidebar-overlay" aria-label="Fechar menu" onClick={closeMenu} />}
      <aside id="app-navigation" ref={sidebarRef} className={`app-sidebar${menuOpen ? " is-open" : ""}`} inert={mobileViewport && !menuOpen} role={mobileViewport && menuOpen ? "dialog" : undefined} aria-modal={mobileViewport && menuOpen ? true : undefined} aria-label={mobileViewport && menuOpen ? "Menu de navegação" : undefined} onClick={(event) => { if ((event.target as HTMLElement).closest("a")) closeMenu(); }}>
        <button type="button" className="sidebar-close" aria-label="Fechar menu" onClick={closeMenu}><X size={20} /></button>
        <Link href={area === "operator" ? operatorHome : "/loja"} className="sidebar-brand" aria-label={"CredMaisPay, in\u00edcio"}>
          <BrandMark /><span className="brand-word" aria-hidden="true">cred<b>mais</b>pay</span>
        </Link>
        <div className="sidebar-workspace">
          <span className="workspace-avatar">{area === "operator" ? "CP" : (storeName ?? "L").slice(0, 1).toUpperCase()}</span>
          <span className="workspace-copy"><strong>{area === "operator" ? "CredMaisPay" : storeName ?? "Loja"}</strong><small>{area === "operator" ? "Painel de opera\u00e7\u00e3o" : "Unidade cadastrada"}</small></span>
        </div>
        <nav className="sidebar-nav" aria-label={area === "operator" ? "Navega\u00e7\u00e3o do operador" : "Navega\u00e7\u00e3o da loja"}>
          {canSell && !blocked && <Link href="/loja/solicitacoes/nova" className="sidebar-cta" aria-current={pathname === "/loja/solicitacoes/nova" ? "page" : undefined}><FilePlus2 size={18} /><span>Nova solicitação</span></Link>}
          {area === "store" && !blocked && <Link href="/loja/modulos" className="rail-button" aria-current={pathname === "/loja/modulos" ? "page" : undefined}><LayoutGrid size={16} aria-hidden /><span>Todos os módulos</span></Link>}
          {groups.map((group) => {
            const items = group.items.map(({ href, label, icon: Icon, tabs: itemTabs }) => {
              const active = itemTabs.some((tab) => tab.href === current?.tab.href);
              const countPaths = itemTabs[0]?.href === "/operador/caixa" ? ["/operador/caixa"] : itemTabs.map((tab) => tab.href);
              return <Link key={href} href={href} className="rail-button" title={label} aria-current={active ? "page" : undefined}><Icon size={16} /><span>{label}</span>{badge(...countPaths)}</Link>;
            });
            if (!blocked) return <details key={group.label} className="store-nav-group" open={group.label === openGroup}>
              <summary className="store-nav-group-label"><span>{group.label}</span>{area === "store" && badge(...group.items.flatMap((item) => item.tabs.map((tab) => tab.href)))}<ChevronDown size={14} className="store-nav-chevron" aria-hidden /></summary>
              <div className="grid gap-px">{items}</div>
            </details>;
            return <div key={group.label} className="grid gap-px"><span className="sidebar-group-label">{group.label}</span>{items}</div>;
          })}
          <span className="rail-spacer" />
        </nav>
        {area === "store" && <div className="store-sidebar-tools"><ThemeToggle systemLabel="Automático" /></div>}
        {(area === "operator" || blocked) && <Link href={area === "operator" ? "/operador/conta" : "/loja/conta"} className="sidebar-account" aria-current={pathname.endsWith("/conta") ? "page" : undefined}><span className="sidebar-account-avatar">{roleLabel.slice(0, 1)}</span><span><strong>{roleLabel}</strong><small>Minha conta</small></span></Link>}
        <form action={signOut} onSubmit={clearSettingsDrafts} className="sidebar-signout"><button type="submit" className="rail-button"><LogOut size={16} /><span>Sair</span></button></form>
      </aside>
        <div className="dashboard-main" inert={mobileViewport && menuOpen}>
        <header className="topbar">
          <button type="button" className="mobile-menu-button" aria-label="Abrir menu" aria-controls="app-navigation" aria-expanded={menuOpen} onClick={openMenu}><Menu size={22} /></button>
          {area === "operator" && <Link href={operatorHome} className="mobile-brand" aria-label="CredMaisPay, início"><BrandMark /><span className="brand-word" aria-hidden="true">cred<b>mais</b>pay</span></Link>}
          <div className="topbar-brand"><span className="topbar-caption">CredMaisPay</span><span className="topbar-divider" /><strong suppressHydrationWarning>{title}</strong>{area === "store" && storeName && <span className="topbar-context" title={storeName}>{storeName}</span>}</div>
          <div className="topbar-actions">{area === "store" && unitSwitcher}{area === "operator" && <><InstallApp variant="compact" />{!blocked && <TopbarTools />}</>}
            {area === "store" && !blocked && <SearchForm to="/loja/busca" role="search" className="topbar-search store-topbar-search"><Search size={14} aria-hidden /><label className="screen-reader-only" htmlFor="store-search">Buscar cliente, CPF ou protocolo</label><input id="store-search" name="q" type="search" placeholder="Cliente, CPF ou protocolo" minLength={2} maxLength={100} /></SearchForm>}{paletteEntries.length > 0 && <CommandPalette entries={paletteEntries} area={area} />}<RealtimeRefresh area={area} />{area === "store" && canSell && !blocked && !["/loja", "/loja/solicitacoes", "/loja/solicitacoes/nova"].includes(pathname) && <Link href="/loja/solicitacoes/nova" className="button-primary store-topbar-cta"><FilePlus2 size={16} aria-hidden /> Nova solicitação</Link>}{area === "store" && <Link href="/loja/conta" className="store-account-button" aria-label="Minha conta"><UserRound size={20} /></Link>}<form action={signOut} onSubmit={clearSettingsDrafts} className="topbar-signout"><button className="button-secondary" type="submit"><LogOut size={14} /> Sair</button></form></div>
        </header>
        {notice && <p className="platform-notice" role="status">{notice}</p>}
        <main id="conteudo" tabIndex={-1}>
          {current && current.item.tabs.length > 1 && (area === "store" ? pathname === current.tab.href : !pathname.startsWith("/operador/configuracoes")) && <nav ref={tabBarRef} className={`module-tabs${moreTabs.length > 0 ? " module-tabs-with-more" : ""}`} aria-label={current.item.label}>
            {visibleTabs.map((tab) => <Link key={tab.href} href={tab.href} aria-current={tab === current.tab ? "page" : undefined}>{tab.label}{badge(tab.href)}</Link>)}
            {moreTabs.length > 0 && <details key={current.tab.href} className="module-tab-more"><summary>Mais opções <ChevronDown size={14} aria-hidden /></summary><div>{moreTabs.map((tab) => <Link key={tab.href} href={tab.href}>{tab.label}{badge(tab.href)}</Link>)}</div></details>}
          </nav>}
          {children}
          {area === "store" && !blocked && !pathname.startsWith("/loja/tutorial") && <Link href={`/loja/tutorial?tela=${encodeURIComponent(pathname)}`} className="store-help-fab" aria-label="Ajuda desta tela: abrir o guia do tutorial"><CircleHelp size={20} aria-hidden /><span>Ajuda</span></Link>}
          {area === "store" && !blocked && <StoreTour canSell={canSell} />}
        </main>
      </div>
      {tabs.length > 0 && <nav className="mobile-tabbar" aria-label="Atalhos" inert={mobileViewport && menuOpen} style={{ gridTemplateColumns: `repeat(${tabs.length + 1}, minmax(0, 1fr))` }}>
        {tabs.map((item) => {
          const { href, label, icon: Icon, tabs: moduleTabs } = item;
          const group = area === "store" && !blocked ? groups.find((entry) => entry.items.includes(item)) : undefined;
          const active = moduleTabs.some((tab) => tab === current?.tab) ? "page" : group && group === currentGroup ? "location" : undefined;
          return <Link key={href} href={href} aria-current={active}><i className="tab-icon" aria-hidden="true"><Icon size={20} /></i><span>{group?.label ?? label}</span>{area === "store" && badge(href)}</Link>;
        })}
        <button type="button" onClick={openMenu} aria-controls="app-navigation" aria-expanded={menuOpen} aria-current={moreIsCurrent ? "location" : undefined}><i className="tab-icon" aria-hidden="true"><Menu size={20} /></i><span>Mais</span></button>
      </nav>}
    </div>
  </div>;
}
