import Link from "next/link";
import { operatorNavigation } from "@/lib/operator/navigation";
import { operatorCan, type OperatorPermission } from "@/lib/operator/permissions";
import "./operator-related-nav.css";

const groups = [
  {
    label: "Rotina do operador",
    views: [
      {
        key: "hoje",
        href: "/operador/caixa",
        label: "Hoje",
        description: "Reúna as ações urgentes de atendimento, crédito, dinheiro e tarefas.",
      },
      {
        key: "pendencias",
        href: "/operador/pendencias",
        label: "Pendências",
        description: "Acompanhe as tarefas da equipe por responsável, etapa e prazo.",
      },
      {
        key: "tarefas",
        href: "/operador/tarefas",
        label: "Meus lembretes",
        description: "Consulte a sua agenda e os lembretes concluídos.",
      },
    ],
  },
  {
    label: "Acompanhamento da operação",
    views: [
      {
        key: "painel",
        href: "/operador/painel",
        label: "Visão gerencial",
        description: "Acompanhe os resultados e as prioridades de cada loja.",
      },
      {
        key: "indicadores",
        href: "/operador/indicadores",
        label: "Indicadores",
        description: "Compare o funil, os segmentos e o desempenho no período.",
      },
    ],
  },
  {
    label: "Visões financeiras",
    views: [
      {
        key: "financeiro",
        href: "/operador/financeiro",
        label: "Financeiro de hoje",
        description: "Veja os pagamentos e as antecipações que pedem atenção.",
      },
      {
        key: "tesouraria",
        href: "/operador/tesouraria",
        label: "Tesouraria",
        description: "Confira entradas, saídas e compromissos do crediário.",
        permission: "finance",
      },
      {
        key: "fechamento",
        href: "/operador/fechamento",
        label: "Fechamento",
        description: "Concilie os registros do mês e exporte o demonstrativo.",
      },
    ],
  },
  {
    label: "Envios e mensagens",
    views: [
      { key: "envios", href: "/operador/entregas", label: "Envios", description: "Acompanhe o envio de links, contratos e cobranças." },
      {
        key: "lembretes",
        href: "/operador/cobrancas/lembretes",
        label: "Avisos automáticos",
        description: "Confira a fila de lembretes e as falhas por canal.",
      },
      {
        key: "mensagens",
        href: "/operador/mensagens",
        label: "Textos das mensagens",
        description: "Edite os modelos de e-mail e WhatsApp.",
        permission: "admin",
      },
    ],
  },
  {
    label: "Comunicação com as lojas",
    views: [
      {
        key: "comunicados",
        href: "/operador/comunicados",
        label: "Comunicados",
        description: "Publique e acompanhe os avisos para as lojas.",
      },
      {
        key: "avisos",
        href: "/operador/configuracoes/avisos",
        label: "Aviso nos painéis",
        description: "Configure o aviso que aparece no topo da loja e do operador.",
        permission: "admin",
      },
    ],
  },
  {
    label: "Programa de indicações",
    views: [
      {
        key: "indicacoes",
        href: "/operador/indicacoes",
        label: "Indicações",
        description: "Acompanhe as indicações e registre os benefícios concedidos.",
      },
      {
        key: "beneficio",
        href: "/operador/configuracoes/indicacoes",
        label: "Configurar benefício",
        description: "Defina como o programa é apresentado ao cliente.",
        permission: "admin",
      },
    ],
  },
  {
    label: "Histórico e consultas de crédito",
    views: [
      {
        key: "restricoes",
        href: "/operador/restricoes",
        label: "Restrições de CPF",
        description: "Consulte os alertas internos de crédito de um CPF.",
        permission: "credit",
      },
      {
        key: "consultas",
        href: "/operador/consultas",
        label: "Consultas de crédito",
        description: "Consulte o histórico do bureau, a finalidade e o uso de créditos.",
      },
    ],
  },
] as const satisfies ReadonlyArray<{
  label: string;
  views: ReadonlyArray<{ key: string; href: string; label: string; description: string; permission?: OperatorPermission }>;
}>;

type ViewKey = (typeof groups)[number]["views"][number]["key"];

export function OperatorRelatedNav({ current, role }: { current: ViewKey; role?: string | null }) {
  const group = groups.find(({ views }) => views.some((view) => view.key === current))!;
  const allowed = group.views.filter((view) => !("permission" in view) || operatorCan(role, view.permission));
  const active = allowed.find((view) => view.key === current);
  if (!active) return null;
  // The panel already shows the open module's tabs at the top (except in Configurações): repeat none of them here.
  const moduleTabs = active.href.startsWith("/operador/configuracoes")
    ? []
    : operatorNavigation(role)
        .flatMap((group) => group.items)
        .filter((item) => item.tabs.length > 1 && item.tabs.some((tab) => tab.href === active.href))
        .flatMap((item) => item.tabs.map((tab) => tab.href));
  const views = allowed.filter((view) => view.key === current || !moduleTabs.includes(view.href));
  if (views.length < 2) return null;
  return (
    <div className="grid gap-2">
      <nav className="a2-related-nav" aria-label={group.label}>
        {views.map((view) => (
          <Link key={view.key} href={view.href} aria-current={view.key === current ? "page" : undefined}>
            {view.label}
          </Link>
        ))}
      </nav>
      <p className="a2-related-description">{active.description}</p>
    </div>
  );
}
