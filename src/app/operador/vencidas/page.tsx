import { queryText } from "@/lib/ui/search-params.mjs";
import Link from "next/link";
import { lateChargesCents, readCollectionPolicy } from "@/lib/billing/late-charges";
import { CalendarClock, Download, Handshake, Mail, MessageCircle, PhoneCall, RefreshCw, TrendingDown, Wallet, X } from "lucide-react";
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
import { positivePage } from "@/components/list-pagination";
import { requireOperator } from "@/lib/operator/context";
import { dialNumber } from "@/lib/operator/sales-customers-view";
import { daysBetween } from "@/lib/operator/finance-view";
import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import { loadSaleContexts } from "@/lib/queries/billing";
import { addDays } from "@/lib/ui/dates";
import { formatCents, formatDay, todayInBrazil } from "@/lib/ui/labels";
import { RecoveryPanel } from "./recovery-panel";
import { CollectionProtoTable, type CollectionProtoInstallment, type CollectionProtoRow } from "@/components/op/collection-proto";
import { readRecoveryPeriod, readRecoveryView } from "./portfolio";
import { AdminMetric, AdminMetrics, AdminPagination, AdminPanel, AdminScreen, AdminTable, AdminTool, AdminToolbar, AdminToolSeparator, AdminWorkspace } from "@/components/operator/admin-ui";
import "./operator-overdue.css";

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
export default async function OperatorOverduePage({ searchParams }: { searchParams: Promise<{ faixa?: string; q?: string; loja?: string; sel?: string; abrir?: string; baixa?: string; erro?: string; contato?: string; perda?: string; promessa?: string; pagina?: string; cobranca?: string; via?: string; motivo?: string; mes?: string; visao?: string; pagina_recuperacao?: string; pagina_acordos?: string; pagina_contatos?: string; filtro_salvo?: string }> }) {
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
  const protoRows: CollectionProtoRow[] = pageRows.map(({ item, sale, late }) => ({ sale_id: item.sale_id, application_id: sale?.applicationId ?? "", store_name: storeName.get(item.store_id) ?? "Loja", customer_name: sale?.customerName ?? "Cliente", phone: "", overdue_cents: item.amount_cents + lateChargesCents(item.amount_cents, item.due_on, today, readCollectionPolicy(settings, sale ?? null)), overdue_count: 1, max_days_late: late, last_contact_at: lastContact.get(item.sale_id)?.created_at ?? null, promised_on: lastContact.get(item.sale_id)?.promised_on ?? null, broken_promise: false }));
  const protoBySale = new Map<string, CollectionProtoInstallment[]>(pageRows.map(({ item }) => [item.sale_id, [{ id: item.id, sale_id: item.sale_id, installment_number: item.installment_number, due_on: item.due_on, amount_cents: item.amount_cents, boleto_url: item.boleto_url, digitable_line: null, written_off_at: item.written_off_at }]]));

  return <AdminScreen>
    <div className="oo-page">
    <div className="screen-head"><AdminToolbar eyebrow="Carteira › Cobrança" title="Parcelas vencidas" subtitle={error ? "Lista indisponível" : `${result?.total ?? 0} parcela(s) · ${bucketLabel}`}>
      <AdminTool primary icon={<CalendarClock />} label="Cobrança de hoje" href="/operador/cobranca-hoje" />
      {canFinance && <AdminTool icon={<Download />} label="Exportar carteira" href="/operador/vencidas/exportar" download />}
      <AdminTool icon={<TrendingDown />} label="Perdas e recuperação" href="#recuperacao" />
      <AdminToolSeparator />
      <AdminTool icon={<Wallet />} label="Financeiro" href="/operador/financeiro" />
      <AdminTool icon={<RefreshCw />} label="Atualizar" href={pageHref(page) + "#lista-vencidas"} />
    </AdminToolbar></div>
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

    <AdminWorkspace filters={<><AdminPanel title="Filtros">
        <form method="get" action="/operador/vencidas#lista-vencidas" className="a2-filter-box oo-filter-form">
          {bucket.key !== "todas" && <input type="hidden" name="faixa" value={bucket.key} />}{params.mes && <input type="hidden" name="mes" value={recoveryPeriod.month} />}{recoveryView && <input type="hidden" name="visao" value={recoveryView} />}
          <label className="oo-search">Cliente, protocolo ou loja<input type="search" name="q" defaultValue={rawQuery} placeholder="Cliente, protocolo ou loja" /></label>
          <label>Loja<select name="loja" defaultValue={storeFilter}><option value="">Todas as lojas</option>{storeFilter && !storeName.has(storeFilter) && <option value={storeFilter}>Loja selecionada</option>}{(stores ?? []).map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select></label>
          <div className="a2-filter-actions"><Link className="a2-button is-secondary" href="/operador/vencidas#lista-vencidas">Limpar</Link><button className="a2-button is-primary" type="submit">Pesquisar</button></div>
        </form>
    </AdminPanel>
    <AdminPanel title="Filtros salvos">
        <OperatorListSavedFilters scope="vencidas" current={savedSelection.toString()} saved={saved} storeNames={storeName} searching={Boolean(rawQuery)} feedback={params.filtro_salvo} />
    </AdminPanel></>}>
    <div className="card card-pad"><h2 className="section-title">Filtros salvos</h2><OperatorListSavedFilters scope="vencidas" current={savedSelection.toString()} saved={saved} storeNames={storeName} searching={Boolean(rawQuery)} feedback={params.filtro_salvo} /></div>
    <CollectionProtoTable rows={protoRows} bySale={protoBySale} today={today} returnTo={hrefFor(bucket.key)} openId={params.abrir} canSend={canFinance} whatsappOpen={true} emailReady={true} updatedAmount={(item) => item.amount_cents + lateChargesCents(item.amount_cents, item.due_on, today, readCollectionPolicy(settings, sales.get(item.sale_id) ?? null))} reasonLabel={() => "Atrasada"} tabs={[{ href: "/operador/cobranca-hoje", label: "Hoje" }, { href: "/operador/vencidas", label: "Atrasados e acordos", count: result?.total ?? 0, active: true }, { href: "/operador/cobrancas", label: "Todas as parcelas" }]} searchValue={rawQuery} />
    <div style={{ display: "none" }} className={picked || agenda.length ? "oo-work has-side" : "oo-work"}>
      <div id="lista-vencidas" tabIndex={-1} className="oo-list-anchor"><AdminPanel title="Em atraso" description="As parcelas mais antigas aparecem primeiro." className="oo-list">
        <div className="oo-age-tabs" aria-label="Filtrar por dias de atraso">{BUCKETS.map((item) => <Link key={item.key} href={`${hrefFor(item.key)}#lista-vencidas`} aria-current={item.key === bucket.key ? "page" : undefined}>{OVERDUE_FILTER_LABELS[item.key]}</Link>)}</div>
        {storesError && <ErrorNote retry>Não foi possível carregar as opções de loja.</ErrorNote>}
        {error && <ErrorNote retry>Não foi possível carregar as parcelas vencidas.</ErrorNote>}
        {!error && (result?.total ?? 0) === 0 && <div className="vc-empty"><strong>{totalCount === 0 ? "Nenhuma parcela vencida" : "Nenhuma parcela neste filtro"}</strong><span>{totalCount === 0 ? "Quando uma parcela passar do vencimento sem pagamento, ela aparece aqui com os dias de atraso e o valor atualizado." : "Mude a faixa, a loja ou a busca para ver as outras parcelas."}</span>{totalCount === 0 ? <Link className="a2-button is-primary" href="/operador/cobrancas">Ver cobranças</Link> : <Link className="a2-button is-primary" href="/operador/vencidas">Limpar filtros</Link>}</div>}
        {pageRows.length > 0 && <div className="oo-table-frame"><AdminTable label={`Parcelas vencidas · ${bucketLabel}`}><thead>
          <tr><th scope="col">Cliente / loja</th><th scope="col">Parcela</th><th scope="col">Valor hoje</th><th scope="col">Último contato</th></tr></thead>
          <tbody>{pageRows.map(({ item, sale, late }) => {
            const last = lastContact.get(item.sale_id);
            return <tr key={item.id} className={`${late > 30 ? "is-priority" : ""}${picked?.item.id === item.id ? " is-picked" : ""}`}>
              <td data-label="Cliente / loja"><Link href={hrefFor(bucket.key, { sel: item.id, pagina: page > 1 ? String(page) : "" }) + "#parcela-selecionada"} className="row-title" aria-current={picked?.item.id === item.id ? "true" : undefined}>{sale?.customerName ?? "Cliente"}</Link><small>{sale?.protocol} · {storeName.get(item.store_id) ?? "Loja"}</small></td>
              <td data-label="Parcela"><span className="vc-late">{item.installment_number}/{sale?.installmentCount ?? "—"} · {formatDay(item.due_on)}</span><small>{late} dia{late === 1 ? "" : "s"} de atraso{item.written_off_at ? " · baixada como perda" : ""}</small></td>
              <td data-label="Valor hoje" className="vc-amount">{formatCents(item.amount_cents + lateChargesCents(item.amount_cents, item.due_on, today, readCollectionPolicy(settings, sale ?? null)))}<small>original {formatCents(item.amount_cents)}</small></td>
              <td data-label="Último contato">{last ? contactSummary(last) : "Sem contato"}{last && <small>{formatDay(last.created_at.slice(0, 10))}</small>}</td>
            </tr>;
          })}</tbody></AdminTable></div>}
        {!error && <AdminPagination page={page} count={result?.total ?? 0} pageSize={pageSize} href={target => pageHref(target) + "#lista-vencidas"} label="Páginas das parcelas vencidas" />}
      </AdminPanel></div>

      {(picked || agenda.length > 0) && <aside className="vc-side" aria-label="Cliente e ações">
        {picked && <section className="oo-panel vc-pane" id="parcela-selecionada" tabIndex={-1} aria-labelledby="vc-pick-title">
          <div className="oo-head"><div><h2 id="vc-pick-title">{picked.sale?.customerName ?? "Cliente"}</h2><p>{picked.sale?.protocol} · {storeName.get(picked.item.store_id) ?? "Loja"}</p></div><Link className="oo-close" href={pageHref(page) + "#lista-vencidas"} aria-label="Fechar parcela"><X size={16} aria-hidden="true" /></Link></div>
          <div className="vc-pane-amount"><strong className="oo-big">{formatCents(pickedUpdated)}</strong><small>hoje · original {formatCents(picked.item.amount_cents)} · parcela {picked.item.installment_number}/{picked.sale?.installmentCount ?? "—"} venceu {formatDay(picked.item.due_on)} ({picked.late} dia{picked.late === 1 ? "" : "s"})</small>{pickedSiblings > 1 && <small>Esta venda tem {pickedSiblings} parcelas vencidas.</small>}</div>
          <ul className="vc-reminders" aria-label="Lembretes de atraso">{reminderDays.map((days) => <li key={days}>{days}d: {sentLate.has(`overdue_${days}`) ? "enviado" : picked.late >= days ? "pendente" : formatDay(addDays(picked.item.due_on, days))}</li>)}</ul>
          {canFinance && <form action={sendCollectionNow} className="vc-send">
            <input type="hidden" name="sale_id" value={picked.item.sale_id} /><input type="hidden" name="return_to" value={pickedReturn} />
            <button className="a2-button is-primary" type="submit" name="channel" value="whatsapp" title="Envia pelo WhatsApp da CredCompras"><MessageCircle size={14} aria-hidden="true" /> Cobrar agora no WhatsApp</button>
            <button className="a2-button is-secondary" type="submit" name="channel" value="email"><Mail size={14} aria-hidden="true" /> Cobrar por e-mail</button>
          </form>}
          <details className="oo-more"><summary className="a2-button is-secondary">Mais ações</summary><div className="oo-more-items">
            {picked.sale && <Link className="a2-button is-secondary" href={`/operador/solicitacoes/${picked.sale.applicationId}`}>Abrir ficha</Link>}
            {canFinance && picked.sale && <Link className="a2-button is-secondary" href={`/operador/solicitacoes/${picked.sale.applicationId}#acordo`}><Handshake size={14} aria-hidden="true" /> Fazer acordo</Link>}
            {boletoHref ? <a className="a2-button is-secondary" href={boletoHref} target="_blank" rel="noreferrer">2ª via do boleto</a> : <span className="oo-muted">Sem boleto registrado</span>}
            {pickedPhone && <a className="a2-button is-secondary" href={`https://wa.me/${pickedPhone}?text=${encodeURIComponent(`Olá, ${picked.sale?.customerName.split(" ")[0] ?? ""}. Aqui é da CredCompras. A parcela ${picked.item.installment_number} da sua compra (protocolo ${picked.sale?.protocol ?? ""}) venceu em ${formatDay(picked.item.due_on)}, no valor de ${formatCents(picked.item.amount_cents)}. Podemos ajudar com o pagamento?`)}`} target="_blank" rel="noreferrer">Abrir conversa</a>}
            {pickedPhone && <a className="a2-button is-secondary" href={`tel:+${pickedPhone}`}><PhoneCall size={14} aria-hidden="true" /> Ligar</a>}
            {!pickedPhone && <span className="oo-muted">Sem telefone</span>}
          </div></details>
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
                <Link className="a2-button is-secondary" href={contactHref(1) + "#historico-contatos"}>Voltar à primeira página</Link>}
            </> : <>
              <CollectionHistory contacts={contactHistory.data ?? []} canManage={canFinance} returnTo={contactHref(contactPage)} />
              <AdminPagination page={contactPage} count={contactHistory.count ?? 0} pageSize={CONTACT_PAGE_SIZE}
                label="Páginas do histórico de contatos" href={(target) => contactHref(target) + "#historico-contatos"} />
            </>}
          </details>
        </section>}

        {agenda.length > 0 && <section className="oo-panel">
          <div className="oo-head"><div><h2>Agenda de hoje</h2><p>Promessas e retornos combinados até hoje</p></div><span className="oo-count">{promisesDue}</span></div>
          <ul className="oo-list">{agenda.map(({ contact, sale }) => <li key={contact.id}><div className={contact.promised_on! < today ? "vc-agenda is-late" : "vc-agenda"}>
            <span className="oo-text"><strong>{sale?.customerName ?? "Cliente"}</strong><small>{contactSummary(contact)}{contact.note ? ` · ${contact.note}` : ""}</small></span>
            {sale && <Link href={`/operador/solicitacoes/${sale.applicationId}`} className="a2-button is-secondary">Abrir venda</Link>}
            {canFinance && <PromiseActions contact={contact} returnTo={pickedReturn} />}
          </div></li>)}</ul>
          {promisesDue > agenda.length && <Link href="/operador/cobranca-hoje" className="a2-button is-secondary">Ver agenda de cobrança</Link>}
        </section>}
      </aside>}
    </div>
    </AdminWorkspace>

    <section className="card card-pad oo-panel scroll-mt-28" id="acordos-vencidos" aria-labelledby="acordos-vencidos-titulo">
      <div className="oo-head"><div><h2 id="acordos-vencidos-titulo">Parcelas de acordo vencidas</h2><p>Todas as lojas · em aberto nos acordos ativos · {agreementCount === null ? "contagem indisponível" : `${agreementCount} parcela(s)`}</p></div></div>
      {agreementsError && <ErrorNote retry>Não foi possível carregar as parcelas de acordos.</ErrorNote>}
      {agreementsError?.code === "PGRST103" && agreementPage > 1 && <Link className="a2-button is-secondary" href={agreementHref(1)}>Voltar à primeira página</Link>}
      {!agreementsError && agreementCount === 0 && <p className="oo-empty">Nenhuma parcela de acordo ativo está vencida.</p>}
      {agreementLate.length > 0 && <div className="oo-table-frame"><AdminTable label="Parcelas de acordo vencidas">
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
            <td>{sale && <Link href={`/operador/solicitacoes/${sale.applicationId}?aba=venda#acordo`} className="a2-button is-secondary">Abrir acordo</Link>}</td>
          </tr>;
        })}</tbody>
      </AdminTable></div>}
      {!agreementsError && agreementCount !== null && <AdminPagination page={agreementPage} count={agreementCount} pageSize={AGREEMENT_PAGE_SIZE} href={agreementHref} label="Páginas dos acordos vencidos" />}
    </section>
    <p className="oo-muted">Multa e juros seguem o contrato de cada venda. Lembretes de atraso saem pelos canais configurados.</p>
    {!error && <details className="card card-pad oo-panel vc-funnel"><summary>Faixas de atraso</summary>
        <div className="oo-head"><div><h2 id="aging-title">Envelhecimento da carteira vencida</h2><p>Valor em atraso por faixa de dias · toque para filtrar</p></div></div>
        <ol className="vc-tiles">{aging.map((range) => <li key={range.label}><Link href={hrefFor(range.bucket)} className={range.tone}>
          <small>{range.label}</small><strong>{formatCents(range.cents)}</strong><span>{range.count} parcela(s)</span>
          <i aria-hidden="true"><b className="om-grow-y" style={{ height: `${agingMax ? Math.max(range.cents ? 6 : 0, range.cents / agingMax * 100) : 0}%` }} /></i>
        </Link></li>)}</ol>
      </details>}
    <details className="card card-pad oo-panel"><summary>Encargos e lembretes</summary><p className="oo-muted">As taxas da venda são registradas no aceite. Lembretes automáticos no vencimento{reminderDays.length ? ` e com ${reminderDays.join(", ")} dia(s) de atraso` : ""}.</p></details>
    <AdminPanel title="Resumo da carteira" description="Indicadores de atraso e acompanhamento de cobrança" className="card card-pad">
      <div className="metrics"><AdminMetrics>
        <AdminMetric label="Valor original vencido" value={totalCents === null ? "Indisponível" : formatCents(totalCents)} hint={totalCount === null ? undefined : `${totalCount} parcelas em aberto`} />
        <AdminMetric label="Promessas até hoje" value={error ? "Indisponível" : promisesDue} hint="Em vendas com parcelas vencidas" />
        <AdminMetric label="Vendas sem contato" value={error ? "Indisponível" : noContact} hint="Em vendas com parcelas vencidas" />
        <AdminMetric label="Acordos vencidos" value={agreementsError || agreementCount === null ? "Indisponível" : agreementCount} hint="Parcelas em acordos ativos" />
      </AdminMetrics></div>
    </AdminPanel>
    <RecoveryPanel client={client} period={recoveryPeriod} view={recoveryView} page={recoveryPage} today={today} />
    {!error && <details className="oo-panel oo-fold">
      <summary>Lojas com maior saldo em atraso</summary>
      {storeRank.length === 0 ? <p className="oo-empty">Nenhuma loja com parcela vencida.</p> : <ul className="oo-bars">{storeRank.map((store) => <li key={store.id}><Link href={hrefFor(bucket.key, { loja: storeFilter === store.id ? "" : store.id })} aria-current={storeFilter === store.id ? "page" : undefined}><span>{storeName.get(store.id) ?? "Loja"}</span><span className="oo-track"><i className="om-grow" style={{ width: `${store.cents / storeMax * 100}%` }} /></span><b>{formatCents(store.cents)}</b></Link></li>)}</ul>}
    </details>}
    <AdminPanel title="Ferramentas de cobrança" className="oo-tools"><nav><Link href="/operador/cobranca-hoje">Cobrança de hoje</Link><Link href="/operador/cobrancas/lote?tipo=baixas">Planilha de baixas</Link><Link href="/operador/cobrancas/lembretes">Avisos automáticos</Link></nav></AdminPanel>
    </div>
  </AdminScreen>;
}
