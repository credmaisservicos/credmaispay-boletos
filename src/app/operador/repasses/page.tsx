import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import Link from "next/link";
import { retryFailedPayouts } from "@/app/actions/improvements";
import { Download } from "lucide-react";
import { approveStoreAdvance, retryStorePayout } from "@/app/actions/payments";
import { approveStoreAdvanceBatch } from "@/app/actions/advance-batch";
import { getBankConfig } from "@/lib/bank/asaas-api";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { operatorCan } from "@/lib/operator/permissions";
import { AdminAlert, AdminBadge, AdminEmpty, AdminPagination, AdminPanel, AdminTable } from "@/components/operator/admin-ui";
import { PendingSubmit } from "@/components/pending-submit";
import { ErrorNote } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { isPreviewMode } from "@/lib/preview/client";
import type { Database } from "@/lib/supabase/database.types";
import { ADVANCE_PAGE, OPERATOR_PAYOUT_FILTERS, loadAdvanceDestinations, loadAdvanceQueue, loadOperatorPayoutPage, readOperatorPayoutFilters, type OperatorPayoutRow } from "@/lib/operator/payouts";
import { PAYOUT_STATUS, formatCents, formatDateTime } from "@/lib/ui/labels";
import "./operator-payouts.css";

function PayoutDisclosure({ label, title, description, children, wide = false }: { label: string; title: string; description?: string; children: React.ReactNode; wide?: boolean }) {
  return <details className={`opd-disclosure${wide ? " is-wide" : ""}`}><summary className="a2-button">{label}</summary><div><h3>{title}</h3>{description && <p>{description}</p>}{children}</div></details>;
}

const ERROR_LABELS: Record<string, string> = {
  destination_missing: "Loja sem conta de recebimento",
  network_error: "Sem resposta do banco (verificar extrato)",
  insufficient_funds: "Saldo insuficiente na conta Asaas da CredCompras",
  pending_reconciliation: "Banco em conciliação (não reenviar com outra chave)",
};

const EMPTY: Record<string, string> = {
  failed: "Nenhuma antecipação com falha. Quando o banco recusa um envio, ele aparece aqui para revisar e reenviar.",
  pending: "Nada na fila de envio. Cada antecipação aprovada entra aqui e o Pix é enviado em seguida.",
  processing: "Nenhuma antecipação aguardando o banco.",
  completed: "Nenhuma antecipação enviada com estes filtros.",
};

const BATCH_ERRORS = new Map([
  ["aval-lote-selecao", "Selecione até seis antecipações e confirme a conferência."],
  ["aval-lote-ambiente", "O segundo aval em lote fica indisponível em ambiente de teste ou prévia."],
  ["aval-lote-mfa", "A verificação em duas etapas venceu. Abra o lote e confirme sua identidade novamente."],
  ["aval-lote-alterado", "Os dados de uma antecipação mudaram. O lote foi interrompido antes de aprovar qualquer item. Revise cada antecipação pelo botão individual."],
  ["aval-lote-falha", "Não foi possível confirmar o resultado do lote. Atualize a fila e confira a situação de cada antecipação."],
]);

const monthLabel = (day: string) => new Intl.DateTimeFormat("pt-BR", { month: "short", timeZone: "UTC" }).format(new Date(`${day.slice(0, 10)}T12:00:00Z`)).replace(".", "");
const sourceLabel = (payout: { source: string; installment_number?: number | null }) => payout.source === "advance" ? "Antecipação da venda" : payout.source === "entry" ? "Entrada" : payout.source === "agreement" ? "Parcela de acordo" : `Parcela ${payout.installment_number ?? ""}`;
const BOARD = [
  { status: "failed", filter: "falhas", title: "Com falha", hint: "Confira a origem e o extrato antes de solicitar nova tentativa" },
  { status: "pending", filter: "autorizadas", title: "Aprovadas, aguardando envio", hint: "O Pix sai na próxima rodada" },
  { status: "processing", filter: "processando", title: "Enviando pelo banco", hint: "Esperando a confirmação" },
] as const;

function RetryPayout({ payout }: { payout: OperatorPayoutRow }) {
  if (payout.status === "processing") return <Link className="a2-button" href="/operador/conciliacao">Conferir envio no Asaas</Link>;
  const label = "Voltar à fila de envio";
  return <PayoutDisclosure label={label} title="Conferir antecipação no Asaas" description={`${payout.store_name ?? "Loja"} · ${formatCents(payout.amount_cents)}`}>
    <form action={retryStorePayout} className="opd-action-form">
      <input type="hidden" name="payout_id" value={payout.id} />
      <p>Identifique o envio no extrato da conta Asaas. Se houver divergência, abra Conciliação antes de continuar.</p>
      <p className="break-all">Referência {payout.provider_transfer_id ? "do Asaas" : "interna"} <code>{payout.provider_transfer_id ?? payout.id}</code>.</p>
      <label className="cancel-confirm"><input type="checkbox" required /> Conferi este envio no extrato</label>
      <PendingSubmit className="a2-button is-primary" pendingLabel="Atualizando a fila…">{label}</PendingSubmit>
    </form>
  </PayoutDisclosure>;
}

