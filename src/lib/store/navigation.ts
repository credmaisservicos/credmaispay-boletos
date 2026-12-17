import {
  BadgeCheck, Bell, Building2, Calculator, CalendarClock, FileText, FileUp, History, Home, Inbox, LifeBuoy,
  LineChart, Megaphone, Monitor, Package, Receipt, SearchCheck, Settings, ShoppingBag, UserRound, Users, Wallet,
  type LucideIcon,
} from "lucide-react";
import { storeCan, type StaffPermissions } from "./permissions";

type StoreMember = { role: string; staff_profile?: string | null; staff_permissions?: StaffPermissions | Record<string, unknown> | null };
export type StoreDestination = { href: string; label: string; description: string };
export type StoreModule = { href: string; label: string; icon: LucideIcon; tabs: StoreDestination[] };
/** `focus`: while one of its screens is open, the sidebar shows only this group. */
export type StoreNavGroup = { label: string; items: StoreModule[]; tools?: true; focus?: true };

const destination = (path: string, label: string, description: string): StoreDestination => ({ href: `/loja${path}`, label, description });
const navModule = (label: string, icon: LucideIcon, ...tabs: StoreDestination[]): StoreModule => ({ href: tabs[0].href, label, icon, tabs });
const page = (icon: LucideIcon, path: string, label: string, description: string) => navModule(label, icon, destination(path, label, description));

export function storeHelpNavigation(member: StoreMember): StoreNavGroup {
  return { label: "Ajuda", items: [navModule("Ajuda", LifeBuoy,
    destination("/ajuda", "Central de ajuda", "Encontre uma orientação ou consulte o guia da tela anterior."),
    destination("/tutorial", "Tutorial", "Leia o passo a passo de cada tarefa do painel."),
    destination("/treinamento", "Treinamento", "Pratique as rotinas do crediário e confira o que aprendeu."),
    destination("/novidades", "Recursos do painel", "Encontre as ferramentas, os guias e os comunicados da CredCompras."),
    ...(storeCan(member, "suporte_ler") ? [destination("/suporte", "Suporte", "Abra e acompanhe seus chamados à CredCompras.")] : []),
  )] };
}

