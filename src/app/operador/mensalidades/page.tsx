import { AsaasBoletoForm } from "@/components/billing/asaas-boleto-form";
import Link from "next/link";
import { ActionMenu } from "@/components/action-menu";
import { BoletoCorrection } from "@/components/billing/boleto-correction";
import { FinancialForm } from "@/components/billing/financial-form";
import { correctOpenFee } from "@/app/actions/financial-management";
import { QrCode, Search } from "lucide-react";
import { cancelStoreFee, createStoreFeeCharge, markStoreFeePaid, registerStoreFeeBoleto } from "@/app/actions/fees";
import { reopenStoreFee } from "@/app/actions/operator-edits";
import { CancelForm } from "@/components/cancel-form";
import { ConfirmAction } from "@/components/confirm-action";
import { operatorCan } from "@/lib/operator/permissions";
import { RingChart } from "@/components/charts";
import { MonthBars } from "@/components/month-bars";
import { ErrorNote, FilterChips } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { FEE_STATUS, feeTitle, formatCents, formatDay, formatMonth, todayInBrazil } from "@/lib/ui/labels";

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
export default async function OperatorFeesPage({ searchParams }: { searchParams: Promise<{ filtro?: string; loja?: string; erro?: string; pix?: string; boleto?: string; baixa?: string; cancelado?: string; reaberta?: string }> }) {
  const { client, membership } = await requireOperator();
  const canFinance = operatorCan(membership.operator_role ?? "admin", "finance");
  const params = await searchParams;
  const today = todayInBrazil();
  const filter = FILTERS.find((item) => item.key === params.filtro) ?? FILTERS[0];
  const storeFilter = params.loja && /^[0-9a-f-]{36}$/i.test(params.loja) ? params.loja : "";

  let query = client.from("store_fees").select("id, store_id, kind, reference_month, amount_cents, due_on, status, charge_id, charge_requested_at, boleto_url, digitable_line, paid_at, paid_method, note");
  if (storeFilter) query = query.eq("store_id", storeFilter);
  if (filter.key === "abertas") query = query.eq("status", "open");
  if (filter.key === "atrasadas") query = query.eq("status", "open").lt("due_on", today);
  if (filter.key === "pagas") query = query.eq("status", "paid");
  const [{ data: fees, error }, { data: stores }, openCount, lateCount, paidMonth] = await Promise.all([
    query.order("due_on", { ascending: filter.key !== "pagas" && filter.key !== "todas" }).limit(500),
    client.from("stores").select("id, name").order("name", { ascending: true }).limit(1000),
    client.from("store_fees").select("id", { count: "exact", head: true }).eq("status", "open"),
    client.from("store_fees").select("id", { count: "exact", head: true }).eq("status", "open").lt("due_on", today),
    client.from("store_fees").select("id", { count: "exact", head: true }).eq("status", "paid").gte("paid_at", `${today.slice(0, 7)}-01T00:00:00-03:00`),
  ]);
  const storeName = new Map((stores ?? []).map((store) => [store.id, store.name as string]));
  const hrefFor = (key: string) => {
    const search = new URLSearchParams({ filtro: key });
    if (storeFilter) search.set("loja", storeFilter);
    return `/operador/mensalidades?${search}`;
  };
  const message = params.erro ? MESSAGES[params.erro] : undefined;
  // Subscription view: the last 6 months of fees per store, the monthly fee and active stores.
  const firstMonth = (() => { const [year, month] = today.slice(0, 7).split("-").map(Number); return new Date(Date.UTC(year, month - 6, 1)).toISOString().slice(0, 10); })();
  const [{ data: grid }, { data: feeSettings }, { data: activeStores }] = await Promise.all([
    client.from("store_fees").select("store_id, kind, reference_month, status, due_on, amount_cents, paid_at").gte("reference_month", firstMonth).limit(10000),
    client.from("platform_settings").select("monthly_fee_cents").eq("singleton", true).maybeSingle(),
    client.from("stores").select("id, name").eq("active", true).order("name").limit(1000),
  ]);
  const gridRows = (grid ?? []) as { store_id: string; kind: string; reference_month: string; status: string; due_on: string; amount_cents: number; paid_at: string | null }[];
  const months = Array.from({ length: 6 }, (_, index) => { const [year, month] = firstMonth.split("-").map(Number); const date = new Date(Date.UTC(year, month - 1 + index, 1)); return { key: date.toISOString().slice(0, 10), label: new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", month: "short" }).format(date).replace(".", "") }; });
  const cell = (storeId: string, month: string) => { const fee = gridRows.find((row) => row.store_id === storeId && row.reference_month === month && row.kind === "monthly"); return !fee ? "none" : fee.status === "paid" ? "paid" : fee.status === "cancelled" ? "none" : fee.due_on < today ? "late" : "open"; };
  const thisMonth = months[5].key;
  const dueThisMonth = gridRows.filter((row) => row.reference_month === thisMonth && row.status !== "cancelled");
  const paidThisMonth = dueThisMonth.filter((row) => row.status === "paid").length;
  const mrr = Number(feeSettings?.monthly_fee_cents ?? 0) * (activeStores ?? []).length;

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Lojas</p><h1>Mensalidades das lojas</h1><p>Uso do sistema: período grátis após o cadastro, depois setup (uma vez) e mensalidade todo mês no mesmo dia. Valores em Configurações.</p></div></div>
    {params.pix && <div className="info-banner" role="status">Pix gerado. A loja também vê o código na tela Mensalidade.</div>}
    {params.boleto && <div className="info-banner" role="status">Boleto registrado na mensalidade.</div>}
    {params.baixa && <div className="info-banner" role="status">Mensalidade marcada como paga.</div>}
    {params.cancelado && <div className="info-banner" role="status">Mensalidade cancelada.</div>}
    {params.reaberta && <div className="info-banner" role="status">Mensalidade reaberta. Ela voltou a ser cobrada.</div>}
    {params.erro && <div className="form-error mb-4" role="alert">{message ?? "Não foi possível concluir. Atualize a página e tente de novo."}</div>}

    <div className="money-hero">
      <div><small>Receita recorrente mensal</small><strong>{formatCents(mrr)}</strong><small>{(activeStores ?? []).length} loja(s) ativa(s) × {formatCents(Number(feeSettings?.monthly_fee_cents ?? 0))}</small></div>
      <dl className="money-hero-facts"><div className={(lateCount.count ?? 0) ? "is-hot" : undefined}><dt>Em atraso</dt><dd>{lateCount.count ?? 0}</dd></div><div><dt>Em aberto</dt><dd>{openCount.count ?? 0}</dd></div><div><dt>Pagas neste mês</dt><dd>{paidMonth.count ?? 0}</dd></div></dl>
    </div>
    <div className="closing-band">
      <section className="panel"><h2 className="closing-title">Pagamentos por loja · últimos 6 meses</h2>
        <div className="fee-grid" role="table" aria-label="Situação da mensalidade por loja e mês">
          <div className="fee-grid-row is-head" role="row"><span role="columnheader">Loja</span>{months.map((month) => <span key={month.key} role="columnheader">{month.label}</span>)}</div>
          {(activeStores ?? []).length === 0 ? <p className="board-empty">Nenhuma loja ativa ainda.</p> : (activeStores ?? []).map((store) => <div key={store.id} className="fee-grid-row" role="row"><Link role="rowheader" href={`/operador/mensalidades?filtro=todas&loja=${store.id}`}>{store.name}</Link>{months.map((month) => { const state = cell(store.id, month.key); return <span key={month.key} role="cell" className={`fee-dot is-${state}`} title={`${store.name} · ${month.label}: ${state === "paid" ? "paga" : state === "late" ? "atrasada" : state === "open" ? "em aberto" : "sem fatura"}`}><i /></span>; })}</div>)}
        </div>
        <p className="fee-legend"><span className="fee-dot is-paid"><i /></span> paga <span className="fee-dot is-open"><i /></span> em aberto <span className="fee-dot is-late"><i /></span> atrasada <span className="fee-dot is-none"><i /></span> sem fatura (período grátis ou antes do cadastro)</p>
      </section>
      <section className="panel"><RingChart title="Adimplência do mês" caption={formatMonth(thisMonth)} share={dueThisMonth.length ? paidThisMonth / dueThisMonth.length : 0} center={dueThisMonth.length ? `${Math.round(paidThisMonth / dueThisMonth.length * 100)}%` : "—"} centerLabel="pagas" rows={[{ label: "Pagas", display: String(paidThisMonth), tone: "solid" }, { label: "A receber", display: String(dueThisMonth.length - paidThisMonth), tone: dueThisMonth.length - paidThisMonth ? "bad" : "hollow" }]} />
        <MonthBars title="Recebido por mês" caption="Mensalidades e setup pagos" points={months.map((month) => { const cents = gridRows.filter((row) => row.reference_month === month.key && row.status === "paid").reduce((sum, row) => sum + Number(row.amount_cents), 0); return { key: month.key, label: month.label, value: cents, display: formatCents(cents) }; })} /></section>
    </div>

    <section className="panel">
      <div className="panel-header"><div><h2>Faturas</h2><p>{filter.label}{storeFilter ? ` · ${storeName.get(storeFilter) ?? "loja"}` : ""} {(fees?.length ?? 0) === 500 ? " · mostrando as 500 primeiras" : ""}</p></div><span className="count-pill">{fees?.length ?? 0}</span></div>
      <form method="get" className="audit-filters">
        <input type="hidden" name="filtro" value={filter.key} />
        <label>Loja<select name="loja" defaultValue={storeFilter}><option value="">Todas</option>{(stores ?? []).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>
        <button className="button-secondary" type="submit"><Search size={14} /> Filtrar</button>
      </form>
      <FilterChips active={filter.key} items={FILTERS.map((item) => ({ key: item.key, label: item.label, href: hrefFor(item.key) }))} />
      {error && <ErrorNote retry>Não foi possível carregar as mensalidades. Atualize a página.</ErrorNote>}
      {!error && (fees ?? []).length === 0 && <p className="empty-state">{filter.key === "atrasadas" ? "Nenhuma mensalidade em atraso." : filter.key === "abertas" ? "Nenhuma mensalidade esperando pagamento." : "Nenhuma mensalidade neste filtro."}</p>}
      {(fees ?? []).length > 0 && <div className="overflow-x-auto px-3 pb-3"><table className="installment-table min-w-[1020px]">
        <thead><tr><th>Loja</th><th>Fatura</th><th>Valor</th><th>Vencimento</th><th>Situação</th><th>Pix / boleto</th><th>Ações</th></tr></thead>
        <tbody>{fees!.map((fee) => {
          const overdue = fee.status === "open" && fee.due_on < today;
          const status = FEE_STATUS[fee.status] ?? { label: fee.status, tone: "status-review" };
          return <tr key={fee.id} className={overdue ? "is-priority" : ""}>
            <td><Link href={`/operador/lojas/${fee.store_id}`} className="row-title">{storeName.get(fee.store_id) ?? "Loja"}</Link>
              <small className="md:!hidden">{feeTitle(fee.kind, fee.reference_month)} · <strong>{formatCents(Number(fee.amount_cents))}</strong> · vence {formatDay(fee.due_on)} · {overdue ? "Em atraso" : status.label}</small>
              {fee.status === "open" && canFinance && <form action={createStoreFeeCharge} className="md:!hidden !mt-1.5"><input type="hidden" name="fee_id" value={fee.id} /><button className="button-secondary !min-h-8 !px-3" type="submit"><QrCode size={13} /> {fee.charge_id ? "Gerar novo Pix" : "Gerar Pix"}</button></form>}</td>
            <td>{feeTitle(fee.kind, fee.reference_month)}</td>
            <td className="font-bold">{formatCents(Number(fee.amount_cents))}</td>
            <td className={overdue ? "font-semibold text-[var(--bad)]" : ""}>{formatDay(fee.due_on)}</td>
            <td><span className={`status-pill ${overdue ? "status-declined" : status.tone}`}>{overdue ? "Em atraso" : status.label}</span>{fee.paid_method && <small>{fee.paid_method === "bank" ? "Pago via banco" : "Baixa manual"}</small>}{fee.note && <small>{fee.note}</small>}</td>
            <td>
              {fee.status === "open" && canFinance && <form action={createStoreFeeCharge}><input type="hidden" name="fee_id" value={fee.id} /><button className="button-secondary !min-h-8 !px-3" type="submit"><QrCode size={13} /> {fee.charge_id ? "Gerar novo Pix" : "Gerar Pix"}</button></form>}
              {fee.boleto_url ? <><a className="table-link" href={fee.boleto_url} target="_blank" rel="noreferrer">Boleto</a>{canFinance && fee.status === "open" && <AsaasBoletoForm kind="fee" id={fee.id} reissue />}</> : fee.status === "open" && canFinance && <><AsaasBoletoForm kind="fee" id={fee.id} /><details className="boleto-details mt-1"><summary className="cursor-pointer font-semibold text-brand disclosure-button">Registrar boleto</summary><form action={registerStoreFeeBoleto} className="boleto-form"><input type="hidden" name="fee_id" value={fee.id} /><label>Link HTTPS<input name="boleto_url" type="url" pattern="https://.*" required /></label><label>Linha digitável (opcional)<input name="digitable_line" maxLength={120} /></label><button className="button-primary !min-h-9" type="submit">Salvar</button></form></details></>}
            </td>
            <td>{fee.status === "open" && canFinance ? <div className="grid gap-1">
              {canFinance && <ActionMenu>
                {fee.boleto_url && <BoletoCorrection kind="fee" id={fee.id} url={fee.boleto_url} line={fee.digitable_line} />}
                {fee.charge_id || fee.boleto_url || fee.charge_requested_at ? <p className="form-microcopy">Valor e vencimento exigem substituição da cobrança: confira a emissão e o cancelamento no banco com o financeiro antes de gerar outra fatura. Não alteramos uma cobrança emitida por aqui.</p> : <FinancialForm action={correctOpenFee} hidden={{ id: fee.id, previous_amount: String(fee.amount_cents), previous_due_on: fee.due_on }} label="Corrigir valor ou vencimento" warning="Corrige esta fatura aberta sem cobrança emitida. Os valores anteriores ficam na auditoria. Pode afetar o prazo de bloqueio por setup em atraso." confirmLabel="Conferi os dados e confirmo a correção da fatura">
                  <label>Valor (R$)<input name="amount" inputMode="decimal" pattern="\d{1,9}([.,]\d{1,2})?" defaultValue={(Number(fee.amount_cents) / 100).toFixed(2).replace(".", ",")} required /></label>
                  <label>Vencimento<input name="due_on" type="date" defaultValue={fee.due_on} required /></label>
                </FinancialForm>}
              </ActionMenu>}
              <details className="boleto-details"><summary className="cursor-pointer font-semibold text-brand disclosure-button">Dar baixa</summary><form action={markStoreFeePaid} className="boleto-form"><input type="hidden" name="fee_id" value={fee.id} /><label>Data do pagamento<input name="paid_on" type="date" max={today} defaultValue={today} required /></label><label>Observação<input name="note" maxLength={300} /></label><label className="cancel-confirm"><input type="checkbox" required /> Confirmo que o valor entrou na conta</label><button className="button-primary !min-h-9" type="submit">Confirmar</button></form></details>
              <CancelForm action={cancelStoreFee} hidden={{ fee_id: fee.id }} summary="Cancelar" warning="A fatura deixa de ser cobrada (ex.: isenção combinada com a loja)." button="Cancelar mensalidade" />
            </div> : fee.status === "paid" && fee.paid_method === "manual" && canFinance ? <ConfirmAction action={reopenStoreFee} hidden={{ fee_id: fee.id }} label="Reabrir" warning="Desfaz a baixa manual feita por engano: a mensalidade volta a ficar em aberto. Fica registrado na auditoria." confirmLabel="Confirmo que o pagamento não entrou">
              <label>Motivo (obrigatório)<input name="reason" required minLength={3} maxLength={300} /></label>
            </ConfirmAction> : "—"}</td>
          </tr>;
        })}</tbody>
      </table></div>}
    </section>
    <p className="page-footnote">Setup em atraso além do prazo configurado bloqueia a loja até o pagamento; mensalidade em atraso só fica em destaque. As cobranças são criadas pelo cron no dia em que vencem (fim do período grátis e, depois, todo mês na mesma data).</p>
  </div>;
}
