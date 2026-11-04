import Link from "next/link";
import { retryFailedPayouts } from "@/app/actions/improvements";
import { AlertTriangle, CheckCircle2, Clock3, Loader2, RotateCcw } from "lucide-react";
import { retryStorePayout } from "@/app/actions/payments";
import { ErrorNote, FilterChips, Metric } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { selectByIds } from "@/lib/queries/batch";
import { loadSaleContexts } from "@/lib/queries/billing";
import { PAYOUT_STATUS, formatCents, formatDateTime } from "@/lib/ui/labels";

const FILTERS = [
  { key: "falhas", label: "Falhas", status: "failed" },
  { key: "pendentes", label: "Pendentes", status: "pending" },
  { key: "processando", label: "Em processamento", status: "processing" },
  { key: "concluidos", label: "Concluídos", status: "completed" },
  { key: "todos", label: "Todos", status: null },
] as const;

const ERROR_LABELS: Record<string, string> = {
  destination_missing: "Loja sem conta de recebimento",
  network_error: "Sem resposta do banco (verificar extrato)",
  insufficient_funds: "Saldo insuficiente na conta CredMaisPay",
  pending_reconciliation: "Banco em conciliação (não reenviar com outra chave)",
};

export default async function OperatorPayoutsPage({ searchParams }: { searchParams: Promise<{ filtro?: string; erro?: string; reenviado?: string; reenviados?: string; loja?: string; pagina?: string }> }) {
  const { client } = await requireOperator();
  const params = await searchParams;
  const head = (status: string) => client.from("store_payouts").select("id", { count: "exact", head: true }).eq("status", status);
  const [failed, pending, processing, completed] = await Promise.all(["failed", "pending", "processing", "completed"].map(head));
  const counts: Record<string, number> = { failed: failed.count ?? 0, pending: pending.count ?? 0, processing: processing.count ?? 0, completed: completed.count ?? 0 };
  const filter = FILTERS.find((item) => item.key === params.filtro) ?? (counts.failed ? FILTERS[0] : FILTERS[1]);

  // Store filter and pages of 100 in the database (no 500-row cap).
  const PAGE = 100;
  const storeFilter = params.loja && /^[0-9a-f-]{36}$/i.test(params.loja) ? params.loja : "";
  const page = Math.max(1, Number(params.pagina) || 1);
  let query = client.from("store_payouts").select("id, store_id, sale_id, source, installment_id, amount_cents, status, attempts, last_error_code, created_at, completed_at", { count: "exact" });
  if (filter.status) query = query.eq("status", filter.status);
  if (storeFilter) query = query.eq("store_id", storeFilter);
  const [{ data, error, count }, { data: storeOptions }] = await Promise.all([
    query.order("created_at", { ascending: filter.status === "pending" }).order("id").range((page - 1) * PAGE, page * PAGE - 1),
    client.from("stores").select("id, name").order("name").limit(1000),
  ]);
  const payouts = data ?? [];
  const total = count ?? payouts.length;
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const hrefFor = (extra: Record<string, string>) => { const search = new URLSearchParams({ filtro: filter.key }); if (storeFilter) search.set("loja", storeFilter); for (const [key, value] of Object.entries(extra)) { if (value) search.set(key, value); else search.delete(key); } return `/operador/repasses?${search}`; };
  const [sales, { data: stores }, { data: installments }] = await Promise.all([
    loadSaleContexts(client, payouts.map((payout) => payout.sale_id)),
    selectByIds<{ id: string; name: string; payout_method: string | null }>(client, "stores", "id, name, payout_method", payouts.map((payout) => payout.store_id)),
    selectByIds<{ id: string; installment_number: number }>(client, "installments", "id, installment_number", payouts.flatMap((payout) => payout.installment_id ? [payout.installment_id] : [])),
  ]);
  const storeById = new Map(stores.map((store) => [store.id, store]));
  const installmentNumber = new Map(installments.map((item) => [item.id, item.installment_number]));

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Painel do operador</p><h1>Repasses às lojas</h1><p>Cada parcela ou entrada paga gera um repasse para a loja. O sistema envia sozinho, a cada poucos minutos.</p></div>
      {counts.failed > 0 && <form action={retryFailedPayouts}><button className="button-primary" type="submit"><RotateCcw size={14} /> Reenviar todas as falhas ({counts.failed})</button></form>}</div>
    {params.reenviados && <div className="info-banner" role="status">{params.reenviados} repasse(s) voltaram para a fila de envio.</div>}
    {params.erro === "lote" && <div className="form-error" role="alert">Não foi possível reenviar em lote. Seu papel precisa ser financeiro ou administrador.</div>}
    {params.reenviado && <div className="info-banner">Repasse colocado de novo na fila. O banco não paga duas vezes.</div>}
    {params.erro && <div className="form-error mb-4">Não foi possível recolocar o repasse na fila.</div>}

    <section className="metric-grid" aria-label="Resumo dos repasses">
      <Metric label="Falhas" value={counts.failed} note="revisar e reenviar" icon={<AlertTriangle size={16} />} accent={counts.failed > 0} href="/operador/repasses?filtro=falhas" />
      <Metric label="Pendentes" value={counts.pending} note="na fila de envio" icon={<Clock3 size={16} />} href="/operador/repasses?filtro=pendentes" />
      <Metric label="Em processamento" value={counts.processing} note="resultado pelo banco" icon={<Loader2 size={16} />} href="/operador/repasses?filtro=processando" />
      <Metric label="Concluídos" value={counts.completed} note="pagos à loja" icon={<CheckCircle2 size={16} />} href="/operador/repasses?filtro=concluidos" />
    </section>

    <section className="panel">
      <div className="panel-header"><div><h2>Repasses</h2><p>{filter.label} · página {page} de {pages}</p></div><span className="count-pill">{total}</span></div>
      <FilterChips active={filter.key} items={FILTERS.map((item) => ({ key: item.key, label: item.label, href: hrefFor({ filtro: item.key, pagina: "" }), count: item.status ? counts[item.status] : undefined }))} />
      <form method="get" className="search-form" role="search">
        <input type="hidden" name="filtro" value={filter.key} />
        <label className="screen-reader-only" htmlFor="payout-store">Loja</label>
        <select id="payout-store" name="loja" defaultValue={storeFilter}><option value="">Todas as lojas</option>{(storeOptions ?? []).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select>
        <button className="button-secondary" type="submit">Filtrar</button>
        {storeFilter && <Link className="table-link" href={hrefFor({ loja: "", pagina: "" })}>Limpar</Link>}
      </form>
      {error && <ErrorNote>Não foi possível carregar os repasses.</ErrorNote>}
      {!error && payouts.length === 0 && <p className="empty-state">Nenhum repasse neste filtro.</p>}
      {payouts.length > 0 && <div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[960px]">
        <thead><tr><th>Loja</th><th>Cliente / protocolo</th><th>Origem</th><th>Valor</th><th>Situação</th><th>Detalhe</th><th>Gerado em</th><th><span className="screen-reader-only">Ações</span></th></tr></thead>
        <tbody>{payouts.map((payout) => {
          const sale = sales.get(payout.sale_id);
          const store = storeById.get(payout.store_id);
          const status = PAYOUT_STATUS[payout.status] ?? { label: payout.status, tone: "status-review" };
          return <tr key={payout.id}>
            <td><Link href={`/operador/lojas/${payout.store_id}`} className="row-title">{store?.name ?? "Loja"}</Link>{!store?.payout_method && <small className="text-[var(--bad)]">Sem conta de recebimento</small>}</td>
            <td>{sale ? <Link href={`/operador/solicitacoes/${sale.applicationId}`} className="row-title">{sale.customerName}</Link> : <strong>Cliente</strong>}<small>{sale?.protocol}</small></td>
            <td>{payout.source === "entry" ? "Entrada" : payout.source === "agreement" ? "Parcela de acordo" : `Parcela ${installmentNumber.get(payout.installment_id ?? "") ?? ""}`}</td>
            <td className="font-bold">{formatCents(payout.amount_cents)}</td>
            <td><span className={`status-pill ${status.tone}`}>{status.label}</span><small>{payout.attempts} tentativa(s)</small></td>
            <td className="text-muted">{payout.last_error_code ? ERROR_LABELS[payout.last_error_code] ?? `Erro do banco: ${payout.last_error_code}. Confira o extrato e fale com o suporte.` : payout.completed_at ? `Concluído ${formatDateTime(payout.completed_at)}` : "—"}</td>
            <td className="text-muted">{formatDateTime(payout.created_at)}</td>
            <td>{(payout.status === "failed" || payout.status === "processing") && <form action={retryStorePayout}><input type="hidden" name="payout_id" value={payout.id} /><button className="button-secondary !min-h-8 !px-3" type="submit"><RotateCcw size={13} /> {payout.status === "processing" ? "Reconsultar" : "Reenviar"}</button></form>}</td>
          </tr>;
        })}</tbody>
      </table></div>}
      {pages > 1 && <nav className="audit-pager" aria-label="Páginas">{page > 1 ? <Link className="button-secondary" href={hrefFor({ pagina: String(page - 1) })}>Anterior</Link> : <span />}<span>Página {page} de {pages}</span>{page < pages ? <Link className="button-secondary" href={hrefFor({ pagina: String(page + 1) })}>Próxima</Link> : <span />}</nav>}
    </section>
    <p className="page-footnote">Se estiver “Em processamento” há muito tempo, confira o extrato do banco antes de reenviar. O reenvio nunca paga em dobro.</p>
  </div>;
}
