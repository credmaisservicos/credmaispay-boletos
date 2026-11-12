import { queryText } from "@/lib/ui/search-params.mjs";
import Link from "next/link";
import { lateChargesCents, percentText, readCollectionPolicy } from "@/lib/billing/late-charges";
import { Search } from "lucide-react";
import { ManualPaymentForm } from "@/components/billing/manual-payment-form";
import { writeOffInstallment } from "@/app/actions/compliance";
import { CancelForm } from "@/components/cancel-form";
import { CollectionContactForm, contactSummary, isOpenPromise, PromiseActions, type CollectionContact } from "@/components/billing/collection-contact";
import { reverseWriteOff } from "@/app/actions/operator-edits";
import { ConfirmAction } from "@/components/confirm-action";
import { operatorCan } from "@/lib/operator/permissions";
import { RankBars } from "@/components/charts";
import { ErrorNote, FilterChips } from "@/components/ui";
import { ListPagination, positivePage } from "@/components/list-pagination";
import { requireOperator } from "@/lib/operator/context";
import { selectAllPages, selectByIds } from "@/lib/queries/batch";
import { loadSaleContexts } from "@/lib/queries/billing";
import { addDays } from "@/lib/ui/dates";
import { formatCents, formatDay, todayInBrazil } from "@/lib/ui/labels";

const BUCKETS = [
  { key: "todas", label: "Todas", min: 1, max: Infinity },
  { key: "ate-7", label: "1 a 7 dias", min: 1, max: 7 },
  { key: "8-30", label: "8 a 30 dias", min: 8, max: 30 },
  { key: "mais-30", label: "Mais de 30 dias", min: 31, max: Infinity },
] as const;

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);

