import { TableScroll } from "@/components/ui/data-table";
import { PendingSubmit } from "@/components/pending-submit";
import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import { queryText } from "@/lib/ui/search-params.mjs";
import Link from "next/link";
import { ListToolbar } from "@/components/ui/list-toolbar";
import { FinanceTools } from "@/components/finance-workspace";
import { ActionMenu } from "@/components/action-menu";
import { AsaasBoletoForm } from "@/components/billing/asaas-boleto-form";
import { BoletoCorrection } from "@/components/billing/boleto-correction";
import { registerInstallmentBoleto } from "@/app/actions/applications";
import { ManualPaymentForm } from "@/components/billing/manual-payment-form";
import { ReversalNotice, ReversePaymentForm } from "@/components/billing/reverse-payment-form";
import { ErrorNote } from "@/components/ui";
import { CountUp } from "@/components/operator/count-up";
import { ListPagination, positivePage } from "@/components/list-pagination";
import { PAYMENT_FREQUENCY_LABELS } from "@/lib/billing/payment-terms";
import { requireOperator } from "@/lib/operator/context";
import { dueDays } from "@/lib/operator/finance-view";
import { operatorCan } from "@/lib/operator/permissions";
import { OperatorListSavedFilters } from "@/components/operator/list-saved-filters";
import { BILLING_FILTER_LABELS, loadOperatorListFilters } from "@/lib/operator/saved-list-filters";
import { parseUnitId } from "@/lib/store/active-unit.mjs";
import { storeFilterDay } from "@/lib/store/list-filters";
import { selectByIds } from "@/lib/queries/batch";
import { loadSaleContexts } from "@/lib/queries/billing";
import { NOTIFICATION_LABELS, formatCents, formatDay, installmentDisplay, todayInBrazil } from "@/lib/ui/labels";
import "./cobrancas.css";

type Installment = { id: string; store_id: string; sale_id: string; installment_number: number; due_on: string; amount_cents: number; status: string; boleto_url: string | null; digitable_line: string | null; paid_method: string | null };

const FILTERS: {
  key: keyof typeof BILLING_FILTER_LABELS;
  /** Bucket returned by the billing_summary database function (the list-only views have none). */
  bucket?: "open" | "overdue" | "week" | "no_boleto" | "paid" | "all";
}[] = [
  { key: "cobrar" },
  { key: "vencidas", bucket: "overdue" },
  { key: "semana", bucket: "week" },
  { key: "futuras" },
  { key: "sem-boleto", bucket: "no_boleto" },
  { key: "pagas", bucket: "paid" },
  { key: "todas", bucket: "all" },
  // Kept for saved filters and old links; shown as a tab only while selected.
  { key: "abertas", bucket: "open" },
];
const WEEKDAYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

