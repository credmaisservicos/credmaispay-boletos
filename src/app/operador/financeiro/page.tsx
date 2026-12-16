import type { Metadata } from "next";
import Link from "next/link";
import { AdminAlert, AdminHeading, AdminMetric, AdminMetrics, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import type { Database } from "@/lib/supabase/database.types";
import { formatCents } from "@/lib/ui/labels";
import "./operator-finance.css";

export const metadata: Metadata = { title: "Financeiro · CredMaisPay" };

type FinanceLink = { label: string; description: string; href: string };

function FinanceLinks({ title, items }: { title: string; items: FinanceLink[] }) {
  return <AdminPanel title={title}><ul className="a2-finance-links">{items.map((item) => <li key={item.href}><Link href={item.href}><span><strong>{item.label}</strong><small>{item.description}</small></span><span aria-hidden="true">→</span></Link></li>)}</ul></AdminPanel>;
}

export default async function OperatorFinancePage() {
  const { client, membership, user } = await requireOperator();
  const canManage = operatorCan(membership.operator_role, "finance");
  const [reviews, payouts, recent] = await Promise.all([
    client.rpc("operator_reconciliation_summary"),
    client.rpc("payout_status_summary"),
    canManage && user ? client.from("reconciliation_reviews").select("kind,ref").eq("reviewed_by", user.id)
      .order("created_at", { ascending: false }).order("id").limit(1).maybeSingle() : null,
  ]);
  const lastReview = recent?.error ? null : recent?.data;
  const lastReviewHref = lastReview?.ref ? `/operador/conciliacao?${new URLSearchParams({ historico: "1", tipo: lastReview.kind, ref: lastReview.ref })}` : null;
  const reviewRows = !reviews.error && Array.isArray(reviews.data) ? reviews.data as Database["public"]["Functions"]["operator_reconciliation_summary"]["Returns"] : null;
  const payoutRows = !payouts.error && Array.isArray(payouts.data) ? payouts.data as Database["public"]["Functions"]["payout_status_summary"]["Returns"] : null;
  const payoutsAvailable = payoutRows !== null;
  const openReviews = reviewRows?.reduce((sum, row) => sum + Number(row.item_count), 0) ?? null;
  const byStatus = new Map((payoutRows ?? []).map((row) => [row.status, row]));
  const awaiting = byStatus.get("awaiting_approval");
  const authorized = byStatus.get("pending");
  const processing = byStatus.get("processing");
  const failed = byStatus.get("failed");
  const reviewTools: FinanceLink[] = [
    { label: "Conciliar pagamentos e repasses", description: "Conferir baixas, duplicidades, estornos e confirmações sem vínculo.", href: "/operador/conciliacao" },
    ...(lastReviewHref ? [{ label: "Retomar última conferência", description: "Abrir o registro mais recente feito pela sua conta.", href: lastReviewHref }] : []),
    ...(canManage ? [{ label: "Ver conferências registradas", description: "Consultar decisões, evidências e correções anteriores.", href: "/operador/conciliacao?historico=1" }] : []),
    ...(canManage ? [{ label: "Revisar aprovações financeiras", description: "Conferir baixas por perda e ajustes manuais de mensalidade.", href: "/operador/financeiro/aprovacoes" }] : []),
    { label: canManage ? "Aprovar e acompanhar antecipações" : "Acompanhar antecipações", description: "Ver destinos, pendências, envios e confirmações do banco.", href: "/operador/repasses" },
  ];
  const closeTools: FinanceLink[] = [
    { label: "Fechamento do mês", description: "Comparar pagamentos, baixas e repasses do período.", href: "/operador/fechamento" },
    { label: "Mensalidades", description: "Acompanhar adesão e cobranças das lojas.", href: "/operador/mensalidades" },
    { label: "Relatórios financeiros", description: "Comparar resultados e abrir os registros do período.", href: "/operador/relatorios" },
    ...(operatorCan(membership.operator_role, "admin") ? [{ label: "Auditoria financeira", description: "Conferir autoria e dados das alterações registradas.", href: "/operador/auditoria?grupo=dinheiro" }] : []),
  ];

  return <AdminScreen>
    <AdminHeading eyebrow="Financeiro" title="Visão financeira" description="Acompanhe divergências, aprovações e transferências pendentes." />
    {(!reviewRows || !payoutsAvailable) && <AdminAlert tone="warning">Parte do resumo financeiro está indisponível. As ferramentas continuam acessíveis.</AdminAlert>}
    <AdminMetrics>
      <Link className="a2-finance-metric-link" href="/operador/conciliacao"><AdminMetric label="Ocorrências para conciliar" value={openReviews ?? "Indisponível"} hint="Divergências abertas de pagamentos e repasses." /></Link>
      <Link className="a2-finance-metric-link" href="/operador/repasses#a-aprovar"><AdminMetric label="Aguardando aprovação" value={payoutsAvailable ? Number(awaiting?.item_count ?? 0) : "Indisponível"} hint={payoutsAvailable ? `${formatCents(Number(awaiting?.amount_cents ?? 0))} em antecipações` : undefined} /></Link>
      <Link className="a2-finance-metric-link" href="/operador/repasses?filtro=falhas#historico"><AdminMetric label="Envios com falha" value={payoutsAvailable ? Number(failed?.item_count ?? 0) : "Indisponível"} hint="Transferências que precisam de revisão." /></Link>
      <Link className="a2-finance-metric-link" href="/operador/repasses?filtro=autorizadas#historico"><AdminMetric label="Aprovadas, aguardando envio" value={payoutsAvailable ? Number(authorized?.item_count ?? 0) : "Indisponível"} hint={payoutsAvailable ? `${formatCents(Number(authorized?.amount_cents ?? 0))} na fila` : undefined} /></Link>
      <Link className="a2-finance-metric-link" href="/operador/repasses?filtro=processando#historico"><AdminMetric label="Em envio pelo banco" value={payoutsAvailable ? Number(processing?.item_count ?? 0) : "Indisponível"} hint={payoutsAvailable ? `${formatCents(Number(processing?.amount_cents ?? 0))} aguardando confirmação` : undefined} /></Link>
    </AdminMetrics>
    <div className="a2-finance-tools"><FinanceLinks title="Conferir e transferir" items={reviewTools} /><FinanceLinks title="Fechar e acompanhar resultados" items={closeTools} /></div>
  </AdminScreen>;
}
