import { PendingSubmit } from "@/components/pending-submit";
import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import { selectByIds } from "@/lib/queries/batch";
import { FinanceHeading, FinanceSummary, FinanceTools } from "@/components/finance-workspace";
import { ListPagination } from "@/components/list-pagination";
import { storeListPage } from "@/lib/store/list-filters";
import { ModalAction } from "@/components/modal-action";
import { AsaasBoletoForm } from "@/components/billing/asaas-boleto-form";
import Link from "next/link";
import { ListToolbar } from "@/components/ui/list-toolbar";
import { ActionMenu } from "@/components/action-menu";
import { BoletoCorrection } from "@/components/billing/boleto-correction";
import { FinancialForm } from "@/components/billing/financial-form";
import { correctOpenFee } from "@/app/actions/financial-management";
import { MessageCircle, QrCode } from "lucide-react";
import { cancelStoreFee, createStoreFeeCharge, markStoreFeePaid, registerStoreFeeBoleto } from "@/app/actions/fees";
import { reopenStoreFee } from "@/app/actions/operator-edits";
import { CancelForm } from "@/components/cancel-form";
import { ConfirmAction } from "@/components/confirm-action";
import { operatorCan } from "@/lib/operator/permissions";
import { CopyButton } from "@/components/copy-button";
import { phoneDigits } from "@/lib/store/health";
import { MonthBars } from "@/components/month-bars";
import { ErrorNote } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { FEE_STATUS, feeTitle, formatCents, formatDay, formatMonth, isFutureInstant, todayInBrazil } from "@/lib/ui/labels";
import "./mensalidades.css";

const FILTERS = [
  { key: "abertas", label: "Em aberto" },
  { key: "atrasadas", label: "Em atraso" },
  { key: "pagas", label: "Pagas" },
  { key: "todas", label: "Todas" },
] as const;

const MESSAGES: Record<string, string> = {
  boleto: "Não foi possível registrar o boleto. Confira o link HTTPS.",
  baixa: "Não foi possível dar baixa. Confira a data (até hoje).",
  cancelamento: "Não foi possível cancelar. Informe o motivo.",
  "pix-not_configured": "A integração com o Asaas ainda não está configurada.",
  "pix-failed": "O banco não gerou o Pix. Tente novamente.",
  "pix-not_open": "Esta mensalidade não está mais em aberto.",
  reabrir: "Não foi possível reabrir. Informe o motivo; só mensalidade com baixa manual pode ser reaberta (pagamento pelo banco não).",
  permissao: "Só o financeiro ou um administrador reabre mensalidades.",
};

