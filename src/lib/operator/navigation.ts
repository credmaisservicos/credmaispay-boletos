import { Archive, CircleHelp, FileSignature, FileText, Headset, Inbox, LineChart, Monitor, Percent, PhoneCall, ShieldCheck, Store, Users, Wallet, type LucideIcon } from "lucide-react";
import { operatorCan } from "./permissions";

type SearchParams = Record<string, string | string[] | undefined>;

export function operatorHomeHref(role: string | null | undefined, searchParams?: SearchParams) {
  const path = role === "finance" ? "/operador/conciliacao" : role === "admin" ? "/operador/caixa" : "/operador/fila";
  if (!searchParams) return path;

  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams)) {
    if (Array.isArray(value)) value.forEach((item) => query.append(key, item));
    else if (value !== undefined) query.append(key, value);
  }
  return query.size ? `${path}?${query}` : path;
}

/** `more`: reachable from the module's "Mais" menu instead of the tab bar. `contextual`: shown only while open. */
type Tab = { href: string; label: string; admin?: boolean; credit?: boolean; finance?: boolean; contextual?: boolean; more?: boolean; description?: string };
type NavGroup = { label: string; items: { href: string; label: string; icon: LucideIcon; tabs: Tab[] }[]; tools?: true; collapsible?: true };

const descriptions: Record<string, string> = {
  "/operador/fichas": "Veja as fichas enviadas pelos formulários das lojas.",
  "/operador/identidade": "Confira as identidades que aguardam análise antes do aceite do contrato.",
  "/operador/caixa": "Priorize o que pede ação hoje, entre crédito, atendimento, cobrança e antecipações.",
  "/operador/pendencias": "Acompanhe, atribua e conclua pendências no quadro da equipe.",
  "/operador/tarefas": "Registre lembretes com prazo e acompanhe seus retornos.",
  "/operador/atendimentos": "Leia e responda aos pedidos dos clientes.",
  "/operador/suporte": "Atenda aos chamados enviados pelas lojas.",
  "/operador/fila": "Abra as propostas que aguardam decisão de crédito.",
  "/operador/solicitacoes": "Encontre propostas por cliente, protocolo, loja ou situação.",
  "/operador/analise": "Revise as propostas da fila uma por vez.",
  "/operador/restricoes": "Consulte as restrições registradas para um CPF.",
  "/operador/consultas": "Acompanhe consultas ao bureau e o uso de créditos.",
  "/operador/pre-aprovados": "Acompanhe ofertas disponíveis, usadas e vencidas.",
  "/operador/cobranca-hoje": "Priorize contatos, retornos prometidos e pedidos de acordo.",
  "/operador/vencidas": "Confira parcelas vencidas, acordos em atraso e recuperações.",
  "/operador/cobrancas": "Localize parcelas e confira boletos, vencimentos e pagamentos.",
  "/operador/entregas": "Confira o resultado de envios e resolva falhas de entrega.",
  "/operador/cobrancas/lote": "Revise planilhas de boletos e baixas antes de aplicar o lote.",
  "/operador/cobrancas/lembretes": "Consulte a fila de lembretes automáticos e as falhas por canal.",
  "/operador/mensagens": "Configure os textos enviados automaticamente aos clientes.",
  "/operador/whatsapp": "Confira a conexão e os remetentes de WhatsApp.",
  "/operador/conciliacao": "Resolva divergências entre os registros do sistema e do Asaas.",
  "/operador/financeiro": "Veja as pendências financeiras de hoje e o andamento das antecipações.",
  "/operador/repasses": "Acompanhe as antecipações e as transferências às lojas.",
  "/operador/movimentacoes": "Consulte o histórico de pagamentos, tarifas, estornos e transferências.",
  "/operador/fechamento": "Confira os registros do mês e baixe o demonstrativo contábil.",
  "/operador/financeiro/recebimentos": "Parcelas a vencer, em atraso e pagas, por loja.",
  "/operador/custos": "Registre despesas e acompanhe custos por mês.",
  "/operador/tesouraria": "Veja o que entrou e saiu pelo crediário e os compromissos.",
  "/operador/lojas": "Encontre uma unidade e abra seu cadastro, operação e situação financeira.",
  "/operador/lojas/cadastros": "Revise cadastros de novas lojas e unidades.",
  "/operador/mensalidades": "Acompanhe adesões, mensalidades e pagamentos das lojas.",
  "/operador/vendas": "Localize vendas em andamento ou concluídas por loja e cliente.",
  "/operador/contratos": "Acompanhe contratos que o cliente ainda precisa aceitar.",
  "/operador/cancelamentos": "Revise solicitações de cancelamento e seus efeitos na cobrança.",
  "/operador/pos-venda": "Veja entregas, retiradas e trocas registradas pelas lojas.",
  "/operador/clientes": "Localize clientes e abra seu histórico no crediário.",
  "/operador/contatos-invalidos": "Encontre dados de contato que precisam de correção.",
  "/operador/cadastros-parecidos": "Confira cadastros parecidos antes de tratar uma duplicidade.",
  "/operador/comunicados": "Publique e acompanhe os avisos enviados às lojas.",
  "/operador/avisos-clientes": "Gerencie avisos exibidos no aplicativo do cliente.",
  "/operador/painel": "Veja os indicadores operacionais do crediário.",
  "/operador/relatorios": "Compare o desempenho financeiro por período.",
  "/operador/safra": "Compare o pagamento de parcelas por mês de origem das vendas.",
  "/operador/saude-lojas": "Acompanhe atividade e sinais de atenção na rede.",
  "/operador/indicadores": "Acompanhe o andamento e o resultado da operação no período.",
  "/operador/indicadores/risco": "Acompanhe a inadimplência na 1ª parcela, o atraso por faixa e o prazo do crédito.",
  "/operador/relatorios/atendimentos": "Compare o volume e os prazos de atendimento.",
  "/operador/relatorios/montar": "Monte um relatório com as medidas e filtros de que precisa.",
  "/operador/configuracoes": "Busque os ajustes da plataforma, incluindo crédito, cobrança e repasses.",
  "/operador/configuracoes/integracoes": "Confira os serviços conectados e configure os canais de comunicação.",
  "/operador/configuracoes/feriados": "Consulte as datas que afetam os prazos da operação.",
  "/operador/respostas": "Organize os textos de resposta usados no atendimento.",
  "/operador/equipe": "Gerencie papéis e acessos dos operadores.",
  "/operador/auditoria": "Consulte alterações realizadas por usuários e rotinas.",
  "/operador/seguranca": "Revise eventos e configurações de segurança.",
  "/operador/lgpd": "Trate pedidos de acesso, correção ou exclusão de dados.",
  "/operador/saude": "Confira a execução das rotinas e os registros de falhas.",
  "/operador/ajuda": "Encontre orientações sobre as rotinas do operador.",
  "/operador/rua": "Acompanhe a equipe de rua e seus resultados.",
  "/operador/indicacoes": "Acompanhe indicações e recompensas.",
  "/operador/demonstracao": "Gere um link para mostrar o painel a uma loja.",
  "/operador/materiais": "Organize os materiais de divulgação das lojas.",
  "/operador/avaliacoes": "Confira as notas de compras e atendimento e responda aos clientes.",
  "/operador/tv": "Exiba o andamento da operação em uma tela compartilhada.",
  "/operador/prospeccao": "Acompanhe os contatos com potenciais lojas parceiras.",
  "/operador/funil-comercial": "Compare o avanço dos contatos entre as etapas comerciais.",
};

