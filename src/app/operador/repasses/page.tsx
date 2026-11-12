import Link from "next/link";
import { retryFailedPayouts } from "@/app/actions/improvements";
import { Download, RotateCcw } from "lucide-react";
import { approveStoreAdvance, retryStorePayout } from "@/app/actions/payments";
import { getBankConfig } from "@/lib/bank/asaas-api";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { operatorCan } from "@/lib/operator/permissions";
import { MonthBars } from "@/components/month-bars";
import { ModalAction } from "@/components/modal-action";
import { ErrorNote, FilterChips } from "@/components/ui";
import { ListPagination } from "@/components/list-pagination";
import { requireOperator } from "@/lib/operator/context";
import { OPERATOR_PAYOUT_FILTERS, loadOperatorPayoutPage, readOperatorPayoutFilters } from "@/lib/operator/payouts";
import { PAYOUT_STATUS, formatCents, formatDateTime } from "@/lib/ui/labels";

const ERROR_LABELS: Record<string, string> = {
  destination_missing: "Loja sem conta de recebimento",
  network_error: "Sem resposta do banco (verificar extrato)",
  insufficient_funds: "Saldo insuficiente na conta Asaas da CredMaisPay",
  pending_reconciliation: "Banco em conciliação (não reenviar com outra chave)",
};

const EMPTY: Record<string, string> = {
  failed: "Nenhuma antecipação com falha. Quando o banco recusa um envio, ele aparece aqui para revisar e reenviar.",
  pending: "Nada na fila de envio. Cada antecipação aprovada entra aqui e o Pix é enviado em seguida.",
  processing: "Nenhuma antecipação aguardando o banco.",
  completed: "Nenhuma antecipação enviada com estes filtros.",
};

const monthLabel = (day: string) => new Intl.DateTimeFormat("pt-BR", { month: "short", timeZone: "UTC" }).format(new Date(`${day.slice(0, 10)}T12:00:00Z`)).replace(".", "");

