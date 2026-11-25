import { queryText } from "@/lib/ui/search-params.mjs";
import Link from "next/link";
import { FinanceSummary, FinanceTools } from "@/components/finance-workspace";
import { lateChargesCents, percentText, readCollectionPolicy } from "@/lib/billing/late-charges";
import { Handshake, Mail, MessageCircle, PhoneCall, X } from "lucide-react";
import { ActionMenu } from "@/components/action-menu";
import { ManualPaymentForm } from "@/components/billing/manual-payment-form";
import { writeOffInstallment } from "@/app/actions/compliance";
import { sendCollectionNow } from "@/app/actions/collection-send";
import { CancelForm } from "@/components/cancel-form";
import { CollectionContactForm, CollectionHistory, contactSummary, isOpenPromise, PromiseActions, type CollectionContact } from "@/components/billing/collection-contact";
import { reverseWriteOff } from "@/app/actions/operator-edits";
import { ConfirmAction } from "@/components/confirm-action";
import { operatorCan } from "@/lib/operator/permissions";
import { ErrorNote } from "@/components/ui";
import { ListPagination, positivePage } from "@/components/list-pagination";
import { requireOperator } from "@/lib/operator/context";
import { dialNumber } from "@/lib/operator/sales-customers-view";
import { daysBetween } from "@/lib/operator/finance-view";
import { selectAllPages, selectByIds } from "@/lib/queries/batch";
import { loadSaleContexts } from "@/lib/queries/billing";
import { addDays } from "@/lib/ui/dates";
import { formatCents, formatDay, todayInBrazil } from "@/lib/ui/labels";
import { RecoveryPanel } from "./recovery-panel";
import { readRecoveryPeriod, readRecoveryView } from "./portfolio";
import "./vencidas.css";