type BatchReviewRows = Database["public"]["Functions"]["review_store_advance_batch"]["Returns"];

function BatchAdvanceReview({ rows, page }: { rows: BatchReviewRows; page: number }) {
  return <PayoutDisclosure label="Dar segundo aval em lote" title="Conferir o lote de antecipações" wide>
    <form action={approveStoreAdvanceBatch} className="opd-action-form">
      <input type="hidden" name="aprovar" value={page} />
      <p>Selecione as antecipações desta página e confira o valor líquido e o destino de cada unidade.</p>
      <ul className="rp-batch-list">{rows.map((row) => <li key={row.approval_id}>
        <label><input type="checkbox" name="aval" value={`${row.payout_id}:${row.approval_id}`} />
          <span><strong>{row.store_name}</strong><small>Líquido {formatCents(row.amount_cents)} · {row.payout_method === "pix" ? "Chave Pix" : "Conta Asaas"} {row.masked_destination}</small></span>
        </label>
      </li>)}</ul>
      <label className="cancel-confirm"><input type="checkbox" name="conferido" value="yes" required /> Conferi as unidades, os valores e os destinos selecionados</label>
      <PendingSubmit className="a2-button is-primary" pendingLabel="Registrando os avais…">Confirmar segundo aval das selecionadas</PendingSubmit>
    </form>
  </PayoutDisclosure>;
}