export default async function OperatorOverduePage({ searchParams }: { searchParams: Promise<{ faixa?: string; q?: string; baixa?: string; erro?: string; contato?: string; perda?: string; promessa?: string; pagina?: string }> }) {
  const { client, membership } = await requireOperator();
  const canFinance = operatorCan(membership.operator_role ?? "admin", "finance");
  const params = await searchParams;
  const today = todayInBrazil();
  const [{ data, error }, { data: summaryRows }, { data: settings }, { data: agreementOverdue }] = await Promise.all([
    // Read in pages of 1000 (the API cap), oldest first, up to 5,000 overdue installments.
    selectAllPages<{ id: string; store_id: string; sale_id: string; installment_number: number; due_on: string; amount_cents: number; status: string; boleto_url: string | null; written_off_at: string | null }>((from, to) => client.from("installments")
      .select("id, store_id, sale_id, installment_number, due_on, amount_cents, status, boleto_url, written_off_at")
      .not("status", "in", "(paid,cancelled)").lt("due_on", today)
      .order("due_on", { ascending: true }).order("id").range(from, to), 5000),
    // Total across all stores, aggregated in the database (the list itself is capped).
    client.rpc("billing_summary", { p_store_id: null }),
    client.from("platform_settings").select("late_fee_bps, late_interest_monthly_bps, overdue_reminder_days").eq("singleton", true).maybeSingle(),
    client.from("agreement_installments").select("id, agreement_id, store_id, number, is_entry, due_on, amount_cents, boleto_url")
      .eq("status", "open").lt("due_on", today).order("due_on", { ascending: true }).limit(500),
  ]);
  const { data: overdueAgreements } = await selectByIds<{ id: string; sale_id: string; status: string }>(client, "agreements", "id, sale_id, status", [...new Set((agreementOverdue ?? []).map((item) => item.agreement_id))]);
  const agreementById = new Map(overdueAgreements.filter((row) => row.status === "active").map((row) => [row.id, row]));
  const agreementLate = (agreementOverdue ?? []).filter((item) => agreementById.has(item.agreement_id));
  const agreementSales = await loadSaleContexts(client, [...new Set(agreementLate.map((item) => agreementById.get(item.agreement_id)!.sale_id))]);
  const policy = readCollectionPolicy(settings);
  const reminderDays = ((settings?.overdue_reminder_days ?? [3, 7]) as number[]).slice(0, 5);
  const overdueSummary = ((summaryRows ?? []) as { bucket: string; installment_count: number; amount_cents: number }[]).find((row) => row.bucket === "overdue");
  const overdue = data ?? [];
  const sales = await loadSaleContexts(client, overdue.map((item) => item.sale_id));
  const [{ data: stores }, { data: customers }, { data: jobs }, { data: contacts }] = await Promise.all([
    selectByIds<{ id: string; name: string }>(client, "stores", "id, name", overdue.map((item) => item.store_id)),
    selectByIds<{ id: string; phone: string; email: string }>(client, "customers", "id, phone, email", [...sales.values()].flatMap((sale) => sale.customerId ? [sale.customerId] : [])),
    selectByIds<{ installment_id: string; reminder_kind: string; status: string }>(client, "notification_jobs", "installment_id, reminder_kind, status", overdue.map((item) => item.id), "installment_id"),
    selectByIds<CollectionContact>(client, "collection_contacts", "id, sale_id, installment_id, channel, outcome, promised_on, note, created_at, promise_status", overdue.map((item) => item.sale_id), "sale_id"),
  ]);
  // Latest manual collection contact per sale (queue column and the "promises due" metric).
  const lastContact = new Map<string, CollectionContact>();
  for (const contact of [...contacts].sort((a, b) => b.created_at.localeCompare(a.created_at))) if (!lastContact.has(contact.sale_id)) lastContact.set(contact.sale_id, contact);
  const storeName = new Map(stores.map((store) => [store.id, store.name]));
  const customerById = new Map(customers.map((customer) => [customer.id, customer]));
  const sentLate = new Set(jobs.filter((job) => job.reminder_kind !== "due" && job.status === "sent").map((job) => `${job.installment_id}:${job.reminder_kind}`));

  const rawQuery = queryText(params.q);
  const q = rawQuery.toLocaleLowerCase("pt-BR");
  const rows = overdue.map((item) => ({ item, sale: sales.get(item.sale_id), late: daysBetween(item.due_on, today) }));
  const searched = q ? rows.filter(({ item, sale }) => [sale?.customerName, sale?.protocol, storeName.get(item.store_id)].some((value) => value?.toLocaleLowerCase("pt-BR").includes(q))) : rows;
  const bucket = BUCKETS.find((item) => item.key === params.faixa) ?? BUCKETS[0];
  const visible = searched.filter((row) => row.late >= bucket.min && row.late <= bucket.max);
  const pageSize = 50;
  const page = Math.min(positivePage(params.pagina), Math.max(1, Math.ceil(visible.length / pageSize)));
  const pageRows = visible.slice((page - 1) * pageSize, page * pageSize);
  const totalCents = overdueSummary ? Number(overdueSummary.amount_cents) : rows.reduce((sum, row) => sum + row.item.amount_cents, 0);
  const totalCount = overdueSummary ? Number(overdueSummary.installment_count) : rows.length;
  const promisesDue = [...new Set(rows.map((row) => row.item.sale_id))].filter((saleId) => { const contact = lastContact.get(saleId); return contact && isOpenPromise(contact) && contact.promised_on! <= today; }).length;
  // Today's agenda: the latest contact of each overdue sale is a promise or a callback due today or earlier.
  const agenda = [...lastContact.values()].filter((contact) => isOpenPromise(contact) && contact.promised_on! <= today)
    .map((contact) => ({ contact, sale: sales.get(contact.sale_id) })).sort((a, b) => a.contact.promised_on!.localeCompare(b.contact.promised_on!));
  const noContact = new Set(rows.filter((row) => !lastContact.has(row.item.sale_id)).map((row) => row.item.sale_id)).size;
  const customersLate = new Set(rows.map((row) => row.sale?.customerId).filter(Boolean)).size;
  const hrefFor = (key: string) => {
    const search = new URLSearchParams();
    if (key !== "todas") search.set("faixa", key);
    if (rawQuery) search.set("q", rawQuery);
    const value = search.toString();
    return value ? `/operador/vencidas?${value}` : "/operador/vencidas";
  };
  const aging = [["1 a 7 dias", 1, 7, "ate-7"], ["8 a 15 dias", 8, 15, "8-30"], ["16 a 30 dias", 16, 30, "8-30"], ["31 a 60 dias", 31, 60, "mais-30"], ["61 a 90 dias", 61, 90, "mais-30"], ["mais de 90 dias", 91, Infinity, "mais-30"]].map(([label, min, max, bucketKey], index) => {
    const inRange = rows.filter((row) => row.late >= Number(min) && row.late <= Number(max));
    return { label: String(label), bucket: String(bucketKey), cents: inRange.reduce((sum, row) => sum + row.item.amount_cents, 0), count: inRange.length, tone: index < 2 ? "is-mild" : index < 4 ? "is-mid" : "is-severe" };
  });
  const agingMax = Math.max(0, ...aging.map((range) => range.cents));
  const pageHref = (target: number) => { const base = hrefFor(bucket.key); return target > 1 ? `${base}${base.includes("?") ? "&" : "?"}pagina=${target}` : base; };

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Cobrança e financeiro</p><h1>Parcelas vencidas</h1><p>Cobrança de todas as lojas. Lembretes automáticos no vencimento e com {reminderDays.join(", ") || "—"} dia(s) de atraso; valor atualizado com multa de {percentText(policy.lateFeeBps)} e juros de {percentText(policy.lateInterestMonthlyBps)} ao mês.</p></div>{canFinance && <a className="button-secondary" href="/operador/vencidas/exportar">Exportar CSV</a>}</div>
    {params.baixa && <div className="info-banner">Pagamento registrado. A parcela saiu da lista.</div>}
    {params.contato && <div className="info-banner" role="status">Contato de cobrança registrado no histórico da venda.</div>}
    {params.erro === "contato" && <div className="form-error mb-4" role="alert">Não foi possível registrar o contato. Em “Prometeu pagar” e “Pediu retorno”, informe uma data entre hoje e 60 dias.</div>}
    {params.perda && <div className="info-banner" role="status">{params.perda === "desfeita" ? "Baixa como perda desfeita. A parcela voltou à carteira normal." : "Parcela baixada como perda. Ela continua na cobrança; um pagamento depois conta como perda recuperada."}</div>}
    {params.erro === "perda" && <div className="form-error mb-4" role="alert">Não foi possível baixar como perda. Informe o motivo e confira se a parcela está vencida há 90 dias ou mais.</div>}
    {params.erro === "desfazer-perda" && <div className="form-error mb-4" role="alert">Não foi possível desfazer a perda. Informe o motivo e confira se a parcela ainda está em aberto.</div>}
    {params.promessa && <div className="info-banner" role="status">{params.promessa === "kept" ? "Promessa marcada como cumprida." : "Promessa cancelada."}</div>}
    {params.erro === "promessa" && <div className="form-error mb-4" role="alert">Não foi possível atualizar a promessa. No cancelamento, informe o motivo.</div>}
    {params.erro === "permissao" && <div className="form-error mb-4" role="alert">Só o financeiro ou um administrador faz esta ação.</div>}
    {params.erro && !["contato", "perda", "desfazer-perda", "promessa", "permissao"].includes(params.erro) && <div className="form-error mb-4" role="alert">Não foi possível dar baixa. Confira a data (até hoje), o valor recebido (entre a parcela e a parcela mais multa e juros do dia) e se a parcela ainda está em aberto.</div>}

    <ul className="board-counts mb-4" aria-label="Resumo das vencidas"><li className={rows.length ? "is-late" : undefined}><b>{formatCents(totalCents)}</b> vencidos em {totalCount} parcela(s)</li><li><b>{customersLate}</b> cliente(s) em atraso</li><li className={promisesDue ? "is-late" : undefined}><b>{promisesDue}</b> promessa(s) até hoje</li><li><b>{noContact}</b> venda(s) sem contato</li></ul>
    <section className="panel aging" aria-labelledby="aging-title">
      <div className="panel-header"><div><h2 id="aging-title">Envelhecimento da carteira vencida</h2><p>Valor em atraso por faixa de dias · clique para filtrar</p></div></div>
      <ol className="aging-tiles">{aging.map((range) => <li key={range.label}><Link href={hrefFor(range.bucket)} className={range.tone}>
        <small>{range.label}</small><strong>{formatCents(range.cents)}</strong><span>{range.count} parcela(s)</span>
        <i aria-hidden="true"><b style={{ height: `${agingMax ? Math.max(range.cents ? 6 : 0, range.cents / agingMax * 100) : 0}%` }} /></i>
      </Link></li>)}</ol>
    </section>
    <div className="archive-band">

    <section className="panel">
      <div className="panel-header"><div><h2>Agenda de cobrança de hoje</h2><p>Promessas de pagamento e retornos combinados até hoje</p></div><span className="count-pill">{agenda.length}</span></div>
      <ul className="action-list">{agenda.map(({ contact, sale }) => <li key={contact.id} className={`action-item ${contact.promised_on! < today ? "is-danger" : "is-info"}`}>
        <div className="min-w-0"><strong>{sale?.customerName ?? "Cliente"} · {contactSummary(contact)}</strong><small>{sale?.protocol}{contact.note ? ` · ${contact.note}` : ""}</small></div>
        <div className="grid shrink-0 gap-1">{sale && <Link href={`/operador/solicitacoes/${sale.applicationId}`} className="button-secondary">Abrir venda</Link>}{canFinance && <PromiseActions contact={contact} returnTo={hrefFor(bucket.key)} />}</div>
      </li>)}</ul>
      {agenda.length === 0 && <p className="board-empty">Nenhuma promessa ou retorno combinado para hoje.</p>}
    </section>
    <section className="panel"><RankBars hatch title="Lojas com mais atraso" empty="Nenhuma loja com parcela vencida." rows={[...new Set(rows.map((row) => row.item.store_id))].map((id) => { const cents = rows.filter((row) => row.item.store_id === id).reduce((sum, row) => sum + row.item.amount_cents, 0); return { key: id, label: storeName.get(id) ?? "Loja", href: `/operador/lojas/${id}`, value: cents, display: formatCents(cents) }; }).sort((a, b) => b.value - a.value).slice(0, 6)} /></section>
    </div>

    <section className="panel">
      <div className="panel-header"><div><h2>Em atraso</h2><p>Mais antigas primeiro · até 5.000 parcelas</p></div><span className="count-pill">{visible.length}</span></div>
      <form method="get" className="search-form" role="search">
        {bucket.key !== "todas" && <input type="hidden" name="faixa" value={bucket.key} />}
        <label className="screen-reader-only" htmlFor="overdue-search">Buscar cliente, protocolo ou loja</label>
        <input id="overdue-search" name="q" type="search" defaultValue={rawQuery} placeholder="Cliente, protocolo ou loja" />
        <button className="button-secondary" type="submit"><Search size={14} /> Buscar</button>
      </form>
      <FilterChips active={bucket.key} items={BUCKETS.map((item) => ({ key: item.key, label: item.label, href: hrefFor(item.key), count: searched.filter((row) => row.late >= item.min && row.late <= item.max).length }))} />
      {error && <ErrorNote retry>Não foi possível carregar as parcelas vencidas.</ErrorNote>}
      {!error && visible.length === 0 && <p className="empty-state">Nenhuma parcela vencida neste filtro.</p>}
      {visible.length > 0 && <div className="operator-finance-scroll overflow-x-auto px-3 pb-3"><table className="operator-finance-table data-table min-w-[1020px]" role="table" aria-label={`Parcelas vencidas · ${bucket.label}`}>
        <thead role="rowgroup"><tr role="row"><th scope="col">Cliente / loja</th><th scope="col">Parcela e vencimento</th><th scope="col">Valor / atualizado</th><th scope="col">Lembretes</th><th scope="col">Contato com o cliente</th><th scope="col"><span className="screen-reader-only">Ações</span></th></tr></thead>
        <tbody role="rowgroup">{pageRows.map(({ item, sale, late }) => {
          const customer = customerById.get(sale?.customerId ?? "");
          const phone = customer?.phone.replace(/\D/g, "") ?? "";
          const message = encodeURIComponent(`Olá, ${sale?.customerName.split(" ")[0] ?? ""}. Aqui é da CredMaisPay. A parcela ${item.installment_number} da sua compra (protocolo ${sale?.protocol ?? ""}) venceu em ${formatDay(item.due_on)}, no valor de ${formatCents(item.amount_cents)}. Podemos ajudar com o pagamento?`);
          return <tr key={item.id} role="row" className={late > 30 ? "is-priority" : ""}>
            <td role="cell" className="finance-identity">{sale ? <Link href={`/operador/solicitacoes/${sale.applicationId}`} className="row-title">{sale.customerName}</Link> : <strong>Cliente</strong>}<small>{sale?.protocol} · {storeName.get(item.store_id) ?? "Loja"}</small></td>
            <td role="cell" data-label="Parcela e vencimento"><span className="font-semibold text-[var(--bad)]">{item.installment_number}/{sale?.installmentCount ?? "—"} · {formatDay(item.due_on)}</span><small>{late} dia{late === 1 ? "" : "s"} de atraso · {item.boleto_url ? "boleto registrado" : "sem boleto"}</small>{item.written_off_at && <span className="status-pill status-declined">baixada como perda</span>}</td>
            <td role="cell" data-label="Valor original / hoje" className="finance-amount font-bold">{formatCents(item.amount_cents)}<small className="!font-bold !text-[var(--bad)]">{formatCents(item.amount_cents + lateChargesCents(item.amount_cents, item.due_on, today, policy))} hoje</small></td>
            <td role="cell" data-label="Lembretes">{reminderDays.map((days) => <small key={days}>{days}d: {sentLate.has(`${item.id}:overdue_${days}`) ? "enviado" : late >= days ? "pendente" : formatDay(addDays(item.due_on, days))}</small>)}</td>
            <td role="cell" data-label="Contato com o cliente">{phone ? <a className="table-link" href={`https://wa.me/55${phone}?text=${message}`} target="_blank" rel="noreferrer">WhatsApp</a> : <span className="text-muted">Sem telefone</span>}<small>Último: {lastContact.get(item.sale_id) ? `${contactSummary(lastContact.get(item.sale_id)!)} (${formatDay(lastContact.get(item.sale_id)!.created_at.slice(0, 10))})` : "nenhum"}</small></td>
            <td role="cell" className="finance-actions grid gap-1">{canFinance && <CollectionContactForm compact saleId={item.sale_id} installmentId={item.id} returnTo={hrefFor(bucket.key)} today={today} />}{canFinance && <ManualPaymentForm kind="installment" id={item.id} returnTo={hrefFor(bucket.key)} today={today} updatedCents={item.amount_cents + lateChargesCents(item.amount_cents, item.due_on, today, policy)} title={`Parcela ${item.installment_number}${sale ? ` · ${sale.customerName}` : ""}`} />}{canFinance && !item.written_off_at && late >= 90 && <CancelForm action={writeOffInstallment} hidden={{ installment_id: item.id, return_to: hrefFor(bucket.key) }} summary="Baixar como perda" warning="Marca contábil para parcela vencida há 90 dias ou mais. A dívida não é perdoada: continua em aberto e pode ser cobrada." button="Baixar como perda" />}{canFinance && item.written_off_at && <ConfirmAction action={reverseWriteOff} hidden={{ installment_id: item.id, return_to: hrefFor(bucket.key) }} label="Desfazer perda" warning="Tira a marca contábil de perda (ex.: baixa feita por engano). A parcela continua em aberto na cobrança." confirmLabel="Confirmo desfazer a perda"><label>Motivo (obrigatório)<input name="reason" required minLength={3} maxLength={300} /></label></ConfirmAction>}</td>
          </tr>;
        })}</tbody>
      </table></div>}
      <ListPagination page={page} count={visible.length} pageSize={pageSize} href={pageHref} label="Páginas das parcelas vencidas" />
    </section>
    {agreementLate.length > 0 && <section className="panel">
      <div className="panel-header"><div><h2>Parcelas de acordo vencidas</h2><p>Renegociações em atraso · baixa e boleto na tela da venda</p></div><span className="count-pill">{agreementLate.length}</span></div>
      <div className="operator-finance-scroll overflow-x-auto px-3 pb-3"><table className="operator-finance-table data-table min-w-[860px]" role="table" aria-label="Parcelas de acordo vencidas">
        <thead role="rowgroup"><tr role="row"><th scope="col">Cliente / protocolo</th><th scope="col">Loja</th><th scope="col">Parcela</th><th scope="col">Vencimento</th><th scope="col">Valor</th><th scope="col">Atualizado hoje</th><th scope="col"><span className="screen-reader-only">Ações</span></th></tr></thead>
        <tbody role="rowgroup">{agreementLate.map((item) => {
          const sale = agreementSales.get(agreementById.get(item.agreement_id)!.sale_id);
          const lateDays = daysBetween(item.due_on, today);
          return <tr key={item.id} role="row" className={lateDays > 30 ? "is-priority" : ""}>
            <td role="cell" className="finance-identity">{sale ? <Link href={`/operador/solicitacoes/${sale.applicationId}`} className="row-title">{sale.customerName}</Link> : <strong>Cliente</strong>}<small>{sale?.protocol}</small></td>
            <td role="cell" data-label="Loja">{storeName.get(item.store_id) ?? "Loja"}</td>
            <td role="cell" data-label="Parcela">{item.is_entry ? "Entrada do acordo" : `Acordo ${item.number}`}<small>{item.boleto_url ? "Boleto registrado" : "Sem boleto"}</small></td>
            <td role="cell" data-label="Vencimento" className="font-semibold text-[var(--bad)]">{formatDay(item.due_on)}<small>{lateDays} dia{lateDays === 1 ? "" : "s"} de atraso</small></td>
            <td role="cell" data-label="Valor original" className="font-bold">{formatCents(item.amount_cents)}</td>
            <td role="cell" data-label="Atualizado hoje" className="finance-amount font-bold text-[var(--bad)]">{formatCents(item.amount_cents + lateChargesCents(item.amount_cents, item.due_on, today, policy))}</td>
            <td role="cell" className="finance-actions">{sale && <Link href={`/operador/solicitacoes/${sale.applicationId}`} className="table-link action-control">Abrir acordo</Link>}</td>
          </tr>;
        })}</tbody>
      </table></div>
    </section>}
    <p className="page-footnote">{policy.lateFeeBps || policy.lateInterestMonthlyBps ? "Multa e juros ficam com a CredMaisPay; a antecipação da loja não muda." : "Multa e juros por atraso estão zerados: o valor atualizado é o original."} Lembretes de atraso só saem para parcelas com boleto registrado e canais configurados. O histórico de contatos fica na tela da venda.</p>
  </div>;
}