const BUCKETS = [
  { key: "todas", label: "Todas", min: 1, max: Infinity },
  { key: "ate-7", label: "1 a 7 dias", min: 1, max: 7 },
  { key: "8-30", label: "8 a 30 dias", min: 8, max: 30 },
  { key: "mais-30", label: "Mais de 30 dias", min: 31, max: Infinity },
] as const;
const AGREEMENT_PAGE_SIZE = 50;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Overdue installments of every store: aging funnel on top, dense list, and a side pane with the customer and the actions. */
export default async function OperatorOverduePage({ searchParams }: { searchParams: Promise<{ faixa?: string; q?: string; loja?: string; sel?: string; baixa?: string; erro?: string; contato?: string; perda?: string; promessa?: string; pagina?: string; cobranca?: string; via?: string; motivo?: string; mes?: string; visao?: string; pagina_recuperacao?: string; pagina_acordos?: string }> }) {
  const { client, membership } = await requireOperator();
  const canFinance = operatorCan(membership.operator_role ?? "admin", "finance");
  const params = await searchParams;
  const today = todayInBrazil();
  const recoveryPeriod = readRecoveryPeriod(params.mes, today);
  const recoveryView = readRecoveryView(params.visao);
  const recoveryPage = positivePage(params.pagina_recuperacao);
  const agreementPage = positivePage(params.pagina_acordos);
  const [{ data, error, truncated }, { data: summaryRows, error: summaryError }, { data: settings }, { data: agreementOverdue, count: agreementCount, error: agreementsError }] = await Promise.all([
    // Read in pages of 1000 (the API cap), oldest first, up to 5,000 overdue installments.
    selectAllPages<{ id: string; store_id: string; sale_id: string; installment_number: number; due_on: string; amount_cents: number; status: string; boleto_url: string | null; written_off_at: string | null }>((from, to) => client.from("installments")
      .select("id, store_id, sale_id, installment_number, due_on, amount_cents, status, boleto_url, written_off_at")
      .not("status", "in", "(paid,cancelled)").lt("due_on", today)
      .order("due_on", { ascending: true }).order("id").range(from, to), 5000),
    // Total across all stores, aggregated in the database (the list itself is capped).
    client.rpc("billing_summary", { p_store_id: null }),
    client.from("platform_settings").select("late_fee_bps, late_interest_monthly_bps, overdue_reminder_days").eq("singleton", true).maybeSingle(),
    client.from("agreement_installments").select("id, number, is_entry, due_on, amount_cents, boleto_url, agreements!inner(sale_id, status), stores(name)", { count: "exact" })
      .eq("status", "open").eq("agreements.status", "active").lt("due_on", today)
      .order("due_on").order("id").range((agreementPage - 1) * AGREEMENT_PAGE_SIZE, agreementPage * AGREEMENT_PAGE_SIZE - 1),
  ]);
  const agreementLate = (agreementsError ? [] : agreementOverdue ?? []).map((item) => {
    const agreement = Array.isArray(item.agreements) ? item.agreements[0] : item.agreements;
    const store = Array.isArray(item.stores) ? item.stores[0] : item.stores;
    return { ...item, saleId: agreement?.sale_id ?? null, storeName: store?.name ?? null };
  });
  const agreementSales = await loadSaleContexts(client, agreementLate.flatMap((item) => item.saleId ? [item.saleId] : []));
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
  const storeFilter = UUID.test(params.loja ?? "") ? params.loja! : "";
  const rows = overdue.map((item) => ({ item, sale: sales.get(item.sale_id), late: daysBetween(item.due_on, today) }));
  const byStore = storeFilter ? rows.filter((row) => row.item.store_id === storeFilter) : rows;
  const searched = q ? byStore.filter(({ item, sale }) => [sale?.customerName, sale?.protocol, storeName.get(item.store_id)].some((value) => value?.toLocaleLowerCase("pt-BR").includes(q))) : byStore;
  const bucket = BUCKETS.find((item) => item.key === params.faixa) ?? BUCKETS[0];
  const visible = searched.filter((row) => row.late >= bucket.min && row.late <= bucket.max);
  const pageSize = 50;
  const page = Math.min(positivePage(params.pagina), Math.max(1, Math.ceil(visible.length / pageSize)));
  const pageRows = visible.slice((page - 1) * pageSize, page * pageSize);
  const totalCents = summaryError ? null : Number(overdueSummary?.amount_cents ?? 0);
  const totalCount = summaryError ? null : Number(overdueSummary?.installment_count ?? 0);
  const promisesDue = [...new Set(rows.map((row) => row.item.sale_id))].filter((saleId) => { const contact = lastContact.get(saleId); return contact && isOpenPromise(contact) && contact.promised_on! <= today; }).length;
  // Today's agenda: the latest contact of each overdue sale is a promise or a callback due today or earlier.
  const agenda = [...lastContact.values()].filter((contact) => isOpenPromise(contact) && contact.promised_on! <= today)
    .map((contact) => ({ contact, sale: sales.get(contact.sale_id) })).sort((a, b) => a.contact.promised_on!.localeCompare(b.contact.promised_on!));
  const noContact = new Set(rows.filter((row) => !lastContact.has(row.item.sale_id)).map((row) => row.item.sale_id)).size;
  const hrefFor = (key: string, extra: Record<string, string> = {}) => {
    const search = new URLSearchParams();
    if (key !== "todas") search.set("faixa", key);
    if (rawQuery) search.set("q", rawQuery);
    if (storeFilter) search.set("loja", storeFilter);
    if (params.mes) search.set("mes", recoveryPeriod.month);
    if (recoveryView) search.set("visao", recoveryView);
    if (recoveryView && recoveryPage > 1) search.set("pagina_recuperacao", String(recoveryPage));
    if (agreementPage > 1) search.set("pagina_acordos", String(agreementPage));
    for (const [name, value] of Object.entries(extra)) { if (value) search.set(name, value); else search.delete(name); }
    const value = search.toString();
    return value ? `/operador/vencidas?${value}` : "/operador/vencidas";
  };
  const agreementHref = (target: number) => `${hrefFor(bucket.key, { pagina_acordos: target > 1 ? String(target) : "" })}#acordos-vencidos`;
  const aging = [["1 a 7 dias", 1, 7, "ate-7"], ["8 a 15 dias", 8, 15, "8-30"], ["16 a 30 dias", 16, 30, "8-30"], ["31 a 60 dias", 31, 60, "mais-30"], ["61 a 90 dias", 61, 90, "mais-30"], ["mais de 90 dias", 91, Infinity, "mais-30"]].map(([label, min, max, bucketKey], index) => {
    const inRange = rows.filter((row) => row.late >= Number(min) && row.late <= Number(max));
    return { label: String(label), bucket: String(bucketKey), cents: inRange.reduce((sum, row) => sum + row.item.amount_cents, 0), count: inRange.length, tone: index < 2 ? "is-mild" : index < 4 ? "is-mid" : "is-severe" };
  });
  const agingMax = Math.max(0, ...aging.map((range) => range.cents));
  const pageHref = (target: number) => { const base = hrefFor(bucket.key); return target > 1 ? `${base}${base.includes("?") ? "&" : "?"}pagina=${target}` : base; };
  const storeRank = [...new Set(rows.map((row) => row.item.store_id))].map((id) => ({ id, cents: rows.filter((row) => row.item.store_id === id).reduce((sum, row) => sum + row.item.amount_cents, 0) })).sort((a, b) => b.cents - a.cents).slice(0, 6);
  const storeMax = Math.max(1, ...storeRank.map((store) => store.cents));
  const storeOptions = [...storeName.entries()].sort((a, b) => a[1].localeCompare(b[1], "pt-BR"));

  // Side pane: the installment chosen in the list (by id, always read from what the page loaded).
  const picked = UUID.test(params.sel ?? "") ? rows.find((row) => row.item.id === params.sel) : undefined;
  const pickedCustomer = picked ? customerById.get(picked.sale?.customerId ?? "") : undefined;
  const pickedPhone = dialNumber(pickedCustomer?.phone);
  const pickedUpdated = picked ? picked.item.amount_cents + lateChargesCents(picked.item.amount_cents, picked.item.due_on, today, policy) : 0;
  const pickedHistory = picked ? contacts.filter((contact) => contact.sale_id === picked.item.sale_id).sort((a, b) => b.created_at.localeCompare(a.created_at)) : [];
  const pickedSiblings = picked ? rows.filter((row) => row.item.sale_id === picked.item.sale_id).length : 0;
  const pickedReturn = picked ? hrefFor(bucket.key, { sel: picked.item.id, pagina: page > 1 ? String(page) : "" }) : hrefFor(bucket.key);
  const boletoHref = picked && typeof picked.item.boleto_url === "string" && picked.item.boleto_url.startsWith("https://") ? picked.item.boleto_url : null;

  return <div className="page-content ob-page vc-page">
    <header className="ob-hello">
      <h1>Parcelas vencidas</h1>
      <div className="ob-acts"><Link className="ob-btn" href="/operador/financeiro">Financeiro</Link><Link className="ob-btn" href="#recuperacao">Perdas e recuperação</Link>{canFinance && <a className="ob-btn" href="/operador/vencidas/exportar">Exportar todos (CSV)</a>}</div>
    </header>
    {params.baixa && <div className="info-banner" role="status">Pagamento registrado. A parcela saiu da lista.</div>}
    {params.contato && <div className="info-banner" role="status">Contato de cobrança registrado no histórico da venda.</div>}
    {params.erro === "contato" && <ErrorNote>Não foi possível registrar o contato. Em “Prometeu pagar” e “Pediu retorno”, informe uma data entre hoje e 60 dias.</ErrorNote>}
    {params.cobranca === "enviada" && <div className="info-banner" role="status">Cobrança enviada por {params.via}. O contato ficou registrado no histórico.</div>}
    {params.cobranca === "falhou" && <ErrorNote>Não foi enviada: {params.motivo}.</ErrorNote>}
    {params.cobranca === "erro" && <ErrorNote>Escolha WhatsApp ou e-mail.</ErrorNote>}
    {params.perda && <div className="info-banner" role="status">{params.perda === "desfeita" ? "Baixa como perda desfeita. A parcela voltou à carteira normal." : "Parcela baixada como perda. Ela continua na cobrança; um pagamento depois conta como perda recuperada."}</div>}
    {params.erro === "perda" && <ErrorNote>Não foi possível baixar como perda. Informe o motivo e confira se a parcela está vencida há 90 dias ou mais.</ErrorNote>}
    {params.erro === "desfazer-perda" && <ErrorNote>Não foi possível desfazer a perda. Informe o motivo e confira se a parcela ainda está em aberto.</ErrorNote>}
    {params.promessa && <div className="info-banner" role="status">{params.promessa === "kept" ? "Promessa marcada como cumprida." : "Promessa cancelada."}</div>}
    {params.erro === "promessa" && <ErrorNote>Não foi possível atualizar a promessa. No cancelamento, informe o motivo.</ErrorNote>}
    {params.erro === "permissao" && <ErrorNote>Só o financeiro ou um administrador faz esta ação.</ErrorNote>}
    {params.erro && !["contato", "perda", "desfazer-perda", "promessa", "permissao"].includes(params.erro) && <ErrorNote>Não foi possível dar baixa. Confira a data (até hoje), o valor recebido (entre a parcela e a parcela mais multa e juros do dia) e se a parcela ainda está em aberto.</ErrorNote>}

    <div className={picked || agenda.length ? "vc-work has-side" : "vc-work"}>
      <section id="lista-vencidas" tabIndex={-1} className="ob-card vc-list" aria-labelledby="vc-list-title">
        <div className="ob-head"><div><h2 id="vc-list-title">Em atraso</h2><p>Mais antigas primeiro · até 5.000 parcelas</p></div><span className="ob-chip is-on">{error ? "—" : visible.length}</span></div>
        <form method="get" action="/operador/vencidas#lista-vencidas" className="ob-list-tools" role="search">
          <label className="ob-list-field ob-list-search">Buscar parcela
            <input name="q" type="search" defaultValue={rawQuery} placeholder="Cliente, protocolo ou loja" />
          </label>
          <label className="ob-list-field">Loja
            <select name="loja" defaultValue={storeFilter}><option value="">Todas</option>{storeFilter && !storeName.has(storeFilter) && <option value={storeFilter}>Loja selecionada</option>}{storeOptions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
          </label>
          <label className="ob-list-field">Dias de atraso
            <select name="faixa" defaultValue={bucket.key}>{BUCKETS.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}</select>
          </label>
          {params.mes && <input type="hidden" name="mes" value={recoveryPeriod.month} />}
          {recoveryView && <input type="hidden" name="visao" value={recoveryView} />}
          <button className="ob-btn is-dark" type="submit">Aplicar</button>
          {(rawQuery || storeFilter || bucket.key !== "todas") && <Link className="ob-btn" href="/operador/vencidas#lista-vencidas">Limpar</Link>}
        </form>
        {error && <ErrorNote retry>Não foi possível carregar as parcelas vencidas.</ErrorNote>}
        {!error && visible.length === 0 && <div className="vc-empty"><strong>{rows.length === 0 ? "Nenhuma parcela vencida" : "Nenhuma parcela neste filtro"}</strong><span>{rows.length === 0 ? "Quando uma parcela passar do vencimento sem pagamento, ela aparece aqui com os dias de atraso e o valor atualizado." : "Mude a faixa, a loja ou a busca para ver as outras parcelas."}</span>{rows.length === 0 ? <Link className="ob-btn is-dark" href="/operador/cobrancas">Ver cobranças</Link> : <Link className="ob-btn is-dark" href="/operador/vencidas">Limpar filtros</Link>}</div>}
        {visible.length > 0 && <div className="vc-scroll"><table className="vc-table vc-main-table" role="table" aria-label={`Parcelas vencidas · ${bucket.label}`}>
          <thead><tr><th scope="col">Cliente / loja</th><th scope="col">Parcela</th><th scope="col">Valor hoje</th><th scope="col">Último contato</th></tr></thead>
          <tbody>{pageRows.map(({ item, sale, late }) => {
            const last = lastContact.get(item.sale_id);
            return <tr key={item.id} className={`${late > 30 ? "is-priority" : ""}${picked?.item.id === item.id ? " is-picked" : ""}`}>
              <td><Link href={hrefFor(bucket.key, { sel: item.id, pagina: page > 1 ? String(page) : "" }) + "#parcela-selecionada"} className="row-title" aria-current={picked?.item.id === item.id ? "true" : undefined}>{sale?.customerName ?? "Cliente"}</Link><small>{sale?.protocol} · {storeName.get(item.store_id) ?? "Loja"}</small></td>
              <td><span className="vc-late">{item.installment_number}/{sale?.installmentCount ?? "—"} · {formatDay(item.due_on)}</span><small>{late} dia{late === 1 ? "" : "s"} de atraso{item.written_off_at ? " · baixada como perda" : ""}</small></td>
              <td className="vc-amount">{formatCents(item.amount_cents + lateChargesCents(item.amount_cents, item.due_on, today, policy))}<small>original {formatCents(item.amount_cents)}</small></td>
              <td>{last ? contactSummary(last) : "Sem contato"}{last && <small>{formatDay(last.created_at.slice(0, 10))}</small>}</td>
            </tr>;
          })}</tbody>
        </table></div>}
        {truncated && <p className="ob-quiet">A busca considera até 5.000 parcelas mais antigas. A exportação abrange todas as lojas.</p>}
        <ListPagination page={page} count={visible.length} pageSize={pageSize} href={target => pageHref(target) + "#lista-vencidas"} label="Páginas das parcelas vencidas" />
      </section>

      {(picked || agenda.length > 0) && <aside className="vc-side" aria-label="Cliente e ações">
        {picked && <section className="ob-card vc-pane" id="parcela-selecionada" tabIndex={-1} aria-labelledby="vc-pick-title">
          <div className="ob-head"><div><h2 id="vc-pick-title">{picked.sale?.customerName ?? "Cliente"}</h2><p>{picked.sale?.protocol} · {storeName.get(picked.item.store_id) ?? "Loja"}</p></div><Link className="ob-arrow" href={pageHref(page) + "#lista-vencidas"} aria-label="Fechar parcela"><X size={16} aria-hidden="true" /></Link></div>
          <div className="vc-pane-amount"><strong className="ob-big">{formatCents(pickedUpdated)}</strong><small>hoje · original {formatCents(picked.item.amount_cents)} · parcela {picked.item.installment_number}/{picked.sale?.installmentCount ?? "—"} venceu {formatDay(picked.item.due_on)} ({picked.late} dia{picked.late === 1 ? "" : "s"})</small>{pickedSiblings > 1 && <small>Esta venda tem {pickedSiblings} parcelas vencidas.</small>}</div>
          <ul className="vc-reminders" aria-label="Lembretes de atraso">{reminderDays.map((days) => <li key={days}>{days}d: {sentLate.has(`${picked.item.id}:overdue_${days}`) ? "enviado" : picked.late >= days ? "pendente" : formatDay(addDays(picked.item.due_on, days))}</li>)}</ul>
          {canFinance && <form action={sendCollectionNow} className="vc-send">
            <input type="hidden" name="sale_id" value={picked.item.sale_id} /><input type="hidden" name="return_to" value={pickedReturn} />
            <button className="ob-btn is-dark" type="submit" name="channel" value="whatsapp" title="Envia pelo WhatsApp da CredMaisPay"><MessageCircle size={14} aria-hidden="true" /> Cobrar agora no WhatsApp</button>
            <button className="ob-btn" type="submit" name="channel" value="email"><Mail size={14} aria-hidden="true" /> Cobrar por e-mail</button>
          </form>}
          <ActionMenu label="Mais ações" title="Opções da parcela">
            {picked.sale && <Link className="button-secondary" href={`/operador/solicitacoes/${picked.sale.applicationId}`}>Abrir ficha</Link>}
            {canFinance && picked.sale && <Link className="button-secondary" href={`/operador/solicitacoes/${picked.sale.applicationId}#acordo`}><Handshake size={14} aria-hidden="true" /> Fazer acordo</Link>}
            {boletoHref ? <a className="button-secondary" href={boletoHref} target="_blank" rel="noreferrer">2ª via do boleto</a> : <span className="ob-quiet">Sem boleto registrado</span>}
            {pickedPhone && <a className="button-secondary" href={`https://wa.me/${pickedPhone}?text=${encodeURIComponent(`Olá, ${picked.sale?.customerName.split(" ")[0] ?? ""}. Aqui é da CredMaisPay. A parcela ${picked.item.installment_number} da sua compra (protocolo ${picked.sale?.protocol ?? ""}) venceu em ${formatDay(picked.item.due_on)}, no valor de ${formatCents(picked.item.amount_cents)}. Podemos ajudar com o pagamento?`)}`} target="_blank" rel="noreferrer">Abrir conversa</a>}
            {pickedPhone && <a className="button-secondary" href={`tel:+${pickedPhone}`}><PhoneCall size={14} aria-hidden="true" /> Ligar</a>}
            {!pickedPhone && <span className="ob-quiet">Sem telefone</span>}
          </ActionMenu>
          {canFinance && <details><summary className="disclosure-button">Registro de contato e baixas</summary><div className="vc-forms">
            <CollectionContactForm saleId={picked.item.sale_id} installmentId={picked.item.id} returnTo={pickedReturn} today={today} />
            <ManualPaymentForm kind="installment" id={picked.item.id} returnTo={pickedReturn} today={today} updatedCents={pickedUpdated} title={`Parcela ${picked.item.installment_number}${picked.sale ? ` · ${picked.sale.customerName}` : ""}`} />
            {!picked.item.written_off_at && picked.late >= 90 && <CancelForm action={writeOffInstallment} hidden={{ installment_id: picked.item.id, return_to: pickedReturn }} summary="Baixar como perda" warning="Marca contábil para parcela vencida há 90 dias ou mais. A dívida não é perdoada: continua em aberto e pode ser cobrada." button="Baixar como perda" />}
            {picked.item.written_off_at && <ConfirmAction action={reverseWriteOff} hidden={{ installment_id: picked.item.id, return_to: pickedReturn }} label="Desfazer perda" warning="Tira a marca contábil de perda (ex.: baixa feita por engano). A parcela continua em aberto na cobrança." confirmLabel="Confirmo desfazer a perda"><label>Motivo (obrigatório)<input name="reason" required minLength={3} maxLength={300} /></label></ConfirmAction>}
          </div></details>}
          <details><summary className="disclosure-button">Histórico de contatos</summary>
            <CollectionHistory contacts={pickedHistory} canManage={canFinance} returnTo={pickedReturn} />
          </details>
        </section>}

        {agenda.length > 0 && <section className="ob-card">
          <div className="ob-head"><div><h2>Agenda de hoje</h2><p>Promessas e retornos combinados até hoje</p></div><span className="ob-chip is-on">{agenda.length}</span></div>
          <ul className="ob-list">{agenda.map(({ contact, sale }) => <li key={contact.id}><div className={contact.promised_on! < today ? "vc-agenda is-late" : "vc-agenda"}>
            <span className="ob-txt"><strong>{sale?.customerName ?? "Cliente"}</strong><small>{contactSummary(contact)}{contact.note ? ` · ${contact.note}` : ""}</small></span>
            {sale && <Link href={`/operador/solicitacoes/${sale.applicationId}`} className="ob-chip">Abrir venda</Link>}
            {canFinance && <PromiseActions contact={contact} returnTo={pickedReturn} />}
          </div></li>)}</ul>
        </section>}
      </aside>}
    </div>

    <section className="ob-card scroll-mt-28" id="acordos-vencidos" aria-labelledby="acordos-vencidos-titulo">
      <div className="ob-head"><div><h2 id="acordos-vencidos-titulo">Parcelas de acordo vencidas</h2><p>Todas as lojas · em aberto nos acordos ativos · {agreementCount === null ? "contagem indisponível" : `${agreementCount} parcela(s)`}</p></div></div>
      {agreementsError && <ErrorNote retry>Não foi possível carregar as parcelas de acordos.</ErrorNote>}
      {agreementsError?.code === "PGRST103" && agreementPage > 1 && <Link className="ob-btn" href={agreementHref(1)}>Voltar à primeira página</Link>}
      {!agreementsError && agreementCount === 0 && <p className="ob-ghost">Nenhuma parcela de acordo ativo está vencida.</p>}
      {agreementLate.length > 0 && <div className="vc-scroll"><table className="vc-table" aria-label="Parcelas de acordo vencidas">
        <thead><tr><th scope="col">Cliente / protocolo</th><th scope="col">Loja</th><th scope="col">Parcela</th><th scope="col">Vencimento</th><th scope="col">Valor hoje</th><th scope="col"><span className="screen-reader-only">Ações</span></th></tr></thead>
        <tbody>{agreementLate.map((item) => {
          const sale = item.saleId ? agreementSales.get(item.saleId) : undefined;
          const lateDays = daysBetween(item.due_on, today);
          return <tr key={item.id} className={lateDays > 30 ? "is-priority" : ""}>
            <td>{sale ? <Link href={`/operador/solicitacoes/${sale.applicationId}`} className="row-title">{sale.customerName}</Link> : <strong>Cliente</strong>}<small>{sale?.protocol}</small></td>
            <td>{item.storeName ?? "Loja"}</td>
            <td>{item.is_entry ? "Entrada do acordo" : `Acordo ${item.number}`}<small>{item.boleto_url ? "Boleto registrado" : "Sem boleto"}</small></td>
            <td className="vc-late">{formatDay(item.due_on)}<small>{lateDays} dia{lateDays === 1 ? "" : "s"} de atraso</small></td>
            <td className="vc-amount">{formatCents(item.amount_cents + lateChargesCents(item.amount_cents, item.due_on, today, policy))}<small>original {formatCents(item.amount_cents)}</small></td>
            <td>{sale && <Link href={`/operador/solicitacoes/${sale.applicationId}?aba=venda#acordo`} className="ob-chip">Abrir acordo</Link>}</td>
          </tr>;
        })}</tbody>
      </table></div>}
      {!agreementsError && agreementCount !== null && <ListPagination page={agreementPage} count={agreementCount} pageSize={AGREEMENT_PAGE_SIZE} href={agreementHref} label="Páginas dos acordos vencidos" />}
    </section>
    <p className="ob-quiet">{policy.lateFeeBps || policy.lateInterestMonthlyBps ? "Multa e juros ficam com a CredMaisPay; a antecipação da loja não muda." : "Multa e juros por atraso estão zerados: o valor atualizado é o original."} Lembretes de atraso só saem para parcelas com boleto registrado e canais configurados.</p>
    {!error && <details className="ob-card vc-funnel"><summary>Faixas de atraso no volume carregado</summary>
        <div className="ob-head"><div><h2 id="aging-title">Envelhecimento da carteira vencida</h2><p>Valor em atraso por faixa de dias · toque para filtrar</p></div></div>
        <ol className="vc-tiles">{aging.map((range) => <li key={range.label}><Link href={hrefFor(range.bucket)} className={range.tone}>
          <small>{range.label}</small><strong>{formatCents(range.cents)}</strong><span>{range.count} parcela(s)</span>
          <i aria-hidden="true"><b className="om-grow-y" style={{ height: `${agingMax ? Math.max(range.cents ? 6 : 0, range.cents / agingMax * 100) : 0}%` }} /></i>
        </Link></li>)}</ol>
      </details>}
    <details className="ob-card"><summary>Encargos e lembretes</summary><p className="ob-quiet">Multa de {percentText(policy.lateFeeBps)} e juros de {percentText(policy.lateInterestMonthlyBps)} ao mês. Lembretes automáticos no vencimento{reminderDays.length ? ` e com ${reminderDays.join(", ")} dia(s) de atraso` : ""}.</p></details>
    <FinanceSummary label="Carteira vencida de todas as lojas" metrics={[
      { label: "Valor original vencido", value: totalCents === null ? "Indisponível" : formatCents(totalCents), detail: totalCount === null ? undefined : `${totalCount} parcela(s) em aberto de todas as lojas`, href: `${hrefFor("todas", { loja: "", q: "" })}#lista-vencidas` },
      { label: "Promessas até hoje", value: error ? "Indisponível" : promisesDue, detail: "Em vendas do volume carregado" },
      { label: "Vendas sem contato", value: error ? "Indisponível" : noContact, detail: "Em vendas do volume carregado" },
      { label: "Parcelas de acordos em atraso", value: agreementsError || agreementCount === null ? "Indisponível" : agreementCount, detail: "Parcelas vencidas de todos os acordos ativos", href: "#acordos-vencidos" },
    ]} />

    <RecoveryPanel client={client} period={recoveryPeriod} view={recoveryView} page={recoveryPage} today={today} />
    {!error && <details className="ob-card ob-fold">
      <summary>Lojas com mais atraso no volume carregado</summary>
      {storeRank.length === 0 ? <p className="ob-ghost">Nenhuma loja com parcela vencida.</p> : <ul className="ob-bars">{storeRank.map((store) => <li key={store.id}><Link href={hrefFor(bucket.key, { loja: storeFilter === store.id ? "" : store.id })} aria-current={storeFilter === store.id ? "page" : undefined}><span>{storeName.get(store.id) ?? "Loja"}</span><span className="ob-track"><i className="om-grow" style={{ width: `${store.cents / storeMax * 100}%` }} /></span><b>{formatCents(store.cents)}</b></Link></li>)}</ul>}
    </details>}
    <FinanceTools title="Ferramentas de cobrança" items={[
      { label: "Cobrança de hoje", description: "Priorize promessas e retornos com os canais disponíveis.", href: "/operador/cobranca-hoje" },
      { label: "Planilha de baixas", description: "Confira créditos externos e importe pagamentos em lote.", href: "/operador/cobrancas/lote?tipo=baixas" },
      { label: "Avisos automáticos", description: "Analise a fila e o retorno de WhatsApp e e-mail.", href: "/operador/cobrancas/lembretes" },
    ]} />
  </div>;
}