/** Shared by the sidebar, mobile shortcuts, search and the module directory. Server routes enforce access separately. */
export function storeNavigation(member: StoreMember, { blocked = false, multiUnit = false, networkAdmin = false } = {}): StoreNavGroup[] {
  const can = (capability: Parameters<typeof storeCan>[1]) => storeCan(member, capability);
  const monthly = destination("/mensalidade", "Mensalidade", "Confira a situação e o pagamento da mensalidade desta unidade.");
  if (blocked) return [{ label: "Acesso limitado", items: [navModule(monthly.label, Receipt, monthly), ...(can("suporte_ler") ? [
    page(LifeBuoy, "/suporte", "Suporte", "Abra um chamado ou acompanhe uma conversa com a CredCompras."),
  ] : [])] }];

  const sell = can("propostas_ler");
  const readsCustomers = can("clientes_ler");
  const importsCustomers = can("clientes_importar");
  const customerImport = destination("/clientes/importar", "Importar clientes", "Importe cadastros e confira os dados antes de salvar.");
  const finance = can("repasses_ler") || can("caixa_ler") || can("financeiro_ler");
  const admin = member.role === "store_admin";
  const consultations = [
    ...(can("consultas_fazer") ? [destination("/consultas", "Fazer consulta", "Escolha o tipo de consulta, confira o custo e confirme a finalidade.")] : []),
    ...(can("consultas_ler") ? [destination("/consultas/historico", "Consultas feitas", "Reabra um resultado ou o relatório de uma consulta já feita."),
      destination("/consultas/precos", "Preços", "Veja o custo de cada tipo antes de consultar.")] : []),
    ...(can("consultas_recarregar") ? [destination("/consultas/recarga", "Recarregar saldo", "Adicione créditos para a unidade fazer consultas.")] : []),
  ];
  const products = [
    ...(can("produtos_ler") ? [destination("/produtos", "Catálogo", "Consulte produtos, preços e variações cadastradas.")] : []),
    ...(can("estoque_ler") ? [destination("/produtos/estoque", "Estoque", "Confira o saldo das variações e os movimentos.")] : []),
    ...(can("produtos_importar") ? [destination("/produtos/importar", "Importar produtos", "Importe produtos em lote e confira nomes e preços antes de aplicar.")] : []),
  ];
  const money = [
    ...(finance ? [destination("/financeiro", "Visão geral", "Acompanhe os indicadores financeiros da unidade.")] : []),
    ...(can("repasses_ler") ? [destination("/repasses", "Antecipações", "Confira o que a loja tem a receber e as transferências concluídas.")] : []),
    ...(can("caixa_ler") ? [destination("/caixa", "Movimento do dia", "Confira entradas da loja e os registros do dia escolhido.")] : []),
    ...(can("mensalidade_ler") ? [monthly] : []),
    ...(can("financeiro_ler") ? [destination("/relatorios", "Saúde da carteira", "Veja vendas, aprovações e atrasos no período escolhido."),
      destination("/cobrancas", "Clientes em atraso", "Acompanhe parcelas em atraso. A cobrança é da CredCompras.")] : []),
  ];

  const network = (icon: LucideIcon, path: string, label: string, description: string) => navModule(label, icon, { href: `/unidades${path}`, label, description });
  const groups: StoreNavGroup[] = [
    ...(admin && networkAdmin ? [{ label: "Administração", focus: true as const, items: [
      network(Building2, "/equipe", "Administração das lojas", "Acompanhe cada loja, resolva pendências e cuide das equipes."),
      network(Inbox, "/pendencias", "Pendências das lojas", "Veja o que está parado hoje em cada loja."),
      network(FileText, "/solicitacoes", "Vendas das lojas", "Consulte solicitações e vendas de todas as lojas."),
      network(Wallet, "/financeiro", "Financeiro das lojas", "Acompanhe recebimentos e mensalidades de todas as lojas."),
      network(LineChart, "/resumo", "Comparar lojas", "Compare vendas, aprovações e antecipações."),
      network(Home, "", "Abrir o Balcão de uma loja", "Entre em uma loja para atender e vender."),
    ] }] : []),
    // The daily work in eight entries. Everything else keeps its route and waits closed in "Mais ferramentas", where it can be pinned.
    { label: "Dia a dia", items: [
      page(Home, "", "Início", "Veja o que precisa de atenção no balcão desta unidade."),
      ...(sell ? [page(FileText, "/solicitacoes", "Solicitações", "Acompanhe propostas e vendas."),
        page(Inbox, "/fichas", "Fichas online", "Confira o que chegou pelo link da loja.")] : []),
      ...(readsCustomers ? [navModule("Clientes", UserRound,
        destination("/clientes", "Clientes", "Encontre o cadastro, o histórico da compra e as formas de contato."),
        destination("/clientes/incompletos", "A completar", "Informe o CPF ou CNPJ dos nomes trazidos do sistema antigo."),
        destination("/clientes/empresas", "Empresas (PJ)", "Consulte e cadastre contatos empresariais separados."),
        ...(importsCustomers ? [customerImport] : []),
        ...(can("propostas_criar") ? [destination("/consulta", "Buscar cliente pelo CPF", "Consulte o histórico interno pelo CPF.")] : [])),
        page(BadgeCheck, "/pre-aprovados", "Crédito pré-aprovado", "Veja as ofertas e validades disponíveis para os clientes.")] : []),
      ...(products.length ? [navModule("Produtos", Package, ...products)] : []),
      ...(money.length ? [navModule(finance ? "Financeiro" : monthly.label, Wallet, ...money)] : []),
      // One settings area: each page keeps its route and its own access check; the module shows them in a section navigator.
      navModule("Configurações", Settings,
        destination("/perfil", "Dados da loja", "Confira os contatos, o endereço e a apresentação da unidade."),
        destination("/conta", "Minha conta e segurança", "Atualize sua senha, confira seus acessos e gerencie a verificação em duas etapas."),
        ...(admin ? [destination("/equipe", "Equipe e acessos", "Confira quem tem acesso à unidade e revise as permissões.")] : []),
        destination("/notificacoes/preferencias", "Notificações", "Escolha quais avisos receber e por qual canal."),
        ...(admin && can("repasses_ler") ? [destination("/repasses/conta", "Conta de recebimento", "Confira a chave Pix que recebe as antecipações.")] : []),
        ...(admin ? [destination("/contratos", "Contratos", "Consulte os contratos de credenciamento da unidade."),
          destination("/integracoes", "Integrações", "Crie e revogue chaves de API desta unidade.")] : [])),
    ] },
    { label: "Mais ferramentas", tools: true, items: [
      ...(can("propostas_criar") ? [page(Calculator, "/simulador", "Simular parcelas", "Confira as condições de parcelamento para o cliente.")] : []),
      ...(sell && readsCustomers ? [page(ShoppingBag, "/recompra", "Recompra", "Consulte e convide clientes autorizados para uma nova compra.")] : []),
      ...(importsCustomers && !readsCustomers ? [navModule(customerImport.label, FileUp, customerImport)] : []),
      page(Megaphone, "/divulgacao", "Link e cartaz", "Compartilhe o link da loja para receber fichas online."),
      ...(consultations.length ? [navModule("Consulta de crédito (bureau)", SearchCheck, ...consultations)] : []),
      ...(can("agenda_ler") ? [navModule("Orçamentos e contatos", CalendarClock,
        destination("/orcamentos", "Orçamentos", "Prepare propostas comerciais e combine o retorno com o cliente."),
        destination("/agenda", "Agenda da loja", "Veja os contatos e retornos que precisam de acompanhamento."))] : []),
      ...(sell || can("caixa_lancar") ? [page(ShoppingBag, "/vendas-pagas", "Vendas pagas", "Registre ou consulte vendas pagas na loja.")] : []),
      ...(can("pos_venda_ler") ? [page(ShoppingBag, "/pos-venda", "Pós-venda", "Acompanhe laboratório, retirada, entrega, troca ou devolução.")] : []),
      ...(admin && multiUnit && !networkAdmin ? [navModule("Unidades", Building2, { href: "/unidades/resumo", label: "Unidades", description: "Consulte a operação das lojas que administra." })] : []),
      navModule("Avisos", Bell,
        destination("/notificacoes", "Notificações", "Abra avisos de propostas, vendas e atendimentos."),
        destination("/comunicados", "Comunicados", "Leia os avisos enviados pela CredCompras.")),
      page(History, "/historico", "Atividades da loja", "Consulte o histórico da operação desta unidade."),
      ...(sell ? [page(Monitor, "/tv", "Tela do balcão", "Acompanhe o andamento das propostas em uma tela de atendimento.")] : []),
      ...(sell && can("agenda_ler") ? [page(LineChart, "/funil-comercial", "Funil comercial", "Identifique em que etapa cada oportunidade está.")] : []),
      ...(can("etiquetas_gerar") ? [page(Package, "/etiquetas", "Etiquetas", "Prepare etiquetas e cartazes de preço para os produtos.")] : []),
      page(Megaphone, "/materiais", "Materiais", "Baixe peças da CredCompras para divulgar o crediário."),
      ...(can("clientes_ler") ? [page(UserRound, "/avaliacoes", "Avaliações", "Leia as avaliações que clientes fizeram das compras.")] : []),
      page(Users, "/mural", "Mural da equipe", "Leia e publique recados da equipe da loja."),
      ...(admin ? [page(LineChart, "/desempenho", "Metas e ranking", "Acompanhe a meta mensal e as vendas da equipe.")] : []),
    ] },
  ];
  return groups.filter((group) => group.items.length);
}
