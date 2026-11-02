"use client";

import { storeCan } from "@/lib/store/permissions";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Activity, AlarmClock, Images, Star, Inbox, Layers, MessageSquareText, PhoneCall, ScanSearch, CalendarClock, ClipboardList, Megaphone, Package, Search, Sparkles, Trophy, Undo2, Calculator, Headset, CircleHelp, History, ShoppingBag, LifeBuoy, Mail, ShieldAlert, Banknote, LineChart, BarChart3, Building2, CalendarX2, MessageCircle, Receipt, ScrollText, FilePlus2, FileText, Home, LogOut, Menu, Percent, Plus, X, Store, UserRound, Users, WalletCards } from "lucide-react";
import { signOut } from "@/app/actions/auth";
import { RealtimeRefresh } from "@/components/realtime-refresh";
import { TopbarTools } from "@/components/shell/topbar-tools";

const ROLE_LABELS = { operator: "Operador", store_admin: "Responsável da loja", store_staff: "Funcionário da loja" } as const;

export function AppShell({ children, area, storeName, role, staffProfile = null, blocked = false, operatorRole = "admin", notice = null }: {
  children: ReactNode;
  area: "operator" | "store";
  storeName?: string;
  role?: keyof typeof ROLE_LABELS;
  /** Store staff profile: hides the sections the profile can't use (pages and database re-check). */
  staffProfile?: string | null;
  /** Store blocked for overdue setup: only the fee page is reachable (the context redirects the rest). */
  blocked?: boolean;
  /** Operator role: admin-only entries are hidden for analysts and finance. */
  operatorRole?: string | null;
  /** Maintenance or service notice set by an admin (shown on every page until it expires). */
  notice?: string | null;
}) {
  const pathname = usePathname();
  // Mobile: the sidebar becomes a drawer opened from the top bar or the bottom bar.
  const [menuOpen, setMenuOpen] = useState(false);
  const roleLabel = ROLE_LABELS[role ?? (area === "operator" ? "operator" : "store_staff")];
  type Item = { href: string; label: string; icon: typeof Home };
  const isAdmin = operatorRole === "admin";
  const groups: { label: string; items: Item[] }[] = area === "store" && blocked
    ? [{ label: "Acesso limitado", items: [{ href: "/loja/mensalidade", label: "Mensalidade", icon: Receipt }, { href: "/loja/suporte", label: "Suporte", icon: LifeBuoy }] }]
    : area === "operator"
    ? [
      { label: "Hoje", items: [
        { href: "/operador/caixa", label: "Caixa de entrada", icon: Inbox },
        { href: "/operador/tarefas", label: "Lembretes", icon: AlarmClock },
      ] },
      { label: "Análise de crédito", items: [
        { href: "/operador/fila", label: "Fila de análise", icon: Home },
        { href: "/operador/analise", label: "Modo análise", icon: ScanSearch },
        { href: "/operador/solicitacoes", label: "Solicitações", icon: FileText },
        { href: "/operador/restricoes", label: "Restrições de CPF", icon: ShieldAlert },
      ] },
      { label: "Cobrança e financeiro", items: [
        { href: "/operador/cobranca-hoje", label: "Cobrança do dia", icon: PhoneCall },
        { href: "/operador/vencidas", label: "Vencidas e cobrança", icon: CalendarX2 },
        { href: "/operador/cobrancas", label: "Cobranças", icon: WalletCards },
        { href: "/operador/repasses", label: "Repasses", icon: Banknote },
        { href: "/operador/cancelamentos", label: "Cancelamentos", icon: Undo2 },
        { href: "/operador/mensalidades", label: "Mensalidades", icon: Receipt },
        { href: "/operador/fechamento", label: "Fechamento do mês", icon: ScrollText },
      ] },
      { label: "Lojas e resultados", items: [
        { href: "/operador/vendas", label: "Vendas", icon: ShoppingBag },
        { href: "/operador/contratos", label: "Contratos pendentes", icon: FileText },
        { href: "/operador/clientes", label: "Clientes", icon: UserRound },
        { href: "/operador/lojas", label: "Lojas", icon: Store },
        { href: "/operador/saude-lojas", label: "Saúde das lojas", icon: Activity },
        { href: "/operador/comunicados", label: "Comunicados", icon: Megaphone },
        { href: "/operador/materiais", label: "Materiais de divulgação", icon: Images },
        { href: "/operador/atendimentos", label: "Atendimento ao cliente", icon: Headset },
        { href: "/operador/avisos-clientes", label: "Avisos no app do cliente", icon: Megaphone },
        { href: "/operador/contatos-invalidos", label: "Contatos inválidos", icon: PhoneCall },
        { href: "/operador/cadastros-parecidos", label: "Cadastros parecidos", icon: Users },
        { href: "/operador/suporte", label: "Suporte", icon: LifeBuoy },
        { href: "/operador/painel", label: "Painel gerencial", icon: BarChart3 },
        { href: "/operador/relatorios", label: "Relatórios", icon: LineChart },
        { href: "/operador/relatorios/montar", label: "Montar relatório", icon: FileText },
        { href: "/operador/safra", label: "Inadimplência por safra", icon: Layers },
        { href: "/operador/indicadores", label: "Indicadores", icon: BarChart3 },
      ] },
      { label: "Sistema", items: [
        ...(isAdmin ? [
          { href: "/operador/configuracoes", label: "Política de crédito", icon: Percent },
          { href: "/operador/mensagens", label: "Mensagens ao cliente", icon: Mail },
          { href: "/operador/whatsapp", label: "WhatsApp", icon: MessageCircle },
          { href: "/operador/equipe", label: "Equipe", icon: Users },
        ] : []),
        { href: "/operador/respostas", label: "Respostas prontas", icon: MessageSquareText },
        { href: "/operador/avaliacoes", label: "Avaliações", icon: Star },
        { href: "/operador/feriados", label: "Feriados", icon: CalendarX2 },
        { href: "/operador/lgpd", label: "LGPD", icon: ShieldAlert },
        { href: "/operador/auditoria", label: "Auditoria", icon: ScrollText },
        { href: "/operador/seguranca", label: "Segurança", icon: ShieldAlert },
        { href: "/operador/ajuda", label: "Ajuda", icon: CircleHelp },
        { href: "/operador/saude", label: "Saúde do sistema", icon: Activity },
      ] },
    ]
    : [
      { label: "Vendas", items: [
        { href: "/loja", label: "Visão geral", icon: Home },
        { href: "/loja/solicitacoes", label: "Solicitações", icon: FileText },
        { href: "/loja/fichas", label: "Fichas recebidas", icon: ClipboardList },
        { href: "/loja/consulta", label: "Consultar CPF", icon: Search },
        { href: "/loja/clientes", label: "Clientes", icon: UserRound },
        { href: "/loja/recompra", label: "Clientes para nova compra", icon: Sparkles },
        { href: "/loja/produtos", label: "Produtos e planos", icon: Package },
        { href: "/loja/simulador", label: "Simulador", icon: Calculator },
      ] },
      ...(!storeCan({ role: role ?? "store_staff", staff_profile: staffProfile }, "financeiro") ? [] : [{ label: "Financeiro", items: [
        { href: "/loja/recebiveis", label: "Recebíveis", icon: CalendarClock },
        { href: "/loja/repasses", label: "Repasses", icon: Banknote },
        { href: "/loja/relatorios", label: "Saúde da carteira", icon: LineChart },
        { href: "/loja/mensalidade", label: "Mensalidade", icon: Receipt },
      ] }]),
      { label: "Loja", items: [
        { href: "/loja/perfil", label: "Dados da loja", icon: Building2 },
        { href: "/loja/divulgacao", label: "Link e cartaz", icon: Megaphone },
        { href: "/loja/materiais", label: "Materiais de divulgação", icon: Images },
        { href: "/loja/etiquetas", label: "Etiquetas e simulador", icon: Percent },
        { href: "/loja/avaliacoes", label: "Avaliações", icon: Star },
        { href: "/loja/mural", label: "Mural da equipe", icon: MessageSquareText },
        { href: "/loja/treinamento", label: "Treinamento", icon: CircleHelp },
        { href: "/loja/novidades", label: "Novidades", icon: Sparkles },
        { href: "/loja/comunicados", label: "Comunicados", icon: Mail },
        // Team management is for the store admin only; the page re-checks the role.
        ...(role === "store_admin" ? [{ href: "/loja/equipe", label: "Equipe", icon: Users }, { href: "/loja/desempenho", label: "Desempenho", icon: Trophy }] : []),
        { href: "/loja/historico", label: "Histórico", icon: History },
        { href: "/loja/suporte", label: "Suporte", icon: LifeBuoy },
        { href: "/loja/ajuda", label: "Como funciona", icon: CircleHelp },
      ] },
    ];

  const isActive = (href: string) => pathname === href || (href !== "/loja" && pathname.startsWith(`${href}/`) && pathname !== "/loja/solicitacoes/nova") || (pathname.startsWith("/crediario/carnes/") && (href === "/operador/cobrancas" || href === "/loja/solicitacoes"));
  const tabs: Item[] = blocked ? [] : area === "operator"
    ? [{ href: "/operador/caixa", label: "Caixa", icon: Inbox }, { href: "/operador/fila", label: "Fila", icon: Home }, { href: "/operador/cobranca-hoje", label: "Cobrar", icon: PhoneCall }, { href: "/operador/tarefas", label: "Lembretes", icon: AlarmClock }]
    : [{ href: "/loja", label: "Início", icon: Home }, { href: "/loja/solicitacoes", label: "Solicitações", icon: FileText }, { href: "/loja/clientes", label: "Clientes", icon: UserRound }, { href: "/loja/repasses", label: "Repasses", icon: Banknote }];

  return <div className={`dashboard-shell${menuOpen ? " menu-open" : ""}`}>
    <a href="#conteudo" className="skip-link">Pular para o conteúdo</a>
    <div className="dashboard-frame">
      {menuOpen && <button type="button" className="sidebar-overlay" aria-label="Fechar menu" onClick={() => setMenuOpen(false)} />}
      <aside className={`app-sidebar${menuOpen ? " is-open" : ""}`} onClick={(event) => { if ((event.target as HTMLElement).closest("a")) setMenuOpen(false); }}>
        <button type="button" className="sidebar-close" aria-label="Fechar menu" onClick={() => setMenuOpen(false)}><X size={20} /></button>
        <Link href={area === "operator" ? "/operador/fila" : "/loja"} className="sidebar-brand" aria-label={"CredMaisPay, in\u00edcio"}>
          <Image src="/brand/credmaispay.png" alt="CredMaisPay" width={2170} height={725} priority />
        </Link>
        <div className="sidebar-workspace">
          <span className="workspace-avatar">{area === "operator" ? "CP" : (storeName ?? "L").slice(0, 1).toUpperCase()}</span>
          <span className="workspace-copy"><strong>{area === "operator" ? "CredMaisPay" : storeName ?? "Loja"}</strong><small>{area === "operator" ? "Painel de opera\u00e7\u00e3o" : "Unidade cadastrada"}</small></span>
        </div>
        <nav className="sidebar-nav" aria-label={area === "operator" ? "Navega\u00e7\u00e3o do operador" : "Navega\u00e7\u00e3o da loja"}>
          {area === "store" && !blocked && <Link href="/loja/solicitacoes/nova" className="sidebar-cta" aria-current={pathname === "/loja/solicitacoes/nova" ? "page" : undefined}><FilePlus2 size={15} /><span>Nova solicitação</span></Link>}
          {groups.map((group) => <div key={group.label} className="grid gap-px">
            <span className="sidebar-group-label">{group.label}</span>
            {group.items.map(({ href, label, icon: Icon }) => {
              const active = isActive(href);
              return <Link key={href} href={href} className="rail-button" title={label} aria-current={active ? "page" : undefined}><Icon size={16} /><span>{label}</span></Link>;
            })}
          </div>)}
          <span className="rail-spacer" />
        </nav>
        <Link href={area === "operator" ? "/operador/conta" : "/loja/conta"} className="sidebar-account" aria-current={pathname.endsWith("/conta") ? "page" : undefined}><span className="sidebar-account-avatar">{roleLabel.slice(0, 1)}</span><span><strong>{roleLabel}</strong><small>Minha conta</small></span></Link>
        <form action={signOut} className="sidebar-signout"><button type="submit" className="rail-button"><LogOut size={16} /><span>Sair</span></button></form>
      </aside>
      <div className="dashboard-main">
        <header className="topbar">
          <button type="button" className="mobile-menu-button" aria-label="Abrir menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)}><Menu size={22} /></button>
          <Link href={area === "operator" ? "/operador/fila" : "/loja"} className="mobile-brand" aria-label="CredMaisPay, início"><Image src="/brand/credmaispay.png" alt="CredMaisPay" width={2170} height={725} /></Link>
          <div className="topbar-brand"><span className="topbar-caption">CredMaisPay</span><span className="topbar-divider" /><strong>{area === "operator" ? "Painel do operador" : storeName ?? "\u00c1rea da loja"}</strong></div>
          <div className="topbar-actions">{!blocked && <TopbarTools area={area} />}<RealtimeRefresh area={area} /><form action={signOut} className="topbar-signout"><button className="button-secondary" type="submit"><LogOut size={14} /> Sair</button></form></div>
        </header>
        {notice && <p className="platform-notice" role="status">{notice}</p>}
        <main id="conteudo" tabIndex={-1}>{children}</main>
      </div>
      {tabs.length > 0 && <nav className="mobile-tabbar" aria-label="Atalhos">
        {tabs.slice(0, 2).map(({ href, label, icon: Icon }) => <Link key={href} href={href} aria-current={isActive(href) ? "page" : undefined}><Icon size={20} /><span>{label}</span></Link>)}
        {area === "store"
          ? <Link href="/loja/solicitacoes/nova" className="mobile-tab-cta" aria-current={pathname === "/loja/solicitacoes/nova" ? "page" : undefined}><span><Plus size={22} /></span><small>Nova</small></Link>
          : null}
        {tabs.slice(2, area === "store" ? 3 : 4).map(({ href, label, icon: Icon }) => <Link key={href} href={href} aria-current={isActive(href) ? "page" : undefined}><Icon size={20} /><span>{label}</span></Link>)}
        <button type="button" onClick={() => setMenuOpen(true)} aria-expanded={menuOpen}><Menu size={20} /><span>Menu</span></button>
      </nav>}
    </div>
  </div>;
}
