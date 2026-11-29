import { TableScroll } from "@/components/ui/data-table";
import { queryText } from "@/lib/ui/search-params.mjs";
import Link from "next/link";
import { ListToolbar } from "@/components/ui/list-toolbar";
import { FinanceSummary, FinanceTools } from "@/components/finance-workspace";
import { lateChargesCents, readCollectionPolicy } from "@/lib/billing/late-charges";
import { Handshake, Mail, MessageCircle, PhoneCall, X } from "lucide-react";
import { ActionMenu } from "@/components/action-menu";
import { ManualPaymentForm } from "@/components/billing/manual-payment-form";
import { writeOffInstallment } from "@/app/actions/compliance";
import { sendCollectionNow } from "@/app/actions/collection-send";
import { CancelForm } from "@/components/cancel-form";
import { CollectionContactForm, CollectionHistory, contactSummary, PromiseActions, type CollectionContact } from "@/components/billing/collection-contact";
import { reverseWriteOff } from "@/app/actions/operator-edits";
import { ConfirmAction } from "@/components/confirm-action";
import { operatorCan } from "@/lib/operator/permissions";
import { OperatorListSavedFilters } from "@/components/operator/list-saved-filters";
import { loadOperatorListFilters, OVERDUE_FILTER_LABELS } from "@/lib/operator/saved-list-filters";
import { parseUnitId } from "@/lib/store/active-unit.mjs";
import { ErrorNote } from "@/components/ui";
import { ListPagination, positivePage } from "@/components/list-pagination";
import { requireOperator } from "@/lib/operator/context";
import { dialNumber } from "@/lib/operator/sales-customers-view";
import { daysBetween } from "@/lib/operator/finance-view";
import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import { loadSaleContexts } from "@/lib/queries/billing";
import { addDays } from "@/lib/ui/dates";
import { formatCents, formatDay, todayInBrazil } from "@/lib/ui/labels";
import { RecoveryPanel } from "./recovery-panel";
import { readRecoveryPeriod, readRecoveryView } from "./portfolio";
import "./vencidas.css";

