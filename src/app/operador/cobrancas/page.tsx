import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import { queryText } from "@/lib/ui/search-params.mjs";
import Link from "next/link";
import { AdminAlert, AdminBadge, AdminEmpty, AdminMetric, AdminMetrics, AdminPanel, AdminScreen, AdminPagination, AdminTable, AdminTool, AdminToolbar, AdminToolSeparator, AdminWorkspace } from "@/components/operator/admin-ui";
import { positivePage } from "@/components/list-pagination";
import { PAYMENT_FREQUENCY_LABELS } from "@/lib/billing/payment-terms";
import { requireOperator } from "@/lib/operator/context";
import { dueDays } from "@/lib/operator/finance-view";
import { operatorCan } from "@/lib/operator/permissions";
import { BILLING_FILTER_LABELS, loadOperatorListFilters } from "@/lib/operator/saved-list-filters";
import { parseUnitId } from "@/lib/store/active-unit.mjs";
import { storeFilterDay } from "@/lib/store/list-filters";
import { selectByIds } from "@/lib/queries/batch";
import { loadSaleContexts } from "@/lib/queries/billing";
import { NOTIFICATION_LABELS, formatCents, formatDay, installmentDisplay, todayInBrazil } from "@/lib/ui/labels";
import { BillingSavedFilters, CorrectInstallmentBoleto, IssueInstallmentBoleto, RecordInstallmentPayment, RegisterManualBoleto, ReverseInstallmentPayment } from "./operator-billing-controls";
import { CollectionProtoTable, type CollectionProtoInstallment, type CollectionProtoRow } from "@/components/op/collection-proto";
import { Bell, FileSpreadsheet, ReceiptText, RefreshCw, Wallet } from "lucide-react";
import "./operator-billing.css";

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
export default async function OperatorBillingPage({ searchParams }: { searchParams: Promise<{ erro?: string; boleto?: string; baixa?: string; filtro?: string; q?: string; loja?: string; dia?: string; pagina?: string; filtro_salvo?: string; abrir?: string }> }) {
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
  const days = dueDays(upcoming ?? [], today, 35);
  const sumDays = (list: typeof days) => ({ count: list.reduce((total, day) => total + day.count, 0), cents: list.reduce((total, day) => total + day.cents, 0) });
  // dd/mm from the ISO day (the long date cut at 5 characters left only "21 de").
  const dayMonth = (key: string) => `${key.slice(8, 10)}/${key.slice(5, 7)}`;
  const weeks = [1, 2, 3, 4].map((index) => ({ label: `${dayMonth(days[index * 7].key)} a ${dayMonth(days[index * 7 + 6].key)}`, ...sumDays(days.slice(index * 7, index * 7 + 7)) }));
  const weekMax = Math.max(1, ...weeks.map((item) => item.cents));
  const weekTotal = sumDays(days.slice(0, 7));
  const protoRows: CollectionProtoRow[] = pageItems.map((item) => { const sale = sales.get(item.sale_id); const late = Math.max(0, Math.floor((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${item.due_on}T12:00:00Z`)) / 86_400_000)); return { sale_id: item.sale_id, application_id: sale?.applicationId ?? "", store_name: storeName.get(item.store_id) ?? "Loja", customer_name: sale?.customerName ?? "Cliente", phone: "", overdue_cents: item.amount_cents, overdue_count: 1, max_days_late: item.status === "paid" || item.status === "cancelled" ? 0 : late, last_contact_at: null, promised_on: null, broken_promise: false }; });
  const protoBySale = new Map<string, CollectionProtoInstallment[]>(pageItems.map((item) => [item.sale_id, [{ id: item.id, sale_id: item.sale_id, installment_number: item.installment_number, due_on: item.due_on, amount_cents: item.amount_cents, boleto_url: item.boleto_url, digitable_line: item.digitable_line, status: item.status, paid_method: item.paid_method }]]));

  return <AdminScreen>
    <div className="screen-head"><AdminToolbar eyebrow="Carteira › Cobrança" title="Parcelas e boletos" subtitle={listError ? "Total indisponível" : `${itemCount} registro(s) · ${filterLabel}`}>
      <AdminTool primary icon={<ReceiptText />} label={summaryError ? "Sem boleto" : `Sem boleto (${noBoleto.count})`} disabled={Boolean(summaryError) || noBoleto.count === 0 || filter.key === "sem-boleto"} href={hrefFor("sem-boleto", { dia: "" }) + "#parcelas"} />
      <AdminTool icon={<FileSpreadsheet />} label="Em lote" href="/operador/cobrancas/lote" />
      <AdminTool icon={<Bell />} label="Avisos automáticos" href="/operador/cobrancas/lembretes" />
      <AdminToolSeparator />
      <AdminTool icon={<Wallet />} label="Financeiro" href="/operador/financeiro" />
      <AdminTool icon={<RefreshCw />} label="Atualizar" href={pageHref(page) + "#parcelas"} />
    </AdminToolbar></div>
    {storesError && <AdminAlert tone="warning">Não foi possível carregar as opções de loja.</AdminAlert>}
    {params.boleto && <AdminAlert tone="success">Boleto registrado. O lembrete sai no vencimento quando os canais estiverem configurados.</AdminAlert>}
    {params.baixa === "desfeita" && <AdminAlert tone="success">Baixa desfeita. O pagamento voltou a ficar em aberto.</AdminAlert>}
    {params.baixa && params.baixa !== "desfeita" && <AdminAlert tone="success">Pagamento registrado. Os lembretes pendentes foram cancelados.</AdminAlert>}
    {params.erro === "permissao" && <AdminAlert tone="danger">Seu perfil não permite esta ação. O financeiro ou um administrador pode continuar.</AdminAlert>}
    {params.erro === "boleto" && <AdminAlert tone="danger">Não foi possível registrar o boleto. Confira o link HTTPS e se a parcela continua sem boleto.</AdminAlert>}
    {params.erro === "baixa" && <AdminAlert tone="danger">Não foi possível dar baixa. Confira a data, o valor e se a parcela continua em aberto.</AdminAlert>}
    {params.erro === "desfazer-repasse" && <AdminAlert tone="danger">Não foi possível desfazer: o pagamento à loja já foi enviado ao banco. Resolva com o financeiro.</AdminAlert>}
    {params.erro === "desfazer-banco" && <AdminAlert tone="danger">Não foi possível desfazer: somente uma baixa manual pode ser estornada. Pagamentos bancários exigem conciliação.</AdminAlert>}
    {params.erro === "desfazer-baixa" && <AdminAlert tone="danger">Não foi possível desfazer a baixa. Informe o motivo e confirme o registro do pagamento.</AdminAlert>}
    <div className="metrics"><AdminMetrics>
      <AdminMetric label="A vencer" value={summaryError ? "—" : toCome} hint={summaryError ? "Resumo indisponível" : formatCents(Math.max(0, open.cents - overdue.cents))} />
      <AdminMetric label="Vencidas" value={summaryError ? "—" : overdue.count} hint={summaryError ? "Resumo indisponível" : formatCents(overdue.cents)} />
      <AdminMetric label="Sem boleto" value={summaryError ? "—" : noBoleto.count} hint="Emissão pendente ou com falha" />
      <AdminMetric label="Pagas" value={summaryError ? "—" : paid.count} hint={summaryError ? "Resumo indisponível" : formatCents(paid.cents)} />
    </AdminMetrics></div>
    <div className="card card-pad"><h2 className="section-title">Filtros salvos</h2><BillingSavedFilters current={savedSelection.toString()} saved={saved} storeNames={storeName} searching={Boolean(rawQuery)} feedback={params.filtro_salvo} /></div>
    <CollectionProtoTable rows={protoRows} bySale={protoBySale} today={today} returnTo={pageHref(page)} openId={params.abrir} canSend={canFinance} whatsappOpen={true} emailReady={true} updatedAmount={(item) => item.amount_cents} reasonLabel={() => filterLabel} tabs={[{ href: "/operador/cobranca-hoje", label: "Hoje" }, { href: "/operador/vencidas", label: "Atrasados e acordos" }, { href: "/operador/cobrancas", label: "Todas as parcelas", count: itemCount, active: true }]} searchValue={rawQuery} />
    <div style={{ display: "none" }}><AdminWorkspace filters={<><AdminPanel title="Filtros">
      <form action="/operador/cobrancas#parcelas" method="get" className="a2-filter-box a2-billing-filters"><input type="hidden" name="filtro" value={filter.key === "cobrar" ? "" : filter.key} />
        <label className="a2-field"><span>Cliente, protocolo ou loja</span><input name="q" defaultValue={rawQuery} maxLength={100} placeholder="Buscar parcelas" /></label>
        <label className="a2-field"><span>Loja</span><select name="loja" defaultValue={storeFilter}><option value="">Todas as lojas</option>{storeFilter && !storeName.has(storeFilter) && <option value={storeFilter}>Loja selecionada</option>}{(stores ?? []).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>
        <label className="a2-field"><span>Vencimento</span><input type="date" name="dia" defaultValue={dayFilter} /></label><div className="a2-filter-actions"><Link className="a2-button is-secondary" href="/operador/cobrancas#parcelas">Limpar</Link><button className="a2-button is-primary" type="submit">Pesquisar</button></div>
      </form>
      </AdminPanel>
      <AdminPanel title="Filtros salvos">
      <BillingSavedFilters current={savedSelection.toString()} saved={saved} storeNames={storeName} searching={Boolean(rawQuery)} feedback={params.filtro_salvo} />
      </AdminPanel></>}>
    <AdminPanel title="Parcelas" description={filterLabel + (storeFilter ? " · " + (storeName.get(storeFilter) ?? "loja") : " · todas as lojas") + (dayFilter ? " · vencem em " + formatDay(dayFilter) : "") + " · " + (listError ? "total indisponível" : itemCount + " registro(s)")}>
      <nav className="a2-billing-tabs" aria-label="Situação das parcelas">{FILTERS.filter((item) => item.key !== "abertas" || item.key === filter.key).map((item) => { const totals = item.bucket ? sum(item.key) : null; return <Link key={item.key} href={hrefFor(item.key) + "#parcelas"} aria-current={item.key === filter.key ? "page" : undefined}>{BILLING_FILTER_LABELS[item.key]}{totals && <span>{summaryError ? "—" : totals.count}</span>}</Link>; })}</nav>
      {listError && <AdminAlert tone="danger">Não foi possível carregar as parcelas.</AdminAlert>}
      {!listError && itemCount === 0 && <AdminEmpty title="Nenhuma parcela neste filtro" description={!rawQuery && !dayFilter && !storeFilter ? "As parcelas aparecem depois que uma venda é concluída." : "Mude a situação, o dia ou a loja para ver outros registros."} action={<Link className="a2-button" href="/operador/cobrancas">Ver parcelas em aberto</Link>} />}
      {pageItems.length > 0 && <AdminTable label={"Parcelas · " + filterLabel}><thead><tr><th>Cliente / protocolo</th><th>Parcela</th><th>Vencimento</th><th>Valor</th><th>Situação</th><th>Boleto e ações</th></tr></thead><tbody>{pageItems.map((item) => {
        const sale = sales.get(item.sale_id);
        const display = installmentDisplay(item.status, item.due_on, today);
        const href = typeof item.boleto_url === "string" && item.boleto_url.startsWith("https://") ? item.boleto_url : null;
        const email = notifications.get(item.id + ":email"), whatsapp = notifications.get(item.id + ":whatsapp");
        const statusTone = display.overdue ? "danger" : item.status === "paid" ? "success" : item.status === "cancelled" ? "neutral" : "info";
        return <tr key={item.id}>
          <td>{sale ? <Link href={"/operador/solicitacoes/" + sale.applicationId} className="a2-billing-customer">{sale.customerName}</Link> : <strong>Cliente</strong>}<small>{sale?.protocol || "Sem protocolo"} · {storeName.get(item.store_id) ?? "Loja"}</small></td>
          <td>{item.installment_number} / {sale?.installmentCount ?? "—"}<small>{sale ? PAYMENT_FREQUENCY_LABELS[sale.paymentFrequency] : "—"}</small></td>
          <td>{formatDay(item.due_on)}</td><td>{formatCents(item.amount_cents)}</td><td><AdminBadge tone={statusTone}>{display.label}</AdminBadge></td>
          <td><div className="a2-billing-actions">{display.overdue && sale ? <Link className="a2-button is-primary" href={"/operador/vencidas?" + new URLSearchParams({ q: sale.protocol, sel: item.id }) + "#parcela-selecionada"}>Cobrar</Link> : href ? <a className="a2-button" href={href} target="_blank" rel="noreferrer">2ª via</a> : canFinance && ["scheduled", "overdue", "failed"].includes(item.status) ? <IssueInstallmentBoleto id={item.id} /> : null}
            <details className="a2-billing-more"><summary className="a2-button">Mais</summary><div>
              <Link className="a2-button" href={"/crediario/carnes/" + item.sale_id}>Abrir carnê</Link>
              {display.overdue && href && <a className="a2-button" href={href} target="_blank" rel="noreferrer">2ª via do boleto</a>}
              {!href && ["scheduled", "overdue", "failed"].includes(item.status) && <RegisterManualBoleto id={item.id} returnTo={pageHref(page)} />}
              {canFinance && href && !["paid", "cancelled"].includes(item.status) && <CorrectInstallmentBoleto id={item.id} url={href} line={item.digitable_line} />}
              {canFinance && item.status === "paid" && item.paid_method === "manual" && <ReverseInstallmentPayment id={item.id} returnTo={pageHref(page)} />}
              {canFinance && item.status !== "paid" && item.status !== "cancelled" && <RecordInstallmentPayment id={item.id} returnTo={pageHref(page)} today={today} title={"Parcela " + item.installment_number + (sale ? "/" + sale.installmentCount + " · " + sale.customerName : "")} />}
              {jobsError ? <p className="a2-billing-notices">Lembretes do vencimento indisponíveis.</p> : <div className="a2-billing-notices"><strong>Lembretes do vencimento</strong><span>E-mail · {email ? NOTIFICATION_LABELS[email] ?? email : "sem registro"}</span><span>WhatsApp · {whatsapp ? NOTIFICATION_LABELS[whatsapp] ?? whatsapp : "sem registro"}</span></div>}
            </div></details>
          </div></td>
        </tr>;
      })}</tbody><tfoot><tr><td colSpan={3}>Total da página ({pageItems.length} parcela(s))</td><td>{formatCents(pageItems.reduce((total, item) => total + item.amount_cents, 0))}</td><td colSpan={2} /></tr></tfoot></AdminTable>}
      {!listError && <AdminPagination page={page} count={itemCount} pageSize={pageSize} href={(target) => pageHref(target) + "#parcelas"} label="Páginas das parcelas" />}
    </AdminPanel>
    </AdminWorkspace></div>
    <details className="card card-pad a2-billing-agenda" open={Boolean(dayFilter)}><summary>Agenda de vencimentos e resumo</summary><div className="a2-billing-agenda-layout">
      <AdminPanel className="card card-pad" title="Próximos sete dias" description={(storeFilter ? storeName.get(storeFilter) ?? "Loja" : "Todas as lojas") + " · selecione um dia para filtrar parcelas"}>{upcomingError ? <AdminAlert tone="warning">Não foi possível carregar a agenda.</AdminAlert> : <>
        <p className="a2-billing-total"><strong>{formatCents(weekTotal.cents)}</strong><span>a receber em {plural(weekTotal.count)}</span></p>
        <ol className="a2-billing-week">{days.slice(0, 7).map((day, index) => <li key={day.key}><Link href={hrefFor(filter.key, { dia: dayFilter === day.key ? "" : day.key }) + "#parcelas"} aria-current={dayFilter === day.key ? "date" : undefined} className={(index === 0 ? "is-today " : "") + (dayFilter === day.key ? "is-picked" : "")}><small>{index === 0 ? "hoje" : WEEKDAYS[new Date(day.key + "T12:00:00Z").getUTCDay()]}</small><strong>{day.key.slice(8, 10)}</strong><span>{day.count ? formatCents(day.cents) : "—"}</span></Link></li>)}</ol>
        <ul className="a2-billing-weeks" aria-label="Semanas seguintes">{weeks.map((item) => <li key={item.label}><span>{item.label}</span><strong>{item.count} · {formatCents(item.cents)}</strong><i><b style={{ width: item.cents / weekMax * 100 + "%" }} /></i></li>)}</ul>
      </>}</AdminPanel>
      <div className="a2-billing-summary"><AdminPanel className="card card-pad" title="Ciclo das parcelas"><dl><div><dt>A vencer</dt><dd>{summaryError ? "—" : toCome + " · " + formatCents(Math.max(0, open.cents - overdue.cents))}</dd></div><div><dt>Vencidas</dt><dd>{summaryError ? "—" : overdue.count + " · " + formatCents(overdue.cents)}</dd></div><div><dt>Pagas</dt><dd>{summaryError ? "—" : paid.count + " · " + formatCents(paid.cents)}</dd></div></dl></AdminPanel>
        <AdminPanel className="card card-pad" title="Carnê automático" description="Boletos emitidos depois do aceite do contrato."><strong className="a2-billing-unissued">{summaryError ? "—" : noBoleto.count}</strong><p>{summaryError ? "Consulta indisponível." : noBoleto.count ? "Parcela(s) sem boleto: emissão pendente ou com falha." : "Todas as parcelas em aberto têm boleto."}</p></AdminPanel>
        <p className="a2-billing-note">Use o registro manual quando um boleto tiver sido emitido fora do sistema. A CredCompras emite o carnê após o aceite.</p>
      </div>
    </div></details>
    <nav className="a2-billing-tools" aria-label="Outras ferramentas de cobrança"><Link href="/operador/cobranca-hoje">Cobrança de hoje</Link><Link href="/operador/cobrancas/lote">Baixas e boletos em lote</Link><Link href="/operador/cobrancas/lembretes">Avisos automáticos</Link></nav>
  </AdminScreen>;
}
