import { EmptyState } from "@/components/ui/empty-state";
import { TableScroll } from "@/components/ui/data-table";
import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import Link from "next/link";
import { ListToolbar } from "@/components/ui/list-toolbar";
import { retryFailedPayouts } from "@/app/actions/improvements";
import { Download } from "lucide-react";
import { approveStoreAdvance, retryStorePayout } from "@/app/actions/payments";
import { approveStoreAdvanceBatch } from "@/app/actions/advance-batch";
import { getBankConfig } from "@/lib/bank/asaas-api";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { operatorCan } from "@/lib/operator/permissions";
import { FinanceHeading, FinanceSummary, FinanceTools } from "@/components/finance-workspace";
import { PendingSubmit } from "@/components/pending-submit";
import { MonthBars } from "@/components/month-bars";
import { ModalAction } from "@/components/modal-action";
import { ErrorNote } from "@/components/ui";
import { ListPagination } from "@/components/list-pagination";
import { requireOperator } from "@/lib/operator/context";
import { isPreviewMode } from "@/lib/preview/client";
import type { Database } from "@/lib/supabase/database.types";
import { ADVANCE_PAGE, OPERATOR_PAYOUT_FILTERS, loadAdvanceDestinations, loadAdvanceQueue, loadOperatorPayoutPage, readOperatorPayoutFilters, type OperatorPayoutRow } from "@/lib/operator/payouts";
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
  if (payout.status === "processing") return <Link className="ob-btn" href="/operador/conciliacao">Conferir envio no Asaas</Link>;
  const label = "Voltar à fila de envio";
  return <ModalAction label={label} title="Conferir antecipação no Asaas" subtitle={`${payout.store_name ?? "Loja"} · ${formatCents(payout.amount_cents)}`} triggerClassName="ob-btn">
    <form action={retryStorePayout} className="decision-form">
      <input type="hidden" name="payout_id" value={payout.id} />
      <p>Identifique o envio no extrato da conta Asaas. Se houver divergência, abra Conciliação antes de continuar.</p>
      <p className="break-all">Referência {payout.provider_transfer_id ? "do Asaas" : "interna"} <code>{payout.provider_transfer_id ?? payout.id}</code>.</p>
      <label className="cancel-confirm"><input type="checkbox" required /> Conferi este envio no extrato</label>
      <PendingSubmit className="button-primary" pendingLabel="Atualizando a fila…">{label}</PendingSubmit>
    </form>
  </ModalAction>;
}

type BatchReviewRows = Database["public"]["Functions"]["review_store_advance_batch"]["Returns"];

function BatchAdvanceReview({ rows, page }: { rows: BatchReviewRows; page: number }) {
  return <ModalAction label="Dar segundo aval em lote" title="Conferir o lote de antecipações" triggerClassName="ob-btn" wide>
    <form action={approveStoreAdvanceBatch} className="decision-form">
      <input type="hidden" name="aprovar" value={page} />
      <p>Selecione as antecipações desta página e confira o valor líquido e o destino de cada unidade.</p>
      <ul className="rp-batch-list">{rows.map((row) => <li key={row.approval_id}>
        <label><input type="checkbox" name="aval" value={`${row.payout_id}:${row.approval_id}`} />
          <span><strong>{row.store_name}</strong><small>Líquido {formatCents(row.amount_cents)} · {row.payout_method === "pix" ? "Chave Pix" : "Conta Asaas"} {row.masked_destination}</small></span>
        </label>
      </li>)}</ul>
      <label className="cancel-confirm"><input type="checkbox" name="conferido" value="yes" required /> Conferi as unidades, os valores e os destinos selecionados</label>
      <PendingSubmit className="button-primary" pendingLabel="Registrando os avais…">Confirmar segundo aval das selecionadas</PendingSubmit>
    </form>
  </ModalAction>;
}

