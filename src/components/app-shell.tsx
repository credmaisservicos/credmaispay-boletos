"use client";

import { storeCan, type StaffPermissions, type StoreCapability } from "@/lib/store/permissions";
import Link from "next/link";
import { SearchForm } from "@/components/search-form";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { AlarmClock, Bell, ChevronDown, Star, Inbox, PhoneCall, CalendarClock, Megaphone, Package, Sparkles, Calculator, CircleHelp, History, ShoppingBag, LifeBuoy, Mail, ShieldAlert, Banknote, LineChart, Building2, Receipt, Scale, ScrollText, SearchCheck, FilePlus2, FileText, Home, LogOut, Menu, Percent, Search, X, Store, UserRound, Users } from "lucide-react";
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

export function AppShell({ children, area, storeName, userFirstName = "", role, staffProfile = null, staffPermissions = null, blocked = false, operatorRole = "admin", notice = null, counts, unitSwitcher = null }: {
  children: ReactNode;
  area: "operator" | "store";
  /** Accounts with several units: current unit and the others, in the top bar. */
  unitSwitcher?: ReactNode;
  storeName?: string;
  /** Shown in the store greeting on the home page. */
  userFirstName?: string;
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
  useEffect(() => {
    if (!mobileViewport || !menuOpen) return;
    const sidebar = sidebarRef.current;
    const menuTrigger = menuTriggerRef.current;
    sidebar?.querySelector<HTMLButtonElement>(".sidebar-close")?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setMenuOpen(false);
        return;
      }
      if (event.key !== "Tab" || !sidebar) return;
      const focusable = [...sidebar.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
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
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      if (sidebar?.contains(document.activeElement)) menuTrigger?.focus();
    };
  }, [menuOpen, mobileViewport]);
  const roleLabel = ROLE_LABELS[role ?? (area === "operator" ? "operator" : "store_staff")];
  const can = (capability: StoreCapability) => area === "store" && storeCan({ role: role ?? "store_staff", staff_profile: staffProfile, staff_permissions: staffPermissions }, capability);
  const canSell = can("vender");
  const canSeeMoney = can("financeiro");
  type Item = { href: string; label: string; full?: string; icon: typeof Home };
  type Tab = { href: string; label: string; admin?: boolean };
  /** A menu entry; with several tabs it is a module whose pages share a tab bar (each page keeps its URL and role checks). */
  type Module = Item & { tabs: Tab[] };
  const canAdmin = area === "operator" ? operatorRole === "admin" : role === "store_admin";
  const mod = (label: string, icon: typeof Home, ...all: Tab[]): Module[] => {
    const tabs = all.filter((tab) => !tab.admin || canAdmin);
    return tabs.length ? [{ href: tabs[0].href, label, icon, tabs }] : [];
  };
  const page = (href: string, label: string, icon: typeof Home, admin = false) => mod(label, icon, { href, label, admin });
  const groups: { label: string; items: Module[] }[] = area === "store" && blocked
    ? [{ label: "Acesso limitado", items: [...page("/loja/mensalidade", "Mensalidade", Receipt), ...page("/loja/suporte", "Suporte", LifeBuoy)] }]
    : area === "operator"
    ? [
      { label: "Hoje", items: [
        ...mod("Caixa de entrada", Inbox, { href: "/operador/caixa", label: "Caixa de entrada" }, { href: "/operador/pendencias", label: "Fila de pendências" }, { href: "/operador/tarefas", label: "Lembretes" }, { href: "/operador/atendimentos", label: "Atendimento ao cliente" }, { href: "/operador/suporte", label: "Suporte às lojas" }),
      ] },
      { label: "Análise de crédito", items: [
        ...mod("Solicitações", FileText, { href: "/operador/fila", label: "Fila de análise" }, { href: "/operador/analise", label: "Analisar em sequência" }, { href: "/operador/solicitacoes", label: "Todas" }),
        ...page("/operador/restricoes", "Restrições de CPF", ShieldAlert),
        ...page("/operador/consultas", "Consultas de crédito", SearchCheck),
        ...page("/operador/pre-aprovados", "Crédito pré-aprovado", Sparkles),
      ] },
      { label: "Cobrança e financeiro", items: [
        ...mod("Cobrança", PhoneCall, { href: "/operador/cobranca-hoje", label: "Hoje" }, { href: "/operador/vencidas", label: "Vencidas" }, { href: "/operador/cobrancas", label: "Parcelas e boletos" }, { href: "/operador/cobrancas/lote", label: "Em lote" }, { href: "/operador/cobrancas/lembretes", label: "Avisos automáticos" }),
        ...page("/operador/repasses", "Antecipações", Banknote),
        ...page("/operador/conciliacao", "Conciliação", Scale),
        ...mod("Fechamento e custos", ScrollText, { href: "/operador/fechamento", label: "Fechamento do mês" }, ...(["admin", "finance"].includes(operatorRole ?? "") ? [{ href: "/operador/custos", label: "Custos e resultado" }, { href: "/operador/tesouraria", label: "Tesouraria Asaas" }] : [])),
      ] },
      { label: "Lojas", items: [
        ...mod("Lojas", Store, { href: "/operador/lojas", label: "Lojas" }, { href: "/operador/lojas/cadastros", label: "Cadastros de lojas", admin: true }, { href: "/operador/prospeccao", label: "Prospecção", admin: true }, { href: "/operador/mensalidades", label: "Mensalidades" }),
        ...mod("Vendas", ShoppingBag, { href: "/operador/vendas", label: "Vendas" }, { href: "/operador/contratos", label: "Aguardando aceite" }, { href: "/operador/cancelamentos", label: "Cancelamentos" }, { href: "/operador/pos-venda", label: "Pós-venda" }),
        ...mod("Clientes", UserRound, { href: "/operador/clientes", label: "Clientes" }, { href: "/operador/contatos-invalidos", label: "Contatos inválidos" }, { href: "/operador/cadastros-parecidos", label: "Cadastros parecidos" }),
        ...mod("Comunicados", Megaphone, { href: "/operador/comunicados", label: "Para as lojas" }, { href: "/operador/avisos-clientes", label: "No app do cliente" }),
      ] },
      { label: "Captação", items: [
        ...mod("Captação", Users, { href: "/operador/rua", label: "Equipe de rua" }, { href: "/operador/indicacoes", label: "Indique e ganhe" }, { href: "/operador/demonstracao", label: "Link de demonstração" }, { href: "/operador/materiais", label: "Materiais" }),
      ] },
      { label: "Resultados", items: [
        ...mod("Relatórios", LineChart, { href: "/operador/painel", label: "Painel gerencial" }, { href: "/operador/relatorios", label: "Financeiro" }, { href: "/operador/safra", label: "Safra" }, { href: "/operador/saude-lojas", label: "Saúde das lojas" }, { href: "/operador/indicadores", label: "Indicadores" }, ...(["admin", "finance"].includes(operatorRole ?? "") ? [{ href: "/operador/funil-comercial", label: "Funil comercial" }] : []), { href: "/operador/relatorios/atendimentos", label: "Atendimento" }, { href: "/operador/avaliacoes", label: "Avaliações" }, { href: "/operador/relatorios/montar", label: "Montar relatório" }),
      ] },
      { label: "Sistema", items: [
        ...mod("Configurações", Percent, { href: "/operador/configuracoes", label: "Visão geral", admin: true }, { href: "/operador/configuracoes/feriados", label: "Feriados" }),
        ...mod("Mensagens", Mail, { href: "/operador/mensagens", label: "Automáticas", admin: true }, { href: "/operador/entregas", label: "Entregas e recuperação" }, { href: "/operador/whatsapp", label: "WhatsApp", admin: true }, { href: "/operador/respostas", label: "Respostas prontas" }),
        ...page("/operador/equipe", "Equipe", Users, true),
        ...mod("Auditoria e segurança", ScrollText, { href: "/operador/auditoria", label: "Auditoria" }, { href: "/operador/seguranca", label: "Segurança" }, { href: "/operador/lgpd", label: "LGPD" }, { href: "/operador/saude", label: "Saúde do sistema" }),
        ...page("/operador/ajuda", "Ajuda", CircleHelp),
      ] },
    ]
    : [
      // Four fixed blocks; the one with the open page starts expanded (see openGroup below).
      { label: "Vender", items: [
        ...page("/loja", "Início", Home),
        ...mod("Solicitações", FileText, { href: "/loja/solicitacoes", label: "Solicitações" }, { href: "/loja/fichas", label: "Fichas online" }, ...(canSell ? [{ href: "/loja/agenda", label: "Agenda da loja" }, { href: "/loja/orcamentos", label: "Orçamentos e oportunidades" }, { href: "/loja/pos-venda", label: "Pós-venda" }, { href: "/loja/funil-comercial", label: "Funil comercial" }] : [])),
        // Quick quote for the customer at the counter: no CPF or documents.
        ...page("/loja/simulador", "Simular parcelas", Calculator),
        ...mod("Produtos", Package, { href: "/loja/produtos", label: "Produtos" }, ...(canSell && can("produtos") ? [{ href: "/loja/produtos/estoque", label: "Estoque" }] : [])),
        ...mod("Divulgação", Megaphone, { href: "/loja/divulgacao", label: "Link e cartaz" }, { href: "/loja/materiais", label: "Materiais" }, ...(can("produtos") ? [{ href: "/loja/etiquetas", label: "Etiquetas e cartazes" }] : [])),
      ] },
      { label: "Clientes", items: [
        ...mod("Clientes", UserRound, { href: "/loja/clientes", label: "Clientes" }, { href: "/loja/recompra", label: "Prontos para nova compra" }),
        // Paid bureau consultations: run needs "vender", top-up needs "financeiro" (pages and database re-check).
        ...mod("Consultas", SearchCheck,
          ...(canSell && can("consultas") ? [{ href: "/loja/consultas", label: "Consultar" }] : []),
          ...(canSeeMoney && can("consultas") ? [{ href: "/loja/consultas/recarga", label: "Recarregar saldo" }] : []),
          { href: "/loja/consultas/historico", label: "Consultas feitas" }, { href: "/loja/consultas/precos", label: "Preços" }),
        ...page("/loja/avaliacoes", "Avaliações", Star),
      ] },
      ...(!canSeeMoney ? [] : [{ label: "Dinheiro", items: [
        ...mod("Recebimentos", CalendarClock, { href: "/loja/repasses", label: "Recebimentos" }, { href: "/loja/caixa", label: "Movimento do dia" }),
        ...mod("Relatórios", LineChart, { href: "/loja/relatorios", label: "Saúde da carteira" }, { href: "/loja/desempenho", label: "Desempenho por vendedor", admin: true }),
        ...page("/loja/mensalidade", "Mensalidade", Receipt),
      ] }]),
      { label: "Loja", items: [
        ...page("/loja/perfil", "Dados da loja", Building2),
        ...page("/loja/notificacoes", "Notificações", Bell),
        // Team management is for the store admin only; the page re-checks the role.
        ...page("/loja/equipe", "Equipe", Users, true),
        ...mod("Novidades", Sparkles, { href: "/loja/comunicados", label: "Comunicados" }, { href: "/loja/novidades", label: "O que mudou" }, { href: "/loja/mural", label: "Mural da equipe" }),
        ...page("/loja/historico", "Atividades da loja", History),
        ...mod("Ajuda e suporte", CircleHelp, { href: "/loja/ajuda", label: "Como funciona" }, { href: "/loja/suporte", label: "Falar com a CredMaisPay" }, { href: "/loja/treinamento", label: "Treinamento" }, { href: "/loja/tutorial", label: "Tutorial" }),
      ] },
    ];

  // Ctrl/Cmd+K palette: the same store screens the menu shows (so profile and admin filters carry over).
  const paletteEntries = area === "store" && !blocked
    ? [...(canSell ? [{ href: "/loja/solicitacoes/nova", label: "Nova solicitação", group: "Vender" }] : []),
      ...groups.flatMap((group) => group.items.flatMap((item) => item.tabs.map((tab) => ({ href: tab.href, label: tab.label === item.label ? tab.label : `${item.label}: ${tab.label}`, group: group.label })))),
      { href: "/loja/conta", label: "Minha conta", group: "Loja" }]
    : [];
  const badge = (...paths: string[]) => counts ? <NavigationCount counts={counts} paths={paths} /> : null;
  const isActive = (href: string) => pathname === href || (href !== "/loja" && pathname.startsWith(`${href}/`) && pathname !== "/loja/solicitacoes/nova") || (pathname.startsWith("/crediario/carnes/") && (href === "/operador/cobrancas" || href === "/loja/solicitacoes"));
  // The open module and its tab: the longest matching tab wins (/operador/cobrancas/lembretes over /operador/cobrancas).
  const current = groups.flatMap((group) => group.items).flatMap((item) => item.tabs.filter((tab) => isActive(tab.href)).map((tab) => ({ item, tab })))
    .sort((x, y) => y.tab.href.length - x.tab.href.length)[0];
  // Store menu: the block holding the open page starts expanded; pages outside the menu open the first block.
  const openGroup = (groups.find((group) => current && group.items.includes(current.item)) ?? groups[0])?.label;
  const tabs: Item[] = blocked ? (area === "store" ? [{ href: "/loja/mensalidade", label: "Mensalidade", icon: Receipt }, { href: "/loja/suporte", label: "Suporte", icon: LifeBuoy }] : []) : area === "operator"
    ? [{ href: "/operador/caixa", label: "Caixa", icon: Inbox }, { href: "/operador/fila", label: "Fila", icon: Home }, { href: "/operador/cobranca-hoje", label: "Cobrar", icon: PhoneCall }, { href: "/operador/tarefas", label: "Lembretes", icon: AlarmClock }]
    // Phones: four fixed places (the fourth, "Mais", opens the menu); "Vender" is the primary action for who sells.
    : [{ href: "/loja", label: "Início", icon: Home },
      canSell ? { href: "/loja/solicitacoes/nova", label: "Vender", full: "Vender: nova solicitação", icon: FilePlus2 } : { href: "/loja/solicitacoes", label: "Pedidos", full: "Solicitações", icon: FileText },
      { href: "/loja/clientes", label: "Clientes", icon: UserRound }];

  // Store module pages carry their title in the top bar (one bar, as in the approved mockup); detail pages keep their own heading.
  const barTitle = pathname === "/loja/solicitacoes/nova" || Boolean(current && pathname === current.tab.href);
  const hour = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: "America/Sao_Paulo" }).format(new Date()));
  const title = area === "store" && pathname === "/loja"
    ? `${hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite"}${userFirstName ? `, ${userFirstName}` : ""}`
    : ({ "/loja/solicitacoes/nova": "Nova solicitação", "/loja/consulta": "Consultar CPF", "/loja/conta": "Minha conta", "/loja/busca": "Buscar", "/operador/conta": "Minha conta", "/operador/notificacoes": "Notificações","/operador/busca": "Buscar" } as Record<string, string>)[pathname]
      ?? (pathname.startsWith("/operador/configuracoes") ? "Configurações" : pathname.startsWith("/operador/cpf/") ? "Ficha do cliente" : pathname.startsWith("/operador/renegociacoes/") ? "Renegociação" : undefined)
      ?? current?.tab.label ?? current?.item.label ?? (area === "operator" ? "Painel do operador" : storeName ?? "Área da loja");

  return <div className={`dashboard-shell${area === "store" ? " store-shell" : area === "operator" ? " operator-shell" : ""}${menuOpen ? " menu-open" : ""}`} data-bar-title={barTitle ? "" : undefined}>
    <PendingFeedback />
    <a href="#conteudo" className="skip-link">Pular para o conteúdo</a>
    <div className="dashboard-frame">
      {menuOpen && <button type="button" className="sidebar-overlay" aria-label="Fechar menu" onClick={() => setMenuOpen(false)} />}
      <aside id="app-navigation" ref={sidebarRef} className={`app-sidebar${menuOpen ? " is-open" : ""}`} inert={mobileViewport && !menuOpen} role={mobileViewport && menuOpen ? "dialog" : undefined} aria-modal={mobileViewport && menuOpen ? true : undefined} aria-label={mobileViewport && menuOpen ? "Menu de navegação" : undefined} onClick={(event) => { if ((event.target as HTMLElement).closest("a")) setMenuOpen(false); }}>
        <button type="button" className="sidebar-close" aria-label="Fechar menu" onClick={() => setMenuOpen(false)}><X size={20} /></button>
        <Link href={area === "operator" ? "/operador/fila" : "/loja"} className="sidebar-brand" aria-label={"CredMaisPay, in\u00edcio"}>
          <BrandMark /><span className="brand-word" aria-hidden="true">cred<b>mais</b>pay</span>
        </Link>
        <div className="sidebar-workspace">
          <span className="workspace-avatar">{area === "operator" ? "CP" : (storeName ?? "L").slice(0, 1).toUpperCase()}</span>
          <span className="workspace-copy"><strong>{area === "operator" ? "CredMaisPay" : storeName ?? "Loja"}</strong><small>{area === "operator" ? "Painel de opera\u00e7\u00e3o" : "Unidade cadastrada"}</small></span>
        </div>
        <nav className="sidebar-nav" aria-label={area === "operator" ? "Navega\u00e7\u00e3o do operador" : "Navega\u00e7\u00e3o da loja"}>
          {canSell && !blocked && <Link href="/loja/solicitacoes/nova" className="sidebar-cta" aria-current={pathname === "/loja/solicitacoes/nova" ? "page" : undefined}><FilePlus2 size={18} /><span>Nova solicitação</span></Link>}
          {groups.map((group) => {
            const items = group.items.map(({ href, label, icon: Icon, tabs: itemTabs }) => {
              const active = itemTabs.some((tab) => tab.href === current?.tab.href);
              const countPaths = itemTabs[0]?.href === "/operador/caixa" ? ["/operador/caixa"] : itemTabs.map((tab) => tab.href);
              if (area === "store" && itemTabs.length > 1) return <details key={href} className="store-nav-module" open={active}>
                <summary className="rail-button"><Icon size={18} /><span>{label}</span>{badge(...countPaths)}<ChevronDown size={15} className="store-nav-chevron" /></summary>
                <div className="store-nav-pages">{itemTabs.map((tab) => <Link key={tab.href} href={tab.href} aria-current={tab.href === current?.tab.href ? "page" : undefined}><span>{tab.label}</span>{badge(tab.href)}</Link>)}</div>
              </details>;
              return <Link key={href} href={href} className="rail-button" title={label} aria-current={active ? "page" : undefined}><Icon size={16} /><span>{label}</span>{badge(...countPaths)}</Link>;
            });
            // Store blocks fold; the group total shows on the closed heading only (CSS hides it when open).
            if (area === "store" && !blocked) return <details key={group.label} className="store-nav-group" open={group.label === openGroup}>
              <summary className="store-nav-group-label"><span>{group.label}</span>{badge(...group.items.flatMap((item) => item.tabs.map((tab) => tab.href)))}<ChevronDown size={14} className="store-nav-chevron" aria-hidden /></summary>
              <div className="grid gap-px">{items}</div>
            </details>;
            return <div key={group.label} className="grid gap-px"><span className="sidebar-group-label">{group.label}</span>{items}</div>;
          })}
          <span className="rail-spacer" />
        </nav>
        {area === "store" && <div className="store-sidebar-tools"><ThemeToggle systemLabel="Automático" /></div>}
        <Link href={area === "operator" ? "/operador/conta" : "/loja/conta"} className="sidebar-account" aria-current={pathname.endsWith("/conta") ? "page" : undefined}><span className="sidebar-account-avatar">{roleLabel.slice(0, 1)}</span><span><strong>{roleLabel}</strong><small>Minha conta</small></span></Link>
        <form action={signOut} onSubmit={clearSettingsDrafts} className="sidebar-signout"><button type="submit" className="rail-button"><LogOut size={16} /><span>Sair</span></button></form>
      </aside>
        <div className="dashboard-main" inert={mobileViewport && menuOpen}>
        <header className="topbar">
          <button type="button" className="mobile-menu-button" aria-label="Abrir menu" aria-controls="app-navigation" aria-expanded={menuOpen} onClick={openMenu}><Menu size={22} /></button>
          {area === "operator" && <Link href="/operador/fila" className="mobile-brand" aria-label="CredMaisPay, início"><BrandMark /><span className="brand-word" aria-hidden="true">cred<b>mais</b>pay</span></Link>}
          <div className="topbar-brand"><span className="topbar-caption">CredMaisPay</span><span className="topbar-divider" /><strong suppressHydrationWarning>{title}</strong>{area === "store" && current && <span className="topbar-context">{storeName}</span>}</div>
          <div className="topbar-actions">{area === "store" && unitSwitcher}{area === "operator" && <><InstallApp variant="compact" />{!blocked && <TopbarTools />}</>}
            {area === "store" && !blocked && <SearchForm to="/loja/busca" role="search" className="topbar-search store-topbar-search"><Search size={14} aria-hidden /><label className="screen-reader-only" htmlFor="store-search">Buscar cliente, CPF ou protocolo</label><input id="store-search" name="q" type="search" placeholder="Cliente, CPF ou protocolo" minLength={2} maxLength={100} /></SearchForm>}{paletteEntries.length > 0 && <CommandPalette entries={paletteEntries} />}<RealtimeRefresh area={area} />{area === "store" && canSell && !blocked && pathname !== "/loja/solicitacoes/nova" && <Link href="/loja/solicitacoes/nova" className="button-primary store-topbar-cta"><FilePlus2 size={16} aria-hidden /> Nova solicitação</Link>}{area === "store" && <Link href="/loja/conta" className="store-account-button" aria-label="Minha conta"><UserRound size={20} /></Link>}<form action={signOut} onSubmit={clearSettingsDrafts} className="topbar-signout"><button className="button-secondary" type="submit"><LogOut size={14} /> Sair</button></form></div>
        </header>
        {notice && <p className="platform-notice" role="status">{notice}</p>}
        <main id="conteudo" tabIndex={-1}>
          {current && current.item.tabs.length > 1 && !pathname.startsWith("/operador/configuracoes") && <nav ref={tabBarRef} className="module-tabs" aria-label={current.item.label}>
            {current.item.tabs.map((tab) => <Link key={tab.href} href={tab.href} aria-current={tab.href === current.tab.href ? "page" : undefined}>{tab.label}{badge(tab.href)}</Link>)}
          </nav>}
          {children}
          {area === "store" && !blocked && !pathname.startsWith("/loja/tutorial") && <Link href={`/loja/tutorial?tela=${encodeURIComponent(pathname)}`} className="store-help-fab" aria-label="Ajuda desta tela: abrir o guia do tutorial"><CircleHelp size={20} aria-hidden /><span>Ajuda</span></Link>}
          {area === "store" && !blocked && <StoreTour canSell={canSell} />}
        </main>
      </div>
      {tabs.length > 0 && <nav className="mobile-tabbar" aria-label="Atalhos" inert={mobileViewport && menuOpen} style={area === "store" ? { gridTemplateColumns: `repeat(${tabs.length + 1}, minmax(0, 1fr))` } : undefined}>
        {tabs.map(({ href, label, full, icon: Icon }) => <Link key={href} href={href} aria-label={full} aria-current={isActive(href) ? "page" : undefined}><i className="tab-icon" aria-hidden="true"><Icon size={20} /></i><span>{label}</span>{area === "store" && badge(href)}</Link>)}
        <button type="button" onClick={openMenu} aria-controls="app-navigation" aria-expanded={menuOpen}><i className="tab-icon" aria-hidden="true"><Menu size={20} /></i><span>Mais</span></button>
      </nav>}
    </div>
  </div>;
}
