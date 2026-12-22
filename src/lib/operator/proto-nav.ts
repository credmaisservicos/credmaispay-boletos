import { operatorNavigation } from "@/lib/operator/navigation";

/** Sidebar of the "Painel do Operador" prototype v2, each entry pointing to the real route that does that job. */
export type ProtoNavItem = {
  id: string;
  label: string;
  icon: string;
  href: string;
  /** Routes whose badge counts add up on this entry (keys of loadOperatorCounts). */
  countPaths?: string[];
  hot?: boolean;
  bad?: boolean;
  /** Folded under "Mais (n)" in its group until opened. */
  more?: string;
  /** Other routes that also light this entry (sibling screens of the same job). */
  also?: string[];
};
export type ProtoNavGroup = { group: string; items: ProtoNavItem[] };

const NAV: ProtoNavGroup[] = [
  { group: "Início", items: [
    { id: "precisa", label: "Precisa de você", icon: "home", href: "/operador/caixa", countPaths: ["/operador/caixa"], hot: true, also: ["/operador/pendencias", "/operador/tarefas", "/operador/notificacoes"] },
  ] },
  { group: "Crédito", items: [
    { id: "fila", label: "Fila de análise", icon: "inbox", href: "/operador/fila", countPaths: ["/operador/fila"], hot: true, also: ["/operador/solicitacoes", "/operador/restricoes"] },
    { id: "analisar", label: "Analisar", icon: "layers", href: "/operador/analise" },
    { id: "fichas-online", label: "Fichas online", icon: "globe", href: "/operador/fichas" },
    { id: "identidade", label: "Identidade", icon: "idcard", href: "/operador/identidade", countPaths: ["/operador/identidade"], hot: true },
    { id: "aceite", label: "Aguardando aceite", icon: "clock", href: "/operador/contratos", countPaths: ["/operador/contratos"] },
    { id: "consultas", label: "Consultas de crédito", icon: "search", href: "/operador/consultas" },
    { id: "preaprovados", label: "Pré-aprovados", icon: "star", href: "/operador/pre-aprovados" },
  ] },
  { group: "Dinheiro", items: [
    { id: "visao", label: "Visão geral", icon: "gauge", href: "/operador/financeiro", also: ["/operador/tesouraria", "/operador/movimentacoes"] },
    { id: "recebimentos", label: "Recebimentos", icon: "cash", href: "/operador/financeiro/recebimentos" },
    { id: "antecipacoes", label: "Antecipações", icon: "bolt", href: "/operador/repasses", countPaths: ["/operador/repasses"], hot: true },
    { id: "conciliacao", label: "Conciliação", icon: "scale", href: "/operador/conciliacao" },
    { id: "fechamento", label: "Fechamento do mês", icon: "calendar", href: "/operador/fechamento" },
    { id: "mensalidades", label: "Mensalidades", icon: "receipt", href: "/operador/mensalidades", more: "dinheiro-mais" },
    { id: "despesas", label: "Despesas", icon: "wallet", href: "/operador/custos", more: "dinheiro-mais" },
  ] },
  { group: "Cobrança", items: [
    { id: "cobranca", label: "Cobrança", icon: "phone", href: "/operador/cobranca-hoje", hot: true, also: ["/operador/vencidas", "/operador/cobrancas"] },
    { id: "contatos-invalidos", label: "Contatos inválidos", icon: "phoneOff", href: "/operador/contatos-invalidos", more: "cobranca-mais" },
    { id: "envios", label: "Envios", icon: "send", href: "/operador/entregas", more: "cobranca-mais", bad: true },
    { id: "importar", label: "Importar planilha", icon: "upload", href: "/operador/cobrancas/lote", more: "cobranca-mais" },
    { id: "avisos", label: "Avisos automáticos", icon: "bell", href: "/operador/cobrancas/lembretes", more: "cobranca-mais" },
  ] },
  { group: "Atendimento", items: [
    { id: "app-clientes", label: "Clientes do app", icon: "chat", href: "/operador/atendimentos", countPaths: ["/operador/atendimentos"], hot: true, also: ["/operador/respostas"] },
    { id: "suporte", label: "Suporte às lojas", icon: "store", href: "/operador/suporte", countPaths: ["/operador/suporte"], hot: true },
    { id: "clientes", label: "Clientes", icon: "users", href: "/operador/clientes", also: ["/operador/cadastros-parecidos", "/operador/cpf"] },
    { id: "cancelamentos", label: "Cancelamentos", icon: "xcircle", href: "/operador/cancelamentos", countPaths: ["/operador/cancelamentos"], bad: true, also: ["/operador/pos-venda"] },
  ] },
  { group: "Rede de lojas", items: [
    { id: "lojas", label: "Lojas", icon: "building", href: "/operador/lojas", also: ["/operador/vendas", "/operador/saude-lojas"] },
    { id: "cadastros", label: "Cadastros de lojas", icon: "file", href: "/operador/lojas/cadastros", hot: true },
    { id: "materiais", label: "Materiais", icon: "image", href: "/operador/materiais" },
  ] },
  { group: "Gestão", items: [
    { id: "painel-gerencial", label: "Painel gerencial", icon: "chart", href: "/operador/painel", also: ["/operador/indicadores"] },
    { id: "resultados", label: "Resultados", icon: "trending", href: "/operador/relatorios", also: ["/operador/safra"] },
    { id: "auditoria", label: "Auditoria", icon: "file", href: "/operador/auditoria" },
    { id: "lgpd", label: "LGPD", icon: "shield", href: "/operador/lgpd" },
    { id: "seguranca", label: "Segurança", icon: "lock", href: "/operador/seguranca" },
    { id: "monitoramento", label: "Monitoramento", icon: "activity", href: "/operador/saude" },
  ] },
];

const AJUSTES: ProtoNavItem[] = [
  { id: "configuracoes", label: "Configurações", icon: "gear", href: "/operador/configuracoes" },
  { id: "integracoes", label: "Integrações", icon: "plug", href: "/operador/configuracoes/integracoes" },
  { id: "mensagens", label: "Mensagens automáticas", icon: "message", href: "/operador/mensagens" },
  { id: "whatsapp", label: "WhatsApp", icon: "chat", href: "/operador/whatsapp" },
  { id: "feriados", label: "Feriados", icon: "calendar", href: "/operador/configuracoes/feriados" },
  { id: "equipe", label: "Equipe", icon: "users", href: "/operador/equipe" },
  { id: "perfil", label: "Meu perfil", icon: "idcard", href: "/operador/conta" },
  { id: "ajuda", label: "Ajuda", icon: "help", href: "/operador/ajuda" },
];

/** Every screen the role may open (same filter as the previous menu), for the sidebar and the Ctrl+K palette. */
export function operatorScreens(role: string | null | undefined) {
  return operatorNavigation(role).flatMap((group) => group.items.flatMap((item) => item.tabs.map((tab) => ({ href: tab.href, label: tab.label, group: group.label, description: tab.description }))));
}

export function protoNavigation(role: string | null | undefined) {
  const allowed = new Set(operatorScreens(role).map((screen) => screen.href));
  // Pages that exist for every operator even when the previous menu did not list them.
  for (const href of ["/operador/caixa", "/operador/conta", "/operador/ajuda", "/operador/analise"]) allowed.add(href);
  const groups = NAV.map((group) => ({ ...group, items: group.items.filter((item) => allowed.has(item.href)) })).filter((group) => group.items.length);
  const ajustes = AJUSTES.filter((item) => allowed.has(item.href));
  return { groups, ajustes };
}
