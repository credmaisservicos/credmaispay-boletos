import Link from "next/link";
import { ArrowRight, Banknote, CheckCircle2, Clock3, FilePlus2, MessageSquareWarning, ShoppingBag } from "lucide-react";
import { ApplicationStatus, ErrorNote, Metric } from "@/components/ui";
import { PAYMENT_FREQUENCY_LABELS } from "@/lib/billing/payment-terms";
import { loadSaleContexts } from "@/lib/queries/billing";
import { loadApplicationRows } from "@/lib/queries/applications";
import { selectByIds } from "@/lib/queries/batch";
import { requireStore } from "@/lib/store/context";
import { PAYOUT_STATUS, formatCents, formatDateTime, formatDay, todayInBrazil } from "@/lib/ui/labels";

export default async function StoreHomePage() {
  const { client, storeId } = await requireStore();
  const today = todayInBrazil();

  // Stores do not bill customers (CredMaisPay does): the overview shows sales and payouts instead.
  const [recent, actionable, inReview, completed, payoutSummary, recentPayouts, lateFees] = await Promise.all([
    loadApplicationRows(client, { storeId, limit: 8, ascending: false }),
    loadApplicationRows(client, { storeId, limit: 200, ascending: false, statuses: ["needs_information", "approved"] }),
    client.from("applications").select("id", { count: "exact", head: true }).eq("store_id", storeId).in("status", ["submitted", "in_review"]),
    client.from("applications").select("id", { count: "exact", head: true }).eq("store_id", storeId).eq("status", "sale_completed"),
    client.rpc("payout_summary", { p_store_id: storeId }),
    client.from("store_payouts").select("id, sale_id, source, amount_cents, status, created_at")
      .eq("store_id", storeId).order("created_at", { ascending: false }).limit(6),
    client.from("store_fees").select("id, amount_cents").eq("store_id", storeId).eq("status", "open").lt("due_on", today),
  ]);

  const approvedIds = actionable.rows.filter((row) => row.status === "approved").map((row) => row.id);
  const { data: approvals } = await selectByIds<{ application_id: string; valid_until: string; created_at: string }>(
    client, "application_decisions", "application_id, valid_until, created_at", approvedIds, "application_id", { action: "approved" },
  );
  // Latest approval per application decides validity.
  const validUntil = new Map<string, string>();
  for (const approval of [...approvals].sort((a, b) => b.created_at.localeCompare(a.created_at))) {
    if (!validUntil.has(approval.application_id)) validUntil.set(approval.application_id, approval.valid_until);
  }

  const payoutRows = (payoutSummary.data ?? []) as { status: string; payout_count: number; amount_cents: number }[];
  const payoutTotal = (statuses: string[]) => payoutRows.filter((row) => statuses.includes(row.status)).reduce((sum, row) => sum + Number(row.amount_cents), 0);
  const toReceive = payoutTotal(["pending", "processing", "failed"]);
  const payouts = recentPayouts.data ?? [];
  const saleContexts = await loadSaleContexts(client, payouts.map((item) => item.sale_id));

  // Expired approvals keep status "approved" forever; they are not actionable and stay out of this list.
  type ActionItem = { row: (typeof actionable.rows)[number]; name: string; tone: "info" | "approved"; title: string; href: string; cta: string };
  const actions = actionable.rows.flatMap((row): ActionItem[] => {
    const name = actionable.customers.get(row.customer_id) ?? "Cliente";
    if (row.status === "needs_information") {
      return [{ row, name, tone: "info", title: "Operador pediu informações", href: `/loja/solicitacoes/nova?retomar=${row.id}`, cta: "Atualizar" }];
    }
    const until = validUntil.get(row.id);
    if (!until || until < today) return [];
    return [{ row, name, tone: "approved", title: `Aprovada · conclua até ${formatDay(until)}`, href: `/loja/solicitacoes/${row.id}`, cta: "Concluir venda" }];
  });

  return <div className="page-content">
    <div className="page-heading">
      <div><p className="eyebrow">Área da loja</p><h1>Visão geral</h1><p>Propostas que pedem ação, análises em andamento, vendas e repasses da CredMaisPay.</p></div>
      <Link className="button-primary" href="/loja/solicitacoes/nova"><FilePlus2 size={15} /> Nova solicitação</Link>
    </div>

    {(lateFees.data ?? []).length > 0 && <div className="form-error mb-4">Há {(lateFees.data ?? []).length} mensalidade(s) do sistema em atraso, no total de {formatCents((lateFees.data ?? []).reduce((sum, fee) => sum + Number(fee.amount_cents), 0))}. <Link href="/loja/mensalidade" className="font-bold underline">Pagar agora</Link></div>}
    <section className="metric-grid" aria-label="Resumo da loja">
      <Metric label="Aguardando sua ação" value={actions.length} note="aprovadas ou com pendência" icon={<MessageSquareWarning size={16} />} accent={actions.length > 0} href="/loja/solicitacoes?status=acao" />
      <Metric label="Em análise" value={inReview.count ?? 0} note="com o operador CredMaisPay" icon={<Clock3 size={16} />} href="/loja/solicitacoes?status=andamento" />
      <Metric label="Vendas concluídas" value={completed.count ?? 0} note="no crediário CredMaisPay" icon={<ShoppingBag size={16} />} href="/loja/solicitacoes?status=vendidas" />
      <Metric label="A receber" value={formatCents(toReceive)} note={`já repassado: ${formatCents(payoutTotal(["completed"]))}`} icon={<Banknote size={16} />} href="/loja/repasses" />
    </section>

    <div className="content-grid">
      <section className="panel">
        <div className="panel-header"><div><h2>Solicitações recentes</h2><p>Somente registros desta loja</p></div><Link href="/loja/solicitacoes" className="button-secondary">Ver todas <ArrowRight size={13} /></Link></div>
        {recent.error && <ErrorNote>Não foi possível carregar as solicitações. Atualize a página ou procure o administrador.</ErrorNote>}
        {!recent.error && recent.rows.length === 0 && <div className="empty-state"><p>Nenhuma solicitação enviada ainda.</p><Link href="/loja/solicitacoes/nova" className="button-primary mt-4"><FilePlus2 size={14} /> Criar primeira solicitação</Link></div>}
        {recent.rows.length > 0 && <div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[640px]">
          <thead><tr><th>Cliente / protocolo</th><th>Proposta</th><th>Status</th><th>Criada em</th><th><span className="screen-reader-only">Ações</span></th></tr></thead>
          <tbody>{recent.rows.map((row) => <tr key={row.id}>
            <td><strong className="block">{recent.customers.get(row.customer_id) ?? "Cliente"}</strong><small>{row.protocol}{row.customer_waiting && row.status === "submitted" ? " · cliente na loja" : ""}</small></td>
            <td><strong className="block">{formatCents(row.proposed_sale_amount_cents)}</strong><small>{row.proposed_installment_count} × {formatCents(row.proposed_installment_cents)} · {PAYMENT_FREQUENCY_LABELS[row.proposed_payment_frequency]}</small></td>
            <td><ApplicationStatus status={row.status} /></td>
            <td className="text-muted">{formatDateTime(row.created_at)}</td>
            <td className="text-right"><Link href={`/loja/solicitacoes/${row.id}`} className="table-link">Abrir</Link></td>
          </tr>)}</tbody>
        </table></div>}
      </section>

      <div className="side-stack">
        <section className="panel">
          <div className="panel-header"><div><h2>Precisa da sua ação</h2><p>Aprovações a concluir e pedidos de complemento</p></div><span className="count-pill">{actions.length}</span></div>
          {actions.length === 0
            ? <p className="side-empty"><CheckCircle2 size={15} /> Nada pendente para a loja agora.</p>
            : <ul className="action-list">{actions.slice(0, 6).map(({ row, name, tone, title, href, cta }) => <li key={row.id} className={`action-item is-${tone}`}>
              <div className="min-w-0"><strong>{name}</strong><small>{title}</small><small>{row.protocol} · {formatCents(row.proposed_sale_amount_cents)}</small></div>
              <Link href={href} className="button-secondary shrink-0">{cta}</Link>
            </li>)}</ul>}
          {actions.length > 6 && <Link href="/loja/solicitacoes?status=acao" className="panel-more">Ver as {actions.length} pendências <ArrowRight size={13} /></Link>}
        </section>

        <section className="panel">
          <div className="panel-header"><div><h2>Repasses recentes</h2><p>Entrada e principal das parcelas pagas à CredMaisPay</p></div><Banknote size={16} className="text-muted" /></div>
          {recentPayouts.error && <ErrorNote>Não foi possível carregar os repasses.</ErrorNote>}
          {!recentPayouts.error && payouts.length === 0 && <p className="side-empty"><CheckCircle2 size={15} /> Nenhum repasse ainda. Eles aparecem quando o cliente paga a entrada ou uma parcela.</p>}
          {payouts.length > 0 && <ul className="due-list">{payouts.map((payout) => {
            const sale = saleContexts.get(payout.sale_id);
            const status = PAYOUT_STATUS[payout.status] ?? { label: payout.status, tone: "status-review" };
            return <li key={payout.id}>
              <span className="due-date">{formatDateTime(payout.created_at).slice(0, 5)}</span>
              <span className="min-w-0"><strong>{sale?.customerName ?? "Cliente"}</strong><small>{payout.source === "entry" ? "Entrada" : "Parcela"} · {sale?.protocol ?? ""}</small></span>
              <span className="text-right"><strong>{formatCents(payout.amount_cents)}</strong><small>{payout.status === "failed" ? "Em revisão" : status.label}</small></span>
            </li>;
          })}</ul>}
          <Link href="/loja/repasses" className="panel-more">Abrir repasses <ArrowRight size={13} /></Link>
        </section>
      </div>
    </div>
  </div>;
}