/** Monthly fees CredMaisPay charges each store for using the system. */
export default async function OperatorFeesPage({ searchParams }: { searchParams: Promise<{ filtro?: string; loja?: string; pagina?: string; pagina_historico?: string; erro?: string; pix?: string; boleto?: string; baixa?: string; cancelado?: string; reaberta?: string }> }) {
  const { client, membership } = await requireOperator();
  const canFinance = operatorCan(membership.operator_role, "finance");
  const params = await searchParams;
  const today = todayInBrazil();
  const filter = FILTERS.find((item) => item.key === params.filtro) ?? FILTERS[0];
  const storeFilter = params.loja && /^[0-9a-f-]{36}$/i.test(params.loja) ? params.loja : "";

  const page = storeListPage(params.pagina);
  const historyPage = storeListPage(params.pagina_historico);
  const pageSize = 50;
  const historyPageSize = 25;
  const firstMonth = (() => { const [year, month] = today.slice(0, 7).split("-").map(Number); return new Date(Date.UTC(year, month - 6, 1)).toISOString().slice(0, 10); })();
  const thisMonth = `${today.slice(0, 7)}-01`;
  const unit = storeFilter ? { store_id: storeFilter } : {};
  let query = client.from("store_fees").select("id, store_id, kind, reference_month, amount_cents, due_on, status, charge_id, charge_requested_at, boleto_url, digitable_line, paid_at, paid_method, note, pix_copy_paste, charge_expires_at", { count: "exact" });
  if (storeFilter) query = query.eq("store_id", storeFilter);
  if (filter.key === "abertas") query = query.eq("status", "open");
  if (filter.key === "atrasadas") query = query.eq("status", "open").lt("due_on", today);
  if (filter.key === "pagas") query = query.eq("status", "paid");
  const [{ data: fees, count: feeCount, error }, { data: stores, error: storesError }, openCount, lateCount, paidMonth,
    { data: feeSettings, error: settingsError }, { data: activeStores, count: activeStoreCount, error: storeGridError }, { data: monthData, error: monthError }] = await Promise.all([
    query.order("due_on", { ascending: filter.key !== "pagas" && filter.key !== "todas" }).order("id").range((page - 1) * pageSize, page * pageSize - 1),
    loadOperatorStoreOptions(client),
    client.from("store_fees").select("id", { count: "exact", head: true }).eq("status", "open").match(unit),
    client.from("store_fees").select("id", { count: "exact", head: true }).eq("status", "open").lt("due_on", today).match(unit),
    client.from("store_fees").select("id", { count: "exact", head: true }).eq("status", "paid").gte("paid_at", `${today.slice(0, 7)}-01T00:00:00-03:00`).match(unit),
    client.from("platform_settings").select("monthly_fee_cents").eq("singleton", true).maybeSingle(),
    client.from("stores").select("id, name", { count: "exact" }).eq("active", true).order("name").order("id").range((historyPage - 1) * historyPageSize, historyPage * historyPageSize - 1),
    client.rpc("operator_fee_months", { p_from: firstMonth, p_to: thisMonth }),
  ]);
  const storeName = new Map((stores ?? []).map((store) => [store.id, store.name as string]));
  const hrefFor = (key: string, nextPage = 1) => {
    const search = new URLSearchParams({ filtro: key });
    if (storeFilter) search.set("loja", storeFilter);
    if (nextPage > 1) search.set("pagina", String(nextPage));
    return `/operador/mensalidades?${search}`;
  };
  const message = params.erro ? MESSAGES[params.erro] : undefined;
  const [{ data: grid, error: gridError }, { data: storeContacts }] = await Promise.all([
    activeStores?.length
      ? client.from("store_fees").select("store_id, reference_month, status, due_on").eq("kind", "monthly").gte("reference_month", firstMonth).lte("reference_month", thisMonth).in("store_id", activeStores.map((store) => store.id))
      : Promise.resolve({ data: [], error: null }),
    selectByIds<{ id: string; whatsapp: string | null; responsible_phone: string | null }>(client, "stores", "id, whatsapp, responsible_phone", (fees ?? []).map((fee) => fee.store_id)),
  ]);
  const gridRows = new Map((grid ?? []).map((row) => [`${row.store_id}:${row.reference_month}`, row]));
  const monthTotals = new Map(((monthData ?? []) as { month: string; invoice_count: number; paid_count: number; paid_cents: number }[]).map((row) => [row.month, row]));
  const months = Array.from({ length: 6 }, (_, index) => { const [year, month] = firstMonth.split("-").map(Number); const date = new Date(Date.UTC(year, month - 1 + index, 1)); return { key: date.toISOString().slice(0, 10), label: new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", month: "short" }).format(date).replace(".", "") }; });
  const cell = (storeId: string, month: string) => { const fee = gridRows.get(`${storeId}:${month}`); return !fee ? "none" : fee.status === "paid" ? "paid" : fee.status === "cancelled" ? "none" : fee.due_on < today ? "late" : "open"; };
  const currentTotals = monthTotals.get(thisMonth);
  const mrr = settingsError || !feeSettings || storeGridError || activeStoreCount === null ? null : Number(feeSettings.monthly_fee_cents) * activeStoreCount;
  const historyHref = (target: number) => {
    const url = new URL(hrefFor(filter.key, page), "https://mensalidades.invalid");
    url.searchParams.set("pagina_historico", String(target));
    return `${url.pathname}${url.search}#historico-mensalidades`;
  };

  const counts: Record<string, number | null> = { abertas: openCount.error ? null : openCount.count, atrasadas: lateCount.error ? null : lateCount.count };
  const phoneOf = new Map(storeContacts.map((store) => [store.id, phoneDigits(store.whatsapp ?? store.responsible_phone)]));

  return <div className="page-content ob-page mn-page">
    {storesError && <ErrorNote retry>Não foi possível carregar as opções de loja.</ErrorNote>}
    <FinanceHeading title="Mensalidades das lojas" description="Confira faturas, gere cobranças e registre pagamentos da unidade." backHref="/operador/financeiro" />
    {canFinance && <div className="ob-acts"><Link className="ob-btn" href="/operador/mensalidades/revisao">Conferir cobranças na inatividade</Link></div>}
    {params.pix && <div className="info-banner" role="status">Pix gerado. A loja também vê o código na tela Mensalidade.</div>}
    {params.boleto && <div className="info-banner" role="status">Boleto registrado na mensalidade.</div>}
    {params.baixa && <div className="info-banner" role="status">Mensalidade marcada como paga.</div>}
    {params.cancelado && <div className="info-banner" role="status">Mensalidade cancelada.</div>}
    {params.reaberta && <div className="info-banner" role="status">Mensalidade reaberta. Ela voltou a ser cobrada.</div>}
    {params.erro && <div className="form-error" role="alert">{message ?? "Não foi possível concluir. Atualize a página e tente de novo."}</div>}

    <FinanceSummary label={storeFilter ? storeName.get(storeFilter) ?? "Unidade selecionada" : "Faturas de todas as lojas"} metrics={[
      { label: "Em atraso", value: lateCount.error || lateCount.count === null ? "Indisponível" : lateCount.count, detail: "Faturas vencidas e ainda abertas", href: hrefFor("atrasadas") },
      { label: "Em aberto", value: openCount.error || openCount.count === null ? "Indisponível" : openCount.count, detail: "Inclui faturas em atraso", href: hrefFor("abertas") },
      { label: "Pagas neste mês", value: paidMonth.error || paidMonth.count === null ? "Indisponível" : paidMonth.count, detail: "Pela data do pagamento" },
    ]} />

    <section className="ob-card mn-fees" aria-labelledby="mn-fees-title">
      <div className="ob-head"><div><h2 id="mn-fees-title">Faturas</h2><p>{filter.label} · {storeFilter ? storeName.get(storeFilter) ?? "Unidade selecionada" : "Todas as lojas"} · {error ? "Contagem indisponível" : `${feeCount ?? 0} no recorte`}</p></div></div>
      <ListToolbar action="/operador/mensalidades" label="Filtrar mensalidades" hidden={{ filtro: filter.key }}
        filterCount={storeFilter ? 1 : 0}
        filters={<label>Loja<select name="loja" defaultValue={storeFilter}><option value="">Todas</option>{(stores ?? []).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>}
        active={storeFilter ? [{ label: storeName.get(storeFilter) ?? "Loja selecionada", removeHref: `/operador/mensalidades?filtro=${filter.key}` }] : []}
        tabs={FILTERS.map((item) => ({ label: item.label, href: hrefFor(item.key), count: counts[item.key] ?? undefined, current: filter.key === item.key }))} tabsLabel="Situação da fatura" />
      {error && <ErrorNote retry>Não foi possível carregar as mensalidades. Atualize a página.</ErrorNote>}
      {!error && page === 1 && (fees ?? []).length === 0 && <div className="ob-ghost"><span>{filter.key === "atrasadas" ? "Nenhuma mensalidade em atraso." : filter.key === "abertas" ? "Nenhuma mensalidade esperando pagamento." : "Nenhuma mensalidade neste filtro."} As cobranças nascem sozinhas no dia em que vencem.</span></div>}
      {(fees ?? []).length > 0 && <ul className="mn-rows om-stagger">{fees!.map((fee) => {
        const overdue = fee.status === "open" && fee.due_on < today;
        const status = FEE_STATUS[fee.status] ?? { label: fee.status, tone: "status-review" };
        const pixActive = Boolean(fee.pix_copy_paste) && isFutureInstant(fee.charge_expires_at);
        const phone = phoneOf.get(fee.store_id);
        const chase = `Olá! A ${feeTitle(fee.kind, fee.reference_month)} da CredMaisPay, de ${formatCents(Number(fee.amount_cents))}, ${overdue ? "venceu" : "vence"} em ${formatDay(fee.due_on)}.${pixActive ? ` Pix copia e cola: ${fee.pix_copy_paste}` : " Se precisar da segunda via, é só responder esta mensagem."}`;
        return <li key={fee.id} className={`mn-row${overdue ? " is-late" : ""}`}>
          <div className="mn-who"><Link href={`/operador/lojas/${fee.store_id}`} className="row-title">{storeName.get(fee.store_id) ?? "Loja"}</Link><small>{feeTitle(fee.kind, fee.reference_month)}</small></div>
          <strong className="mn-amount">{formatCents(Number(fee.amount_cents))}</strong>
          <div className="mn-due"><span className={overdue ? "is-hot" : undefined}>{formatDay(fee.due_on)}</span><span className={`status-pill ${overdue ? "status-declined" : status.tone}`}>{overdue ? "Em atraso" : status.label}</span>{fee.paid_method && <small>{fee.paid_method === "bank" ? "Pago via banco" : "Baixa manual"}</small>}{fee.note && <small>{fee.note}</small>}</div>
          <div className="mn-pay" role="group" aria-label="Cobrar ou copiar cobrança">
            {fee.status === "open" && canFinance && <form action={createStoreFeeCharge}><input type="hidden" name="fee_id" value={fee.id} /><PendingSubmit className="ob-chip"><QrCode size={13} aria-hidden="true" /> {fee.charge_id ? "Gerar 2ª via do Pix" : "Gerar Pix"}</PendingSubmit></form>}
            {pixActive && <CopyButton value={fee.pix_copy_paste!} label="Copiar Pix" className="ob-chip" />}
            {fee.status === "open" && phone && <a className="ob-chip" href={`https://wa.me/${phone}?text=${encodeURIComponent(chase)}`} target="_blank" rel="noreferrer"><MessageCircle size={13} aria-hidden="true" /> Cobrar no WhatsApp</a>}
            {fee.boleto_url ? <><a className="ob-chip" href={fee.boleto_url} target="_blank" rel="noreferrer">Boleto</a>{canFinance && fee.status === "open" && <AsaasBoletoForm kind="fee" id={fee.id} reissue />}</> : fee.status === "open" && canFinance && <><AsaasBoletoForm kind="fee" id={fee.id} /><ModalAction label="Registrar boleto" title="Registrar boleto da mensalidade"><form action={registerStoreFeeBoleto} className="boleto-form"><input type="hidden" name="fee_id" value={fee.id} /><label>Link HTTPS<input name="boleto_url" type="url" pattern="https://.*" required /></label><label>Linha digitável (opcional)<input name="digitable_line" maxLength={120} /></label><PendingSubmit className="button-primary !min-h-9">Salvar</PendingSubmit></form></ModalAction></>}
          </div>
          <div className="mn-acts" role="group" aria-label="Ajustes e registro de pagamento">{fee.status === "open" && canFinance ? <>
            <ActionMenu>
              {fee.boleto_url && <BoletoCorrection kind="fee" id={fee.id} url={fee.boleto_url} line={fee.digitable_line} />}
              {fee.charge_id || fee.boleto_url || fee.charge_requested_at ? <p className="form-microcopy">Valor e vencimento exigem substituição da cobrança: confira a emissão e o cancelamento no banco com o financeiro antes de gerar outra fatura. Não alteramos uma cobrança emitida por aqui.</p> : <FinancialForm action={correctOpenFee} hidden={{ id: fee.id, previous_amount: String(fee.amount_cents), previous_due_on: fee.due_on }} label="Corrigir valor ou vencimento" warning="Corrige esta fatura aberta sem cobrança emitida. Os valores anteriores ficam na auditoria. Pode afetar o prazo de bloqueio por setup em atraso." confirmLabel="Conferi os dados e confirmo a correção da fatura">
                <label>Valor (R$)<input name="amount" inputMode="decimal" pattern="\d{1,9}([.,]\d{1,2})?" defaultValue={(Number(fee.amount_cents) / 100).toFixed(2).replace(".", ",")} required /></label>
                <label>Vencimento<input name="due_on" type="date" defaultValue={fee.due_on} required /></label>
              </FinancialForm>}
            </ActionMenu>
            <ModalAction label="Registrar baixa manual" title="Registrar baixa manual" subtitle={`${storeName.get(fee.store_id) ?? "Loja"} · ${formatCents(Number(fee.amount_cents))}`}><form action={markStoreFeePaid} className="boleto-form"><input type="hidden" name="fee_id" value={fee.id} /><label>Data do pagamento<input name="paid_on" type="date" max={today} defaultValue={today} required /></label><label>Observação<input name="note" maxLength={300} /></label><label className="cancel-confirm"><input type="checkbox" required /> Confirmo que o valor entrou na conta</label><PendingSubmit className="button-primary !min-h-9">Confirmar</PendingSubmit></form></ModalAction>
            <CancelForm action={cancelStoreFee} hidden={{ fee_id: fee.id }} summary="Cancelar" warning={fee.kind === "setup" ? "A taxa de adesão deixa de ser cobrada. O bloqueio por atraso dessa taxa é avaliado somente para esta unidade." : "A mensalidade deixa de ser cobrada nesta unidade."} button="Cancelar mensalidade" />
          </> : fee.status === "paid" && fee.paid_method === "manual" && canFinance ? <ConfirmAction action={reopenStoreFee} hidden={{ fee_id: fee.id }} label="Reabrir" warning="Desfaz a baixa manual feita por engano: a mensalidade volta a ficar em aberto. Fica registrado na auditoria." confirmLabel="Confirmo que o pagamento não entrou">
            <label>Motivo (obrigatório)<input name="reason" required minLength={3} maxLength={300} /></label>
          </ConfirmAction> : null}</div>
        </li>;
      })}</ul>}
      {error?.code === "PGRST103" && page > 1 && <Link className="ob-btn" href={hrefFor(filter.key)}>Voltar à primeira página</Link>}
      {!error && <ListPagination page={page} count={feeCount ?? 0} pageSize={pageSize} href={(next) => hrefFor(filter.key, next)} label="Páginas de faturas" />}
    </section>
    <p className="page-footnote">Setup em atraso além do prazo configurado bloqueia a loja até o pagamento; mensalidade em atraso só fica em destaque. As cobranças são criadas pelo cron no dia em que vencem (fim do período grátis e, depois, todo mês na mesma data).</p>
    <details className="ob-card" id="historico-mensalidades" open={Boolean(params.pagina_historico)}><summary className="disclosure-button">Histórico de pagamentos por loja</summary><div className="mn-mid mt-3">
      <section className="ob-card" aria-labelledby="mn-grid-title"><div className="ob-head"><div><h2 id="mn-grid-title">Pagamentos por loja · últimos 6 meses</h2><p>Clique no nome da loja para ver as faturas dela.</p></div></div>
        {gridError || storeGridError ? <ErrorNote retry>Não foi possível carregar o histórico por loja.</ErrorNote> : <>
        <div className="fee-grid" role="table" aria-label="Situação da mensalidade por loja e mês">
          <div className="fee-grid-row is-head" role="row"><span role="columnheader">Loja</span>{months.map((month) => <span key={month.key} role="columnheader">{month.label}</span>)}</div>
          {activeStoreCount === 0 ? <div className="ob-ghost"><span>Nenhuma loja ativa ainda. Cadastre uma loja para acompanhar a mensalidade dela aqui.</span><Link className="ob-chip" href="/operador/lojas/nova">Cadastrar loja</Link></div> : (activeStores ?? []).map((store) => <div key={store.id} className="fee-grid-row" role="row"><Link role="rowheader" href={`/operador/mensalidades?filtro=todas&loja=${store.id}`}>{store.name}</Link>{months.map((month) => { const state = cell(store.id, month.key); return <span key={month.key} role="cell" className={`fee-dot is-${state}`} title={`${store.name} · ${month.label}: ${state === "paid" ? "paga" : state === "late" ? "atrasada" : state === "open" ? "em aberto" : "sem fatura"}`}><i /></span>; })}</div>)}
        </div>
        <p className="fee-legend"><span className="fee-dot is-paid"><i /></span> paga <span className="fee-dot is-open"><i /></span> em aberto <span className="fee-dot is-late"><i /></span> atrasada <span className="fee-dot is-none"><i /></span> sem fatura (período grátis ou antes do cadastro)</p>
        <ListPagination page={historyPage} count={activeStoreCount ?? 0} pageSize={historyPageSize} href={historyHref} label="Páginas do histórico de mensalidades" />
        </>}
      </section>
      <section className="ob-card">{monthError ? <ErrorNote retry>Não foi possível carregar os totais por competência.</ErrorNote> : <MonthBars title="Faturas pagas por competência" caption="Mensalidades e setup agrupados pelo mês da fatura" points={months.map((month) => { const cents = Number(monthTotals.get(month.key)?.paid_cents ?? 0); return { key: month.key, label: month.label, value: cents, display: formatCents(cents) }; })} />}</section>
    </div>
      {mrr !== null && <p className="ob-quiet">Receita recorrente mensal estimada para todas as lojas ativas à tarifa padrão: {formatCents(mrr)}.</p>}
      {!monthError && currentTotals && currentTotals.invoice_count > 0 && <p className="ob-quiet">{formatMonth(thisMonth)}: {currentTotals.paid_count} fatura(s) paga(s) de {currentTotals.invoice_count} fatura(s) da competência.</p>}
    </details>

    <FinanceTools title="Ferramentas relacionadas" items={[
      { label: "Fechamento mensal", description: "Confira mensalidades recebidas no demonstrativo do mês.", href: "/operador/fechamento" },
      { label: "Conciliação", description: "Investigue divergências de pagamento antes da baixa.", href: "/operador/conciliacao" },
      { label: "Configurações", description: "Consulte condições e prazos de cobrança das lojas.", href: "/operador/configuracoes" },
    ]} />
  </div>;
}
