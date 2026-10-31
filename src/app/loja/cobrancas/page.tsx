import Link from "next/link";
import { AlertTriangle, CalendarClock, CheckCircle2, Search, WalletCards } from "lucide-react";
import { registerInstallmentBoleto } from "@/app/actions/applications";
import { ErrorNote, FilterChips, Metric } from "@/components/ui";
import { PAYMENT_FREQUENCY_LABELS } from "@/lib/billing/payment-terms";
import { selectByIds } from "@/lib/queries/batch";
import { loadSaleContexts } from "@/lib/queries/billing";
import { requireStore } from "@/lib/store/context";
import { NOTIFICATION_LABELS, formatCents, formatDay, installmentDisplay, todayInBrazil } from "@/lib/ui/labels";

type Installment = { id: string; sale_id: string; installment_number: number; due_on: string; amount_cents: number; status: string; boleto_url: string | null; digitable_line: string | null };

const OPEN = "(paid,cancelled)";
const FILTERS: {
  key: string;
  label: string;
  /** Bucket returned by the billing_summary database function. */
  bucket: "open" | "overdue" | "week" | "no_boleto" | "paid" | "all";
  /** Same filter applied in the database, so the list is never cut by unrelated history. */
  where: { open?: true; overdue?: true; week?: true; status?: string; noBoleto?: true; ascending: boolean };
}[] = [
  { key: "abertas", label: "Em aberto", bucket: "open", where: { open: true, ascending: true } },
  { key: "vencidas", label: "Vencidas", bucket: "overdue", where: { open: true, overdue: true, ascending: true } },
  { key: "semana", label: "Próximos 7 dias", bucket: "week", where: { open: true, week: true, ascending: true } },
  { key: "sem-boleto", label: "Sem boleto", bucket: "no_boleto", where: { status: "scheduled", noBoleto: true, ascending: true } },
  { key: "pagas", label: "Pagas", bucket: "paid", where: { status: "paid", ascending: false } },
  { key: "todas", label: "Todas", bucket: "all", where: { ascending: false } },
];

