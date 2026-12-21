import type { Metadata } from "next";
import Link from "next/link";
import { AdminAlert, AdminHeading, AdminMetric, AdminMetrics, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import type { Database } from "@/lib/supabase/database.types";
import { formatMonth, todayInBrazil } from "@/lib/format";
import { receivableTotals, type ReceivableSummaryRow } from "@/lib/operator/receivables";
import { formatCents } from "@/lib/ui/labels";
import "./operator-finance.css";

export const metadata: Metadata = { title: "Financeiro · CredCompras" };

type FinanceLink = { label: string; description: string; href: string };

function FinanceLinks({ title, items }: { title: string; items: FinanceLink[] }) {
  return <AdminPanel title={title}><ul className="a2-finance-links">{items.map((item) => <li key={item.href}><Link href={item.href}><span><strong>{item.label}</strong><small>{item.description}</small></span><span aria-hidden="true">→</span></Link></li>)}</ul></AdminPanel>;
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export default async function OperatorFinancePage() {
  const { client, membership, user } = await requireOperator();
  const canManage = operatorCan(membership.operator_role, "finance");
  const today = todayInBrazil(), in30 = todayInBrazil(30), monthStart = `${today.slice(0, 8)}01`;
  const [reviews, payouts, recent, paidThisMonth, dueAndLate] = await Promise.all([
    client.rpc("operator_reconciliation_summary"),
    client.rpc("payout_status_summary"),
    canManage && user ? client.from("reconciliation_reviews").select("kind,ref").eq("reviewed_by", user.id)
      .order("created_at", { ascending: false }).order("id").limit(1).maybeSingle() : null,
    client.rpc("operator_receivables_summary", { p_from: monthStart, p_to: today }),
    // Without a start date: every late installment plus what falls due in the next 30 days.
    client.rpc("operator_receivables_summary", { p_to: in30 }),
  ]);
  const money = (result: { data: unknown; error: unknown }) => !result.error && Array.isArray(result.data) ? receivableTotals(result.data as ReceivableSummaryRow[]).network : null;
  const paid = money(paidThisMonth)?.pagos ?? null;
  const due = money(dueAndLate);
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
  const toStores = [awaiting, authorized, processing].reduce((sum, row) => ({ count: sum.count + Number(row?.item_count ?? 0), cents: sum.cents + Number(row?.amount_cents ?? 0) }), { count: 0, cents: 0 });
  const monthName = formatMonth(today);
  const unavailable = "Indisponível";
  const needs = [
    { count: openReviews ?? 0, label: ["ocorrência para conciliar", "ocorrências para conciliar"], detail: "Pagamento ou repasse que o banco e o sistema registraram diferente.", href: "/operador/conciliacao", action: "Conciliar" },
    { count: Number(awaiting?.item_count ?? 0), label: ["antecipação esperando sua aprovação", "antecipações esperando sua aprovação"], detail: `${formatCents(Number(awaiting?.amount_cents ?? 0))} para enviar às lojas.`, href: "/operador/repasses#a-aprovar", action: "Aprovar" },
    { count: Number(failed?.item_count ?? 0), label: ["envio com falha", "envios com falha"], detail: "A transferência para a loja não foi concluída pelo banco.", href: "/operador/repasses?filtro=falhas#historico", action: "Revisar" },
  ].filter((item) => item.count > 0);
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
    <AdminHeading eyebrow="Financeiro" title="Visão geral do dinheiro" description="Quanto entrou, quanto vai entrar, o que está atrasado e quanto a CredCompras ainda vai pagar às lojas. Valores de toda a rede." />
    {(!reviewRows || !payoutsAvailable) && <AdminAlert tone="warning">Parte do resumo financeiro está indisponível. As ferramentas continuam acessíveis.</AdminAlert>}
    <AdminMetrics>
      <Link className="a2-finance-metric-link" href={`/operador/financeiro/recebimentos?ver=pagos&de=${monthStart}&ate=${today}`}><AdminMetric label={`Recebido em ${monthName}`} value={paid ? formatCents(paid.cents) : unavailable} hint={paid ? `${count(paid.count, "parcela paga", "parcelas pagas")} pelos clientes de 1º até hoje.` : undefined} /></Link>
      <Link className="a2-finance-metric-link" href={`/operador/financeiro/recebimentos?de=${today}&ate=${in30}`}><AdminMetric label="Vai entrar nos próximos 30 dias" value={due ? formatCents(due.proximos.cents) : unavailable} hint={due ? `${count(due.proximos.count, "parcela vence", "parcelas vencem")} até ${in30.slice(8)}/${in30.slice(5, 7)}.` : undefined} /></Link>
      <Link className="a2-finance-metric-link" href="/operador/financeiro/recebimentos?ver=atrasados"><AdminMetric label="Em atraso hoje" value={due ? formatCents(due.atrasados.cents) : unavailable} hint={due ? `${count(due.atrasados.count, "parcela vencida", "parcelas vencidas")} e ainda não paga${due.atrasados.count === 1 ? "" : "s"}.` : undefined} /></Link>
      <Link className="a2-finance-metric-link" href="/operador/repasses"><AdminMetric label="A pagar às lojas" value={payoutsAvailable ? formatCents(toStores.cents) : unavailable} hint={payoutsAvailable ? `${count(toStores.count, "antecipação ainda não creditada", "antecipações ainda não creditadas")} na conta da loja.` : undefined} /></Link>
    </AdminMetrics>
    <AdminPanel title={needs.length ? `Precisa de você (${needs.length})` : "Precisa de você"} description="Só aparece o que está pendente no financeiro.">
      {needs.length ? <ul className="a2-finance-needs">{needs.map((item) => <li key={item.href}><span><strong>{count(item.count, item.label[0], item.label[1])}</strong><small>{item.detail}</small></span><Link className="a2-button is-primary" href={item.href}>{item.action}</Link></li>)}</ul>
        : <p className="a2-finance-clear">Nada pendente agora. Conciliação, aprovações e envios estão em dia.</p>}
    </AdminPanel>
    <div className="a2-finance-tools"><FinanceLinks title="Conferir e pagar as lojas" items={reviewTools} /><FinanceLinks title="Fechar o mês e ver resultados" items={closeTools} /></div>
  </AdminScreen>;
}
