import Link from "next/link";
import { retryFailedPayouts } from "@/app/actions/improvements";
import { Download, RotateCcw } from "lucide-react";
import { approveStoreAdvance, retryStorePayout } from "@/app/actions/payments";
import { getBankConfig } from "@/lib/bank/asaas-api";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { operatorCan } from "@/lib/operator/permissions";
import { MonthBars } from "@/components/month-bars";
import { ModalAction } from "@/components/modal-action";
import { CountUp } from "@/components/operator/count-up";
import { ErrorNote, FilterChips } from "@/components/ui";
import { ListPagination } from "@/components/list-pagination";
import { pageSlice } from "@/lib/operator/page-slice";
import { requireOperator } from "@/lib/operator/context";
import { OPERATOR_PAYOUT_FILTERS, loadOperatorPayoutPage, readOperatorPayoutFilters } from "@/lib/operator/payouts";
import { PAYOUT_STATUS, formatCents, formatDateTime } from "@/lib/ui/labels";
import "./repasses.css";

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
const sourceLabel = (payout: { source: string; installment_number?: number | null }) => payout.source === "advance" ? "Antecipação da venda" : payout.source === "entry" ? "Entrada" : payout.source === "agreement" ? "Parcela de acordo" : `Parcela ${payout.installment_number ?? ""}`;
const BOARD = [
  { status: "pending", filter: OPERATOR_PAYOUT_FILTERS[1], title: "Na fila de envio", hint: "O Pix sai na próxima rodada" },
  { status: "processing", filter: OPERATOR_PAYOUT_FILTERS[2], title: "Enviando pelo banco", hint: "Esperando a confirmação" },
  { status: "failed", filter: OPERATOR_PAYOUT_FILTERS[0], title: "Com falha", hint: "Revise a conta e reenvie" },
] as const;