/** Approvals, monitoring and searchable history for store payouts. */
export default async function OperatorPayoutsPage({ searchParams }: { searchParams: Promise<{ filtro?: string; erro?: string; reenviado?: string; reenviados?: string; antecipacao?: string; avales?: string; loja?: string; pagina?: string; aprovar?: string; de?: string; ate?: string; q?: string; abrir?: string }> }) {
  const { client, membership, user } = await requireOperator();
  const canFinance = operatorCan(membership.operator_role, "finance");
  const params = await searchParams;
  // Sandbox Asaas moves no real money: approving is blocked until the production account is active.
  const sandbox = getBankConfig()?.environment === "sandbox";
  // Private setting: read with the server key only after requireOperator confirmed the session.
  const { data: batchSetting } = (await createSupabaseAdminClient()?.from("platform_settings").select("payout_daily_batch, dual_approval_limit_cents").eq("singleton", true).maybeSingle()) ?? { data: null };
  const dailyBatch = batchSetting?.payout_daily_batch === true;
  // Counts and amounts per status are summed in the database.
  const [{ data: summaryData, error: summaryError }, { data: monthly, error: monthlyError }] = await Promise.all([client.rpc("payout_status_summary"), client.rpc("payout_monthly", { p_months: 12 })]);
  const summary = new Map(((summaryError ? [] : summaryData ?? []) as { status: string; item_count: number; amount_cents: number }[]).map((row) => [row.status, { count: Number(row.item_count), amount: Number(row.amount_cents) }]));
  const count = (status: string) => summary.get(status)?.count ?? 0;
  const amount = (status: string) => formatCents(summary.get(status)?.amount ?? 0);
  const filters = readOperatorPayoutFilters(params, count("failed") ? OPERATOR_PAYOUT_FILTERS[0] : OPERATOR_PAYOUT_FILTERS[1]);
  const { filter } = filters;

  const [{ rows: payouts, error, count: total, page }, { data: storeOptions, error: storesError }, advanceQueue] = await Promise.all([
    loadOperatorPayoutPage(client, filters, Math.max(1, Math.min(1000000, Math.floor(Number(params.pagina) || 1)))),
    loadOperatorStoreOptions(client),
    // Advances waiting for finance: one server page (oldest first, they are due within 24 hours) and the real totals.
    loadAdvanceQueue(client, Math.max(1, Math.min(1000000, Math.floor(Number(params.aprovar) || 1)))),
  ]);
  // Board columns: the first rows of each status that has something in it (the same loader as the history below).
  const columnsPromise = Promise.all(BOARD.map(async (column) => {
    const result = !summaryError && count(column.status) === 0 ? null : await loadOperatorPayoutPage(client, { filter: { statuses: [column.status] }, store: "", from: "", to: "", q: "" }, 1);
    return { ...column, rows: result?.rows.slice(0, 5) ?? [], error: result?.error ?? null };
  }));
  const PAGE = 100;
  const pages = Math.max(1, Math.ceil(total / PAGE));
  // "A aprovar" shows six cards per server page: every advance stays reachable, even when the first ones lack a payout account.
  const { error: advanceError, page: advancePage, rows: advanceCards, count: advanceCount } = advanceQueue;
  const canReviewBatch = canFinance && !sandbox && advanceCards.length > 0 && !(await isPreviewMode());
  const [columns, destinations, pendingApprovals, batchReview] = await Promise.all([
    columnsPromise,
    canFinance && !sandbox && advanceCards.length > 0 ? loadAdvanceDestinations(client, advanceCards) : new Map<string, string | null>(),
    canFinance && advanceCards.length > 0
      ? client.rpc("pending_advance_approvals", { p_payout_ids: advanceCards.map(row => row.id) })
      : { data: [], error: null },
    canReviewBatch ? client.rpc("review_store_advance_batch", { p_payout_ids: advanceCards.map(row => row.id) }) : { data: [], error: null },
  ]);
  const approvalRows = (pendingApprovals.data ?? []) as { payout_id: string; requested_by: string }[];
  const requestedBy = new Map(approvalRows.map(row => [row.payout_id, row.requested_by]));
  const approvalLimit = batchSetting?.dual_approval_limit_cents ?? null;
  const search = (extra: Record<string, string>) => { const result = new URLSearchParams({ filtro: filter.key }); for (const [key, value] of Object.entries({ loja: filters.store, de: filters.from, ate: filters.to, q: filters.q })) if (value) result.set(key, value); for (const [key, value] of Object.entries(extra)) { if (value) result.set(key, value); else result.delete(key); } return result; };
  const hrefFor = (extra: Record<string, string>) => `/operador/repasses?${search(extra)}`;
  const filtered = Boolean(filters.store || filters.from || filters.to || filters.q);
  const sales = new Map(payouts.filter(row => row.application_id).map(row => [row.sale_id, { applicationId: row.application_id!, customerName: row.customer_name ?? "Cliente", protocol: row.protocol ?? "" }]));
  const storeById = new Map(payouts.map(row => [row.store_id, { name: row.store_name, payout_method: row.payout_method }]));
  // Read once per request: this page is dynamic and shows the state at the time of the visit.
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  const stuckHours = (iso: string | null) => iso ? Math.floor((now - Date.parse(iso)) / 3_600_000) : 0;
  const awaitingCents = advanceQueue.amount_cents;
  const oldestAdvance = advanceQueue.oldest_at;
  const lateAdvance = oldestAdvance !== null && now - Date.parse(oldestAdvance) > 20 * 3_600_000;
  const batchError = BATCH_ERRORS.get(params.erro ?? "");
  const batchCount = typeof params.avales === "string" && /^[1-6]$/.test(params.avales) ? Number(params.avales) : 0;

  return <><div className="screen-head"><div className="titles"><div className="eyebrow">Financeiro</div><h1>Antecipações</h1><p className="lede">Lojas pedindo para receber antes as parcelas dos clientes. Aprovar envia o Pix após as conferências.</p></div><div className="head-actions"><Link className="btn" href="/operador/financeiro">Financeiro</Link><Link className="btn" href="#historico">Histórico</Link></div></div><div className="opd-page">
    {storesError && <ErrorNote retry>Não foi possível carregar as opções de loja.</ErrorNote>}
    {params.reenviados && <AdminAlert tone="success">{params.reenviados} solicitação(ões) de reenvio registradas. Confira as filas de aprovação e envio.</AdminAlert>}
    {params.erro === "lote" && <AdminAlert tone="danger">Não foi possível reenviar em lote. Seu papel precisa ser financeiro ou administrador.</AdminAlert>}
    {params.reenviado && <AdminAlert tone="success">Conferência solicitada. Acompanhe a atualização na fila de envio.</AdminAlert>}
    {params.erro && !batchError && !["lote", "antecipacao", "aprovar-propria", "antecipacao-alterada"].includes(params.erro) && <AdminAlert tone="danger">Não foi possível recolocar o envio na fila.</AdminAlert>}
    {summaryError && <ErrorNote retry>Não foi possível carregar o resumo das antecipações.</ErrorNote>}
    {sandbox && <AdminAlert tone="warning">Asaas em ambiente de teste: as antecipações aprovadas não movimentam dinheiro real.</AdminAlert>}
    {params.antecipacao === "aprovada" && <AdminAlert tone="success">Antecipação aprovada. {dailyBatch ? "O Pix sai no envio diário agrupado." : "O Pix sai na próxima rodada de envio, após cumprir o prazo de 24 horas do aceite e concluir as verificações."}</AdminAlert>}
    {params.antecipacao === "aguardando" && <AdminAlert>Primeira aprovação registrada. Outro operador financeiro ou administrador precisa confirmar o envio.</AdminAlert>}
    {params.antecipacao === "revisar-destino" && <AdminAlert tone="warning">O destino mudou desde a aprovação. A antecipação voltou para revisão do financeiro.</AdminAlert>}
    {params.erro === "aprovar-propria" && <AdminAlert tone="danger">O segundo aval precisa ser dado por outro operador autorizado.</AdminAlert>}
    {params.erro === "antecipacao-alterada" && <AdminAlert tone="danger">Os dados da aprovação mudaram. Confira o valor e o destino antes de iniciar outra revisão.</AdminAlert>}
    {params.erro === "antecipacao" && <AdminAlert tone="danger">Não foi possível aprovar. A antecipação pode já ter sido aprovada ou cancelada; atualize a página.</AdminAlert>}

    <div className="metrics"><div className="metric"><div className="m-label">A aprovar</div><div className="m-value">{advanceError ? "—" : advanceCount}</div><div className="m-note">{advanceError ? "Fila indisponível" : formatCents(awaitingCents)}</div></div>{columns.map((column) => <div className="metric" key={column.status}><div className="m-label">{column.title}</div><div className="m-value">{summaryError ? "—" : count(column.status)}</div><div className="m-note">{summaryError ? "Resumo indisponível" : amount(column.status)}</div></div>)}</div>

    <div className="card"><div className="toolbar"><nav className="tabs" aria-label="Situação das antecipações">
      {[{ key: "pendentes", label: "A aprovar", count: advanceCount }, { key: "autorizadas", label: "Autorizadas", count: count("pending") }, { key: "processando", label: "Processando", count: count("processing") }, { key: "falhas", label: "Falhas", count: count("failed") }, { key: "historico", label: "Histórico", count: total }].map((tab) => <Link key={tab.key} className={`tab${(filter.key === tab.key || (tab.key === "pendentes" && !params.filtro)) ? " active" : ""}`} href={tab.key === "pendentes" ? "/operador/repasses#a-aprovar" : `/operador/repasses?filtro=${tab.key}#historico`}>{tab.label} <span className="t-count">{summaryError ? "—" : tab.count}</span></Link>)}
      </nav><span style={{ flex: 1 }} /><form action="/operador/repasses#historico" method="get" className="search-box"><input className="input" name="q" defaultValue={filters.q} placeholder="Buscar loja, cliente ou protocolo" /><input type="hidden" name="filtro" value={filter.key} /><button className="btn btn-sm" type="submit">Buscar</button></form></div>
      {canFinance && batchReview.data?.length ? <div className="toolbar"><BatchAdvanceReview rows={batchReview.data} page={advancePage} />{count("failed") > 0 && <PayoutDisclosure label="Reenviar falhas" title="Reenviar antecipações com falha"><form action={retryFailedPayouts} className="opd-action-form"><p>Recoloca até {Math.min(count("failed"), 200)} falhas na fila.</p><label className="cancel-confirm"><input type="checkbox" required /> Conferi no Asaas as falhas.</label><PendingSubmit className="btn btn-red" pendingLabel="Atualizando a fila…">Confirmar reenvio em lote</PendingSubmit></form></PayoutDisclosure>}</div> : null}
      <div className="table-wrap"><table className="tbl"><thead><tr><th>Loja</th><th>Venda / cliente</th><th className="r">Bruto</th><th className="r">Comissão</th><th className="r">Líquido</th><th>Parcelas</th><th>Destino</th><th>Situação</th><th className="r">Ação</th></tr></thead><tbody>
        {advanceCards.map((row) => { const reviewer = requestedBy.get(row.id); const needsSecond = approvalLimit !== null && Number(row.amount_cents) > approvalLimit; const application = row.application_id; const sale = sales.get(row.sale_id); return <tr key={row.id}><td><Link href={`/operador/lojas/${row.store_id}`}>{row.store_name ?? "Loja"}</Link><div className="cell-sub">há {stuckHours(row.created_at)} h</div></td><td>{application ? <Link href={`/operador/solicitacoes/${application}`}>{sale?.customerName ?? "Cliente"}</Link> : "Cliente"}<div className="cell-sub">{sale?.protocol ?? ""}</div></td><td className="r money">{formatCents(Number(row.gross_cents))}</td><td className="r money">{formatCents(Number(row.commission_cents))}</td><td className="r strong money">{formatCents(Number(row.amount_cents))}</td><td>—</td><td>{row.payout_method === "pix" ? "Pix" : row.payout_method === "asaas" ? "Asaas" : <span className="badge b-red">Sem conta</span>}</td><td><span className="sla sla-warn">Aguardando</span>{reviewer && <div className="cell-sub">2º aval pendente</div>}</td><td className="r"><div className="row-actions">{canFinance && reviewer !== user.id && row.payout_method && !sandbox && !pendingApprovals.error ? <PayoutDisclosure label={reviewer || needsSecond ? "Aprovar" : "Aprovar"} title="Revisar antecipação" description={`${row.store_name ?? "Loja"} recebe ${formatCents(Number(row.amount_cents))}`}><form action={approveStoreAdvance} className="opd-action-form"><input type="hidden" name="payout_id" value={row.id} /><p>Loja recebe {formatCents(Number(row.amount_cents))}; bruto {formatCents(Number(row.gross_cents))}; comissão {formatCents(Number(row.commission_cents))}.</p><label className="cancel-confirm"><input type="checkbox" required /> Conferi a unidade, o valor líquido e o destino cadastrado.</label><PendingSubmit className="btn btn-green" pendingLabel="Registrando…">Aprovar {formatCents(Number(row.amount_cents))}</PendingSubmit></form></PayoutDisclosure> : <span className="muted small">{reviewer ? "Aguardando 2º aval" : !canFinance ? "Financeiro aprova" : "Destino indisponível"}</span>}<Link className="btn btn-sm" href={`/operador/repasses?abrir=${row.id}`}>Mais</Link></div></td></tr>; })}
        {payouts.map((payout) => { const store = storeById.get(payout.store_id); const status = PAYOUT_STATUS[payout.status] ?? { label: payout.status, tone: "status-review" }; return <tr key={payout.id}><td><Link href={`/operador/lojas/${payout.store_id}`}>{store?.name ?? "Loja"}</Link></td><td>{payout.customer_name ?? "Cliente"}<div className="cell-sub">{payout.protocol ?? ""}</div></td><td className="r money">{formatCents(payout.gross_cents ?? 0)}</td><td className="r money">{formatCents(payout.commission_cents ?? 0)}</td><td className="r strong money">{formatCents(payout.amount_cents)}</td><td>{sourceLabel(payout)}</td><td>{store?.payout_method === "pix" ? "Pix" : "Asaas"}</td><td><span className={`badge ${payout.status === "failed" ? "b-red" : payout.status === "completed" ? "b-green" : "b-blue"}`}>{status.label}</span></td><td className="r"><div className="row-actions"><Link className="btn btn-sm" href={`/operador/repasses?abrir=${payout.id}`}>Mais</Link>{canFinance && (payout.status === "failed" || payout.status === "processing") && <RetryPayout payout={payout} />}</div></td></tr>; })}
        {!advanceCards.length && !payouts.length && <tr><td colSpan={9}><div className="empty"><h3>Nenhuma antecipação nesta aba</h3><p>Pedidos e envios aparecem aqui quando houver movimentação real.</p></div></td></tr>}
      </tbody></table></div></div>
    <section aria-labelledby="board-title" className="rp-board" style={{ display: "none" }}>
      <h2 id="board-title" className="rp-board-title">Fila de antecipações</h2>
      <section className="rp-col" id="a-aprovar" aria-labelledby="rp-approval-title">
        <header><h3 id="rp-approval-title">A aprovar</h3><span>{advanceError ? "—" : `${advanceCount} · ${formatCents(awaitingCents)}`}</span></header>
        <p className="rp-hint">Contrato aceito e entrada paga ou dispensada. Mais antigas primeiro.</p>
        {advanceError && <ErrorNote retry>Não foi possível carregar as antecipações.</ErrorNote>}
        {pendingApprovals.error && <ErrorNote retry>Não foi possível conferir as primeiras aprovações.</ErrorNote>}
        {batchError && <p className="form-error" role="alert">{batchError}</p>}
        {batchCount > 0 && <p className="info-banner" role="status">{batchCount === 1 ? "1 antecipação entrou na fila de envio." : `${batchCount} antecipações entraram na fila de envio.`}</p>}
        {batchReview.error ? <ErrorNote retry>Não foi possível conferir o lote. Você ainda pode revisar as antecipações uma a uma.</ErrorNote>
          : batchReview.data?.length ? <BatchAdvanceReview rows={batchReview.data} page={advancePage} /> : null}
        {!advanceError && advanceCount === 0 && <AdminEmpty title="Nenhuma antecipação aguardando aprovação" description="A fila recebe as vendas com contrato aceito e entrada paga ou dispensada. Valores no limite automático seguem direto para envio." />}
        <ul className="rp-cards">{advanceCards.map((row) => {
          const application = row.application_id;
          const gross = Number(row.gross_cents) || 1;
          const reviewer = requestedBy.get(row.id);
          const needsSecond = approvalLimit !== null && Number(row.amount_cents) > approvalLimit;
          const actionLabel = reviewer ? "Dar segunda aprovação" : needsSecond ? "Dar primeira aprovação" : "Aprovar e enviar Pix";
          return <li key={row.id} className={`rp-card${now - Date.parse(row.created_at) > 20 * 3_600_000 ? " is-late" : ""}`}>
          <div className="rp-card-top"><Link className="opd-record-link" href={`/operador/lojas/${row.store_id}`}>{row.store_name ?? "Loja"}</Link><time dateTime={row.created_at}>há {stuckHours(row.created_at)} h</time></div>
          <strong className="rp-amount">{formatCents(Number(row.amount_cents))}</strong>
          <span className="rp-split" role="img" aria-label={`Venda ${formatCents(Number(row.gross_cents))}: loja ${formatCents(Number(row.amount_cents))}, comissão ${formatCents(Number(row.commission_cents))}`}><i style={{ width: `${Number(row.amount_cents) / gross * 100}%` }} /><b style={{ width: `${Number(row.commission_cents) / gross * 100}%` }} /></span>
          <small>Venda {application ? <Link className="row-subtle-link" href={`/operador/solicitacoes/${application}`}>{formatCents(Number(row.gross_cents))}</Link> : formatCents(Number(row.gross_cents))} · comissão {formatCents(Number(row.commission_cents))}</small>
          {!row.payout_method && <p className="rp-warn">A loja ainda não tem conta de recebimento. <Link className="opd-record-link" href={`/operador/lojas/${row.store_id}?aba=config#conta`}>Cadastrar conta</Link></p>}
          {reviewer && <small className="rp-warn">Aguardando segunda aprovação{reviewer === user.id ? " de outro operador" : ""}</small>}
          {!canFinance ? <small className="opd-muted">O financeiro aprova</small> : reviewer === user.id || !row.payout_method || sandbox || pendingApprovals.error ? <button className="a2-button is-primary" type="button" disabled>{actionLabel}</button> : <PayoutDisclosure label={actionLabel} title="Revisar antecipação" description={`${row.store_name ?? "Loja"} recebe ${formatCents(Number(row.amount_cents))}`}>
            <form action={approveStoreAdvance} className="opd-action-form">
              <input type="hidden" name="payout_id" value={row.id} />
              <dl className="advance-facts"><div><dt>Loja recebe</dt><dd>{formatCents(Number(row.amount_cents))}</dd></div><div><dt>Venda</dt><dd>{formatCents(Number(row.gross_cents))}</dd></div><div><dt>Comissão</dt><dd>{formatCents(Number(row.commission_cents))}</dd></div></dl>
              <p className="form-microcopy !m-0">Destino cadastrado nesta consulta: {row.payout_method === "pix" ? "chave Pix" : "conta Asaas"} {destinations.get(row.store_id) ?? "com identificação indisponível"}. <Link href={`/operador/lojas/${row.store_id}?aba=config#conta`} target="_blank" rel="noopener">Conferir cadastro da loja em nova aba</Link>.</p>
              <p className="form-microcopy !m-0">{!reviewer && needsSecond ? "Depois deste aval, outro operador autorizado precisa confirmar o envio." : "O envio é feito pela conta Asaas da CredCompras. Depois de enviado, não dá para desfazer."}</p>
              <label className="cancel-confirm"><input type="checkbox" required /> Conferi a unidade, o valor líquido e o destino cadastrado</label>
              <PendingSubmit className="a2-button is-primary" pendingLabel="Registrando…">{actionLabel}</PendingSubmit>
            </form>
          </PayoutDisclosure>}
        </li>; })}</ul>
        <AdminPagination page={advancePage} count={advanceCount} pageSize={ADVANCE_PAGE} href={(n) => `${hrefFor({ aprovar: n > 1 ? String(n) : "" })}#a-aprovar`} label="Páginas das antecipações a aprovar" />
      </section>
      {columns.map((column) => <section key={column.status} id={`envio-${column.status}`} aria-labelledby={`rp-title-${column.status}`} className={`rp-col${column.status === "failed" && count("failed") ? " is-hot" : ""}`}>
        <header><h3 id={`rp-title-${column.status}`}>{column.title}</h3><span>{summaryError ? "—" : `${count(column.status)} · ${amount(column.status)}`}</span></header>
        {count(column.status) > 0 && <p className="rp-hint">{column.hint}</p>}
        {column.status === "failed" && canFinance && !column.error && count("failed") > 0 && <PayoutDisclosure label="Reenviar falhas em lote" title="Reenviar antecipações com falha">
          <form action={retryFailedPayouts} className="opd-action-form">
            <p>Recoloca até {Math.min(count("failed"), 200)} falhas na fila para nova tentativa, começando pelas mais antigas de todas as lojas. O filtro do histórico não limita o lote.</p>
            <label className="cancel-confirm"><input type="checkbox" required /> Conferi no Asaas as falhas que serão recolocadas na fila</label>
            <PendingSubmit className="a2-button is-primary" pendingLabel="Atualizando a fila…">Confirmar reenvio em lote</PendingSubmit>
          </form>
        </PayoutDisclosure>}
        {column.error && <ErrorNote retry>Não foi possível carregar os envios desta etapa.</ErrorNote>}
        {!column.error && !summaryError && count(column.status) === 0 && <AdminEmpty title={EMPTY[column.status]} />}
        <ul className="rp-cards">{column.rows.map((row) => {
          const hours = row.status === "processing" ? stuckHours(row.processing_started_at) : 0;
          return <li key={row.id} className={`rp-card${hours >= 1 ? " is-late" : ""}`}>
            <div className="rp-card-top"><Link className="opd-record-link" href={`/operador/lojas/${row.store_id}`}>{row.store_name ?? "Loja"}</Link><time dateTime={row.created_at}>{formatDateTime(row.created_at)}</time></div>
            <strong className="rp-amount">{formatCents(row.amount_cents)}</strong>
            <small>{sourceLabel(row)}{row.customer_name ? ` · ${row.customer_name}` : ""}{row.attempts ? ` · ${row.attempts} tentativa(s)` : ""}</small>
            {row.last_error_code && <small className="rp-warn">{ERROR_LABELS[row.last_error_code] ?? `Erro do banco: ${row.last_error_code}. Confira o extrato e fale com o suporte.`}</small>}
            {hours >= 1 && <small className="rp-warn">Parado há {hours} h. Confira o extrato do banco antes de reconsultar.</small>}
            {row.status === "failed" && (row.last_error_code === "network_error" || row.last_error_code === "pending_reconciliation") && <small className="rp-warn">Confirme se o banco enviou o valor antes de tentar novamente.</small>}
            {!row.payout_method && <small className="rp-warn">Loja sem conta de recebimento</small>}
            {canFinance && (row.status === "failed" || row.status === "processing") && <RetryPayout payout={row} />}
          </li>;
        })}</ul>
        {count(column.status) > column.rows.length && <Link className="opd-view-all" href={`/operador/repasses?filtro=${column.filter}#historico`}>Ver todos os {count(column.status)} envios no histórico</Link>}
      </section>)}
    </section>

    <div id="historico"><AdminPanel className="opd-history" title="Histórico de envios" description={`${total} envio(s) · página ${page} de ${pages}`} actions={canFinance && !error ? <a className="a2-button" href={"/operador/repasses/exportar?" + search({})}><Download size={14} aria-hidden="true" /> Exportar CSV</a> : undefined}>
      <nav className="opd-tabs" aria-label="Situação dos envios">{OPERATOR_PAYOUT_FILTERS.map((item) => <Link key={item.key} href={`/operador/repasses?${new URLSearchParams([...search({}).entries()].filter(([key]) => key !== "filtro" && key !== "pagina").concat([["filtro", item.key]]))}#historico`} aria-current={item.key === filter.key ? "page" : undefined}>{item.label}</Link>)}</nav>
      <form className="opd-filter-form" action="/operador/repasses#historico" method="get"><input type="hidden" name="filtro" value={filter.key} /><label>Cliente ou protocolo<input name="q" defaultValue={filters.q} maxLength={40} placeholder="Nome ou protocolo" /></label><label>Loja<select name="loja" defaultValue={filters.store}><option value="">Todas as lojas</option>{(storeOptions ?? []).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label><label>Gerado de<input type="date" name="de" defaultValue={filters.from} /></label><label>Gerado até<input type="date" name="ate" defaultValue={filters.to} /></label><button className="a2-button is-primary" type="submit">Filtrar</button>{filtered && <Link className="a2-button" href={hrefFor({ loja: "", de: "", ate: "", q: "" }) + "#historico"}>Limpar</Link>}</form>
      {error && <ErrorNote retry>Não foi possível carregar as antecipações.</ErrorNote>}
      {!error && payouts.length === 0 && <AdminEmpty title={filtered ? "Nenhum envio com estes filtros" : EMPTY[filter.status ?? ""] ?? "Nenhum envio ainda"} />}
      {payouts.length > 0 && <AdminTable label="Histórico de antecipações"><thead>
        <tr><th>Loja</th><th>Cliente / protocolo</th><th>Origem</th><th className="is-money">Valor</th><th>Situação</th><th>Detalhe</th><th>Gerado em</th><th><span className="screen-reader-only">Ações</span></th></tr></thead>
        <tbody>{payouts.map((payout) => {
          const sale = sales.get(payout.sale_id);
          const store = storeById.get(payout.store_id);
          const status = PAYOUT_STATUS[payout.status] ?? { label: payout.status, tone: "status-review" };
          const hours = payout.status === "processing" ? stuckHours(payout.processing_started_at) : 0;
          const auditHref = `/operador/auditoria?${new URLSearchParams({ grupo: "dinheiro", foco: "antecipacoes", loja: payout.store_id, referencia: payout.id })}`;
          return <tr key={payout.id} className={hours >= 1 ? "is-stuck" : undefined}>
            <td><Link href={`/operador/lojas/${payout.store_id}`} className="opd-record-link">{store?.name ?? "Loja"}</Link>{!store?.payout_method && <small className="rp-warn">Sem conta de recebimento</small>}</td>
            <td>{sale ? <Link href={`/operador/solicitacoes/${sale.applicationId}`} className="opd-record-link">{sale.customerName}</Link> : <strong>Cliente</strong>}<small>{sale?.protocol}</small></td>
            <td>{sourceLabel(payout)}</td>
            <td className="is-money">{formatCents(payout.amount_cents)}</td>
            <td><AdminBadge tone={payout.status === "completed" ? "success" : payout.status === "failed" ? "danger" : payout.status === "processing" ? "warning" : "info"}>{status.label}</AdminBadge><small>{payout.attempts} tentativa(s)</small>{hours >= 1 && <small className="rp-warn">parado há {hours} h</small>}</td>
            <td className="opd-muted">{payout.last_error_code ? ERROR_LABELS[payout.last_error_code] ?? `Erro do banco: ${payout.last_error_code}. Confira o extrato e fale com o suporte.` : payout.completed_at ? `Concluído ${formatDateTime(payout.completed_at)}` : hours >= 1 ? "Confira o extrato do banco antes de reconsultar" : "—"}</td>
            <td className="opd-muted">{formatDateTime(payout.created_at)}</td>
            <td><div className="opd-actions"><Link className="a2-button" href={auditHref} aria-label={`Eventos da antecipação de ${store?.name ?? "Loja"} em ${formatDateTime(payout.created_at)}`}>Eventos</Link>{canFinance && (payout.status === "failed" || payout.status === "processing") && <RetryPayout payout={payout} />}</div></td>
          </tr>;
        })}</tbody>
      </AdminTable>}
      {!error && <AdminPagination page={page} count={total} pageSize={PAGE} href={(n) => hrefFor({ pagina: String(n) }) + "#historico"} label="Páginas" />}
    </AdminPanel></div>
    {params.abrir && (() => { const advance = advanceCards.find((row) => row.id === params.abrir); const payout = payouts.find((row) => row.id === params.abrir); const storeId = advance?.store_id ?? payout?.store_id; const storeName = advance?.store_name ?? storeById.get(payout?.store_id ?? "")?.name ?? "Loja"; const amountCents = Number(advance?.amount_cents ?? payout?.amount_cents ?? 0); return <><Link className="overlay open" href={hrefFor({})} aria-label="Fechar" /><aside className="drawer open" role="dialog" aria-modal="true" aria-label={`Detalhes da antecipação de ${storeName}`}><div className="drawer-head"><div><h2>{storeName}</h2><p>Antecipação e envio financeiro</p></div><Link href={hrefFor({})} aria-label="Fechar">×</Link></div><div className="drawer-body"><div className="d-section"><h3>Valores</h3><div className="kv"><div><span>Valor líquido</span><b>{formatCents(amountCents)}</b></div><div><span>Valor bruto</span><b>{formatCents(Number(advance?.gross_cents ?? payout?.gross_cents ?? 0))}</b></div><div><span>Comissão CredCompras</span><b>{formatCents(Number(advance?.commission_cents ?? payout?.commission_cents ?? 0))}</b></div></div></div><div className="d-section"><h3>Destino do Pix</h3><p>{advance?.payout_method === "pix" || payout?.payout_method === "pix" ? "Chave Pix cadastrada" : "Conta Asaas cadastrada"}</p>{storeId && <Link className="btn btn-sm" href={`/operador/lojas/${storeId}?aba=config#conta`}>Conferir cadastro da loja</Link>}</div><div className="d-section"><h3>Situação</h3><p className="muted">{advance ? "Aguardando aprovação financeira" : PAYOUT_STATUS[payout?.status ?? ""]?.label ?? payout?.status}</p></div></div><div className="drawer-foot">{advance && canFinance && advance.payout_method && !sandbox && <PayoutDisclosure label={`Aprovar ${formatCents(amountCents)}`} title="Confirmar aprovação" description={`Aprovar ${formatCents(amountCents)} para ${storeName}`}><form action={approveStoreAdvance} className="opd-action-form"><input type="hidden" name="payout_id" value={advance.id} /><label className="cancel-confirm"><input type="checkbox" required /> Confirmo o valor e o destino.</label><PendingSubmit className="btn btn-green" pendingLabel="Registrando…">Aprovar {formatCents(amountCents)} para {storeName}</PendingSubmit></form></PayoutDisclosure>}{payout && canFinance && (payout.status === "failed" || payout.status === "processing") && <RetryPayout payout={payout} />}</div></aside></>; })()}
    <details className="opd-indicators">
      <summary>Indicadores por mês e fila</summary>
      <div className="opd-indicator-content">
        <dl className="rp-facts">
          <div><dt>Vendas na fila de aprovação</dt><dd>{advanceError ? "—" : formatCents(advanceQueue.gross_cents)}</dd></div>
          <div><dt>Comissão CredCompras</dt><dd>{advanceError ? "—" : formatCents(advanceQueue.commission_cents)}</dd></div>
          <div className={lateAdvance ? "is-hot" : undefined}><dt>Espera mais longa</dt><dd>{oldestAdvance && !advanceError ? stuckHours(oldestAdvance) + " h" : "—"}</dd></div>
          <div><dt>Envios concluídos</dt><dd>{summaryError ? "—" : count("completed") + " · " + amount("completed")}</dd></div>
        </dl>
        {monthlyError ? <ErrorNote retry>Não foi possível carregar as antecipações por mês.</ErrorNote> : <div className="opd-months">{((monthly ?? []) as { month: string; completed_cents: number }[]).map((row, _, list) => { const value = Number(row.completed_cents); const max = Math.max(1, ...list.map(item => Number(item.completed_cents))); return <div key={row.month}><span>{monthLabel(row.month)}</span><strong>{formatCents(value)}</strong><i><b style={{ width: `${Math.round(value / max * 100)}%` }} /></i></div>; })}</div>}
      </div>
    </details>
    <p className="opd-footnote">Confira o extrato antes de reconsultar um envio em processamento. <Link href="/operador/conciliacao">Abrir conciliação</Link> · <Link href="/operador/auditoria?grupo=dinheiro&foco=antecipacoes">Auditoria de antecipações</Link> · <Link href="/operador/tesouraria">Tesouraria</Link></p>
  </div></>;
}
