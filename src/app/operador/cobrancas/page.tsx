import { queryText } from "@/lib/ui/search-params.mjs";
import Link from "next/link";
import { ActionMenu } from "@/components/action-menu";
import { BoletoCorrection } from "@/components/billing/boleto-correction";
import { Search } from "lucide-react";
import { registerInstallmentBoleto } from "@/app/actions/applications";
import { ManualPaymentForm } from "@/components/billing/manual-payment-form";
import { ReversalNotice, ReversePaymentForm } from "@/components/billing/reverse-payment-form";
import { SegmentBar } from "@/components/charts";
import { ErrorNote, FilterChips } from "@/components/ui";
import { addDays } from "@/lib/ui/dates";
import { ListPagination, positivePage } from "@/components/list-pagination";
import { PAYMENT_FREQUENCY_LABELS } from "@/lib/billing/payment-terms";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { selectByIds } from "@/lib/queries/batch";
import { loadSaleContexts } from "@/lib/queries/billing";
import { NOTIFICATION_LABELS, formatCents, formatDay, installmentDisplay, todayInBrazil } from "@/lib/ui/labels";

type Installment = { id: string; store_id: string; sale_id: string; installment_number: number; due_on: string; amount_cents: number; status: string; boleto_url: string | null; digitable_line: string | null; paid_method: string | null };

const OPEN = "(paid,cancelled)";
const FILTERS: {
  key: string;
  label: string;
  /** Bucket returned by the billing_summary database function. */
  bucket: "open" | "overdue" | "week" | "no_boleto" | "paid" | "all";
  /** Same filter applied in the database, so the list is never cut by unrelated history. */
  where: { open?: true; overdue?: true; week?: true; status?: string; noBoleto?: true; ascending: boolean };
}[] = [
  { key: "sem-boleto", label: "Sem boleto", bucket: "no_boleto", where: { status: "scheduled", noBoleto: true, ascending: true } },
  { key: "abertas", label: "Em aberto", bucket: "open", where: { open: true, ascending: true } },
  { key: "vencidas", label: "Vencidas", bucket: "overdue", where: { open: true, overdue: true, ascending: true } },
  { key: "semana", label: "Próximos 7 dias", bucket: "week", where: { open: true, week: true, ascending: true } },
  { key: "pagas", label: "Pagas", bucket: "paid", where: { status: "paid", ascending: false } },
  { key: "todas", label: "Todas", bucket: "all", where: { ascending: false } },
];

