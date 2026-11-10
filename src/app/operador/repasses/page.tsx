import Link from "next/link";
import { retryFailedPayouts } from "@/app/actions/improvements";
import { AlertTriangle, CheckCircle2, Clock3, Download, Loader2, RotateCcw } from "lucide-react";
import { retryStorePayout } from "@/app/actions/payments";
import { operatorCan } from "@/lib/operator/permissions";
import { MonthBars } from "@/components/month-bars";
import { ErrorNote, FilterChips, Metric } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { OPERATOR_PAYOUT_FILTERS, operatorPayoutConditions, payoutSearchSaleIds, readOperatorPayoutFilters } from "@/lib/operator/payouts";
import { selectByIds } from "@/lib/queries/batch";
import { loadSaleContexts } from "@/lib/queries/billing";
import { PAYOUT_STATUS, formatCents, formatDateTime } from "@/lib/ui/labels";

const ERROR_LABELS: Record<string, string> = {
  destination_missing: "Loja sem conta de recebimento",
  network_error: "Sem resposta do banco (verificar extrato)",
  insufficient_funds: "Saldo insuficiente na conta Asaas da CredMaisPay",
  pending_reconciliation: "Banco em conciliação (não reenviar com outra chave)",
};

const EMPTY: Record<string, string> = {
  failed: "Nenhum repasse com falha. Quando o banco recusa um envio, ele aparece aqui para revisar e reenviar.",
  pending: "Nada na fila de envio. Cada parcela ou entrada paga gera um repasse, enviado sozinho a cada poucos minutos.",
  processing: "Nenhum repasse aguardando o banco.",
  completed: "Nenhum repasse concluído com estes filtros.",
};

const monthLabel = (day: string) => new Intl.DateTimeFormat("pt-BR", { month: "short", timeZone: "UTC" }).format(new Date(`${day.slice(0, 10)}T12:00:00Z`)).replace(".", "");