const BUCKETS = [
  { key: "todas", min: 1, max: Infinity },
  { key: "ate-7", min: 1, max: 7 },
  { key: "8-30", min: 8, max: 30 },
  { key: "mais-30", min: 31, max: Infinity },
] as const;
const AGREEMENT_PAGE_SIZE = 50;
const CONTACT_PAGE_SIZE = 50;
type OverdueItem = {
  id: string; store_id: string; sale_id: string; installment_number: number;
  due_on: string; amount_cents: number; boleto_url: string | null; written_off_at: string | null; late_days: number;
};
type OverdueWorkbench = {
  items: OverdueItem[]; total: number; total_count: number; total_cents: number;
  aging: { bucket: number; count: number; cents: number }[];
  store_rank: { id: string; cents: number }[];
  no_contact: number; promises_due: number; agenda: CollectionContact[]; contacts: CollectionContact[];
  picked: OverdueItem | null; picked_siblings: number | null;
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Overdue installments of every store: aging funnel on top, dense list, and a side pane with the customer and the actions. */
export default async function OperatorOverduePage({ searchParams }: { searchParams: Promise<{ faixa?: string; q?: string; loja?: string; sel?: string; baixa?: string; erro?: string; contato?: string; perda?: string; promessa?: string; pagina?: string; cobranca?: string; via?: string; motivo?: string; mes?: string; visao?: string; pagina_recuperacao?: string; pagina_acordos?: string; pagina_contatos?: string; filtro_salvo?: string }> }) {
  const { client, membership, user } = await requireOperator();
  const canFinance = operatorCan(membership.operator_role, "finance");
  const params = await searchParams;
  const today = todayInBrazil();
  const recoveryPeriod = readRecoveryPeriod(params.mes, today);
  const recoveryView = readRecoveryView(params.visao);
  const recoveryPage = positivePage(params.pagina_recuperacao);
  const agreementPage = positivePage(params.pagina_acordos);
  const contactPage = positivePage(params.pagina_contatos);
  const rawQuery = queryText(params.q);
  const storeFilter = parseUnitId(params.loja) ?? "";
  const selectedId = UUID.test(params.sel ?? "") ? params.sel! : null;
  const bucket = BUCKETS.find((item) => item.key === params.faixa) ?? BUCKETS[0];
  const bucketLabel = OVERDUE_FILTER_LABELS[bucket.key];
  const savedSelection = new URLSearchParams({ faixa: bucket.key });
  if (storeFilter) savedSelection.set("loja", storeFilter);
  const pageSize = 50;
  const page = positivePage(params.pagina);
  const [{ data, error }, { data: stores, error: storesError }, { data: settings }, { data: agreementOverdue, count: agreementCount, error: agreementsError }, saved] = await Promise.all([
    client.rpc("operator_overdue_workbench", { p_query: rawQuery, p_store_id: storeFilter || null, p_min_days: bucket.min, p_max_days: Number.isFinite(bucket.max) ? bucket.max : null, p_page: page, p_selected: selectedId }),
    loadOperatorStoreOptions(client),
    client.rpc("collection_policy_calendar"),
    client.from("agreement_installments").select("id, number, is_entry, due_on, amount_cents, boleto_url, agreements!inner(sale_id, status), stores(name)", { count: "exact" })
      .eq("status", "open").eq("agreements.status", "active").lt("due_on", today)
      .order("due_on").order("id").range((agreementPage - 1) * AGREEMENT_PAGE_SIZE, agreementPage * AGREEMENT_PAGE_SIZE - 1),
    loadOperatorListFilters(client, "vencidas", user.id),
  ]);
  const result = data as OverdueWorkbench | null;
  const agreementLate = (agreementsError ? [] : agreementOverdue ?? []).map((item) => {
    const agreement = Array.isArray(item.agreements) ? item.agreements[0] : item.agreements;
    const store = Array.isArray(item.stores) ? item.stores[0] : item.stores;
    return { ...item, saleId: agreement?.sale_id ?? null, storeName: store?.name ?? null };
  });
  const reminderDays = ((settings?.overdue_reminder_days ?? [3, 7]) as number[]).slice(0, 5);
  const items = result?.items ?? [];
  const selected = result?.picked;
  const agendaContacts = result?.agenda ?? [];
  const [sales, contactHistory, { data: jobs }] = await Promise.all([
    loadSaleContexts(client, [
      ...items.map((item) => item.sale_id),
      ...agendaContacts.map((contact) => contact.sale_id),
      ...agreementLate.flatMap((item) => item.saleId ? [item.saleId] : []),
      ...(selected ? [selected.sale_id] : []),
    ]),
    selected ? client.from("collection_contacts")
      .select("id, sale_id, installment_id, channel, outcome, promised_on, note, created_at, promise_status", { count: "exact" })
      .eq("sale_id", selected.sale_id).order("created_at", { ascending: false }).order("id")
      .range((contactPage - 1) * CONTACT_PAGE_SIZE, contactPage * CONTACT_PAGE_SIZE - 1)
      : Promise.resolve({ data: [], count: 0, error: null }),
    selected ? client.from("notification_jobs").select("reminder_kind").eq("installment_id", selected.id).eq("status", "sent") : Promise.resolve({ data: [] }),
  ]);
  const pickedSale = selected ? sales.get(selected.sale_id) : undefined;
  const { data: pickedCustomer } = pickedSale?.customerId ? await client.from("customers").select("phone").eq("id", pickedSale.customerId).maybeSingle() : { data: null };
  const lastContact = new Map((result?.contacts ?? []).map((contact) => [contact.sale_id, contact]));
  const storeName = new Map((stores ?? []).map((store) => [store.id, store.name]));
  const sentLate = new Set((jobs ?? []).map((job) => job.reminder_kind));
  const pageRows = items.map((item) => ({ item, sale: sales.get(item.sale_id), late: item.late_days }));
  const totalCents = result?.total_cents ?? null;
  const totalCount = result?.total_count ?? null;
  const promisesDue = result?.promises_due ?? 0;
  const agenda = agendaContacts.map((contact) => ({ contact, sale: sales.get(contact.sale_id) }));
  const noContact = result?.no_contact ?? 0;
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
    const value = search.toString().replaceAll("+", "%20");
    return value ? `/operador/vencidas?${value}` : "/operador/vencidas";
  };
  const agreementHref = (target: number) => `${hrefFor(bucket.key, { pagina_acordos: target > 1 ? String(target) : "" })}#acordos-vencidos`;
  const agingLabels = [["1 a 7 dias", "ate-7"], ["8 a 15 dias", "8-30"], ["16 a 30 dias", "8-30"], ["31 a 60 dias", "mais-30"], ["61 a 90 dias", "mais-30"], ["mais de 90 dias", "mais-30"]];
  const aging = agingLabels.map(([label, bucket], index) => {
    const range = result?.aging.find((item) => item.bucket === index + 1);
    return { label, bucket, cents: range?.cents ?? 0, count: range?.count ?? 0, tone: index < 2 ? "is-mild" : index < 4 ? "is-mid" : "is-severe" };
  });
  const agingMax = Math.max(0, ...aging.map((range) => range.cents));
  const pageHref = (target: number) => hrefFor(bucket.key, { pagina: target > 1 ? String(target) : "" });
  const storeRank = result?.store_rank ?? [];
  const storeMax = Math.max(1, ...storeRank.map((store) => store.cents));

  const picked = selected ? { item: selected, sale: pickedSale, late: selected.late_days } : null;
  const pickedPhone = dialNumber(pickedCustomer?.phone);
  const policy = readCollectionPolicy(settings, pickedSale ?? null);
  const pickedUpdated = picked ? picked.item.amount_cents + lateChargesCents(picked.item.amount_cents, picked.item.due_on, today, policy) : 0;
  const pickedSiblings = result?.picked_siblings ?? 0;
  const pickedReturn = picked ? hrefFor(bucket.key, { sel: picked.item.id, pagina: page > 1 ? String(page) : "" }) : hrefFor(bucket.key);
  const contactHref = (target: number) => hrefFor(bucket.key, {
    sel: picked?.item.id ?? "", pagina: page > 1 ? String(page) : "", pagina_contatos: String(target),
  });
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
        <div className="ob-head"><div><h2 id="vc-list-title">Em atraso</h2><p>Mais antigas primeiro</p></div><span className="ob-chip is-on">{error ? "—" : result?.total ?? 0}</span></div>
        <ListToolbar action="/operador/vencidas#lista-vencidas" label="Filtrar parcelas vencidas"
          hidden={{ faixa: bucket.key === "todas" ? "" : bucket.key, mes: params.mes ? recoveryPeriod.month : "", visao: recoveryView }}
          search={{ name: "q", value: rawQuery, placeholder: "Cliente, protocolo ou loja" }}
          filterCount={storeFilter ? 1 : 0}
          filters={<label>Loja<select name="loja" defaultValue={storeFilter}><option value="">Todas as lojas</option>{storeFilter && !storeName.has(storeFilter) && <option value={storeFilter}>Loja selecionada</option>}{(stores ?? []).map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select></label>}
          active={[
            ...(rawQuery ? [{ label: `Busca: ${rawQuery}`, removeHref: `${hrefFor(bucket.key, { q: "" })}#lista-vencidas` }] : []),
            ...(storeFilter ? [{ label: `Loja: ${storeName.get(storeFilter) ?? "selecionada"}`, removeHref: `${hrefFor(bucket.key, { loja: "" })}#lista-vencidas` }] : []),
          ]}
          clearHref={rawQuery || storeFilter || bucket.key !== "todas" ? "/operador/vencidas#lista-vencidas" : undefined}
          tabs={BUCKETS.map((item) => ({ label: OVERDUE_FILTER_LABELS[item.key], href: `${hrefFor(item.key)}#lista-vencidas`, current: item.key === bucket.key }))} tabsLabel="Dias de atraso" />
        <OperatorListSavedFilters scope="vencidas" current={savedSelection.toString()} saved={saved} storeNames={storeName} searching={Boolean(rawQuery)} feedback={params.filtro_salvo} />
        {storesError && <ErrorNote retry>Não foi possível carregar as opções de loja.</ErrorNote>}
        {error && <ErrorNote retry>Não foi possível carregar as parcelas vencidas.</ErrorNote>}
        {!error && (result?.total ?? 0) === 0 && <div className="vc-empty"><strong>{totalCount === 0 ? "Nenhuma parcela vencida" : "Nenhuma parcela neste filtro"}</strong><span>{totalCount === 0 ? "Quando uma parcela passar do vencimento sem pagamento, ela aparece aqui com os dias de atraso e o valor atualizado." : "Mude a faixa, a loja ou a busca para ver as outras parcelas."}</span>{totalCount === 0 ? <Link className="ob-btn is-dark" href="/operador/cobrancas">Ver cobranças</Link> : <Link className="ob-btn is-dark" href="/operador/vencidas">Limpar filtros</Link>}</div>}
        {pageRows.length > 0 && <TableScroll label={`Parcelas vencidas · ${bucketLabel}`} className="vc-scroll"><table className="vc-table vc-main-table" role="table" aria-label={`Parcelas vencidas · ${bucketLabel}`}>
          <thead><tr><th scope="col">Cliente / loja</th><th scope="col">Parcela</th><th scope="col">Valor hoje</th><th scope="col">Último contato</th></tr></thead>
          <tbody>{pageRows.map(({ item, sale, late }) => {
            const last = lastContact.get(item.sale_id);
            return <tr key={item.id} className={`${late > 30 ? "is-priority" : ""}${picked?.item.id === item.id ? " is-picked" : ""}`}>
              <td><Link href={hrefFor(bucket.key, { sel: item.id, pagina: page > 1 ? String(page) : "" }) + "#parcela-selecionada"} className="row-title" aria-current={picked?.item.id === item.id ? "true" : undefined}>{sale?.customerName ?? "Cliente"}</Link><small>{sale?.protocol} · {storeName.get(item.store_id) ?? "Loja"}</small></td>
              <td><span className="vc-late">{item.installment_number}/{sale?.installmentCount ?? "—"} · {formatDay(item.due_on)}</span><small>{late} dia{late === 1 ? "" : "s"} de atraso{item.written_off_at ? " · baixada como perda" : ""}</small></td>
              <td className="vc-amount">{formatCents(item.amount_cents + lateChargesCents(item.amount_cents, item.due_on, today, readCollectionPolicy(settings, sale ?? null)))}<small>original {formatCents(item.amount_cents)}</small></td>
              <td>{last ? contactSummary(last) : "Sem contato"}{last && <small>{formatDay(last.created_at.slice(0, 10))}</small>}</td>
            </tr>;
          })}</tbody>
        </table></TableScroll>}
        {!error && <ListPagination page={page} count={result?.total ?? 0} pageSize={pageSize} href={target => pageHref(target) + "#lista-vencidas"} label="Páginas das parcelas vencidas" />}
      </section>

      {(picked || agenda.length > 0) && <aside className="vc-side" aria-label="Cliente e ações">
        {picked && <section className="ob-card vc-pane" id="parcela-selecionada" tabIndex={-1} aria-labelledby="vc-pick-title">
          <div className="ob-head"><div><h2 id="vc-pick-title">{picked.sale?.customerName ?? "Cliente"}</h2><p>{picked.sale?.protocol} · {storeName.get(picked.item.store_id) ?? "Loja"}</p></div><Link className="ob-arrow" href={pageHref(page) + "#lista-vencidas"} aria-label="Fechar parcela"><X size={16} aria-hidden="true" /></Link></div>
          <div className="vc-pane-amount"><strong className="ob-big">{formatCents(pickedUpdated)}</strong><small>hoje · original {formatCents(picked.item.amount_cents)} · parcela {picked.item.installment_number}/{picked.sale?.installmentCount ?? "—"} venceu {formatDay(picked.item.due_on)} ({picked.late} dia{picked.late === 1 ? "" : "s"})</small>{pickedSiblings > 1 && <small>Esta venda tem {pickedSiblings} parcelas vencidas.</small>}</div>
          <ul className="vc-reminders" aria-label="Lembretes de atraso">{reminderDays.map((days) => <li key={days}>{days}d: {sentLate.has(`overdue_${days}`) ? "enviado" : picked.late >= days ? "pendente" : formatDay(addDays(picked.item.due_on, days))}</li>)}</ul>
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
          <details id="historico-contatos" className="scroll-mt-28" open={typeof params.pagina_contatos === "string"}>
            <summary className="disclosure-button">Histórico de contatos</summary>
            {contactHistory.error ? <>
              <ErrorNote retry>Não foi possível carregar o histórico de contatos.</ErrorNote>
              {contactHistory.error.code === "PGRST103" && contactPage > 1 &&
                <Link className="button-secondary" href={contactHref(1) + "#historico-contatos"}>Voltar à primeira página</Link>}
            </> : <>
              <CollectionHistory contacts={contactHistory.data ?? []} canManage={canFinance} returnTo={contactHref(contactPage)} />
              <ListPagination page={contactPage} count={contactHistory.count ?? 0} pageSize={CONTACT_PAGE_SIZE}
                label="Páginas do histórico de contatos" href={(target) => contactHref(target) + "#historico-contatos"} />
            </>}
          </details>
        </section>}

        {agenda.length > 0 && <section className="ob-card">
          <div className="ob-head"><div><h2>Agenda de hoje</h2><p>Promessas e retornos combinados até hoje</p></div><span className="ob-chip is-on">{promisesDue}</span></div>
          <ul className="ob-list">{agenda.map(({ contact, sale }) => <li key={contact.id}><div className={contact.promised_on! < today ? "vc-agenda is-late" : "vc-agenda"}>
            <span className="ob-txt"><strong>{sale?.customerName ?? "Cliente"}</strong><small>{contactSummary(contact)}{contact.note ? ` · ${contact.note}` : ""}</small></span>
            {sale && <Link href={`/operador/solicitacoes/${sale.applicationId}`} className="ob-chip">Abrir venda</Link>}
            {canFinance && <PromiseActions contact={contact} returnTo={pickedReturn} />}
          </div></li>)}</ul>
          {promisesDue > agenda.length && <Link href="/operador/cobranca-hoje" className="ob-chip">Ver agenda de cobrança</Link>}
        </section>}
      </aside>}
    </div>

    <section className="ob-card scroll-mt-28" id="acordos-vencidos" aria-labelledby="acordos-vencidos-titulo">
      <div className="ob-head"><div><h2 id="acordos-vencidos-titulo">Parcelas de acordo vencidas</h2><p>Todas as lojas · em aberto nos acordos ativos · {agreementCount === null ? "contagem indisponível" : `${agreementCount} parcela(s)`}</p></div></div>
      {agreementsError && <ErrorNote retry>Não foi possível carregar as parcelas de acordos.</ErrorNote>}
      {agreementsError?.code === "PGRST103" && agreementPage > 1 && <Link className="ob-btn" href={agreementHref(1)}>Voltar à primeira página</Link>}
      {!agreementsError && agreementCount === 0 && <p className="ob-ghost">Nenhuma parcela de acordo ativo está vencida.</p>}
      {agreementLate.length > 0 && <TableScroll label="Parcelas de acordo vencidas" className="vc-scroll"><table className="vc-table" aria-label="Parcelas de acordo vencidas">
        <thead><tr><th scope="col">Cliente / protocolo</th><th scope="col">Loja</th><th scope="col">Parcela</th><th scope="col">Vencimento</th><th scope="col">Valor hoje</th><th scope="col"><span className="screen-reader-only">Ações</span></th></tr></thead>
        <tbody>{agreementLate.map((item) => {
          const sale = item.saleId ? sales.get(item.saleId) : undefined;
          const lateDays = daysBetween(item.due_on, today);
          return <tr key={item.id} className={lateDays > 30 ? "is-priority" : ""}>
            <td>{sale ? <Link href={`/operador/solicitacoes/${sale.applicationId}`} className="row-title">{sale.customerName}</Link> : <strong>Cliente</strong>}<small>{sale?.protocol}</small></td>
            <td>{item.storeName ?? "Loja"}</td>
            <td>{item.is_entry ? "Entrada do acordo" : `Acordo ${item.number}`}<small>{item.boleto_url ? "Boleto registrado" : "Sem boleto"}</small></td>
            <td className="vc-late">{formatDay(item.due_on)}<small>{lateDays} dia{lateDays === 1 ? "" : "s"} de atraso</small></td>
            <td className="vc-amount">{formatCents(item.amount_cents + lateChargesCents(item.amount_cents, item.due_on, today, readCollectionPolicy(settings, sale ?? null)))}<small>original {formatCents(item.amount_cents)}</small></td>
            <td>{sale && <Link href={`/operador/solicitacoes/${sale.applicationId}?aba=venda#acordo`} className="ob-chip">Abrir acordo</Link>}</td>
          </tr>;
        })}</tbody>
      </table></TableScroll>}
      {!agreementsError && agreementCount !== null && <ListPagination page={agreementPage} count={agreementCount} pageSize={AGREEMENT_PAGE_SIZE} href={agreementHref} label="Páginas dos acordos vencidos" />}
    </section>
    <p className="ob-quiet">Multa e juros seguem o contrato de cada venda. Lembretes de atraso saem pelos canais configurados.</p>
    {!error && <details className="ob-card vc-funnel"><summary>Faixas de atraso</summary>
        <div className="ob-head"><div><h2 id="aging-title">Envelhecimento da carteira vencida</h2><p>Valor em atraso por faixa de dias · toque para filtrar</p></div></div>
        <ol className="vc-tiles">{aging.map((range) => <li key={range.label}><Link href={hrefFor(range.bucket)} className={range.tone}>
          <small>{range.label}</small><strong>{formatCents(range.cents)}</strong><span>{range.count} parcela(s)</span>
          <i aria-hidden="true"><b className="om-grow-y" style={{ height: `${agingMax ? Math.max(range.cents ? 6 : 0, range.cents / agingMax * 100) : 0}%` }} /></i>
        </Link></li>)}</ol>
      </details>}
    <details className="ob-card"><summary>Encargos e lembretes</summary><p className="ob-quiet">As taxas da venda são registradas no aceite. Lembretes automáticos no vencimento{reminderDays.length ? ` e com ${reminderDays.join(", ")} dia(s) de atraso` : ""}.</p></details>
    <FinanceSummary label="Carteira vencida de todas as lojas" metrics={[
      { label: "Valor original vencido", value: totalCents === null ? "Indisponível" : formatCents(totalCents), detail: totalCount === null ? undefined : `${totalCount} parcela(s) em aberto de todas as lojas`, href: `${hrefFor("todas", { loja: "", q: "" })}#lista-vencidas` },
      { label: "Promessas até hoje", value: error ? "Indisponível" : promisesDue, detail: "Em vendas com parcelas vencidas" },
      { label: "Vendas sem contato", value: error ? "Indisponível" : noContact, detail: "Em vendas com parcelas vencidas" },
      { label: "Parcelas de acordos em atraso", value: agreementsError || agreementCount === null ? "Indisponível" : agreementCount, detail: "Parcelas vencidas de todos os acordos ativos", href: "#acordos-vencidos" },
    ]} />

    <RecoveryPanel client={client} period={recoveryPeriod} view={recoveryView} page={recoveryPage} today={today} />
    {!error && <details className="ob-card ob-fold">
      <summary>Lojas com maior saldo em atraso</summary>
      {storeRank.length === 0 ? <p className="ob-ghost">Nenhuma loja com parcela vencida.</p> : <ul className="ob-bars">{storeRank.map((store) => <li key={store.id}><Link href={hrefFor(bucket.key, { loja: storeFilter === store.id ? "" : store.id })} aria-current={storeFilter === store.id ? "page" : undefined}><span>{storeName.get(store.id) ?? "Loja"}</span><span className="ob-track"><i className="om-grow" style={{ width: `${store.cents / storeMax * 100}%` }} /></span><b>{formatCents(store.cents)}</b></Link></li>)}</ul>}
    </details>}
    <FinanceTools title="Ferramentas de cobrança" items={[
      { label: "Cobrança de hoje", description: "Priorize promessas e retornos com os canais disponíveis.", href: "/operador/cobranca-hoje" },
      { label: "Planilha de baixas", description: "Confira créditos externos e importe pagamentos em lote.", href: "/operador/cobrancas/lote?tipo=baixas" },
      { label: "Avisos automáticos", description: "Analise a fila e o retorno de WhatsApp e e-mail.", href: "/operador/cobrancas/lembretes" },
    ]} />
  </div>;
}
