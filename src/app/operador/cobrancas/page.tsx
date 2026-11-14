import { ModalAction } from "@/components/modal-action";
import { queryText } from "@/lib/ui/search-params.mjs";
import Link from "next/link";
import { ActionMenu } from "@/components/action-menu";
import { BoletoCorrection } from "@/components/billing/boleto-correction";
import { Search, X } from "lucide-react";
import { registerInstallmentBoleto } from "@/app/actions/applications";
import { ManualPaymentForm } from "@/components/billing/manual-payment-form";
import { ReversalNotice, ReversePaymentForm } from "@/components/billing/reverse-payment-form";
import { ErrorNote } from "@/components/ui";
import { CountUp } from "@/components/operator/count-up";
import { addDays } from "@/lib/ui/dates";
import { ListPagination, positivePage } from "@/components/list-pagination";
import { PAYMENT_FREQUENCY_LABELS } from "@/lib/billing/payment-terms";
import { requireOperator } from "@/lib/operator/context";
import { dueDays } from "@/lib/operator/finance-view";
import { operatorCan } from "@/lib/operator/permissions";
import { selectByIds } from "@/lib/queries/batch";
import { loadSaleContexts } from "@/lib/queries/billing";
import { NOTIFICATION_LABELS, formatCents, formatDay, installmentDisplay, todayInBrazil } from "@/lib/ui/labels";
import "./cobrancas.css";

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
const WEEKDAYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