export default async function OperatorPayoutsPage({ searchParams }: { searchParams: Promise<{ filtro?: string; erro?: string; reenviado?: string; reenviados?: string; loja?: string; pagina?: string; de?: string; ate?: string; q?: string }> }) {
  const { client, membership } = await requireOperator();
  const canFinance = operatorCan(membership.operator_role ?? "admin", "finance");
  const params = await searchParams;
  // Counts and amounts per status are summed in the database.
  const [{ data: summaryData, error: summaryError }, { data: monthly, error: monthlyError }] = await Promise.all([client.rpc("payout_status_summary"), client.rpc("payout_monthly", { p_months: 12 })]);
  const summary = new Map(((summaryError ? [] : summaryData ?? []) as { status: string; item_count: number; amount_cents: number }[]).map((row) => [row.status, { count: Number(row.item_count), amount: Number(row.amount_cents) }]));
  const count = (status: string) => summary.get(status)?.count ?? 0;
  const amount = (status: string) => formatCents(summary.get(status)?.amount ?? 0);
  const filters = readOperatorPayoutFilters(params, count("failed") ? OPERATOR_PAYOUT_FILTERS[0] : OPERATOR_PAYOUT_FILTERS[1]);
  const { filter } = filters;

  // Filters and pages of 100 in the database (no 500-row cap).
  const PAGE = 100;
  const page = Math.max(1, Number(params.pagina) || 1);
  const saleIds = await payoutSearchSaleIds(client, filters.q);
  const conditions = operatorPayoutConditions(filters, saleIds);
  let query = client.from("store_payouts").select("id, store_id, sale_id, source, installment_id, amount_cents, status, attempts, last_error_code, created_at, processing_started_at, completed_at", { count: "exact" });
  for (const [column, value] of conditions.eq) query = query.eq(column, value);
  if (conditions.from) query = query.gte("created_at", conditions.from);
  if (conditions.to) query = query.lte("created_at", conditions.to);
  if (conditions.saleIds) query = query.in("sale_id", conditions.saleIds);
  const [{ data, error, count: total0 }, { data: storeOptions }] = await Promise.all([
    query.order("created_at", { ascending: filter.status === "pending" }).order("id").range((page - 1) * PAGE, page * PAGE - 1),
    client.from("stores").select("id, name").order("name").limit(1000),
  ]);
  const payouts = data ?? [];
  const total = total0 ?? payouts.length;
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const search = (extra: Record<string, string>) => { const result = new URLSearchParams({ filtro: filter.key }); for (const [key, value] of Object.entries({ loja: filters.store, de: filters.from, ate: filters.to, q: filters.q })) if (value) result.set(key, value); for (const [key, value] of Object.entries(extra)) { if (value) result.set(key, value); else result.delete(key); } return result; };
  const hrefFor = (extra: Record<string, string>) => `/operador/repasses?${search(extra)}`;
  const filtered = Boolean(filters.store || filters.from || filters.to || filters.q);
  const [sales, { data: stores }, { data: installments }] = await Promise.all([
    loadSaleContexts(client, payouts.map((payout) => payout.sale_id)),
    selectByIds<{ id: string; name: string; payout_method: string | null }>(client, "stores", "id, name, payout_method", payouts.map((payout) => payout.store_id)),
    selectByIds<{ id: string; installment_number: number }>(client, "installments", "id, installment_number", payouts.flatMap((payout) => payout.installment_id ? [payout.installment_id] : [])),
  ]);
  const storeById = new Map(stores.map((store) => [store.id, store]));
  const installmentNumber = new Map(installments.map((item) => [item.id, item.installment_number]));
  // Read once per request: this page is dynamic and shows the state at the time of the visit.
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  const stuckHours = (iso: string | null) => iso ? Math.floor((now - Date.parse(iso)) / 3_600_000) : 0;

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Cobrança e financeiro</p><h1>Repasses às lojas</h1><p>Cada parcela ou entrada paga gera um repasse para a loja. O sistema envia sozinho, a cada poucos minutos.</p></div>
      <div className="inline-actions">
        <a className="button-secondary" href={`/operador/repasses/exportar?${search({})}`}><Download size={14} /> Exportar CSV</a>
        {canFinance && count("failed") > 0 && <form action={retryFailedPayouts}><button className="button-primary" type="submit"><RotateCcw size={14} /> Reenviar todas as falhas ({count("failed")})</button></form>}
      </div></div>
    {params.reenviados && <div className="info-banner" role="status">{params.reenviados} repasse(s) voltaram para a fila de envio.</div>}
    {params.erro === "lote" && <div className="form-error" role="alert">Não foi possível reenviar em lote. Seu papel precisa ser financeiro ou administrador.</div>}
    {params.reenviado && <div className="info-banner">Repasse colocado de novo na fila. O banco não paga duas vezes.</div>}
    {params.erro && params.erro !== "lote" && <div className="form-error mb-4">Não foi possível recolocar o repasse na fila.</div>}
    {summaryError && <ErrorNote retry>Não foi possível carregar o resumo dos repasses.</ErrorNote>}

    <section className="metric-grid" aria-label="Resumo dos repasses">
      <Metric label="Falhas" value={summaryError ? "—" : count("failed")} note={summaryError ? "Resumo indisponível" : `${amount("failed")} · revisar e reenviar`} icon={<AlertTriangle size={16} />} accent={!summaryError && count("failed") > 0} href="/operador/repasses?filtro=falhas" />
      <Metric label="Pendentes" value={summaryError ? "—" : count("pending")} note={summaryError ? "Resumo indisponível" : `${amount("pending")} na fila de envio`} icon={<Clock3 size={16} />} href="/operador/repasses?filtro=pendentes" />
      <Metric label="Em processamento" value={summaryError ? "—" : count("processing")} note={summaryError ? "Resumo indisponível" : `${amount("processing")} · resultado pelo banco`} icon={<Loader2 size={16} />} href="/operador/repasses?filtro=processando" />
      <Metric label="Concluídos" value={summaryError ? "—" : count("completed")} note={summaryError ? "Resumo indisponível" : `${amount("completed")} pagos às lojas`} icon={<CheckCircle2 size={16} />} href="/operador/repasses?filtro=concluidos" />
    </section>

    <section className="panel p-4">{monthlyError ? <ErrorNote retry>Não foi possível carregar os repasses por mês.</ErrorNote> : <MonthBars title="Repassado por mês" caption="Repasses concluídos nos últimos 12 meses" points={((monthly ?? []) as { month: string; completed_cents: number }[]).map((row) => ({ key: row.month, label: monthLabel(row.month), value: Number(row.completed_cents), display: formatCents(Number(row.completed_cents)) }))} />}</section>

    <section className="panel">
      <div className="panel-header"><div><h2>Repasses</h2><p>{filter.label}{!error && ` · página ${page} de ${pages}`}</p></div><span className="count-pill">{error ? "—" : total}</span></div>
      <FilterChips active={filter.key} items={OPERATOR_PAYOUT_FILTERS.map((item) => ({ key: item.key, label: item.label, href: hrefFor({ filtro: item.key, pagina: "" }), count: !summaryError && item.status ? count(item.status) : undefined }))} />
      <form method="get" className="search-form" role="search">
        <input type="hidden" name="filtro" value={filter.key} />
        <label className="screen-reader-only" htmlFor="payout-q">Protocolo ou cliente</label>
        <input id="payout-q" name="q" defaultValue={filters.q} placeholder="Protocolo ou nome do cliente" minLength={3} maxLength={40} />
        <label className="screen-reader-only" htmlFor="payout-store">Loja</label>
        <select id="payout-store" name="loja" defaultValue={filters.store}><option value="">Todas as lojas</option>{(storeOptions ?? []).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select>
        <label className="screen-reader-only" htmlFor="payout-from">Gerado de</label>
        <input id="payout-from" type="date" name="de" defaultValue={filters.from} title="Gerado de" />
        <label className="screen-reader-only" htmlFor="payout-to">Gerado até</label>
        <input id="payout-to" type="date" name="ate" defaultValue={filters.to} title="Gerado até" />
        <button className="button-secondary" type="submit">Filtrar</button>
        {filtered && <Link className="table-link action-control" href={`/operador/repasses?filtro=${filter.key}`}>Limpar</Link>}
      </form>
      {error && <ErrorNote retry>Não foi possível carregar os repasses.</ErrorNote>}
      {!error && payouts.length === 0 && <p className="empty-state">{filtered ? "Nenhum repasse com estes filtros." : EMPTY[filter.status ?? ""] ?? "Nenhum repasse ainda. Eles surgem quando o cliente paga uma parcela ou entrada."}</p>}
      {payouts.length > 0 && <div className="overflow-x-auto px-3 pb-3"><table className="data-table money-table min-w-[960px]">
        <thead><tr><th>Loja</th><th>Cliente / protocolo</th><th>Origem</th><th className="is-money">Valor</th><th>Situação</th><th>Detalhe</th><th>Gerado em</th><th><span className="screen-reader-only">Ações</span></th></tr></thead>
        <tbody>{payouts.map((payout) => {
          const sale = sales.get(payout.sale_id);
          const store = storeById.get(payout.store_id);
          const status = PAYOUT_STATUS[payout.status] ?? { label: payout.status, tone: "status-review" };
          const hours = payout.status === "processing" ? stuckHours(payout.processing_started_at) : 0;
          return <tr key={payout.id} className={hours >= 1 ? "is-stuck" : undefined}>
            <td><Link href={`/operador/lojas/${payout.store_id}`} className="row-title">{store?.name ?? "Loja"}</Link>{!store?.payout_method && <small className="text-[var(--bad)]">Sem conta de recebimento</small>}</td>
            <td>{sale ? <Link href={`/operador/solicitacoes/${sale.applicationId}`} className="row-title">{sale.customerName}</Link> : <strong>Cliente</strong>}<small>{sale?.protocol}</small></td>
            <td>{payout.source === "entry" ? "Entrada" : payout.source === "agreement" ? "Parcela de acordo" : `Parcela ${installmentNumber.get(payout.installment_id ?? "") ?? ""}`}</td>
            <td className="is-money font-bold">{formatCents(payout.amount_cents)}</td>
            <td><span className={`status-pill ${status.tone}`}>{status.label}</span><small>{payout.attempts} tentativa(s)</small>{hours >= 1 && <small className="stuck-note">parado há {hours} h</small>}</td>
            <td className="text-muted">{payout.last_error_code ? ERROR_LABELS[payout.last_error_code] ?? `Erro do banco: ${payout.last_error_code}. Confira o extrato e fale com o suporte.` : payout.completed_at ? `Concluído ${formatDateTime(payout.completed_at)}` : hours >= 1 ? "Confira o extrato do banco antes de reconsultar" : "—"}</td>
            <td className="text-muted">{formatDateTime(payout.created_at)}</td>
            <td>{canFinance && (payout.status === "failed" || payout.status === "processing") && <form action={retryStorePayout}><input type="hidden" name="payout_id" value={payout.id} /><button className="button-secondary !min-h-8 !px-3" type="submit"><RotateCcw size={13} /> {payout.status === "processing" ? "Reconsultar" : "Reenviar"}</button></form>}</td>
          </tr>;
        })}</tbody>
      </table></div>}
      {pages > 1 && <nav className="audit-pager" aria-label="Páginas">{page > 1 ? <Link className="button-secondary" href={hrefFor({ pagina: String(page - 1) })}>Anterior</Link> : <span />}<span>Página {page} de {pages}</span>{page < pages ? <Link className="button-secondary" href={hrefFor({ pagina: String(page + 1) })}>Próxima</Link> : <span />}</nav>}
    </section>
    <p className="page-footnote">Se estiver “Em processamento” há muito tempo, confira o extrato do banco antes de reenviar. O reenvio nunca paga em dobro. Exceções de dinheiro ficam na <Link className="table-link" href="/operador/conciliacao">Conciliação</Link>.</p>
  </div>;
}
