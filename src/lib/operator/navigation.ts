import { Headset, Wallet, Inbox, PhoneCall, Megaphone, Sparkles, CircleHelp, ShoppingBag, Mail, ShieldAlert, LineChart, ScrollText, SearchCheck, FileText, Percent, Monitor, Store, UserRound, Users, type LucideIcon } from "lucide-react";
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

type Tab = { href: string; label: string; admin?: boolean; credit?: boolean; contextual?: boolean; description?: string };
type NavGroup = { label: string; items: { href: string; label: string; icon: LucideIcon; tabs: Tab[] }[]; tools?: true; collapsible?: true };

const descriptions: Record<string, string> = {
  "/operador/fichas": "Veja as fichas enviadas pelos formulários das lojas.",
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

export function operatorNavigation(operatorRole: string | null | undefined) {
  const canAdmin = operatorRole === "admin";
  const canManageCredit = operatorCan(operatorRole, "credit");
  const canManageFinance = operatorCan(operatorRole, "finance");
  const mod = (label: string, icon: LucideIcon, ...all: Tab[]): NavGroup["items"] => {
    const tabs = all.filter((tab) => (!tab.admin || canAdmin) && (!tab.credit || canManageCredit)).map((tab) => ({ ...tab, description: descriptions[tab.href] }));
    return tabs.length ? [{ href: tabs[0].href, label, icon, tabs }] : [];
  };
  const page = (href: string, label: string, icon: LucideIcon, admin = false) => mod(label, icon, { href, label, admin });
  // The daily work stays in sight. Settings and occasional tools wait closed below it; every route and permission is the same.
  const daily: NavGroup["items"] = [
        ...mod("Caixa de entrada", Inbox, { href: "/operador/caixa", label: "Caixa de entrada" }, { href: "/operador/pendencias", label: "Fila de pendências" }, { href: "/operador/tarefas", label: "Lembretes" }),
        ...mod("Crédito", FileText, { href: "/operador/fila", label: "Fila de análise" }, { href: "/operador/fichas", label: "Fichas online", credit: true }, { href: "/operador/solicitacoes", label: "Todas as solicitações" }, { href: "/operador/analise", label: "Analisar em sequência", contextual: true }),
        ...mod("Cobrança", PhoneCall,
          { href: "/operador/cobranca-hoje", label: "Hoje" },
          { href: "/operador/vencidas", label: "Em atraso e acordos" },
          { href: "/operador/cobrancas", label: "Parcelas e boletos" },
          { href: "/operador/entregas", label: "Envios" },
          { href: "/operador/cobrancas/lote", label: "Em lote", contextual: true },
          { href: "/operador/cobrancas/lembretes", label: "Avisos automáticos", contextual: true }),
        ...mod("Financeiro", Wallet,
          { href: "/operador/conciliacao", label: "Conciliação" },
          { href: "/operador/financeiro", label: "Visão geral" },
          { href: "/operador/repasses", label: "Antecipações" },
          ...(canManageFinance ? [{ href: "/operador/movimentacoes", label: "Movimentações" }] : []),
          { href: "/operador/fechamento", label: "Fechamento" },
          { href: "/operador/mensalidades", label: "Mensalidades" },
          ...(canManageFinance ? [{ href: "/operador/custos", label: "Custos e resultado", contextual: true }, { href: "/operador/tesouraria", label: "Tesouraria", contextual: true }] : [])),
        ...mod("Atendimento", Headset, { href: "/operador/atendimentos", label: "Atendimento ao cliente" }, { href: "/operador/suporte", label: "Suporte às lojas" }),
        ...mod("Lojas", Store, { href: "/operador/lojas", label: "Lojas" }, { href: "/operador/lojas/cadastros", label: "Cadastros de lojas", admin: true }),
        ...mod("Vendas", ShoppingBag, { href: "/operador/vendas", label: "Vendas" }, { href: "/operador/contratos", label: "Aguardando aceite" }, { href: "/operador/cancelamentos", label: "Cancelamentos" }, { href: "/operador/pos-venda", label: "Pós-venda" }),
        ...mod("Clientes", UserRound, { href: "/operador/clientes", label: "Clientes" }, { href: "/operador/contatos-invalidos", label: "Contatos inválidos" }, { href: "/operador/cadastros-parecidos", label: "Cadastros parecidos" }),
        ...mod("Relatórios", LineChart, { href: "/operador/painel", label: "Painel gerencial" }, { href: "/operador/relatorios", label: "Resultados financeiros" }, { href: "/operador/safra", label: "Safra" }, { href: "/operador/saude-lojas", label: "Saúde das lojas" }, { href: "/operador/indicadores", label: "Indicadores" }, { href: "/operador/relatorios/atendimentos", label: "Atendimento" }, { href: "/operador/relatorios/montar", label: "Montar relatório" }),
  ];
  const first = operatorRole === "finance" ? ["Financeiro", "Cobrança"] : operatorRole === "analyst" ? ["Crédito"] : [];
  const operationLabels = ["Caixa de entrada", "Crédito", "Cobrança", "Financeiro", "Atendimento"];
  const networkLabels = ["Lojas", "Vendas", "Clientes"];
  const managementLabels = ["Relatórios"];
  const groups: NavGroup[] = [
      { label: "Operação", items: [...first.flatMap((label) => daily.filter((item) => item.label === label)), ...daily.filter((item) => operationLabels.includes(item.label) && !first.includes(item.label))] },
      { label: "Rede", items: daily.filter((item) => networkLabels.includes(item.label)) },
      { label: "Gestão", items: daily.filter((item) => managementLabels.includes(item.label)) },
      { label: "Ajustes", collapsible: true, items: [
        ...mod("Configurações", Percent, { href: "/operador/configuracoes", label: "Visão geral", admin: true }, { href: "/operador/configuracoes/feriados", label: "Feriados" }),
        ...mod("Integrações", Mail,
          { href: "/operador/configuracoes/integracoes", label: "Integrações", admin: true },
          { href: "/operador/mensagens", label: "Mensagens automáticas", admin: true },
          { href: "/operador/whatsapp", label: "WhatsApp", admin: true }),
        ...page("/operador/equipe", "Equipe", Users, true),
        ...mod("Auditoria e segurança", ScrollText, { href: "/operador/auditoria", label: "Auditoria" }, { href: "/operador/seguranca", label: "Segurança" }, { href: "/operador/lgpd", label: "LGPD" }),
        ...page("/operador/saude", "Monitoramento do sistema", Monitor),
        ...page("/operador/ajuda", "Ajuda", CircleHelp),
      ] },
      { label: "Mais ferramentas", tools: true, items: [
        ...(canManageCredit ? page("/operador/restricoes", "Restrições de CPF", ShieldAlert) : []),
        ...page("/operador/consultas", "Consultas de crédito", SearchCheck),
        ...(canManageCredit ? page("/operador/pre-aprovados", "Crédito pré-aprovado", Sparkles) : []),
        ...mod("Comunicados", Megaphone, { href: "/operador/comunicados", label: "Para as lojas" }, { href: "/operador/avisos-clientes", label: "No app do cliente" }),
        ...mod("Equipe de rua e prospecção", Users,
          { href: "/operador/rua", label: "Equipe de rua" },
          { href: "/operador/prospeccao", label: "Prospecção", admin: true },
          ...(canManageFinance ? [{ href: "/operador/funil-comercial", label: "Funil comercial" }] : [])),
        ...page("/operador/respostas", "Respostas prontas", Mail),
        ...page("/operador/indicacoes", "Indique e ganhe", Users),
        ...page("/operador/demonstracao", "Link de demonstração", Store),
        ...page("/operador/materiais", "Materiais", Megaphone),
        ...page("/operador/avaliacoes", "Avaliações", LineChart),
        ...page("/operador/tv", "Tela de acompanhamento", Monitor),
      ] },
    ];
  return groups;
}