/** Approvals, monitoring and searchable history for store payouts. */
export default async function OperatorPayoutsPage({ searchParams }: { searchParams: Promise<{ filtro?: string; erro?: string; reenviado?: string; reenviados?: string; antecipacao?: string; avales?: string; loja?: string; pagina?: string; aprovar?: string; de?: string; ate?: string; q?: string }> }) {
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

  return <div className="page-content ob-page rp-page">
    {storesError && <ErrorNote retry>Não foi possível carregar as opções de loja.</ErrorNote>}
    <FinanceHeading title="Antecipações às lojas" description="Aprove o valor líquido por loja e acompanhe a confirmação do Pix." backHref="/operador/financeiro">
      <Link className="ob-btn" href="#historico">Ver histórico de envios</Link>
    </FinanceHeading>
    {params.reenviados && <div className="info-banner" role="status">{params.reenviados} solicitação(ões) de reenvio registradas. Confira as filas de aprovação e envio.</div>}
    {params.erro === "lote" && <div className="form-error" role="alert">Não foi possível reenviar em lote. Seu papel precisa ser financeiro ou administrador.</div>}
    {params.reenviado && <div className="info-banner">Conferência solicitada. Acompanhe a atualização na fila de envio.</div>}
    {params.erro && !batchError && !["lote", "antecipacao", "aprovar-propria", "antecipacao-alterada"].includes(params.erro) && <div className="form-error mb-4">Não foi possível recolocar o envio na fila.</div>}
    {summaryError && <ErrorNote retry>Não foi possível carregar o resumo das antecipações.</ErrorNote>}
    {sandbox && <div className="form-error" role="alert">Asaas em ambiente de teste: as antecipações aprovadas não movimentam dinheiro real.</div>}
    {params.antecipacao === "aprovada" && <div className="info-banner" role="status">Antecipação aprovada. {dailyBatch ? "O Pix sai no envio diário agrupado." : "O Pix sai na próxima rodada de envio, após cumprir o prazo de 24 horas do aceite e concluir as verificações."}</div>}
    {params.antecipacao === "aguardando" && <div className="info-banner" role="status">Primeira aprovação registrada. Outro operador financeiro ou administrador precisa confirmar o envio.</div>}
    {params.antecipacao === "revisar-destino" && <div className="info-banner" role="status">O destino mudou desde a aprovação. A antecipação voltou para revisão do financeiro.</div>}
    {params.erro === "aprovar-propria" && <div className="form-error" role="alert">O segundo aval precisa ser dado por outro operador autorizado.</div>}
    {params.erro === "antecipacao-alterada" && <div className="form-error" role="alert">Os dados da aprovação mudaram. Confira o valor e o destino antes de iniciar outra revisão.</div>}
    {params.erro === "antecipacao" && <div className="form-error" role="alert">Não foi possível aprovar. A antecipação pode já ter sido aprovada ou cancelada; atualize a página.</div>}

    <section aria-labelledby="board-title" className="rp-board">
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
        {!advanceError && advanceCount === 0 && <EmptyState>Nenhuma antecipação esperando aprovação. Ela aparece aqui quando o contrato é aceito e a entrada é paga (ou não há entrada). Valores dentro do limite automático, quando configurado, seguem direto para envio.</EmptyState>}
        <ul className="rp-cards">{advanceCards.map((row) => {
          const application = row.application_id;
          const gross = Number(row.gross_cents) || 1;
          const reviewer = requestedBy.get(row.id);
          const needsSecond = approvalLimit !== null && Number(row.amount_cents) > approvalLimit;
          const actionLabel = reviewer ? "Dar segunda aprovação" : needsSecond ? "Dar primeira aprovação" : "Aprovar e enviar Pix";
          return <li key={row.id} className={`rp-card${now - Date.parse(row.created_at) > 20 * 3_600_000 ? " is-late" : ""}`}>
          <div className="rp-card-top"><Link className="row-title" href={`/operador/lojas/${row.store_id}`}>{row.store_name ?? "Loja"}</Link><time dateTime={row.created_at}>há {stuckHours(row.created_at)} h</time></div>
          <strong className="rp-amount">{formatCents(Number(row.amount_cents))}</strong>
          <span className="rp-split" role="img" aria-label={`Venda ${formatCents(Number(row.gross_cents))}: loja ${formatCents(Number(row.amount_cents))}, comissão ${formatCents(Number(row.commission_cents))}`}><i style={{ width: `${Number(row.amount_cents) / gross * 100}%` }} /><b style={{ width: `${Number(row.commission_cents) / gross * 100}%` }} /></span>
          <small>Venda {application ? <Link className="row-subtle-link" href={`/operador/solicitacoes/${application}`}>{formatCents(Number(row.gross_cents))}</Link> : formatCents(Number(row.gross_cents))} · comissão {formatCents(Number(row.commission_cents))}</small>
          {!row.payout_method && <p className="rp-warn">A loja ainda não tem conta de recebimento. <Link className="font-bold underline" href={`/operador/lojas/${row.store_id}?aba=config#conta`}>Cadastrar conta</Link></p>}
          {reviewer && <small className="rp-warn">Aguardando segunda aprovação{reviewer === user.id ? " de outro operador" : ""}</small>}
          {!canFinance ? <small className="text-muted">O financeiro aprova</small> : reviewer === user.id || !row.payout_method || sandbox || pendingApprovals.error ? <button className="ob-btn is-dark" type="button" disabled>{actionLabel}</button> : <ModalAction label={actionLabel} title="Revisar antecipação" subtitle={`${row.store_name ?? "Loja"} recebe ${formatCents(Number(row.amount_cents))}`} triggerClassName="ob-btn is-dark">
            <form action={approveStoreAdvance} className="decision-form">
              <input type="hidden" name="payout_id" value={row.id} />
              <dl className="advance-facts"><div><dt>Loja recebe</dt><dd>{formatCents(Number(row.amount_cents))}</dd></div><div><dt>Venda</dt><dd>{formatCents(Number(row.gross_cents))}</dd></div><div><dt>Comissão</dt><dd>{formatCents(Number(row.commission_cents))}</dd></div></dl>
              <p className="form-microcopy !m-0">Destino cadastrado nesta consulta: {row.payout_method === "pix" ? "chave Pix" : "conta Asaas"} {destinations.get(row.store_id) ?? "com identificação indisponível"}. <Link href={`/operador/lojas/${row.store_id}?aba=config#conta`} target="_blank" rel="noopener">Conferir cadastro da loja em nova aba</Link>.</p>
              <p className="form-microcopy !m-0">{!reviewer && needsSecond ? "Depois deste aval, outro operador autorizado precisa confirmar o envio." : "O envio é feito pela conta Asaas da CredMaisPay. Depois de enviado, não dá para desfazer."}</p>
              <label className="cancel-confirm"><input type="checkbox" required /> Conferi a unidade, o valor líquido e o destino cadastrado</label>
              <PendingSubmit className="button-primary" pendingLabel="Registrando…">{actionLabel}</PendingSubmit>
            </form>
          </ModalAction>}
        </li>; })}</ul>
        <ListPagination page={advancePage} count={advanceCount} pageSize={ADVANCE_PAGE} href={(n) => `${hrefFor({ aprovar: n > 1 ? String(n) : "" })}#a-aprovar`} label="Páginas das antecipações a aprovar" />
      </section>
      {columns.map((column) => <section key={column.status} id={`envio-${column.status}`} aria-labelledby={`rp-title-${column.status}`} className={`rp-col${column.status === "failed" && count("failed") ? " is-hot" : ""}`}>
        <header><h3 id={`rp-title-${column.status}`}>{column.title}</h3><span>{summaryError ? "—" : `${count(column.status)} · ${amount(column.status)}`}</span></header>
        {count(column.status) > 0 && <p className="rp-hint">{column.hint}</p>}
        {column.status === "failed" && canFinance && !column.error && count("failed") > 0 && <ModalAction label="Reenviar falhas em lote" title="Reenviar antecipações com falha" triggerClassName="ob-btn">
          <form action={retryFailedPayouts} className="decision-form">
            <p>Recoloca até {Math.min(count("failed"), 200)} falhas na fila para nova tentativa, começando pelas mais antigas de todas as lojas. O filtro do histórico não limita o lote.</p>
            <label className="cancel-confirm"><input type="checkbox" required /> Conferi no Asaas as falhas que serão recolocadas na fila</label>
            <PendingSubmit className="button-primary" pendingLabel="Atualizando a fila…">Confirmar reenvio em lote</PendingSubmit>
          </form>
        </ModalAction>}
        {column.error && <ErrorNote retry>Não foi possível carregar os envios desta etapa.</ErrorNote>}
        {!column.error && !summaryError && count(column.status) === 0 && <EmptyState>{EMPTY[column.status]}</EmptyState>}
        <ul className="rp-cards">{column.rows.map((row) => {
          const hours = row.status === "processing" ? stuckHours(row.processing_started_at) : 0;
          return <li key={row.id} className={`rp-card${hours >= 1 ? " is-late" : ""}`}>
            <div className="rp-card-top"><Link className="row-title" href={`/operador/lojas/${row.store_id}`}>{row.store_name ?? "Loja"}</Link><time dateTime={row.created_at}>{formatDateTime(row.created_at)}</time></div>
            <strong className="rp-amount">{formatCents(row.amount_cents)}</strong>
            <small>{sourceLabel(row)}{row.customer_name ? ` · ${row.customer_name}` : ""}{row.attempts ? ` · ${row.attempts} tentativa(s)` : ""}</small>
            {row.last_error_code && <small className="rp-warn">{ERROR_LABELS[row.last_error_code] ?? `Erro do banco: ${row.last_error_code}. Confira o extrato e fale com o suporte.`}</small>}
            {hours >= 1 && <small className="rp-warn">Parado há {hours} h. Confira o extrato do banco antes de reconsultar.</small>}
            {row.status === "failed" && (row.last_error_code === "network_error" || row.last_error_code === "pending_reconciliation") && <small className="rp-warn">Confirme se o banco enviou o valor antes de tentar novamente.</small>}
            {!row.payout_method && <small className="rp-warn">Loja sem conta de recebimento</small>}
            {canFinance && (row.status === "failed" || row.status === "processing") && <RetryPayout payout={row} />}
          </li>;
        })}</ul>
        {count(column.status) > column.rows.length && <Link className="ob-ghost" href={`/operador/repasses?filtro=${column.filter}#historico`}>Ver todos os {count(column.status)} envios no histórico</Link>}
      </section>)}
    </section>

    <section className="ob-card" id="historico">
      <div className="ob-head"><div><h2>Histórico de envios</h2>{!error && <p>{total} {total === 1 ? "envio" : "envios"}{pages > 1 && " · página " + page + " de " + pages}</p>}</div>
        {canFinance && !error && <a className="ob-btn" href={"/operador/repasses/exportar?" + search({})}><Download size={14} aria-hidden="true" /> Exportar CSV</a>}
      </div>
      <ListToolbar key={search({}).toString()} action="/operador/repasses#historico" label="Filtrar histórico de envios" hidden={{ filtro: filter.key }}
        search={{ name: "q", value: filters.q, maxLength: 40, placeholder: "Protocolo ou nome do cliente" }}
        filterCount={[filters.store, filters.from, filters.to].filter(Boolean).length}
        filters={<>
          <label htmlFor="payout-store">Loja<select id="payout-store" name="loja" defaultValue={filters.store}><option value="">Todas as lojas</option>{(storeOptions ?? []).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>
          <label htmlFor="payout-from">Gerado de<input id="payout-from" type="date" name="de" defaultValue={filters.from} /></label>
          <label htmlFor="payout-to">Gerado até<input id="payout-to" type="date" name="ate" defaultValue={filters.to} /></label>
        </>}
        active={[
          ...(filters.q ? [{ label: `Busca: ${filters.q}`, removeHref: hrefFor({ q: "" }) + "#historico" }] : []),
          ...(filters.store ? [{ label: `Loja: ${(storeOptions ?? []).find((store) => store.id === filters.store)?.name ?? "selecionada"}`, removeHref: hrefFor({ loja: "" }) + "#historico" }] : []),
          ...(filters.from ? [{ label: `Desde ${filters.from.split("-").reverse().join("/")}`, removeHref: hrefFor({ de: "" }) + "#historico" }] : []),
          ...(filters.to ? [{ label: `Até ${filters.to.split("-").reverse().join("/")}`, removeHref: hrefFor({ ate: "" }) + "#historico" }] : []),
        ]}
        clearHref={filtered ? hrefFor({ loja: "", de: "", ate: "", q: "" }) + "#historico" : undefined}
        tabs={OPERATOR_PAYOUT_FILTERS.map((item) => ({ label: item.label, href: `/operador/repasses?${new URLSearchParams([...search({}).entries()].filter(([key]) => key !== "filtro" && key !== "pagina").concat([["filtro", item.key]]))}#historico`, current: item.key === filter.key }))} tabsLabel="Situação" />
      {error && <ErrorNote retry>Não foi possível carregar as antecipações.</ErrorNote>}
      {!error && payouts.length === 0 && <EmptyState>{filtered ? "Nenhuma antecipação com estes filtros." : EMPTY[filter.status ?? ""] ?? "Nenhuma antecipação ainda. Ela surge quando o contrato é aceito e a entrada é paga (ou não há entrada)."}</EmptyState>}
      {payouts.length > 0 && <TableScroll label="Histórico de antecipações" className="rp-scroll"><table className="rp-table">
        <thead><tr><th>Loja</th><th>Cliente / protocolo</th><th>Origem</th><th className="is-money">Valor</th><th>Situação</th><th>Detalhe</th><th>Gerado em</th><th><span className="screen-reader-only">Ações</span></th></tr></thead>
        <tbody>{payouts.map((payout) => {
          const sale = sales.get(payout.sale_id);
          const store = storeById.get(payout.store_id);
          const status = PAYOUT_STATUS[payout.status] ?? { label: payout.status, tone: "status-review" };
          const hours = payout.status === "processing" ? stuckHours(payout.processing_started_at) : 0;
          const auditHref = `/operador/auditoria?${new URLSearchParams({ grupo: "dinheiro", foco: "antecipacoes", loja: payout.store_id, referencia: payout.id })}`;
          return <tr key={payout.id} className={hours >= 1 ? "is-stuck" : undefined}>
            <td><Link href={`/operador/lojas/${payout.store_id}`} className="row-title">{store?.name ?? "Loja"}</Link>{!store?.payout_method && <small className="rp-warn">Sem conta de recebimento</small>}</td>
            <td>{sale ? <Link href={`/operador/solicitacoes/${sale.applicationId}`} className="row-title">{sale.customerName}</Link> : <strong>Cliente</strong>}<small>{sale?.protocol}</small></td>
            <td>{sourceLabel(payout)}</td>
            <td className="is-money">{formatCents(payout.amount_cents)}</td>
            <td><span className={`status-pill ${status.tone}`}>{status.label}</span><small>{payout.attempts} tentativa(s)</small>{hours >= 1 && <small className="rp-warn">parado há {hours} h</small>}</td>
            <td className="text-muted">{payout.last_error_code ? ERROR_LABELS[payout.last_error_code] ?? `Erro do banco: ${payout.last_error_code}. Confira o extrato e fale com o suporte.` : payout.completed_at ? `Concluído ${formatDateTime(payout.completed_at)}` : hours >= 1 ? "Confira o extrato do banco antes de reconsultar" : "—"}</td>
            <td className="text-muted">{formatDateTime(payout.created_at)}</td>
            <td><div className="grid gap-2"><Link className="ob-chip" href={auditHref} aria-label={`Eventos da antecipação de ${store?.name ?? "Loja"} em ${formatDateTime(payout.created_at)}`}>Eventos da antecipação</Link>{canFinance && (payout.status === "failed" || payout.status === "processing") && <RetryPayout payout={payout} />}</div></td>
          </tr>;
        })}</tbody>
      </table></TableScroll>}
      {!error && <ListPagination page={page} count={total} pageSize={PAGE} href={(n) => hrefFor({ pagina: String(n) }) + "#historico"} label="Páginas" />}
    </section>
    <details className="ob-card ob-fold">
      <summary>Indicadores de antecipação</summary>
      <div className="ob-fold-content">
        <dl className="rp-facts">
          <div><dt>Vendas na fila de aprovação</dt><dd>{advanceError ? "—" : formatCents(advanceQueue.gross_cents)}</dd></div>
          <div><dt>Comissão CredMaisPay</dt><dd>{advanceError ? "—" : formatCents(advanceQueue.commission_cents)}</dd></div>
          <div className={lateAdvance ? "is-hot" : undefined}><dt>Espera mais longa</dt><dd>{oldestAdvance && !advanceError ? stuckHours(oldestAdvance) + " h" : "—"}</dd></div>
          <div><dt>Envios concluídos</dt><dd>{summaryError ? "—" : count("completed") + " · " + amount("completed")}</dd></div>
        </dl>
        {monthlyError ? <ErrorNote retry>Não foi possível carregar as antecipações por mês.</ErrorNote> : <MonthBars title="Antecipado por mês" caption="Antecipações enviadas nos últimos 12 meses" points={((monthly ?? []) as { month: string; completed_cents: number }[]).map((row) => ({ key: row.month, label: monthLabel(row.month), value: Number(row.completed_cents), display: formatCents(Number(row.completed_cents)) }))} />}
      </div>
    </details>
    <p className="ob-quiet">Confira o extrato antes de reconsultar um envio em processamento. Exceções de dinheiro ficam na <Link className="table-link" href="/operador/conciliacao">Conciliação</Link>.</p>
    <details className="ob-card ob-fold">
      <summary>Resumo das antecipações</summary>
      <FinanceSummary label="Antecipações de todas as lojas" metrics={[
        { label: "A aprovar", value: advanceError ? "Indisponível" : formatCents(awaitingCents), detail: advanceError ? undefined : `${advanceCount} antecipação(ões)`, href: "#a-aprovar" },
        ...columns.map((column) => ({ label: column.title, value: summaryError ? "Indisponível" : amount(column.status), detail: summaryError ? undefined : `${count(column.status)} envio(s)`, href: `#envio-${column.status}` })),
      ]} />
    </details>
    <FinanceTools title="Ferramentas relacionadas" items={[
      { label: "Conciliação", description: "Investigue transferências, pagamentos e registros divergentes.", href: "/operador/conciliacao" },
      { label: "Auditoria de antecipações", description: "Veja aprovações, falhas e solicitações de reenvio registradas.", href: "/operador/auditoria?grupo=dinheiro&foco=antecipacoes" },
      { label: "Tesouraria", description: "Consulte o saldo informado pelo Asaas antes de liberar pagamentos.", href: "/operador/tesouraria" },
      { label: "Lojas", description: "Confira a forma de recebimento cadastrada para a unidade.", href: "/operador/lojas" },
    ]} />
  </div>;
}
