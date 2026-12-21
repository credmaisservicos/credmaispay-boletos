import type { Metadata } from "next";
import Link from "next/link";
import { AdminMetric } from "@/components/operator/admin-ui";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { formatMonth, todayInBrazil } from "@/lib/format";
import { receivableTotals, type ReceivableSummaryRow } from "@/lib/operator/receivables";
import { formatCents } from "@/lib/ui/labels";

export const metadata: Metadata = { title: "Financeiro · CredCompras" };

const count = (value: number, one: string, many: string) => `${value} ${value === 1 ? one : many}`;

export default async function OperatorFinancePage() {
  const { client, membership, user } = await requireOperator();
  const canManage = operatorCan(membership.operator_role, "finance");
  const today = todayInBrazil();
  const in30 = todayInBrazil(30);
  const monthStart = `${today.slice(0, 8)}01`;
  const [reviews, payouts, recent, paidThisMonth, dueAndLate] = await Promise.all([
    client.rpc("operator_reconciliation_summary"),
    client.rpc("payout_status_summary"),
    canManage && user ? client.from("reconciliation_reviews").select("kind,ref").eq("reviewed_by", user.id).order("created_at", { ascending: false }).order("id").limit(1).maybeSingle() : null,
    client.rpc("operator_receivables_summary", { p_from: monthStart, p_to: today }),
    client.rpc("operator_receivables_summary", { p_to: in30 }),
  ]);
  const money = (result: { data: unknown; error: unknown } | null) => {
    if (!result || result.error || !Array.isArray(result.data)) return null;
    return receivableTotals(result.data as ReceivableSummaryRow[]).network;
  };
  const paid = money(paidThisMonth);
  const due = money(dueAndLate);
  const reviewRows = !reviews.error && Array.isArray(reviews.data) ? reviews.data as { item_count: number }[] : null;
  const payoutRows = !payouts.error && Array.isArray(payouts.data) ? payouts.data as { status: string; item_count: number; amount_cents: number }[] : null;
  const byStatus = new Map((payoutRows ?? []).map((row) => [row.status, row]));
  const awaiting = byStatus.get("awaiting_approval");
  const failed = byStatus.get("failed");
  const openReviews = reviewRows?.reduce((sum, row) => sum + Number(row.item_count), 0) ?? 0;
  const toStores = ["awaiting_approval", "pending", "processing"].reduce((sum, status) => sum + Number(byStatus.get(status)?.amount_cents ?? 0), 0);
  const lastReview = recent?.error ? null : recent?.data;
  const monthName = formatMonth(today);
  const needs = [
    { count: openReviews, label: ["ocorrência para conciliar", "ocorrências para conciliar"], detail: "Pagamento ou repasse que o banco e o sistema registraram diferente.", href: "/operador/conciliacao", action: "Conciliar" },
    { count: Number(awaiting?.item_count ?? 0), label: ["antecipação esperando sua aprovação", "antecipações esperando sua aprovação"], detail: `${formatCents(Number(awaiting?.amount_cents ?? 0))} para enviar às lojas.`, href: "/operador/repasses#a-aprovar", action: "Aprovar" },
    { count: Number(failed?.item_count ?? 0), label: ["envio com falha", "envios com falha"], detail: "A transferência para a loja não foi concluída pelo banco.", href: "/operador/repasses?filtro=falhas#historico", action: "Revisar" },
  ].filter((item) => item.count > 0);
  const lastReviewHref = lastReview?.ref ? `/operador/conciliacao?historico=1&tipo=${encodeURIComponent(lastReview.kind)}&ref=${encodeURIComponent(lastReview.ref)}` : null;
  return <>
    <div className="screen-head"><div className="titles"><div className="eyebrow">Financeiro</div><h1>Visão geral do dinheiro</h1><p className="lede">Quanto entrou, quanto vai entrar, o que está atrasado e quanto a CredCompras ainda vai pagar às lojas.</p></div><div className="head-actions"><Link className="btn" href="/operador/financeiro/recebimentos">Recebimentos</Link><Link className="btn btn-primary" href="/operador/repasses">Antecipações</Link></div></div>
    {(!reviewRows || !payoutRows) && <div className="card card-pad"><p className="muted">Parte do resumo financeiro está indisponível. As ferramentas continuam acessíveis.</p></div>}
    <div className="metrics">
      <Link href={`/operador/financeiro/recebimentos?ver=pagos&de=${monthStart}&ate=${today}`}><AdminMetric label={`Recebido em ${monthName}`} value={paid ? formatCents(paid.pagos.cents) : "Indisponível"} hint={paid ? count(paid.pagos.count, "parcela paga", "parcelas pagas") : undefined} /></Link>
      <Link href={`/operador/financeiro/recebimentos?de=${today}&ate=${in30}`}><AdminMetric label="Vai entrar nos próximos 30 dias" value={due ? formatCents(due.proximos.cents) : "Indisponível"} hint={due ? count(due.proximos.count, "parcela a vencer", "parcelas a vencer") : undefined} /></Link>
      <Link href="/operador/financeiro/recebimentos?ver=atrasados"><AdminMetric label="Em atraso hoje" value={due ? formatCents(due.atrasados.cents) : "Indisponível"} hint={due ? count(due.atrasados.count, "parcela vencida", "parcelas vencidas") : undefined} /></Link>
      <Link href="/operador/repasses"><AdminMetric label="A pagar às lojas" value={payoutRows ? formatCents(toStores) : "Indisponível"} hint={payoutRows ? count(Number(awaiting?.item_count ?? 0), "antecipação aguardando aprovação", "antecipaçōes aguardando aprovação") : undefined} /></Link>
    </div>
    <div className="grid-main-side"><div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div className="card card-pad"><div className="toolbar"><div><h2 className="section-title">Projeção de entrada</h2><div className="section-sub">Parcelas que vencem nos próximos 30 dias</div></div><Link className="btn btn-sm" href={`/operador/financeiro/recebimentos?de=${today}&ate=${in30}`}>Ver recebimentos</Link></div><div className="bar-chart" style={{ marginTop: 18 }}><div className="bar-col"><div className="bar-value">{due ? formatCents(due.proximos.cents) : "Indisponível"}</div><div className="bar" style={{ height: "80px" }} /><span>próximos 30 dias</span></div></div></div>
      <div className="card card-pad"><div className="toolbar"><h2 className="section-title" style={{ flex: 1 }}>Precisa de você</h2>{needs.length > 0 && <span className="badge b-orange">{needs.length}</span>}</div>{needs.length ? <div className="mini-list">{needs.map((item) => <div className="mini-row" key={item.href}><span style={{ flex: 1 }}><b>{count(item.count, item.label[0], item.label[1])}</b><span className="muted">{item.detail}</span></span><Link className="btn btn-sm btn-primary" href={item.href}>{item.action}</Link></div>)}</div> : <div className="empty"><h3>Nada pendente agora</h3><p>Conciliação, aprovações e envios estão em dia.</p></div>}</div>
    </div><div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div className="card card-pad"><h2 className="section-title">Conferir e pagar as lojas</h2><div className="section-sub">Acesso rápido às rotinas financeiras</div><div className="link-list"><Link href="/operador/conciliacao">Conciliar pagamentos e repasses</Link>{lastReviewHref && <Link href={lastReviewHref}>Retomar última conferência</Link>}{canManage && <Link href="/operador/conciliacao?historico=1">Ver conferências registradas</Link>}<Link href="/operador/repasses">Acompanhar antecipações</Link></div></div>
      <div className="card card-pad"><h2 className="section-title">Fechar o mês e ver resultados</h2><div className="link-list"><Link href="/operador/fechamento">Fechamento do mês</Link><Link href="/operador/mensalidades">Mensalidades</Link>{canManage && <><Link href="/operador/custos">Custos operacionais</Link><Link href="/operador/tesouraria">Tesouraria</Link></>}</div></div>
    </div></div>
  </>;
}
