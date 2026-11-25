import {
  Bell, Building2, Calculator, CalendarClock, CircleHelp, FileText, History, Home, Inbox, LifeBuoy,
  LineChart, Megaphone, Monitor, Package, Receipt, Search, SearchCheck, ShoppingBag, Sparkles, UserRound, Users, Wallet,
  type LucideIcon,
} from "lucide-react";
import { storeCan, type StaffPermissions } from "./permissions";

type StoreMember = { role: string; staff_profile?: string | null; staff_permissions?: StaffPermissions | Record<string, unknown> | null };
export type StoreDestination = { href: string; label: string; description: string };
export type StoreModule = { href: string; label: string; icon: LucideIcon; tabs: StoreDestination[] };
export type StoreNavGroup = { label: string; items: StoreModule[] };

const destination = (path: string, label: string, description: string): StoreDestination => ({ href: `/loja${path}`, label, description });
const navModule = (label: string, icon: LucideIcon, ...tabs: StoreDestination[]): StoreModule => ({ href: tabs[0].href, label, icon, tabs });
const page = (icon: LucideIcon, path: string, label: string, description: string) => navModule(label, icon, destination(path, label, description));

/** Shared by the sidebar, mobile shortcuts, search and the module directory. Server routes enforce access separately. */
export function storeNavigation(member: StoreMember, { blocked = false, multiUnit = false } = {}): StoreNavGroup[] {
  const support = page(LifeBuoy, "/suporte", "Suporte", "Abra um chamado ou acompanhe uma conversa com a CredMaisPay.");
  const monthly = page(Receipt, "/mensalidade", "Mensalidade", "Confira a situação e o pagamento da mensalidade desta unidade.");
  if (blocked) return [{ label: "Acesso limitado", items: [monthly, support] }];

  const sell = storeCan(member, "vender");
  const finance = storeCan(member, "financeiro");
  const stock = storeCan(member, "produtos");
  const consult = storeCan(member, "consultas");
  const admin = member.role === "store_admin";

  return [
    { label: "Atendimento", items: [
      page(Home, "", "Início", "Veja o que precisa de atenção no balcão desta unidade."),
      page(FileText, "/solicitacoes", "Solicitações", "Acompanhe propostas, complemente documentos e conclua vendas aprovadas."),
      page(Inbox, "/fichas", "Fichas online", "Confira o que chegou pelo link da loja e continue o atendimento."),
      ...(sell ? [page(Calculator, "/simulador", "Simular parcelas", "Confira as condições de parcelamento para o cliente.")] : []),
    ] },
    { label: "Clientes", items: [
      navModule("Clientes", UserRound,
        destination("/clientes", "Clientes", "Encontre o cadastro, o histórico da compra e as formas de contato."),
        ...(sell ? [destination("/recompra", "Prontos para nova compra", "Veja clientes com histórico para oferecer uma nova compra.")] : []),
        destination("/avaliacoes", "Avaliações", "Leia as avaliações que clientes fizeram das compras.")),
      ...(sell ? [page(Search, "/consulta", "Ver cadastro pelo CPF", "Localize o cliente no balcão e confira os próximos passos.")] : []),
      ...(sell || finance ? [navModule("Consultas de crédito", SearchCheck,
        ...(sell && consult ? [destination("/consultas", "Fazer consulta", "Escolha o tipo de consulta, confira o custo e confirme a finalidade.")] : []),
        destination("/consultas/historico", "Consultas feitas", "Reabra um resultado ou o relatório de uma consulta já feita."),
        destination("/consultas/precos", "Preços", "Veja o custo de cada tipo antes de consultar."),
        ...(finance && consult ? [destination("/consultas/recarga", "Recarregar saldo", "Adicione créditos para a unidade fazer consultas.")] : []))] : []),
    ] },
    { label: "Operação da loja", items: [
      ...(sell ? [
        navModule("Orçamentos e contatos", CalendarClock,
          destination("/orcamentos", "Orçamentos", "Prepare propostas comerciais e combine o retorno com o cliente."),
          destination("/agenda", "Agenda da loja", "Veja os contatos e retornos que precisam de acompanhamento."),
          destination("/funil-comercial", "Funil comercial", "Identifique em que etapa cada oportunidade está.")),
        page(ShoppingBag, "/vendas-pagas", "Vendas pagas", "Registre ou consulte vendas pagas na loja."),
        page(ShoppingBag, "/pos-venda", "Pós-venda", "Acompanhe laboratório, retirada, entrega, troca ou devolução."),
      ] : []),
      navModule("Produtos", Package,
        destination("/produtos", "Catálogo", "Consulte produtos, preços e variações cadastradas."),
        ...(sell && stock ? [destination("/produtos/estoque", "Estoque", "Registre entradas e saídas e confira o saldo das variações.")] : []),
        ...(stock ? [destination("/etiquetas", "Etiquetas", "Prepare etiquetas e cartazes de preço para os produtos.")] : [])),
      navModule("Divulgação", Megaphone,
        destination("/divulgacao", "Link e cartaz", "Compartilhe o link da loja para receber fichas online."),
        destination("/materiais", "Materiais", "Baixe peças da CredMaisPay para divulgar o crediário.")),
      page(Monitor, "/tv", "Tela do balcão", "Acompanhe o andamento das propostas em uma tela de atendimento."),
    ] },
    ...(finance ? [{ label: "Financeiro", items: [
      page(Wallet, "/financeiro", "Visão financeira", "Acompanhe antecipações, caixa e mensalidade da unidade."),
      navModule("Recebimentos e caixa", CalendarClock,
        destination("/repasses", "Recebimentos", "Confira antecipações, valores previstos e transferências concluídas."),
        destination("/caixa", "Movimento do dia", "Confira entradas da loja e os registros do dia escolhido.")),
      navModule("Relatórios", LineChart,
        destination("/relatorios", "Saúde da carteira", "Veja vendas, aprovações e atrasos no período escolhido."),
        destination("/cobrancas", "Clientes em atraso", "Acompanhe parcelas em atraso. A cobrança é da CredMaisPay."),
        ...(admin ? [destination("/desempenho", "Metas e ranking", "Acompanhe o progresso da loja no mês.")] : [])),
      monthly,
    ] }] : []),
    { label: "Minha loja", items: [
      page(Building2, "/perfil", "Dados da loja", "Confira os contatos, o endereço e a apresentação da unidade."),
      page(UserRound, "/conta", "Minha conta", "Atualize sua senha, confira seus acessos e gerencie a verificação em duas etapas."),
      ...(admin && multiUnit ? [page(Users, "/equipe", "Equipe da unidade", "Confira quem tem acesso à unidade atual.")] : []),
      page(Bell, "/notificacoes", "Notificações", "Abra avisos de propostas, vendas e atendimentos."),
      page(History, "/historico", "Atividades da loja", "Consulte o histórico da operação desta unidade."),
      navModule("Novidades", Sparkles,
        destination("/comunicados", "Comunicados", "Leia os avisos enviados pela CredMaisPay."),
        destination("/novidades", "Recursos do painel", "Encontre o tutorial e as rotinas disponíveis para o seu perfil."),
        destination("/mural", "Mural da equipe", "Acompanhe os lembretes internos da loja.")),
      navModule("Ajuda e suporte", CircleHelp,
        destination("/ajuda", "Central de ajuda", "Encontre a orientação para uma tarefa ou abra um chamado."),
        destination("/tutorial", "Guia de uso", "Siga o passo a passo de cada tarefa."),
        destination("/treinamento", "Treinamento", "Pratique os fluxos do painel."),
        support.tabs[0]),
    ] },
  ];
}