/** Money path to the stores as a board: to approve, queued, sent by the bank, failed. Below, the searchable history. */
export default async function OperatorPayoutsPage({ searchParams }: { searchParams: Promise<{ filtro?: string; erro?: string; reenviado?: string; reenviados?: string; antecipacao?: string; loja?: string; pagina?: string; aprovar?: string; de?: string; ate?: string; q?: string }> }) {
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
  // Board columns: the first rows of each status that has something in it (the same loader as the history below).
  const columns = await Promise.all(BOARD.map(async (column) => count(column.status) > 0
    ? { ...column, rows: (await loadOperatorPayoutPage(client, { ...filters, filter: { statuses: [column.status] }, store: "", from: "", to: "", q: "" }, 1)).rows.slice(0, 5) }
    : { ...column, rows: [] as typeof payouts }));
  const advances = (advanceRows ?? []) as { id: string; store_id: string; sale_id: string; amount_cents: number; gross_cents: number; commission_cents: number; created_at: string }[];
  const [{ data: advanceStores }, { data: advanceSales }] = await Promise.all([
    advances.length ? client.from("stores").select("id, name, payout_method").in("id", [...new Set(advances.map((row) => row.store_id))]) : Promise.resolve({ data: [] as { id: string; name: string; payout_method: string | null }[] }),
    advances.length ? client.from("sales").select("id, application_id").in("id", advances.map((row) => row.sale_id)) : Promise.resolve({ data: [] as { id: string; application_id: string }[] }),
  ]);
  const advanceStore = new Map((advanceStores ?? []).map((row) => [row.id, row]));
  const advanceApplication = new Map((advanceSales ?? []).map((row) => [row.id, row.application_id]));
  const PAGE = 100;
  const pages = Math.max(1, Math.ceil(total / PAGE));
  // "A aprovar" shows six cards per page: every advance stays reachable, even when the first ones lack a payout account.
  const ADVANCE_PAGE = 6;
  const { page: advancePage, rows: advanceCards } = pageSlice(advances, params.aprovar, ADVANCE_PAGE);
  const search = (extra: Record<string, string>) => { const result = new URLSearchParams({ filtro: filter.key }); for (const [key, value] of Object.entries({ loja: filters.store, de: filters.from, ate: filters.to, q: filters.q })) if (value) result.set(key, value); for (const [key, value] of Object.entries(extra)) { if (value) result.set(key, value); else result.delete(key); } return result; };
  const hrefFor = (extra: Record<string, string>) => `/operador/repasses?${search(extra)}`;
  const filtered = Boolean(filters.store || filters.from || filters.to || filters.q);
  const sales = new Map(payouts.filter(row => row.application_id).map(row => [row.sale_id, { applicationId: row.application_id!, customerName: row.customer_name ?? "Cliente", protocol: row.protocol ?? "" }]));
  const storeById = new Map(payouts.map(row => [row.store_id, { name: row.store_name, payout_method: row.payout_method }]));
  // Read once per request: this page is dynamic and shows the state at the time of the visit.
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  const stuckHours = (iso: string | null) => iso ? Math.floor((now - Date.parse(iso)) / 3_600_000) : 0;
  const awaitingCents = advances.reduce((sum, row) => sum + Number(row.amount_cents), 0);
  const oldestAdvance = advances.length ? advances.reduce((oldest, row) => row.created_at < oldest ? row.created_at : oldest, advances[0].created_at) : null;
  const lateAdvance = advances.some((row) => now - Date.parse(row.created_at) > 20 * 3_600_000);

  return <div className="page-content ob-page rp-page">
    <header className="ob-hello">
      <div><p>A antecipação é gerada quando o contrato é aceito e a entrada é paga (ou não há entrada): o financeiro aprova e o sistema envia o Pix à loja em até 24 horas.</p><h1>Antecipações às lojas</h1></div>
      <div className="ob-acts">
        <a className="ob-btn" href={`/operador/repasses/exportar?${search({})}`}><Download size={14} aria-hidden="true" /> Exportar CSV</a>
        {canFinance && count("failed") > 0 && <form action={retryFailedPayouts}><button className="ob-btn is-dark" type="submit"><RotateCcw size={14} aria-hidden="true" /> Reenviar todas as falhas ({count("failed")})</button></form>}
      </div>
    </header>
    {params.reenviados && <div className="info-banner" role="status">{params.reenviados} envio(s) voltaram para a fila.</div>}
    {params.erro === "lote" && <div className="form-error" role="alert">Não foi possível reenviar em lote. Seu papel precisa ser financeiro ou administrador.</div>}
    {params.reenviado && <div className="info-banner">Envio colocado de novo na fila. O banco não paga duas vezes.</div>}
    {params.erro && params.erro !== "lote" && params.erro !== "antecipacao" && <div className="form-error mb-4">Não foi possível recolocar o envio na fila.</div>}
    {summaryError && <ErrorNote retry>Não foi possível carregar o resumo das antecipações.</ErrorNote>}
    {sandbox && <div className="form-error" role="alert">Asaas em ambiente de teste: as antecipações aprovadas não movimentam dinheiro real.</div>}
    {params.antecipacao === "aprovada" && <div className="info-banner" role="status">Antecipação aprovada. {dailyBatch ? "O Pix sai no envio diário agrupado." : "O Pix sai na próxima rodada de envio, em poucos minutos."}</div>}
    {params.erro === "antecipacao" && <div className="form-error" role="alert">Não foi possível aprovar. A antecipação pode já ter sido aprovada ou cancelada; atualize a página.</div>}

    <div className="rp-top">
      <section className="ob-card ob-dark" aria-label="Esperando aprovação">
        <div className="ob-head"><div><h2>Esperando sua aprovação</h2><p>{advances.length} antecipação(ões) · a loja recebe em até 24 horas</p></div></div>
        <strong className="ob-big"><CountUp value={awaitingCents} format="brl" /></strong>
        <dl className="rp-facts"><div><dt>Vendas que geraram</dt><dd>{formatCents(advances.reduce((sum, row) => sum + Number(row.gross_cents), 0))}</dd></div><div><dt>Comissão CredMaisPay</dt><dd>{formatCents(advances.reduce((sum, row) => sum + Number(row.commission_cents), 0))}</dd></div><div className={lateAdvance ? "is-hot" : undefined}><dt>Mais antiga</dt><dd>{oldestAdvance ? `${stuckHours(oldestAdvance)} h` : "—"}</dd></div><div><dt>Recebidas pela loja</dt><dd>{summaryError ? "—" : `${count("completed")} · ${amount("completed")}`}</dd></div></dl>
      </section>
      <section className="ob-card">{monthlyError ? <ErrorNote retry>Não foi possível carregar as antecipações por mês.</ErrorNote> : <MonthBars title="Antecipado por mês" caption="Antecipações enviadas nos últimos 12 meses" points={((monthly ?? []) as { month: string; completed_cents: number }[]).map((row) => ({ key: row.month, label: monthLabel(row.month), value: Number(row.completed_cents), display: formatCents(Number(row.completed_cents)) }))} />}</section>
    </div>

    <section aria-labelledby="board-title" className="rp-board">
      <h2 id="board-title" className="screen-reader-only">Caminho do dinheiro até a loja</h2>
      <div className="rp-col" id="a-aprovar">
        <header><strong>1. A aprovar</strong><span>{advances.length} · {formatCents(awaitingCents)}</span></header>
        <p className="rp-hint">Contrato aceito e entrada paga</p>
        {advanceError && <ErrorNote retry>Não foi possível carregar as antecipações.</ErrorNote>}
        {!advanceError && advances.length === 0 && <p className="ob-ghost">Nenhuma antecipação esperando aprovação. Quando uma venda for concluída, ela aparece aqui.</p>}
        <ul className="rp-cards">{advanceCards.map((row) => { const store = advanceStore.get(row.store_id); const application = advanceApplication.get(row.sale_id); const gross = Number(row.gross_cents) || 1; return <li key={row.id} className={`rp-card${now - Date.parse(row.created_at) > 20 * 3_600_000 ? " is-late" : ""}`}>
          <div className="rp-card-top"><Link className="row-title" href={`/operador/lojas/${row.store_id}`}>{store?.name ?? "Loja"}</Link><time dateTime={row.created_at}>há {stuckHours(row.created_at)} h</time></div>
          <strong className="rp-amount">{formatCents(Number(row.amount_cents))}</strong>
          <span className="rp-split" role="img" aria-label={`Venda ${formatCents(Number(row.gross_cents))}: loja ${formatCents(Number(row.amount_cents))}, comissão ${formatCents(Number(row.commission_cents))}`}><i style={{ width: `${Number(row.amount_cents) / gross * 100}%` }} /><b style={{ width: `${Number(row.commission_cents) / gross * 100}%` }} /></span>
          <small>Venda {application ? <Link className="row-subtle-link" href={`/operador/solicitacoes/${application}`}>{formatCents(Number(row.gross_cents))}</Link> : formatCents(Number(row.gross_cents))} · comissão {formatCents(Number(row.commission_cents))}</small>
          {!store?.payout_method && <p className="rp-warn">A loja ainda não tem conta de recebimento. <Link className="font-bold underline" href={`/operador/lojas/${row.store_id}?aba=config#conta`}>Cadastrar conta</Link></p>}
          {!canFinance ? <small className="text-muted">O financeiro aprova</small> : !store?.payout_method || sandbox ? <button className="ob-btn is-dark" type="button" disabled>Aprovar e enviar Pix</button> : <ModalAction label="Aprovar e enviar Pix" title="Enviar antecipação por Pix" subtitle={`${store.name} · ${formatCents(Number(row.amount_cents))}`} triggerClassName="ob-btn is-dark">
            <form action={approveStoreAdvance} className="decision-form">
              <input type="hidden" name="payout_id" value={row.id} />
              <dl className="advance-facts"><div><dt>Loja recebe</dt><dd>{formatCents(Number(row.amount_cents))}</dd></div><div><dt>Venda</dt><dd>{formatCents(Number(row.gross_cents))}</dd></div><div><dt>Comissão</dt><dd>{formatCents(Number(row.commission_cents))}</dd></div></dl>
              <p className="form-microcopy !m-0">O dinheiro sai da conta Asaas da CredMaisPay para a conta de recebimento cadastrada da loja. Depois de enviado, não dá para desfazer.</p>
              <label className="cancel-confirm"><input type="checkbox" required /> Conferi a loja e o valor</label>
              <button className="button-primary" type="submit">Enviar {formatCents(Number(row.amount_cents))}</button>
            </form>
          </ModalAction>}
        </li>; })}</ul>
        <ListPagination page={advancePage} count={advances.length} pageSize={ADVANCE_PAGE} href={(n) => `${hrefFor({ aprovar: n > 1 ? String(n) : "" })}#a-aprovar`} label="Páginas das antecipações a aprovar" />
      </div>
      {columns.map((column) => <div key={column.status} className={`rp-col${column.status === "failed" && count("failed") ? " is-hot" : ""}`}>
        <header><strong>{column.title}</strong><span>{summaryError ? "—" : `${count(column.status)} · ${amount(column.status)}`}</span></header>
        <p className="rp-hint">{column.hint}</p>
        {!summaryError && count(column.status) === 0 && <p className="ob-ghost">{EMPTY[column.status]}</p>}
        <ul className="rp-cards">{column.rows.map((row) => {
          const hours = row.status === "processing" ? stuckHours(row.processing_started_at) : 0;
          return <li key={row.id} className={`rp-card${hours >= 1 ? " is-late" : ""}`}>
            <div className="rp-card-top"><Link className="row-title" href={`/operador/lojas/${row.store_id}`}>{row.store_name ?? "Loja"}</Link><time dateTime={row.created_at}>{formatDateTime(row.created_at)}</time></div>
            <strong className="rp-amount">{formatCents(row.amount_cents)}</strong>
            <small>{sourceLabel(row)}{row.customer_name ? ` · ${row.customer_name}` : ""}{row.attempts ? ` · ${row.attempts} tentativa(s)` : ""}</small>
            {row.last_error_code && <small className="rp-warn">{ERROR_LABELS[row.last_error_code] ?? `Erro do banco: ${row.last_error_code}. Confira o extrato e fale com o suporte.`}</small>}
            {hours >= 1 && <small className="rp-warn">Parado há {hours} h. Confira o extrato do banco antes de reconsultar.</small>}
            {!row.payout_method && <small className="rp-warn">Loja sem conta de recebimento</small>}
            {canFinance && (row.status === "failed" || row.status === "processing") && <form action={retryStorePayout}><input type="hidden" name="payout_id" value={row.id} /><button className="ob-btn" type="submit"><RotateCcw size={13} aria-hidden="true" /> {row.status === "processing" ? "Reconsultar" : "Reenviar"}</button></form>}
          </li>;
        })}</ul>
        {count(column.status) > column.rows.length && <Link className="ob-ghost" href={`/operador/repasses?filtro=${column.filter.key}#historico`}>Ver todas as {count(column.status)} no histórico</Link>}
      </div>)}
    </section>

    <section className="ob-card" id="historico">
      <div className="ob-head"><div><h2>Envios às lojas</h2><p>{filter.label}{!error && ` · página ${page} de ${pages}`}</p></div><span className="ob-chip is-on">{error ? "—" : total}</span></div>
      <FilterChips active={filter.key} items={OPERATOR_PAYOUT_FILTERS.map((item) => ({ key: item.key, label: item.label, href: hrefFor({ filtro: item.key, pagina: "" }), count: !summaryError && item.statuses ? item.statuses.reduce((sum, status) => sum + count(status), 0) : undefined }))} />
      <form method="get" className="rp-filters" role="search">
        <input type="hidden" name="filtro" value={filter.key} />
        <label>Protocolo ou cliente<input id="payout-q" name="q" defaultValue={filters.q} placeholder="Protocolo ou nome do cliente" minLength={3} maxLength={40} /></label>
        <label>Loja<select id="payout-store" name="loja" defaultValue={filters.store}><option value="">Todas as lojas</option>{(storeOptions ?? []).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>
        <label>Gerado de<input id="payout-from" type="date" name="de" defaultValue={filters.from} /></label>
        <label>Gerado até<input id="payout-to" type="date" name="ate" defaultValue={filters.to} /></label>
        <button className="ob-btn is-dark" type="submit">Filtrar</button>
        {filtered && <Link className="ob-btn" href={`/operador/repasses?filtro=${filter.key}`}>Limpar</Link>}
      </form>
      {error && <ErrorNote retry>Não foi possível carregar as antecipações.</ErrorNote>}
      {!error && payouts.length === 0 && <p className="ob-ghost">{filtered ? "Nenhuma antecipação com estes filtros." : EMPTY[filter.status ?? ""] ?? "Nenhuma antecipação ainda. Ela surge quando o contrato é aceito e a entrada é paga (ou não há entrada)."}</p>}
      {payouts.length > 0 && <div className="rp-scroll"><table className="rp-table">
        <thead><tr><th>Loja</th><th>Cliente / protocolo</th><th>Origem</th><th className="is-money">Valor</th><th>Situação</th><th>Detalhe</th><th>Gerado em</th><th><span className="screen-reader-only">Ações</span></th></tr></thead>
        <tbody>{payouts.map((payout) => {
          const sale = sales.get(payout.sale_id);
          const store = storeById.get(payout.store_id);
          const status = PAYOUT_STATUS[payout.status] ?? { label: payout.status, tone: "status-review" };
          const hours = payout.status === "processing" ? stuckHours(payout.processing_started_at) : 0;
          return <tr key={payout.id} className={hours >= 1 ? "is-stuck" : undefined}>
            <td><Link href={`/operador/lojas/${payout.store_id}`} className="row-title">{store?.name ?? "Loja"}</Link>{!store?.payout_method && <small className="rp-warn">Sem conta de recebimento</small>}</td>
            <td>{sale ? <Link href={`/operador/solicitacoes/${sale.applicationId}`} className="row-title">{sale.customerName}</Link> : <strong>Cliente</strong>}<small>{sale?.protocol}</small></td>
            <td>{sourceLabel(payout)}</td>
            <td className="is-money">{formatCents(payout.amount_cents)}</td>
            <td><span className={`status-pill ${status.tone}`}>{status.label}</span><small>{payout.attempts} tentativa(s)</small>{hours >= 1 && <small className="rp-warn">parado há {hours} h</small>}</td>
            <td className="text-muted">{payout.last_error_code ? ERROR_LABELS[payout.last_error_code] ?? `Erro do banco: ${payout.last_error_code}. Confira o extrato e fale com o suporte.` : payout.completed_at ? `Concluído ${formatDateTime(payout.completed_at)}` : hours >= 1 ? "Confira o extrato do banco antes de reconsultar" : "—"}</td>
            <td className="text-muted">{formatDateTime(payout.created_at)}</td>
            <td>{canFinance && (payout.status === "failed" || payout.status === "processing") && <form action={retryStorePayout}><input type="hidden" name="payout_id" value={payout.id} /><button className="ob-btn" type="submit"><RotateCcw size={13} aria-hidden="true" /> {payout.status === "processing" ? "Reconsultar" : "Reenviar"}</button></form>}</td>
          </tr>;
        })}</tbody>
      </table></div>}
      {!error && <ListPagination page={page} count={total} pageSize={PAGE} href={(n) => hrefFor({ pagina: String(n) })} label="Páginas" />}
    </section>
    <p className="ob-quiet">Se estiver “Em processamento” há muito tempo, confira o extrato do banco antes de reenviar. O reenvio nunca paga em dobro. Exceções de dinheiro ficam na <Link className="table-link" href="/operador/conciliacao">Conciliação</Link>.</p>
  </div>;
}