// Sectors follow the credit life cycle (docs/arquitetura/setores.md). Each sector's first tab is its desk; the tab bar keeps
// the daily work and the rest sits in the sector's "Mais" menu. Functions with no operation yet wait under Ajustes for admins.
// Every route and page permission stays the same.
export function operatorNavigation(operatorRole: string | null | undefined) {
  const canAdmin = operatorRole === "admin";
  const canManageCredit = operatorCan(operatorRole, "credit");
  const canManageFinance = operatorCan(operatorRole, "finance");
  const mod = (label: string, icon: LucideIcon, ...all: Tab[]): NavGroup["items"] => {
    const tabs = all.filter((tab) => (!tab.admin || canAdmin) && (!tab.credit || canManageCredit) && (!tab.finance || canManageFinance))
      .map((tab) => ({ ...tab, description: descriptions[tab.href] }));
    return tabs.length ? [{ href: tabs[0].href, label, icon, tabs }] : [];
  };
  const sectors: NavGroup["items"] = [
    ...mod("Minha mesa", Inbox, { href: "/operador/caixa", label: "Caixa de entrada" }, { href: "/operador/pendencias", label: "Fila de pendências", more: true }, { href: "/operador/tarefas", label: "Lembretes", more: true }),
    ...mod("Comercial", Store,
      { href: "/operador/saude-lojas", label: "Saúde da rede" },
      { href: "/operador/lojas", label: "Lojas" },
      { href: "/operador/lojas/cadastros", label: "Cadastros de lojas", admin: true },
      { href: "/operador/vendas", label: "Vendas da rede", more: true },
      { href: "/operador/materiais", label: "Materiais", more: true }),
    ...mod("Crédito", FileText,
      { href: "/operador/fila", label: "Fila de análise" },
      { href: "/operador/fichas", label: "Fichas online", credit: true },
      { href: "/operador/analise", label: "Analisar em sequência", contextual: true },
      { href: "/operador/solicitacoes", label: "Todas as solicitações", more: true },
      { href: "/operador/consultas", label: "Consultas de crédito", more: true },
      { href: "/operador/pre-aprovados", label: "Crédito pré-aprovado", credit: true, more: true },
      { href: "/operador/restricoes", label: "Restrições de CPF", credit: true, more: true }),
    ...mod("Formalização", FileSignature,
      { href: "/operador/contratos", label: "Aguardando aceite" },
      { href: "/operador/identidade", label: "Identidade", credit: true }),
    ...mod("Cobrança", PhoneCall,
      { href: "/operador/cobranca-hoje", label: "Hoje" },
      { href: "/operador/vencidas", label: "Em atraso e acordos" },
      { href: "/operador/cobrancas", label: "Parcelas e boletos" },
      { href: "/operador/contatos-invalidos", label: "Contatos inválidos", more: true },
      { href: "/operador/entregas", label: "Envios", more: true },
      { href: "/operador/cobrancas/lote", label: "Em lote", more: true },
      { href: "/operador/cobrancas/lembretes", label: "Avisos automáticos", more: true }),
    ...mod("Financeiro", Wallet,
      { href: "/operador/conciliacao", label: "Conciliação" },
      { href: "/operador/financeiro", label: "Visão geral" },
      { href: "/operador/financeiro/recebimentos", label: "Recebimentos" },
      { href: "/operador/repasses", label: "Antecipações" },
      { href: "/operador/fechamento", label: "Fechamento", more: true },
      { href: "/operador/movimentacoes", label: "Movimentações", finance: true, more: true },
      { href: "/operador/mensalidades", label: "Mensalidades", more: true },
      { href: "/operador/custos", label: "Despesas", finance: true, more: true },
      { href: "/operador/tesouraria", label: "Tesouraria", finance: true, more: true }),
    ...mod("Atendimento", Headset,
      { href: "/operador/atendimentos", label: "Atendimento ao cliente" },
      { href: "/operador/suporte", label: "Suporte às lojas" },
      { href: "/operador/clientes", label: "Clientes" },
      { href: "/operador/respostas", label: "Respostas prontas", more: true },
      { href: "/operador/cancelamentos", label: "Cancelamentos", more: true },
      { href: "/operador/pos-venda", label: "Pós-venda", more: true }),
    ...mod("Risco e compliance", ShieldCheck,
      { href: "/operador/safra", label: "Safra" },
      { href: "/operador/auditoria", label: "Auditoria" },
      { href: "/operador/lgpd", label: "LGPD" },
      { href: "/operador/seguranca", label: "Segurança", more: true },
      { href: "/operador/cadastros-parecidos", label: "Cadastros parecidos", more: true }),
    ...mod("Diretoria", LineChart,
      { href: "/operador/painel", label: "Painel gerencial" },
      { href: "/operador/indicadores", label: "Indicadores" },
      { href: "/operador/indicadores/risco", label: "Risco da carteira" },
      { href: "/operador/relatorios", label: "Resultados financeiros" },
      { href: "/operador/relatorios/atendimentos", label: "Atendimento", more: true },
      { href: "/operador/relatorios/montar", label: "Montar relatório", more: true }),
  ];
  const pick = (...labels: string[]) => labels.flatMap((label) => sectors.filter((item) => item.label === label));
  // The role's own sectors come first, right after the personal desk.
  const own = operatorRole === "finance" ? ["Financeiro", "Cobrança"] : operatorRole === "analyst" ? ["Crédito", "Formalização"] : [];
  const firstGroup = [...pick("Minha mesa"), ...pick(...own)];
  const rest = (...labels: string[]) => pick(...labels.filter((label) => !own.includes(label)));
  const groups: NavGroup[] = [
    { label: "Mesa", items: firstGroup },
    { label: "Originação", items: rest("Comercial", "Crédito", "Formalização") },
    { label: "Carteira", items: rest("Cobrança", "Financeiro") },
    { label: "Relacionamento", items: rest("Atendimento") },
    { label: "Controle", items: rest("Risco e compliance", "Diretoria") },
    { label: "Ajustes", collapsible: true, items: [
      ...mod("Configurações", Percent,
        { href: "/operador/configuracoes", label: "Visão geral", admin: true },
        { href: "/operador/configuracoes/integracoes", label: "Integrações", admin: true },
        { href: "/operador/mensagens", label: "Mensagens automáticas", admin: true },
        { href: "/operador/whatsapp", label: "WhatsApp", admin: true },
        { href: "/operador/configuracoes/feriados", label: "Feriados" }),
      ...mod("Equipe", Users, { href: "/operador/equipe", label: "Equipe", admin: true }),
      ...mod("Monitoramento do sistema", Monitor, { href: "/operador/saude", label: "Monitoramento do sistema" }),
      ...mod("Ajuda", CircleHelp, { href: "/operador/ajuda", label: "Ajuda" }),
      // No operation uses these yet (0 records on 17/12/2026); they stay reachable for the administrator.
      ...mod("Funções em espera", Archive,
        { href: "/operador/rua", label: "Equipe de rua", admin: true },
        { href: "/operador/prospeccao", label: "Prospecção", admin: true, more: true },
        { href: "/operador/funil-comercial", label: "Funil comercial", admin: true, more: true },
        { href: "/operador/indicacoes", label: "Indique e ganhe", admin: true, more: true },
        { href: "/operador/comunicados", label: "Comunicados às lojas", admin: true, more: true },
        { href: "/operador/avisos-clientes", label: "Avisos no app", admin: true, more: true },
        { href: "/operador/avaliacoes", label: "Avaliações", admin: true, more: true },
        { href: "/operador/demonstracao", label: "Link de demonstração", admin: true, more: true },
        { href: "/operador/tv", label: "Tela de acompanhamento", admin: true, more: true }),
    ] },
  ];
  return groups.filter((group) => group.items.length);
}