/** CredMaisPay (the operator) bills every store's installments: a due-date agenda on top, the installment list below. */
export default async function OperatorBillingPage({ searchParams }: { searchParams: Promise<{ erro?: string; boleto?: string; baixa?: string; filtro?: string; q?: string; loja?: string; dia?: string; pagina?: string }> }) {
  const { client, membership } = await requireOperator();
  const canFinance = operatorCan(membership.operator_role ?? "admin", "finance");
  const today = todayInBrazil();
  const week = todayInBrazil(7);
  const params = await searchParams;
  const storeFilter = params.loja && /^[0-9a-f-]{36}$/i.test(params.loja) ? params.loja : "";
  const dayFilter = /^\d{4}-\d{2}-\d{2}$/.test(params.dia ?? "") ? params.dia! : "";
  const filter = FILTERS.find((item) => item.key === params.filtro) ?? FILTERS[1];
  const listQuery = () => {
    const where = filter.where;
    let query = client.from("installments").select("id, store_id, sale_id, installment_number, due_on, amount_cents, status, boleto_url, digitable_line, paid_method");
    if (storeFilter) query = query.eq("store_id", storeFilter);
    if (dayFilter) query = query.eq("due_on", dayFilter);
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
  const hrefFor = (key: string, extra: Record<string, string> = {}) => {
    const search = new URLSearchParams();
    if (key !== "abertas") search.set("filtro", key);
    if (rawQuery) search.set("q", rawQuery);
    if (storeFilter) search.set("loja", storeFilter);
    if (dayFilter) search.set("dia", dayFilter);
    for (const [name, value] of Object.entries(extra)) { if (value) search.set(name, value); else search.delete(name); }
    const value = search.toString();
    return value ? `/operador/cobrancas?${value}` : "/operador/cobrancas";
  };
  const pageHref = (target: number) => { const base = hrefFor(filter.key); return target > 1 ? `${base}${base.includes("?") ? "&" : "?"}pagina=${target}` : base; };
  const plural = (count: number) => `${count} parcela${count === 1 ? "" : "s"}`;
  const open = sum("abertas"), overdue = sum("vencidas"), noBoleto = sum("sem-boleto"), paid = sum("pagas");
  const toCome = Math.max(0, open.count - overdue.count);
  const cycleMax = Math.max(1, toCome, overdue.count, paid.count);
  // Due agenda: installments still open with due date in the next 35 days (all stores or the chosen one).
  const until = addDays(today, 34);
  let upcomingQuery = client.from("installments").select("due_on, amount_cents").gte("due_on", today).lte("due_on", until).not("status", "in", "(paid,cancelled)").limit(10000);
  if (storeFilter) upcomingQuery = upcomingQuery.eq("store_id", storeFilter);
  const { data: upcoming } = await upcomingQuery;
  const days = dueDays((upcoming ?? []) as { due_on: string; amount_cents: number }[], today, 35);
  const sumDays = (list: typeof days) => ({ count: list.reduce((total, day) => total + day.count, 0), cents: list.reduce((total, day) => total + day.cents, 0) });
  // dd/mm from the ISO day (the long date cut at 5 characters left only "21 de").
  const dayMonth = (key: string) => `${key.slice(8, 10)}/${key.slice(5, 7)}`;
  const weeks = [1, 2, 3, 4].map((index) => ({ label: `${dayMonth(days[index * 7].key)} a ${dayMonth(days[index * 7 + 6].key)}`, ...sumDays(days.slice(index * 7, index * 7 + 7)) }));
  const weekMax = Math.max(1, ...weeks.map((item) => item.cents));
  const weekTotal = sumDays(days.slice(0, 7));
  const dayMax = Math.max(1, ...days.slice(0, 7).map((day) => day.cents));

  return <div className="page-content ob-page cb-page">
    <header className="ob-hello">
      <div><p>A CredMaisPay cobra as parcelas de todas as lojas. O carnê é emitido automaticamente depois do aceite do contrato; registre boleto à mão só se a emissão falhar.</p><h1>Cobranças</h1></div>
      <div className="ob-acts"><Link className="ob-btn" href="/operador/vencidas">Parcelas vencidas</Link><Link className="ob-btn" href="/operador/cobrancas/lembretes">Avisos automáticos</Link></div>
    </header>
    {params.boleto && <div className="info-banner">Boleto registrado. O lembrete sai no vencimento quando os canais estiverem configurados.</div>}
    <ReversalNotice baixa={params.baixa} erro={params.erro} />
    {params.erro === "permissao" && <ErrorNote>Só o financeiro ou um administrador faz esta ação.</ErrorNote>}
    {params.baixa && params.baixa !== "desfeita" && <div className="info-banner">Pagamento registrado. Os lembretes pendentes foram cancelados.</div>}
    {params.erro === "boleto" && <ErrorNote>Não foi possível registrar o boleto. Confira o link HTTPS e se a parcela ainda não tem boleto.</ErrorNote>}
    {params.erro === "baixa" && <ErrorNote>Não foi possível dar baixa. Confira a data (até hoje), se a parcela ainda está em aberto e o valor: ele não pode passar da parcela com multa e juros da data.</ErrorNote>}

    <div className="cb-agenda">
      <section className="ob-card ob-dark" aria-labelledby="cb-week-title">
        <div className="ob-head"><div><h2 id="cb-week-title">Agenda de vencimentos</h2><p>{storeFilter ? storeName.get(storeFilter) ?? "Loja" : "Todas as lojas"} · próximos 7 dias · toque num dia para ver as parcelas</p></div></div>
        <div className="cb-week-total"><strong className="ob-big"><CountUp value={weekTotal.cents} format="brl" /></strong><small>a receber em {plural(weekTotal.count)} nos próximos 7 dias</small></div>
        <ol className="cb-week">{days.slice(0, 7).map((day, index) => <li key={day.key}><Link href={hrefFor(filter.key, { dia: dayFilter === day.key ? "" : day.key, pagina: "" })} className={`${index === 0 ? "is-today" : ""}${dayFilter === day.key ? " is-picked" : ""}`} aria-current={dayFilter === day.key ? "true" : undefined} aria-label={`${formatDay(day.key)}: ${formatCents(day.cents)} em ${plural(day.count)}`}>
          <small>{index === 0 ? "hoje" : WEEKDAYS[new Date(`${day.key}T12:00:00Z`).getUTCDay()]}</small><b>{day.key.slice(8, 10)}</b>
          <i aria-hidden="true"><u className="om-grow-y" style={{ height: `${day.cents ? Math.max(8, day.cents / dayMax * 100) : 0}%` }} /></i>
          <span>{day.count ? formatCents(day.cents) : "—"}</span>
        </Link></li>)}</ol>
        <ul className="ob-bars cb-weeks" aria-label="Semanas seguintes">{weeks.map((item) => <li key={item.label}><div><span>{item.label}</span><span className="ob-track"><i className="om-grow" style={{ width: `${item.cents / weekMax * 100}%` }} /></span><b>{item.count}</b></div></li>)}</ul>
      </section>
      <div className="cb-side">
        <section className="ob-card"><div className="ob-head"><div><h2>Ciclo das parcelas</h2><p>{storeFilter ? storeName.get(storeFilter) ?? "Loja" : "Todas as lojas"}</p></div></div>
          <ul className="ob-bars">
            <li><Link href={hrefFor("abertas", { dia: "" })}><span>A vencer</span><span className="ob-track"><i className="om-grow" style={{ width: `${toCome / cycleMax * 100}%` }} /></span><b>{summaryError ? "—" : toCome}</b></Link></li>
            <li><Link href={hrefFor("vencidas", { dia: "" })}><span className="cb-bad">Vencidas</span><span className="ob-track"><i className="om-grow cb-bad-fill" style={{ width: `${overdue.count / cycleMax * 100}%` }} /></span><b>{summaryError ? "—" : overdue.count}</b></Link></li>
            <li><Link href={hrefFor("pagas", { dia: "" })}><span>Pagas</span><span className="ob-track"><i className="om-grow" style={{ width: `${paid.count / cycleMax * 100}%` }} /></span><b>{summaryError ? "—" : paid.count}</b></Link></li>
          </ul>
          <p className="ob-quiet">{summaryError ? "Resumo indisponível agora." : `Em atraso: ${formatCents(overdue.cents)} em ${plural(overdue.count)}.`}</p>
        </section>
        <section className="ob-card cb-carnet"><div className="ob-head"><div><h2>Carnê automático</h2><p>Boleto de cada parcela, depois do aceite</p></div></div>
          <strong className={`ob-big${noBoleto.count ? " cb-bad" : ""}`}>{summaryError ? "—" : noBoleto.count}</strong>
          <p className="ob-label">{noBoleto.count ? "parcela(s) sem boleto: emissão pendente ou com falha" : "Todas as parcelas em aberto têm boleto."}</p>
          {noBoleto.count > 0 && <Link className="ob-btn" href={hrefFor("sem-boleto", { dia: "" })}>Ver parcelas sem boleto</Link>}
        </section>
      </div>
    </div>

    <section className="ob-card" aria-labelledby="cb-list-title">
      <div className="ob-head"><div><h2 id="cb-list-title">Parcelas</h2><p>{filter.label}{storeFilter ? ` · ${storeName.get(storeFilter) ?? "loja"}` : " · todas as lojas"}{dayFilter ? ` · vencem em ${formatDay(dayFilter)}` : ""} · até 500{q ? " · busca nesta lista" : ""}</p></div><span className="ob-chip is-on">{items.length}</span></div>
      <form method="get" className="cb-filters" role="search">
        {filter.key !== "abertas" && <input type="hidden" name="filtro" value={filter.key} />}
        {dayFilter && <input type="hidden" name="dia" value={dayFilter} />}
        <div className="ob-search"><Search size={16} aria-hidden="true" /><label className="screen-reader-only" htmlFor="cb-q">Buscar cliente, protocolo ou loja</label><input id="cb-q" name="q" type="search" defaultValue={rawQuery} placeholder="Cliente, protocolo ou loja" /><button className="ob-chip" type="submit">Buscar</button></div>
        <label className="cb-store">Loja<select name="loja" defaultValue={storeFilter}><option value="">Todas</option>{(stores ?? []).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>
      </form>
      <nav className="ob-chips" aria-label="Situação das parcelas">
        {FILTERS.map((item) => <Link key={item.key} className="ob-chip" href={hrefFor(item.key, { pagina: "" })} aria-current={item.key === filter.key ? "page" : undefined}>{item.label} · {summaryError ? "—" : sum(item.key).count}</Link>)}
        {dayFilter && <Link className="ob-chip is-on" href={hrefFor(filter.key, { dia: "" })}>Dia {formatDay(dayFilter)} <X size={13} aria-hidden="true" /><span className="screen-reader-only">Remover filtro de dia</span></Link>}
      </nav>
      {error && <ErrorNote retry>Não foi possível carregar as cobranças.</ErrorNote>}
      {!error && items.length === 0 && <div className="cb-empty"><strong>Nenhuma parcela neste filtro</strong><span>{listed.length === 0 && !dayFilter && !storeFilter ? "Quando uma venda for concluída, as parcelas aparecem aqui com vencimento, boleto e lembretes." : "Mude a situação, o dia ou a loja para ver as outras parcelas."}</span><Link className="ob-btn is-dark" href="/operador/cobrancas">Ver todas em aberto</Link></div>}
      {items.length > 0 && <div className="cb-scroll"><table className="cb-table" aria-label={`Parcelas · ${filter.label}`}><thead><tr><th scope="col">Cliente / protocolo</th><th scope="col">Parcela</th><th scope="col">Vencimento</th><th scope="col">Valor</th><th scope="col">Situação</th><th scope="col">Lembretes</th><th scope="col">Boleto</th><th scope="col">Pagamento</th></tr></thead><tbody>
        {pageItems.map((item) => {
          const sale = sales.get(item.sale_id);
          const display = installmentDisplay(item.status, item.due_on, today);
          const href = typeof item.boleto_url === "string" && item.boleto_url.startsWith("https://") ? item.boleto_url : null;
          const email = notifications.get(`${item.id}:email`);
          const whatsapp = notifications.get(`${item.id}:whatsapp`);
          return <tr key={item.id}>
            <td>{sale ? <Link href={`/operador/solicitacoes/${sale.applicationId}`} className="row-title">{sale.customerName}</Link> : <strong>Cliente</strong>}<small>{sale?.protocol} · {storeName.get(item.store_id) ?? "Loja"} · <Link href={`/crediario/carnes/${item.sale_id}`} className="underline">carnê</Link></small></td>
            <td>{item.installment_number} / {sale?.installmentCount ?? "—"}<small>{sale ? PAYMENT_FREQUENCY_LABELS[sale.paymentFrequency] : "—"}</small></td>
            <td className={display.overdue ? "cb-bad" : ""}>{formatDay(item.due_on)}</td>
            <td className="cb-amount">{formatCents(item.amount_cents)}</td>
            <td><span className={`status-pill ${display.tone}`}>{display.label}</span></td>
            <td><small>E-mail: {email ? NOTIFICATION_LABELS[email] ?? email : "—"}</small><small>WhatsApp: {whatsapp ? NOTIFICATION_LABELS[whatsapp] ?? whatsapp : "—"}</small></td>
            <td className="cb-acts">{href ? <a href={href} target="_blank" rel="noreferrer" className="ob-chip">2ª via do boleto</a> : ["scheduled", "overdue", "failed"].includes(item.status) ? <ModalAction label="Registrar boleto" title="Registrar boleto"><form action={registerInstallmentBoleto} className="boleto-form"><input type="hidden" name="installment_id" value={item.id} /><input type="hidden" name="return_to" value={hrefFor(filter.key)} /><label>Link HTTPS do boleto<input name="boleto_url" type="url" pattern="https://.*" placeholder="https://..." required /></label><label>Linha digitável (opcional)<input name="digitable_line" maxLength={120} inputMode="numeric" /></label><button className="button-primary !min-h-9" type="submit">Salvar boleto</button></form></ModalAction> : "—"}{canFinance && href && !["paid", "cancelled"].includes(item.status) && <ActionMenu><BoletoCorrection kind="installment" id={item.id} url={href} line={item.digitable_line} /></ActionMenu>}</td>
            <td className="cb-acts">{item.status === "paid" ? <div className="grid gap-1"><span className="text-muted">Pago{item.paid_method === "manual" ? " (baixa manual)" : ""}</span>{canFinance && item.paid_method === "manual" && <ReversePaymentForm kind="installment" id={item.id} returnTo={hrefFor(filter.key)} />}</div> : item.status === "cancelled" ? <span className="text-muted">Cancelada</span> : canFinance ? <ManualPaymentForm kind="installment" id={item.id} returnTo={hrefFor(filter.key)} today={today} title={`Parcela ${item.installment_number}${sale ? `/${sale.installmentCount} · ${sale.customerName}` : ""}`} /> : <span className="text-muted">Em aberto</span>}</td>
          </tr>;
        })}
      </tbody></table></div>}
      <ListPagination page={page} count={items.length} pageSize={pageSize} href={pageHref} label="Páginas das parcelas" />
      {listed.length >= 500 && <p className="ob-quiet">A lista mostra as 500 parcelas mais recentes deste filtro e a busca vale só para elas.</p>}
    </section>
    <p className="ob-quiet">Os boletos são emitidos em nome da CredMaisPay. A loja não cobra: ela acompanha as vendas e recebe a antecipação da venda.</p>
  </div>;
}