/** Find installments across stores and consult the due-date agenda when needed. */
export default async function OperatorBillingPage({ searchParams }: { searchParams: Promise<{ erro?: string; boleto?: string; baixa?: string; filtro?: string; q?: string; loja?: string; dia?: string; pagina?: string; filtro_salvo?: string }> }) {
  const { client, membership, user } = await requireOperator();
  const canFinance = operatorCan(membership.operator_role, "finance");
  const today = todayInBrazil();
  const params = await searchParams;
  const storeFilter = parseUnitId(params.loja) ?? "";
  const dayFilter = storeFilterDay(params.dia);
  const filter = FILTERS.find((item) => item.key === params.filtro) ?? FILTERS[0];
  const filterLabel = BILLING_FILTER_LABELS[filter.key];
  const savedSelection = new URLSearchParams({ filtro: filter.key });
  if (storeFilter) savedSelection.set("loja", storeFilter);
  if (dayFilter) savedSelection.set("dia", dayFilter);
  const rawQuery = queryText(params.q);
  const requestedPage = positivePage(params.pagina);
  const pageSize = 50;
  const [{ data: summaryRows, error: summaryError }, { data: installmentPage, error: listError }, { data: stores, error: storesError }, saved, { data: upcoming, error: upcomingError }] = await Promise.all([
    // Totals are aggregated in the database (responses are capped at max_rows).
    client.rpc("billing_summary", { p_store_id: storeFilter || null }),
    client.rpc("operator_billing_installment_page", {
      p_today: today, p_store_id: storeFilter || null, p_day: dayFilter || null,
      p_filter: filter.key, p_query: rawQuery, p_page: requestedPage,
    }),
    loadOperatorStoreOptions(client),
    loadOperatorListFilters(client, "cobrancas", user.id),
    client.rpc("operator_billing_agenda", { p_from: today, p_store_id: storeFilter || null }),
  ]);
  const summary = new Map(((summaryRows ?? []) as { bucket: string; installment_count: number; amount_cents: number }[])
    .map((row) => [row.bucket, { count: Number(row.installment_count), cents: Number(row.amount_cents) }]));
  const pageItems = (installmentPage?.rows ?? []) as Installment[];
  const itemCount = Number(installmentPage?.total ?? 0);
  const page = Number(installmentPage?.page ?? requestedPage);
  const storeName = new Map((stores ?? []).map((store) => [store.id, store.name as string]));
  const [sales, { data: jobs, error: jobsError }] = await Promise.all([
    loadSaleContexts(client, pageItems.map((item) => item.sale_id)),
    selectByIds<{ installment_id: string; channel: string; status: string; reminder_kind: string }>(client, "notification_jobs", "installment_id, channel, status, reminder_kind", pageItems.map((item) => item.id), "installment_id"),
  ]);
  const notifications = new Map(jobs.filter((job) => job.reminder_kind === "due").map((job) => [`${job.installment_id}:${job.channel}`, job.status]));

  const sum = (key: string) => summary.get(FILTERS.find((item) => item.key === key)!.bucket!) ?? { count: 0, cents: 0 };
  const hrefFor = (key: string, extra: Record<string, string> = {}) => {
    const search = new URLSearchParams();
    if (key !== "cobrar") search.set("filtro", key);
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
  const days = dueDays(upcoming ?? [], today, 35);
  const sumDays = (list: typeof days) => ({ count: list.reduce((total, day) => total + day.count, 0), cents: list.reduce((total, day) => total + day.cents, 0) });
  // dd/mm from the ISO day (the long date cut at 5 characters left only "21 de").
  const dayMonth = (key: string) => `${key.slice(8, 10)}/${key.slice(5, 7)}`;
  const weeks = [1, 2, 3, 4].map((index) => ({ label: `${dayMonth(days[index * 7].key)} a ${dayMonth(days[index * 7 + 6].key)}`, ...sumDays(days.slice(index * 7, index * 7 + 7)) }));
  const weekMax = Math.max(1, ...weeks.map((item) => item.cents));
  const weekTotal = sumDays(days.slice(0, 7));
  const dayMax = Math.max(1, ...days.slice(0, 7).map((day) => day.cents));

  return <div className="page-content ob-page cb-page">
    {storesError && <ErrorNote retry>Não foi possível carregar as opções de loja.</ErrorNote>}
    <header className="ob-hello">
      <h1>Parcelas e boletos</h1>
      <div className="ob-acts"><Link className="ob-btn" href="/operador/financeiro">Financeiro</Link>
        {!summaryError && noBoleto.count > 0 && filter.key !== "sem-boleto" && <Link className="ob-btn" href={hrefFor("sem-boleto", { dia: "" }) + "#parcelas"}>Ver parcelas sem boleto</Link>}
      </div>
    </header>
    {params.boleto && <div className="info-banner">Boleto registrado. O lembrete sai no vencimento quando os canais estiverem configurados.</div>}
    <ReversalNotice baixa={params.baixa} erro={params.erro} />
    {params.erro === "permissao" && <ErrorNote>Só o financeiro ou um administrador faz esta ação.</ErrorNote>}
    {params.baixa && params.baixa !== "desfeita" && <div className="info-banner">Pagamento registrado. Os lembretes pendentes foram cancelados.</div>}
    {params.erro === "boleto" && <ErrorNote>Não foi possível registrar o boleto. Confira o link HTTPS e se a parcela ainda não tem boleto.</ErrorNote>}
    {params.erro === "baixa" && <ErrorNote>Não foi possível dar baixa. Confira a data (até hoje), se a parcela ainda está em aberto e o valor: ele não pode passar da parcela com multa e juros da data.</ErrorNote>}

    <section id="parcelas" className="ob-card" aria-labelledby="cb-list-title">
      <div className="ob-head"><div><h2 id="cb-list-title">Parcelas</h2><p>{filterLabel}{storeFilter ? ` · ${storeName.get(storeFilter) ?? "loja"}` : " · todas as lojas"}{dayFilter ? ` · vencem em ${formatDay(dayFilter)}` : ""}</p></div><span className="ob-chip is-on">{listError ? "—" : itemCount}</span></div>
      <ListToolbar action="/operador/cobrancas#parcelas" label="Filtrar parcelas" hidden={{ filtro: filter.key === "cobrar" ? "" : filter.key }}
        search={{ name: "q", value: rawQuery, placeholder: "Cliente, protocolo ou loja" }}
        filterCount={[storeFilter, dayFilter].filter(Boolean).length}
        filters={<>
          <label>Loja<select name="loja" defaultValue={storeFilter}><option value="">Todas as lojas</option>{storeFilter && !storeName.has(storeFilter) && <option value={storeFilter}>Loja selecionada</option>}{(stores ?? []).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>
          <label>Vence no dia<input type="date" name="dia" defaultValue={dayFilter} /></label>
        </>}
        active={[
          ...(rawQuery ? [{ label: `Busca: ${rawQuery}`, removeHref: `${hrefFor(filter.key, { q: "" })}#parcelas` }] : []),
          ...(storeFilter ? [{ label: `Loja: ${storeName.get(storeFilter) ?? "selecionada"}`, removeHref: `${hrefFor(filter.key, { loja: "" })}#parcelas` }] : []),
          ...(dayFilter ? [{ label: `Vence em ${formatDay(dayFilter)}`, removeHref: `${hrefFor(filter.key, { dia: "" })}#parcelas` }] : []),
        ]}
        clearHref={dayFilter || rawQuery || storeFilter || filter.key !== "cobrar" ? "/operador/cobrancas#parcelas" : undefined}
        tabs={FILTERS.filter((item) => item.key !== "abertas" || item.key === filter.key).map((item) => ({ label: BILLING_FILTER_LABELS[item.key], href: `${hrefFor(item.key)}#parcelas`, current: item.key === filter.key }))} tabsLabel="Situação" />
      <OperatorListSavedFilters scope="cobrancas" current={savedSelection.toString()} saved={saved} storeNames={storeName} searching={Boolean(rawQuery)} feedback={params.filtro_salvo} />
      {listError && <ErrorNote retry>Não foi possível carregar as parcelas.</ErrorNote>}
      {!listError && itemCount === 0 && <div className="cb-empty"><strong>Nenhuma parcela neste filtro</strong><span>{!rawQuery && !dayFilter && !storeFilter ? "Quando uma venda for concluída, as parcelas aparecem aqui com vencimento, boleto e lembretes." : "Mude a situação, o dia ou a loja para ver as outras parcelas."}</span><Link className="ob-btn is-dark" href="/operador/cobrancas">Ver todas em aberto</Link></div>}
      {pageItems.length > 0 && <TableScroll label={`Parcelas · ${filterLabel}`} className="cb-scroll"><table className="cb-table" role="table" aria-label={`Parcelas · ${filterLabel}`}><thead><tr><th scope="col">Cliente / protocolo</th><th scope="col">Parcela</th><th scope="col">Vencimento</th><th scope="col">Valor</th><th scope="col">Situação</th><th scope="col">Boleto e ações</th></tr></thead><tbody>
        {pageItems.map((item) => {
          const sale = sales.get(item.sale_id);
          const display = installmentDisplay(item.status, item.due_on, today);
          const href = typeof item.boleto_url === "string" && item.boleto_url.startsWith("https://") ? item.boleto_url : null;
          const email = notifications.get(`${item.id}:email`);
          const whatsapp = notifications.get(`${item.id}:whatsapp`);
          return <tr key={item.id}>
            <td>{sale ? <Link href={`/operador/solicitacoes/${sale.applicationId}`} className="row-title">{sale.customerName}</Link> : <strong>Cliente</strong>}<small>{sale?.protocol} · {storeName.get(item.store_id) ?? "Loja"}</small></td>
            <td><span className="cb-mobile-label" aria-hidden>Parcela</span>{item.installment_number} / {sale?.installmentCount ?? "—"}<small>{sale ? PAYMENT_FREQUENCY_LABELS[sale.paymentFrequency] : "—"}</small></td>
            <td className={display.overdue ? "cb-bad" : ""}><span className="cb-mobile-label" aria-hidden>Vencimento</span>{formatDay(item.due_on)}</td>
            <td className="cb-amount"><span className="cb-mobile-label" aria-hidden>Valor</span>{formatCents(item.amount_cents)}</td>
            <td><span className={`status-pill ${display.tone}`}>{display.label}</span></td>
            <td className="cb-acts"><div className="ob-acts">
              {display.overdue && sale ? <Link className="ob-chip is-on" href={`/operador/vencidas?${new URLSearchParams({ q: sale.protocol, sel: item.id })}#parcela-selecionada`}>Cobrar</Link> : href ? <a href={href} target="_blank" rel="noreferrer" className="ob-chip">2ª via do boleto</a> : canFinance && ["scheduled", "overdue", "failed"].includes(item.status) ? <AsaasBoletoForm kind="installment" id={item.id} /> : null}
              <ActionMenu label="Mais ações" title="Opções da parcela">
                <Link className="button-secondary" href={'/crediario/carnes/' + item.sale_id}>Abrir carnê</Link>
                {display.overdue && href && <a className="button-secondary" href={href} target="_blank" rel="noreferrer">2ª via do boleto</a>}
                {!href && ["scheduled", "overdue", "failed"].includes(item.status) && <details><summary className="disclosure-button">Registrar boleto emitido fora do sistema</summary><form action={registerInstallmentBoleto} className="boleto-form"><input type="hidden" name="installment_id" value={item.id} /><input type="hidden" name="return_to" value={pageHref(page)} /><label>Link HTTPS do boleto<input name="boleto_url" type="url" pattern="https://.*" placeholder="https://..." required /></label><label>Linha digitável (opcional)<input name="digitable_line" maxLength={120} inputMode="numeric" /></label><PendingSubmit className="button-primary !min-h-9">Salvar boleto</PendingSubmit></form></details>}
                {canFinance && href && !["paid", "cancelled"].includes(item.status) && <BoletoCorrection kind="installment" id={item.id} url={href} line={item.digitable_line} />}
                {canFinance && (item.status === "paid"
                  ? item.paid_method === "manual" && <ReversePaymentForm kind="installment" id={item.id} returnTo={pageHref(page)} />
                  : item.status !== "cancelled" && <ManualPaymentForm kind="installment" id={item.id} returnTo={pageHref(page)} today={today} title={"Parcela " + item.installment_number + (sale ? "/" + sale.installmentCount + " · " + sale.customerName : "")} />)}
                {jobsError ? <p className="cb-reminder-status">Lembretes do vencimento indisponíveis.</p> : <div className="cb-reminder-status">
                  <strong>Lembretes do vencimento</strong>
                  <p>E-mail {email ? NOTIFICATION_LABELS[email] ?? email : "sem registro"}</p>
                  <p>WhatsApp {whatsapp ? NOTIFICATION_LABELS[whatsapp] ?? whatsapp : "sem registro"}</p>
                </div>}
              </ActionMenu>
            </div></td>
          </tr>;
        })}
      </tbody></table></TableScroll>}
      {!listError && <ListPagination page={page} count={itemCount} pageSize={pageSize} href={target => pageHref(target) + "#parcelas"} label="Páginas das parcelas" />}
    </section>
    <details className="ob-card ob-fold" open={Boolean(dayFilter)}>
      <summary className="disclosure-button">Agenda de vencimentos e resumo</summary>
      <div className="ob-fold-content">
        <div className="cb-agenda">
          <section className="ob-card ob-dark" aria-labelledby="cb-week-title">
            <div className="ob-head"><div><h2 id="cb-week-title">Agenda de vencimentos</h2><p>{storeFilter ? storeName.get(storeFilter) ?? "Loja" : "Todas as lojas"} · próximos 7 dias · toque num dia para ver as parcelas</p></div></div>
            {upcomingError ? <ErrorNote retry>Não foi possível carregar a agenda.</ErrorNote> : <>
              <div className="cb-week-total"><strong className="ob-big"><CountUp value={weekTotal.cents} format="brl" /></strong><small>a receber em {plural(weekTotal.count)} nos próximos 7 dias</small></div>
              <ol className="cb-week">{days.slice(0, 7).map((day, index) => <li key={day.key}><Link href={hrefFor(filter.key, { dia: dayFilter === day.key ? "" : day.key }) + "#parcelas"} className={`${index === 0 ? "is-today" : ""}${dayFilter === day.key ? " is-picked" : ""}`} aria-current={dayFilter === day.key ? "true" : undefined} aria-label={`${formatDay(day.key)}: ${formatCents(day.cents)} em ${plural(day.count)}`}>
                <small>{index === 0 ? "hoje" : WEEKDAYS[new Date(`${day.key}T12:00:00Z`).getUTCDay()]}</small><b>{day.key.slice(8, 10)}</b>
                <i aria-hidden="true"><u className="om-grow-y" style={{ height: `${day.cents ? Math.max(8, day.cents / dayMax * 100) : 0}%` }} /></i>
                <span>{day.count ? formatCents(day.cents) : "—"}</span>
              </Link></li>)}</ol>
              <ul className="ob-bars cb-weeks" aria-label="Semanas seguintes">{weeks.map((item) => <li key={item.label}><div><span>{item.label}</span><span className="ob-track"><i className="om-grow" style={{ width: `${item.cents / weekMax * 100}%` }} /></span><b>{item.count}</b></div></li>)}</ul>
            </>}
          </section>
          <div className="cb-side">
            <section className="ob-card"><div className="ob-head"><div><h2>Ciclo das parcelas</h2><p>{storeFilter ? storeName.get(storeFilter) ?? "Loja" : "Todas as lojas"}</p></div></div>
              <ul className="ob-bars">
                <li><Link href={hrefFor("abertas", { dia: "" }) + "#parcelas"}><span>A vencer</span><span className="ob-track"><i className="om-grow" style={{ width: `${toCome / cycleMax * 100}%` }} /></span><b>{summaryError ? "—" : toCome}</b></Link></li>
                <li><Link href={hrefFor("vencidas", { dia: "" }) + "#parcelas"}><span className="cb-bad">Vencidas</span><span className="ob-track"><i className="om-grow cb-bad-fill" style={{ width: `${overdue.count / cycleMax * 100}%` }} /></span><b>{summaryError ? "—" : overdue.count}</b></Link></li>
                <li><Link href={hrefFor("pagas", { dia: "" }) + "#parcelas"}><span>Pagas</span><span className="ob-track"><i className="om-grow" style={{ width: `${paid.count / cycleMax * 100}%` }} /></span><b>{summaryError ? "—" : paid.count}</b></Link></li>
              </ul>
              <p className="ob-quiet">{summaryError ? "Resumo indisponível agora." : `Em atraso: ${formatCents(overdue.cents)} em ${plural(overdue.count)}.`}</p>
            </section>
            <section className="ob-card cb-carnet"><div className="ob-head"><div><h2>Carnê automático</h2><p>Boleto de cada parcela, depois do aceite</p></div></div>
              <strong className={`ob-big${noBoleto.count ? " cb-bad" : ""}`}>{summaryError ? "—" : noBoleto.count}</strong>
              <p className="ob-label">{summaryError ? "Consulta indisponível." : noBoleto.count ? "parcela(s) sem boleto: emissão pendente ou com falha" : "Todas as parcelas em aberto têm boleto."}</p>

            </section>
          </div>
        </div>
        <p className="ob-quiet">A CredMaisPay emite o carnê após o aceite do contrato. Use o registro manual do boleto quando a emissão falhar.</p>
      </div>
    </details>
    <FinanceTools title="Ferramentas de cobrança" items={[
      { label: "Cobrança de hoje", description: "Trabalhe a fila de contatos e pedidos de acordo.", href: "/operador/cobranca-hoje" },
      { label: "Baixas e boletos em lote", description: "Baixe o modelo e confira o efeito da planilha antes de aplicar.", href: "/operador/cobrancas/lote" },
      { label: "Avisos automáticos", description: "Consulte a fila, canais e falhas dos lembretes.", href: "/operador/cobrancas/lembretes" },
    ]} />
  </div>;
}