/** CredMaisPay (the operator) bills every store's installments: boletos, write-offs and reminders. */
export default async function OperatorBillingPage({ searchParams }: { searchParams: Promise<{ erro?: string; boleto?: string; baixa?: string; filtro?: string; q?: string; loja?: string; pagina?: string }> }) {
  const { client, membership } = await requireOperator();
  const canFinance = operatorCan(membership.operator_role ?? "admin", "finance");
  const today = todayInBrazil();
  const week = todayInBrazil(7);
  const params = await searchParams;
  const storeFilter = params.loja && /^[0-9a-f-]{36}$/i.test(params.loja) ? params.loja : "";
  const filter = FILTERS.find((item) => item.key === params.filtro) ?? FILTERS[1];
  const listQuery = () => {
    const where = filter.where;
    let query = client.from("installments").select("id, store_id, sale_id, installment_number, due_on, amount_cents, status, boleto_url, digitable_line, paid_method");
    if (storeFilter) query = query.eq("store_id", storeFilter);
    if (where.open) query = query.not("status", "in", OPEN);
    if (where.overdue) query = query.lt("due_on", today);
    if (where.week) query = query.gte("due_on", today).lte("due_on", week);
    if (where.status) query = query.eq("status", where.status);
    if (where.noBoleto) query = query.is("boleto_url", null);
    return query.order("due_on", { ascending: where.ascending }).limit(500);
  };
  const [{ data: summaryRows, error: summaryError }, { data, error: listError }, { data: stores }] = await Promise.all([
    // Totals are aggregated in the database (responses are capped at max_rows).
    client.rpc("billing_summary", { p_store_id: storeFilter || null }),
    listQuery(),
    client.from("stores").select("id, name").order("name", { ascending: true }).limit(1000),
  ]);
  const error = summaryError ?? listError;
  const summary = new Map(((summaryRows ?? []) as { bucket: string; installment_count: number; amount_cents: number }[])
    .map((row) => [row.bucket, { count: Number(row.installment_count), cents: Number(row.amount_cents) }]));
  const listed = (data ?? []) as Installment[];
  const storeName = new Map((stores ?? []).map((store) => [store.id, store.name as string]));
  const [sales, { data: jobs }] = await Promise.all([
    loadSaleContexts(client, listed.map((item) => item.sale_id)),
    selectByIds<{ installment_id: string; channel: string; status: string; reminder_kind: string }>(client, "notification_jobs", "installment_id, channel, status, reminder_kind", listed.map((item) => item.id), "installment_id"),
  ]);
  const notifications = new Map(jobs.filter((job) => job.reminder_kind === "due").map((job) => [`${job.installment_id}:${job.channel}`, job.status]));

  const rawQuery = queryText(params.q);
  const q = rawQuery.toLocaleLowerCase("pt-BR");
  const items = q ? listed.filter((item) => {
    const sale = sales.get(item.sale_id);
    return [sale?.customerName, sale?.protocol, storeName.get(item.store_id)].some((value) => value?.toLocaleLowerCase("pt-BR").includes(q));
  }) : listed;
  const pageSize = 50;
  const page = Math.min(positivePage(params.pagina), Math.max(1, Math.ceil(items.length / pageSize)));
  const pageItems = items.slice((page - 1) * pageSize, page * pageSize);
  const sum = (key: string) => summary.get(FILTERS.find((item) => item.key === key)!.bucket) ?? { count: 0, cents: 0 };
  const hrefFor = (key: string) => {
    const search = new URLSearchParams();
    if (key !== "abertas") search.set("filtro", key);
    if (rawQuery) search.set("q", rawQuery);
    if (storeFilter) search.set("loja", storeFilter);
    const value = search.toString();
    return value ? `/operador/cobrancas?${value}` : "/operador/cobrancas";
  };
  const pageHref = (target: number) => { const base = hrefFor(filter.key); return target > 1 ? `${base}${base.includes("?") ? "&" : "?"}pagina=${target}` : base; };
  const plural = (count: number) => `${count} parcela${count === 1 ? "" : "s"}`;
  const open = sum("abertas"), overdue = sum("vencidas"), noBoleto = sum("sem-boleto"), paid = sum("pagas");
  // Due calendar: installments still open with due date in the next 35 days (all stores or the chosen one).
  const until = addDays(today, 34);
  let upcomingQuery = client.from("installments").select("due_on, amount_cents").gte("due_on", today).lte("due_on", until).not("status", "in", "(paid,cancelled)").limit(10000);
  if (storeFilter) upcomingQuery = upcomingQuery.eq("store_id", storeFilter);
  const { data: upcoming } = await upcomingQuery;
  const calendar = Array.from({ length: 35 }, (_, index) => {
    const key = addDays(today, index), rowsOfDay = ((upcoming ?? []) as { due_on: string; amount_cents: number }[]).filter((row) => row.due_on === key);
    return { key, day: key.slice(8, 10), label: key.split("-").reverse().join("/"), count: rowsOfDay.length, cents: rowsOfDay.reduce((total, row) => total + Number(row.amount_cents), 0) };
  });
  const calendarMax = Math.max(0, ...calendar.map((day) => day.cents));

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Cobrança e financeiro</p><h1>Cobranças</h1><p>A CredMaisPay cobra as parcelas de todas as lojas. O carnê é emitido automaticamente depois do aceite do contrato; o registro manual de boletos é só a alternativa. Dê baixa e acompanhe os lembretes.</p></div></div>
    {params.boleto && <div className="info-banner">Boleto registrado. O lembrete sai no vencimento quando os canais estiverem configurados.</div>}
    <ReversalNotice baixa={params.baixa} erro={params.erro} />
    {params.erro === "permissao" && <div className="form-error mb-4" role="alert">Só o financeiro ou um administrador faz esta ação.</div>}
    {params.baixa && params.baixa !== "desfeita" && <div className="info-banner">Pagamento registrado. Os lembretes pendentes foram cancelados.</div>}
    {params.erro === "boleto" && <div className="form-error mb-4">Não foi possível registrar o boleto. Confira o link HTTPS e se a parcela ainda não tem boleto.</div>}
    {params.erro === "baixa" && <div className="form-error mb-4">Não foi possível dar baixa. Confira a data (até hoje), se a parcela ainda está em aberto e o valor: ele não pode passar da parcela com multa e juros da data.</div>}

    <div className="archive-band">
      <section className="panel"><SegmentBar title="Ciclo das parcelas" caption={storeFilter ? storeName.get(storeFilter) ?? "Loja" : "Todas as lojas"} parts={[
        { label: "A vencer", value: Math.max(0, open.count - overdue.count), display: plural(Math.max(0, open.count - overdue.count)), detail: formatCents(Math.max(0, open.cents - overdue.cents)), color: "var(--chart-1)" },
        { label: "Vencidas", value: overdue.count, display: plural(overdue.count), detail: formatCents(overdue.cents), color: "var(--chart-4)" },
        { label: "Pagas", value: paid.count, display: plural(paid.count), detail: formatCents(paid.cents), color: "var(--chart-2)" },
      ]} /></section>
      <section className="panel carnet-status"><h2>Carnê automático</h2>
        <div className={`carnet-status-badge${noBoleto.count ? " is-warn" : ""}`}><strong>{noBoleto.count}</strong><span>{noBoleto.count ? "parcela(s) sem boleto: emissão pendente ou com falha" : "todas as parcelas em aberto têm boleto"}</span></div>
        <p className="form-microcopy">O boleto de cada parcela sai sozinho depois do aceite do contrato. Registrar à mão só quando a emissão falhar.</p>
        {noBoleto.count > 0 && <Link className="button-secondary" href={hrefFor("sem-boleto")}>Ver parcelas sem boleto</Link>}
      </section>
    </div>
    <section className="panel due-calendar" aria-labelledby="due-cal-title">
      <div className="panel-header"><div><h2 id="due-cal-title">Calendário de vencimentos</h2><p>Próximos 35 dias · valor a receber por dia</p></div></div>
      <div className="due-calendar-grid">{["dom", "seg", "ter", "qua", "qui", "sex", "sáb"].map((day) => <b key={day} className="due-weekday">{day}</b>)}
        {Array.from({ length: new Date(`${today}T12:00:00Z`).getUTCDay() }, (_, index) => <span key={`pad-${index}`} className="due-pad" aria-hidden="true" />)}
        {calendar.map((day) => <span key={day.key} className={`due-day${day.key === today ? " is-today" : ""}`} style={{ ["--heat" as string]: calendarMax ? day.cents / calendarMax : 0 }} title={`${day.label}: ${formatCents(day.cents)} em ${day.count} parcela(s)`}>
          <small>{day.day}</small>{day.count > 0 && <strong>{formatCents(day.cents)}</strong>}{day.count > 0 && <em>{day.count}</em>}
        </span>)}
      </div>
    </section>

    <section className="panel">
      <div className="panel-header"><div><h2>Parcelas</h2><p>{filter.label}{storeFilter ? ` · ${storeName.get(storeFilter) ?? "loja"}` : " · todas as lojas"} · até 500{q ? " · busca nesta lista" : ""}</p></div><span className="count-pill">{items.length}</span></div>
      <form method="get" className="audit-filters" role="search">
        {filter.key !== "abertas" && <input type="hidden" name="filtro" value={filter.key} />}
        <label>Loja<select name="loja" defaultValue={storeFilter}><option value="">Todas</option>{(stores ?? []).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>
        <label>Buscar<input name="q" type="search" defaultValue={rawQuery} placeholder="Cliente, protocolo ou loja" /></label>
        <button className="button-secondary" type="submit"><Search size={14} /> Filtrar</button>
      </form>
      <FilterChips active={filter.key} items={FILTERS.map((item) => ({ key: item.key, label: item.label, href: hrefFor(item.key), count: sum(item.key).count }))} />
      {error && <ErrorNote retry>Não foi possível carregar as cobranças.</ErrorNote>}
      {!error && items.length === 0 && <p className="empty-state">Nenhuma parcela neste filtro.</p>}
      {items.length > 0 && <div className="operator-finance-scroll overflow-x-auto px-3 pb-3"><table className="operator-finance-table installment-table min-w-[1080px]" role="table" aria-label={`Parcelas · ${filter.label}`}><thead role="rowgroup"><tr role="row"><th scope="col">Cliente / protocolo</th><th scope="col">Loja</th><th scope="col">Parcela</th><th scope="col">Vencimento</th><th scope="col">Valor</th><th scope="col">Situação</th><th scope="col">Lembretes</th><th scope="col">Boleto</th><th scope="col">Pagamento</th></tr></thead><tbody role="rowgroup">
        {pageItems.map((item) => {
          const sale = sales.get(item.sale_id);
          const display = installmentDisplay(item.status, item.due_on, today);
          const href = typeof item.boleto_url === "string" && item.boleto_url.startsWith("https://") ? item.boleto_url : null;
          const email = notifications.get(`${item.id}:email`);
          const whatsapp = notifications.get(`${item.id}:whatsapp`);
          return <tr key={item.id} role="row">
            <td role="cell" className="finance-identity">{sale ? <Link href={`/operador/solicitacoes/${sale.applicationId}`} className="row-title">{sale.customerName}</Link> : <strong>Cliente</strong>}<small>{sale?.protocol} · <Link href={`/crediario/carnes/${item.sale_id}`} className="underline">carnê</Link></small></td>
            <td role="cell" data-label="Loja">{storeName.get(item.store_id) ?? "Loja"}</td>
            <td role="cell" data-label="Parcela">{item.installment_number} / {sale?.installmentCount ?? "—"}<small>{sale ? PAYMENT_FREQUENCY_LABELS[sale.paymentFrequency] : "—"}</small></td>
            <td role="cell" data-label="Vencimento" className={display.overdue ? "font-semibold text-[var(--bad)]" : ""}>{formatDay(item.due_on)}</td>
            <td role="cell" data-label="Valor" className="finance-amount font-bold">{formatCents(item.amount_cents)}</td>
            <td role="cell" data-label="Situação"><span className={`status-pill ${display.tone}`}>{display.label}</span></td>
            <td role="cell" data-label="Lembretes"><small>E-mail: {email ? NOTIFICATION_LABELS[email] ?? email : "—"}</small><small>WhatsApp: {whatsapp ? NOTIFICATION_LABELS[whatsapp] ?? whatsapp : "—"}</small></td>
            <td role="cell" data-label="Boleto" className="finance-actions">{href ? <a href={href} target="_blank" rel="noreferrer" className="table-link action-control">Abrir boleto</a> : ["scheduled", "overdue", "failed"].includes(item.status) ? <details className="boleto-details"><summary className="cursor-pointer font-semibold text-brand disclosure-button">Registrar boleto</summary><form action={registerInstallmentBoleto} className="boleto-form"><input type="hidden" name="installment_id" value={item.id} /><input type="hidden" name="return_to" value={hrefFor(filter.key)} /><label>Link HTTPS do boleto<input name="boleto_url" type="url" pattern="https://.*" placeholder="https://..." required /></label><label>Linha digitável (opcional)<input name="digitable_line" maxLength={120} inputMode="numeric" /></label><button className="button-primary !min-h-9" type="submit">Salvar boleto</button></form></details> : "—"}{canFinance && href && !["paid", "cancelled"].includes(item.status) && <ActionMenu><BoletoCorrection kind="installment" id={item.id} url={href} line={item.digitable_line} /></ActionMenu>}</td>
            <td role="cell" data-label="Pagamento" className="finance-actions">{item.status === "paid" ? <div className="grid gap-1"><span className="text-muted">Pago{item.paid_method === "manual" ? " (baixa manual)" : ""}</span>{canFinance && item.paid_method === "manual" && <ReversePaymentForm kind="installment" id={item.id} returnTo={hrefFor(filter.key)} />}</div> : item.status === "cancelled" ? <span className="text-muted">Cancelada</span> : canFinance ? <ManualPaymentForm kind="installment" id={item.id} returnTo={hrefFor(filter.key)} today={today} title={`Parcela ${item.installment_number}${sale ? `/${sale.installmentCount} · ${sale.customerName}` : ""}`} /> : <span className="text-muted">Em aberto</span>}</td>
          </tr>;
        })}
      </tbody></table></div>}
      <ListPagination page={page} count={items.length} pageSize={pageSize} href={pageHref} label="Páginas das parcelas" />
      {listed.length >= 500 && <p className="page-footnote">A lista mostra as 500 parcelas mais recentes deste filtro e a busca vale só para elas.</p>}
    </section>
    <p className="page-footnote">Os boletos são emitidos em nome da CredMaisPay. A loja não cobra: ela acompanha as vendas e recebe a antecipação da venda.</p>
  </div>;
}