export default async function StoreBillingPage({ searchParams }: { searchParams: Promise<{ erro?: string; boleto?: string; filtro?: string; q?: string }> }) {
  const { client, storeId } = await requireStore();
  const today = todayInBrazil();
  const week = todayInBrazil(7);
  const params = await searchParams;
  const filter = FILTERS.find((item) => item.key === params.filtro) ?? FILTERS[0];
  const listQuery = () => {
    const where = filter.where;
    let query = client.from("installments").select("id, sale_id, installment_number, due_on, amount_cents, status, boleto_url, digitable_line").eq("store_id", storeId);
    if (where.open) query = query.not("status", "in", OPEN);
    if (where.overdue) query = query.lt("due_on", today);
    if (where.week) query = query.gte("due_on", today).lte("due_on", week);
    if (where.status) query = query.eq("status", where.status);
    if (where.noBoleto) query = query.is("boleto_url", null);
    return query.order("due_on", { ascending: where.ascending }).limit(500);
  };
  const [{ data: summaryRows, error: summaryError }, { data, error: listError }] = await Promise.all([
    // Totals are aggregated in the database (responses are capped at max_rows).
    client.rpc("billing_summary", { p_store_id: storeId }),
    listQuery(),
  ]);
  const error = summaryError ?? listError;
  const summary = new Map(((summaryRows ?? []) as { bucket: string; installment_count: number; amount_cents: number }[])
    .map((row) => [row.bucket, { count: Number(row.installment_count), cents: Number(row.amount_cents) }]));
  const listed = (data ?? []) as Installment[];
  const [sales, { data: jobs }] = await Promise.all([
    loadSaleContexts(client, listed.map((item) => item.sale_id)),
    selectByIds<{ installment_id: string; channel: string; status: string }>(client, "notification_jobs", "installment_id, channel, status", listed.map((item) => item.id), "installment_id"),
  ]);
  const notifications = new Map(jobs.map((job) => [`${job.installment_id}:${job.channel}`, job.status]));

  const rawQuery = (params.q ?? "").trim().slice(0, 100);
  const q = rawQuery.toLocaleLowerCase("pt-BR");
  const items = q ? listed.filter((item) => {
    const sale = sales.get(item.sale_id);
    return sale && (sale.customerName.toLocaleLowerCase("pt-BR").includes(q) || sale.protocol.toLocaleLowerCase("pt-BR").includes(q));
  }) : listed;
  const sum = (key: string) => summary.get(FILTERS.find((item) => item.key === key)!.bucket) ?? { count: 0, cents: 0 };
  const all = { length: sum("todas").count };
  const open = sum("abertas"), overdue = sum("vencidas"), weekly = sum("semana"), paid = sum("pagas");
  const hrefFor = (key: string) => {
    const search = new URLSearchParams();
    if (key !== "abertas") search.set("filtro", key);
    if (rawQuery) search.set("q", rawQuery);
    const value = search.toString();
    return value ? `/loja/cobrancas?${value}` : "/loja/cobrancas";
  };
  const plural = (count: number) => `${count} parcela${count === 1 ? "" : "s"}`;

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Área da loja</p><h1>Cobranças e boletos</h1><p>Acompanhe parcelas, registre boletos emitidos e veja os lembretes programados.</p></div></div>
    {params.boleto && <div className="info-banner">Boleto registrado. O lembrete será enviado no vencimento quando o cron e o canal estiverem configurados.</div>}
    {params.erro && <div className="form-error mb-4">Não foi possível registrar este boleto. Confira o link HTTPS e se a parcela ainda não tem boleto.</div>}

    <section className="metric-grid" aria-label="Resumo das cobranças">
      <Metric label="Em aberto" value={formatCents(open.cents)} note={plural(open.count)} icon={<WalletCards size={16} />} accent href={hrefFor("abertas")} />
      <Metric label="Vencidas" value={formatCents(overdue.cents)} note={plural(overdue.count)} icon={<AlertTriangle size={16} />} href={hrefFor("vencidas")} />
      <Metric label="Próximos 7 dias" value={formatCents(weekly.cents)} note={plural(weekly.count)} icon={<CalendarClock size={16} />} href={hrefFor("semana")} />
      <Metric label="Pagas" value={formatCents(paid.cents)} note={`${plural(paid.count)} · baixa depende do provedor`} icon={<CheckCircle2 size={16} />} href={hrefFor("pagas")} />
    </section>

    <section className="panel">
      <div className="panel-header"><div><h2>Calendário de parcelas</h2><p>{filter.label} · até 500 parcelas{q ? " · busca nesta lista" : ""}</p></div><span className="count-pill">{items.length}</span></div>
      <form method="get" className="search-form" role="search">
        {filter.key !== "abertas" && <input type="hidden" name="filtro" value={filter.key} />}
        <label className="screen-reader-only" htmlFor="billing-search">Buscar por cliente ou protocolo</label>
        <input id="billing-search" name="q" type="search" defaultValue={rawQuery} placeholder="Cliente ou protocolo" />
        <button className="button-secondary" type="submit"><Search size={14} /> Buscar</button>
      </form>
      <FilterChips active={filter.key} items={FILTERS.map((item) => ({ key: item.key, label: item.label, href: hrefFor(item.key), count: sum(item.key).count }))} />
      {error && <ErrorNote>Não foi possível carregar as cobranças.</ErrorNote>}
      {!error && all.length === 0 && <div className="empty-state"><p>Nenhuma venda parcelada foi concluída.</p><Link href="/loja/solicitacoes?status=acao" className="button-secondary mt-3">Ver aprovações a concluir</Link></div>}
      {!error && all.length > 0 && items.length === 0 && <p className="empty-state">Nenhuma parcela neste filtro.</p>}
      {items.length > 0 && <div className="overflow-x-auto px-3 pb-3"><table className="installment-table min-w-[900px]"><thead><tr><th>Cliente / protocolo</th><th>Parcela</th><th>Vencimento</th><th>Valor</th><th>Situação</th><th>Lembretes</th><th>Carnê</th><th>Boleto</th></tr></thead><tbody>
        {items.map((item) => {
          const sale = sales.get(item.sale_id);
          const display = installmentDisplay(item.status, item.due_on, today);
          const href = typeof item.boleto_url === "string" && item.boleto_url.startsWith("https://") ? item.boleto_url : null;
          const email = notifications.get(`${item.id}:email`);
          const whatsapp = notifications.get(`${item.id}:whatsapp`);
          return <tr key={item.id}>
            <td>{sale ? <Link href={`/loja/solicitacoes/${sale.applicationId}`} className="row-title">{sale.customerName}</Link> : <strong>Cliente</strong>}<small className="mt-1 block text-muted">{sale?.protocol}</small></td>
            <td>{item.installment_number} / {sale?.installmentCount ?? "—"}<small className="mt-1 block text-muted">{sale ? PAYMENT_FREQUENCY_LABELS[sale.paymentFrequency] : "—"}</small></td>
            <td className={display.overdue ? "font-semibold text-[var(--bad)]" : ""}>{formatDay(item.due_on)}</td>
            <td className="font-bold">{formatCents(item.amount_cents)}</td>
            <td><span className={`status-pill ${display.tone}`}>{display.label}</span></td>
            <td><small className="block">E-mail: {email ? NOTIFICATION_LABELS[email] ?? email : "—"}</small><small className="mt-1 block">WhatsApp: {whatsapp ? NOTIFICATION_LABELS[whatsapp] ?? whatsapp : "—"}</small></td>
            <td><Link href={`/crediario/carnes/${item.sale_id}`} className="table-link">Abrir carnê</Link></td>
            <td>{href ? <a href={href} target="_blank" rel="noreferrer" className="table-link">Abrir boleto</a> : item.status === "scheduled" ? <details className="boleto-details"><summary className="cursor-pointer font-semibold text-brand">Registrar boleto</summary><form action={registerInstallmentBoleto} className="boleto-form"><input type="hidden" name="installment_id" value={item.id} /><label>Link HTTPS do boleto<input name="boleto_url" type="url" pattern="https://.*" placeholder="https://..." required /></label><label>Linha digitável (opcional)<input name="digitable_line" maxLength={120} inputMode="numeric" /></label><button className="button-primary !min-h-9" type="submit">Salvar boleto</button></form></details> : "—"}</td>
          </tr>;
        })}
      </tbody></table></div>}
    </section>
    <p className="page-footnote">Os boletos são emitidos em nome da CredMaisPay, beneficiária dos pagamentos. A CredMaisPay repassa os valores à loja conforme as parcelas são pagas. O boleto emitido pode ser registrado aqui ou pelo operador; os lembretes por e-mail e WhatsApp saem no vencimento quando os canais estiverem configurados.</p>
  </div>;
}