export default async function OperatorPayoutsPage({ searchParams }: { searchParams: Promise<{ filtro?: string; erro?: string; reenviado?: string; reenviados?: string; antecipacao?: string; loja?: string; pagina?: string; de?: string; ate?: string; q?: string }> }) {
  const { client, membership } = await requireOperator();
  const canFinance = operatorCan(membership.operator_role ?? "admin", "finance");
  const params = await searchParams;
  // Sandbox Asaas moves no real money: approving is blocked until the production account is active.
  const sandbox = getBankConfig()?.environment === "sandbox";
  // Private setting: read with the server key only after requireOperator confirmed the session.
  const { data: batchSetting } = (await createSupabaseAdminClient()?.from("platform_settings").select("payout_daily_batch").eq("singleton", true).maybeSingle()) ?? { data: null };
  const dailyBatch = batchSetting?.payout_daily_batch === true;
  // Counts and amounts per status are summed in the database.
  const [{ data: summaryData, error: summaryError }, { data: monthly, error: monthlyError }] = await Promise.all([client.rpc("payout_status_summary"), client.rpc("payout_monthly", { p_months: 12 })]);
  const summary = new Map(((summaryError ? [] : summaryData ?? []) as { status: string; item_count: number; amount_cents: number }[]).map((row) => [row.status, { count: Number(row.item_count), amount: Number(row.amount_cents) }]));
  const count = (status: string) => summary.get(status)?.count ?? 0;
  const amount = (status: string) => formatCents(summary.get(status)?.amount ?? 0);
  const filters = readOperatorPayoutFilters(params, count("failed") ? OPERATOR_PAYOUT_FILTERS[0] : OPERATOR_PAYOUT_FILTERS[1]);
  const { filter } = filters;

  const [{ rows: payouts, error, count: total, page }, { data: storeOptions }, { data: advanceRows, error: advanceError }] = await Promise.all([
    loadOperatorPayoutPage(client, filters, Math.max(1, Math.min(1000000, Math.floor(Number(params.pagina) || 1)))),
    client.from("stores").select("id, name").order("name").limit(1000),
    // Advances waiting for finance: the oldest first, they are due within 24 hours.
    client.from("store_payouts").select("id, store_id, sale_id, amount_cents, gross_cents, commission_cents, created_at").eq("source", "advance").eq("status", "awaiting_approval").order("created_at").limit(200),
  ]);
  const advances = (advanceRows ?? []) as { id: string; store_id: string; sale_id: string; amount_cents: number; gross_cents: number; commission_cents: number; created_at: string }[];
  const [{ data: advanceStores }, { data: advanceSales }] = await Promise.all([
    advances.length ? client.from("stores").select("id, name, payout_method").in("id", [...new Set(advances.map((row) => row.store_id))]) : Promise.resolve({ data: [] as { id: string; name: string; payout_method: string | null }[] }),
    advances.length ? client.from("sales").select("id, application_id").in("id", advances.map((row) => row.sale_id)) : Promise.resolve({ data: [] as { id: string; application_id: string }[] }),
  ]);
  const advanceStore = new Map((advanceStores ?? []).map((row) => [row.id, row]));
  const advanceApplication = new Map((advanceSales ?? []).map((row) => [row.id, row.application_id]));
  const PAGE = 100;
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const search = (extra: Record<string, string>) => { const result = new URLSearchParams({ filtro: filter.key }); for (const [key, value] of Object.entries({ loja: filters.store, de: filters.from, ate: filters.to, q: filters.q })) if (value) result.set(key, value); for (const [key, value] of Object.entries(extra)) { if (value) result.set(key, value); else result.delete(key); } return result; };
  const hrefFor = (extra: Record<string, string>) => `/operador/repasses?${search(extra)}`;
  const filtered = Boolean(filters.store || filters.from || filters.to || filters.q);
  const sales = new Map(payouts.filter(row => row.application_id).map(row => [row.sale_id, { applicationId: row.application_id!, customerName: row.customer_name ?? "Cliente", protocol: row.protocol ?? "" }]));
  const storeById = new Map(payouts.map(row => [row.store_id, { name: row.store_name, payout_method: row.payout_method }]));
  // Read once per request: this page is dynamic and shows the state at the time of the visit.
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  const stuckHours = (iso: string | null) => iso ? Math.floor((now - Date.parse(iso)) / 3_600_000) : 0;

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Cobrança e financeiro</p><h1>Antecipações às lojas</h1><p>A antecipação é gerada quando o contrato é aceito e a entrada é paga (ou não há entrada): o financeiro aprova e o sistema envia o Pix à loja em até 24 horas.</p></div>
      <div className="inline-actions">
        <a className="button-secondary" href={`/operador/repasses/exportar?${search({})}`}><Download size={14} /> Exportar CSV</a>
        {canFinance && count("failed") > 0 && <form action={retryFailedPayouts}><button className="button-primary" type="submit"><RotateCcw size={14} /> Reenviar todas as falhas ({count("failed")})</button></form>}
      </div></div>
    {params.reenviados && <div className="info-banner" role="status">{params.reenviados} envio(s) voltaram para a fila.</div>}
    {params.erro === "lote" && <div className="form-error" role="alert">Não foi possível reenviar em lote. Seu papel precisa ser financeiro ou administrador.</div>}
    {params.reenviado && <div className="info-banner">Envio colocado de novo na fila. O banco não paga duas vezes.</div>}
    {params.erro && params.erro !== "lote" && params.erro !== "antecipacao" && <div className="form-error mb-4">Não foi possível recolocar o envio na fila.</div>}
    {summaryError && <ErrorNote retry>Não foi possível carregar o resumo das antecipações.</ErrorNote>}
    {sandbox && <div className="form-error" role="alert">Asaas em ambiente de teste: as antecipações aprovadas não movimentam dinheiro real.</div>}
    {params.antecipacao === "aprovada" && <div className="info-banner" role="status">Antecipação aprovada. {dailyBatch ? "O Pix sai no envio diário agrupado." : "O Pix sai na próxima rodada de envio, em poucos minutos."}</div>}
    {params.erro === "antecipacao" && <div className="form-error" role="alert">Não foi possível aprovar. A antecipação pode já ter sido aprovada ou cancelada; atualize a página.</div>}

    <div className="money-hero">
      <div><small>Esperando sua aprovação</small><strong>{formatCents(advances.reduce((sum, row) => sum + Number(row.amount_cents), 0))}</strong></div>
      <dl className="money-hero-facts"><div><dt>Antecipações</dt><dd>{advances.length}</dd></div><div><dt>Vendas que geraram</dt><dd>{formatCents(advances.reduce((sum, row) => sum + Number(row.gross_cents), 0))}</dd></div><div><dt>Comissão CredMaisPay</dt><dd>{formatCents(advances.reduce((sum, row) => sum + Number(row.commission_cents), 0))}</dd></div><div className={advances.some((row) => now - Date.parse(row.created_at) > 20 * 3_600_000) ? "is-hot" : undefined}><dt>Mais antiga</dt><dd>{advances.length ? `${stuckHours(advances.reduce((oldest, row) => row.created_at < oldest ? row.created_at : oldest, advances[0].created_at))} h` : "—"}</dd></div></dl>
    </div>
    <nav className="queue-flow money-flow" aria-label="Caminho do dinheiro">
      <a href="#a-aprovar"><small>1. A aprovar</small><strong>{advances.length}</strong><span>{formatCents(advances.reduce((sum, row) => sum + Number(row.amount_cents), 0))}</span></a>
      <Link href="/operador/repasses?filtro=pendentes"><small>2. Na fila de envio</small><strong>{summaryError ? "—" : count("pending")}</strong><span>{summaryError ? "—" : amount("pending")}</span></Link>
      <Link href="/operador/repasses?filtro=processando"><small>3. Enviando pelo banco</small><strong>{summaryError ? "—" : count("processing")}</strong><span>{summaryError ? "—" : amount("processing")}</span></Link>
      <Link href="/operador/repasses?filtro=concluidos"><small>4. Recebidas pela loja</small><strong>{summaryError ? "—" : count("completed")}</strong><span>{summaryError ? "—" : amount("completed")}</span></Link>
    </nav>
    {!summaryError && count("failed") > 0 && <Link className="flow-alert" href="/operador/repasses?filtro=falhas"><strong>{count("failed")} envio(s) com falha · {amount("failed")}</strong><span>Confira a conta de recebimento da loja e reenvie.</span></Link>}
    <section aria-labelledby="advances-heading" id="a-aprovar" className="advance-section">
      <div className="watch-head"><h2 id="advances-heading">Antecipações a aprovar</h2><span>Contrato aceito e entrada paga · a loja recebe em até 24 horas</span></div>
      {advanceError && <ErrorNote retry>Não foi possível carregar as antecipações.</ErrorNote>}
      {!advanceError && advances.length === 0 && <p className="board-empty">Nenhuma antecipação esperando aprovação. Quando uma venda for concluída, ela aparece aqui.</p>}
      {advances.length > 0 && <ul className="advance-grid">{advances.map((row) => { const store = advanceStore.get(row.store_id); const application = advanceApplication.get(row.sale_id); const gross = Number(row.gross_cents) || 1; return <li key={row.id} className={`advance-card${now - Date.parse(row.created_at) > 20 * 3_600_000 ? " is-late" : ""}`}>
        <div className="advance-card-top"><Link className="row-title" href={`/operador/lojas/${row.store_id}`}>{store?.name ?? "Loja"}</Link><time dateTime={row.created_at}>há {stuckHours(row.created_at)} h</time></div>
        <strong className="offer-amount">{formatCents(Number(row.amount_cents))}</strong>
        <span className="advance-split" role="img" aria-label={`Venda ${formatCents(Number(row.gross_cents))}: loja ${formatCents(Number(row.amount_cents))}, comissão ${formatCents(Number(row.commission_cents))}`}><i style={{ width: `${Number(row.amount_cents) / gross * 100}%` }} /><b style={{ width: `${Number(row.commission_cents) / gross * 100}%` }} /></span>
        <dl className="advance-facts"><div><dt>Venda</dt><dd>{application ? <Link className="row-subtle-link" href={`/operador/solicitacoes/${application}`}>{formatCents(Number(row.gross_cents))}</Link> : formatCents(Number(row.gross_cents))}</dd></div><div><dt>Comissão</dt><dd>{formatCents(Number(row.commission_cents))}</dd></div><div><dt>Liberada</dt><dd>{formatDateTime(row.created_at)}</dd></div></dl>
        {!store?.payout_method && <p className="form-error !m-0">A loja ainda não tem conta de recebimento. <Link className="font-bold underline" href={`/operador/lojas/${row.store_id}?aba=config#conta`}>Cadastrar conta</Link></p>}
        {!canFinance ? <small className="text-muted">O financeiro aprova</small> : !store?.payout_method || sandbox ? <button className="button-primary w-full" type="button" disabled>Aprovar e enviar Pix</button> : <ModalAction label="Aprovar e enviar Pix" title="Enviar antecipação por Pix" subtitle={`${store.name} · ${formatCents(Number(row.amount_cents))}`} triggerClassName="button-primary w-full">
          <form action={approveStoreAdvance} className="decision-form">
            <input type="hidden" name="payout_id" value={row.id} />
            <dl className="advance-facts"><div><dt>Loja recebe</dt><dd>{formatCents(Number(row.amount_cents))}</dd></div><div><dt>Venda</dt><dd>{formatCents(Number(row.gross_cents))}</dd></div><div><dt>Comissão</dt><dd>{formatCents(Number(row.commission_cents))}</dd></div></dl>
            <p className="form-microcopy !m-0">O dinheiro sai da conta Asaas da CredMaisPay para a conta de recebimento cadastrada da loja. Depois de enviado, não dá para desfazer.</p>
            <label className="cancel-confirm"><input type="checkbox" required /> Conferi a loja e o valor</label>
            <button className="button-primary" type="submit">Enviar {formatCents(Number(row.amount_cents))}</button>
          </form>
        </ModalAction>}
      </li>; })}</ul>}
    </section>

    <section className="panel">{monthlyError ? <ErrorNote retry>Não foi possível carregar as antecipações por mês.</ErrorNote> : <MonthBars title="Antecipado por mês" caption="Antecipações enviadas nos últimos 12 meses" points={((monthly ?? []) as { month: string; completed_cents: number }[]).map((row) => ({ key: row.month, label: monthLabel(row.month), value: Number(row.completed_cents), display: formatCents(Number(row.completed_cents)) }))} />}</section>

    <section className="panel">
      <div className="panel-header"><div><h2>Envios às lojas</h2><p>{filter.label}{!error && ` · página ${page} de ${pages}`}</p></div><span className="count-pill">{error ? "—" : total}</span></div>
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
      {error && <ErrorNote retry>Não foi possível carregar as antecipações.</ErrorNote>}
      {!error && payouts.length === 0 && <p className="empty-state">{filtered ? "Nenhuma antecipação com estes filtros." : EMPTY[filter.status ?? ""] ?? "Nenhuma antecipação ainda. Ela surge quando o contrato é aceito e a entrada é paga (ou não há entrada)."}</p>}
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
            <td>{payout.source === "advance" ? "Antecipação da venda" : payout.source === "entry" ? "Entrada" : payout.source === "agreement" ? "Parcela de acordo" : `Parcela ${payout.installment_number ?? ""}`}</td>
            <td className="is-money font-bold">{formatCents(payout.amount_cents)}</td>
            <td><span className={`status-pill ${status.tone}`}>{status.label}</span><small>{payout.attempts} tentativa(s)</small>{hours >= 1 && <small className="stuck-note">parado há {hours} h</small>}</td>
            <td className="text-muted">{payout.last_error_code ? ERROR_LABELS[payout.last_error_code] ?? `Erro do banco: ${payout.last_error_code}. Confira o extrato e fale com o suporte.` : payout.completed_at ? `Concluído ${formatDateTime(payout.completed_at)}` : hours >= 1 ? "Confira o extrato do banco antes de reconsultar" : "—"}</td>
            <td className="text-muted">{formatDateTime(payout.created_at)}</td>
            <td>{canFinance && (payout.status === "failed" || payout.status === "processing") && <form action={retryStorePayout}><input type="hidden" name="payout_id" value={payout.id} /><button className="button-secondary !min-h-8 !px-3" type="submit"><RotateCcw size={13} /> {payout.status === "processing" ? "Reconsultar" : "Reenviar"}</button></form>}</td>
          </tr>;
        })}</tbody>
      </table></div>}
      {!error && <ListPagination page={page} count={total} pageSize={PAGE} href={(n) => hrefFor({ pagina: String(n) })} label="Páginas" />}
    </section>
    <p className="page-footnote">Se estiver “Em processamento” há muito tempo, confira o extrato do banco antes de reenviar. O reenvio nunca paga em dobro. Exceções de dinheiro ficam na <Link className="table-link" href="/operador/conciliacao">Conciliação</Link>.</p>
  </div>;
}
