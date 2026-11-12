import { cpfHref, searchTerm } from "@/lib/security/document-ref.mjs";
import { SearchForm } from "@/components/search-form";
import Link from "next/link";
import type { CSSProperties } from "react";
import { grantPreapproval, revokePreapproval } from "@/app/actions/preapprovals";
import { editPreapproval, extendPreapprovals, remindStoreAboutOffers, revokePreapprovals } from "@/app/actions/credit-lists";
import { ConfirmAction } from "@/components/confirm-action";
import { ModalAction } from "@/components/modal-action";
import { CountUp } from "@/components/operator/count-up";
import { CsvButton } from "@/components/operator/csv-button";
import { ErrorNote } from "@/components/ui";
import { ListPagination } from "@/components/list-pagination";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { selectAllPages, selectByIds } from "@/lib/queries/batch";
import { formatCents, formatCpf, formatDay, todayInBrazil } from "@/lib/ui/labels";
import { CopyMessage } from "./copy-message";
import "./pre-aprovados.css";

const PAGE_SIZE = 50;
const FILTERS = { active: "Em vigor", expiring: "Vencem em 7 dias", history: "Vencidas e revogadas" } as const;
type Filter = keyof typeof FILTERS;
type Row = { id: string; cpf: string; full_name: string | null; amount_cents: number; max_installments: number | null; valid_until: string; note: string | null; created_at: string; revoked_at: string | null; total_count: number };
type Offer = { id: string; cpf: string; amount_cents: number; max_installments: number | null; valid_until: string; created_at: string; revoked_at: string | null };
type Person = { id: string; cpf: string; full_name: string; store_id: string; phone: string | null };
const MESSAGES: Record<string, string> = { preaprovado: "Não foi possível concluir. Atualize a página e tente de novo.", selecao: "Marque ao menos um cupom.", aviso: "Não foi possível abrir o chamado: nenhum cliente desta loja com oferta em vigor." };
const WHATSAPP = "Olá, {nome}! Aqui é da CredMaisPay. Você tem crédito pré-aprovado de até {valor} para a sua próxima compra na {loja}, válido até {validade}. Passe na loja ou responda esta mensagem para aproveitar. Toda compra passa pela análise normal.";
const clock = () => Date.now();

/** Pre-approved offers per CPF. An offer shown to stores and customers; every purchase still goes to human analysis. */
export default async function PreapprovalsPage({ searchParams }: { searchParams: Promise<{ q?: string; filtro?: string; pagina?: string; preaprovado?: string; n?: string; erro?: string; sugeridos?: string; ref?: string }> }) {
  const { client, membership } = await requireOperator();
  const params = await searchParams;
  const canCredit = operatorCan(membership.operator_role ?? "admin", "credit");
  const { term: q, ref } = searchTerm(params, "q", 80);
  const filter: Filter = typeof params.filtro === "string" && Object.hasOwn(FILTERS, params.filtro) ? params.filtro as Filter : "active";
  const page = Math.max(1, Math.min(500, Number.parseInt(params.pagina ?? "1", 10) || 1));
  const withSuggestions = params.sugeridos === "1" && canCredit;
  const { data, error } = await client.rpc("operator_preapproval_list", { p_query: q, p_filter: filter, p_page: page, p_page_size: PAGE_SIZE });
  const rows = (data ?? []) as Row[];
  // The list function does not return the store reminder date: read it for the offers on this page.
  const { data: reminders } = rows.length ? await client.from("cpf_preapprovals").select("id, reminded_at").in("id", rows.map((row) => row.id)).not("reminded_at", "is", null) : { data: [] };
  const remindedOn = new Map((reminders ?? []).map((row) => [row.id, row.reminded_at as string]));
  const total = Number(rows[0]?.total_count ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const today = todayInBrazil();
  const href = (next: { filtro?: Filter; pagina?: number; sugeridos?: boolean }) => {
    const search = new URLSearchParams();
    if (ref) search.set("ref", ref); else if (q) search.set("q", q);
    const target = next.filtro ?? filter;
    if (target !== "active") search.set("filtro", target);
    if (next.pagina && next.pagina > 1) search.set("pagina", String(next.pagina));
    if (next.sugeridos) search.set("sugeridos", "1");
    const text = search.toString();
    return `/operador/pre-aprovados${text ? `?${text}` : ""}`;
  };
  const self = href({ pagina: page });

  // Offers of the last 90 days (any state) and the ones in force: small table, read whole (PostgREST pages at 1000 rows).
  const since = new Date(clock() - 90 * 86_400_000).toISOString();
  const [{ data: offerRows }, { data: recentRows }] = await Promise.all([
    selectAllPages<Offer>((from, to) => client.from("cpf_preapprovals").select("id, cpf, amount_cents, max_installments, valid_until, created_at, revoked_at").is("revoked_at", null).gte("valid_until", today).order("id").range(from, to), 5000),
    selectAllPages<Offer>((from, to) => client.from("cpf_preapprovals").select("id, cpf, amount_cents, max_installments, valid_until, created_at, revoked_at").gte("created_at", since).order("id").range(from, to), 5000),
  ]);
  const activeOffers = offerRows;
  const weekLimit = new Date(Date.parse(`${today}T12:00:00-03:00`) + 7 * 86_400_000).toISOString().slice(0, 10);
  const expiringSoon = activeOffers.filter((row) => row.valid_until <= weekLimit).length;
  const totalCents = activeOffers.reduce((sum, row) => sum + Number(row.amount_cents), 0);

  // Customer of each CPF (store, name, phone) and who bought after the offer: "used" = a completed sale after the grant date.
  const cpfs = [...new Set([...activeOffers, ...recentRows, ...rows].map((row) => row.cpf))];
  const { data: people } = await selectByIds<Person>(client, "customers", "id, cpf, full_name, store_id, phone", cpfs, "cpf");
  const personOf = new Map<string, Person>();
  for (const person of people) if (!personOf.has(person.cpf)) personOf.set(person.cpf, person);
  const { data: soldApps } = await selectByIds<{ customer_id: string; created_at: string }>(client, "applications", "customer_id, created_at", people.map((row) => row.id), "customer_id", { status: "sale_completed" });
  const customerCpf = new Map(people.map((row) => [row.id, row.cpf]));
  const soldAt = new Map<string, string[]>();
  for (const app of soldApps) { const cpf = customerCpf.get(app.customer_id); if (cpf) soldAt.set(cpf, [...(soldAt.get(cpf) ?? []), app.created_at]); }
  const used = (offer: Offer) => (soldAt.get(offer.cpf) ?? []).some((at) => Date.parse(at) >= Date.parse(offer.created_at));
  const usedCount = recentRows.filter(used).length;
  const rate = recentRows.length ? Math.round(usedCount / recentRows.length * 100) : 0;
  const { data: storeRows } = await selectByIds<{ id: string; name: string }>(client, "stores", "id, name", people.map((row) => row.store_id));
  const storeName = new Map(storeRows.map((row) => [row.id, row.name]));
  const perStore = new Map<string, { offered: number; used: number; active: Offer[] }>();
  const slot = (id: string) => { const current = perStore.get(id) ?? { offered: 0, used: 0, active: [] }; perStore.set(id, current); return current; };
  for (const offer of recentRows) { const store = personOf.get(offer.cpf)?.store_id; if (store) { const entry = slot(store); entry.offered += 1; if (used(offer)) entry.used += 1; } }
  for (const offer of activeOffers) { const store = personOf.get(offer.cpf)?.store_id; if (store) slot(store).active.push(offer); }
  const storeStats = [...perStore.entries()].map(([id, entry]) => ({ id, name: storeName.get(id) ?? "Loja", ...entry, rate: entry.offered ? Math.round(entry.used / entry.offered * 100) : 0 })).sort((a, b) => b.active.length - a.active.length || b.offered - a.offered).slice(0, 12);
  const listFor = (entry: { active: Offer[] }) => [["Nome", "CPF", "Telefone", "Valor (R$)", "Parcelas", "Válida até"], ...entry.active.map((offer) => { const person = personOf.get(offer.cpf); return [person?.full_name ?? "", offer.cpf, person?.phone ?? "", (Number(offer.amount_cents) / 100).toFixed(2).replace(".", ","), offer.max_installments ? String(offer.max_installments) : "", formatDay(offer.valid_until)]; })];

  // Suggestions from the history: customers with 3 or more paid installments and none overdue, with no offer in force.
  let suggestions: Person[] = [];
  if (withSuggestions) {
    const [paid, overdue] = await Promise.all([
      selectAllPages<{ sale_id: string }>((from, to) => client.from("installments").select("sale_id").eq("status", "paid").order("id").range(from, to), 5000),
      selectAllPages<{ sale_id: string }>((from, to) => client.from("installments").select("sale_id").eq("status", "overdue").order("id").range(from, to), 5000),
    ]);
    const paidBySale = new Map<string, number>();
    for (const row of paid.data) paidBySale.set(row.sale_id, (paidBySale.get(row.sale_id) ?? 0) + 1);
    const lateSales = new Set(overdue.data.map((row) => row.sale_id));
    const goodSales = [...paidBySale].filter(([, count]) => count >= 3).map(([id]) => id).slice(0, 400);
    const { data: sales } = await selectByIds<{ id: string; application_id: string }>(client, "sales", "id, application_id", [...goodSales, ...lateSales].slice(0, 800));
    const { data: apps } = await selectByIds<{ id: string; customer_id: string }>(client, "applications", "id, customer_id", sales.map((row) => row.application_id));
    const customerOfSale = new Map(sales.map((sale) => [sale.id, apps.find((app) => app.id === sale.application_id)?.customer_id]));
    const lateCustomers = new Set([...lateSales].map((id) => customerOfSale.get(id)));
    const goodCustomers = [...new Set(goodSales.map((id) => customerOfSale.get(id)).filter((id): id is string => Boolean(id) && !lateCustomers.has(id)))];
    const { data: candidates } = await selectByIds<Person>(client, "customers", "id, cpf, full_name, store_id, phone", goodCustomers);
    const hasOffer = new Set(activeOffers.map((row) => row.cpf));
    suggestions = candidates.filter((person) => !hasOffer.has(person.cpf)).slice(0, 24);
  }

  const grantForm = (cpf = "") => <form action={grantPreapproval} className="boleto-form">
    <input type="hidden" name="return_to" value={self} />
    <label>CPF<input name="cpf" required inputMode="numeric" autoComplete="off" pattern="\d{3}\.?\d{3}\.?\d{3}-?\d{2}" title="CPF com 11 números" defaultValue={cpf} /></label>
    <label>Valor (R$)<input name="amount" required inputMode="decimal" placeholder="3.000,00" /></label>
    <label>Parcelas no máximo (opcional)<input name="max_installments" inputMode="numeric" pattern="\d{1,2}" /></label>
    <label>Válida até<input name="valid_until" type="date" required min={today} /></label>
    <label>Observação (opcional)<input name="note" maxLength={300} /></label>
    <button className="button-primary" type="submit">Conceder pré-aprovado</button>
  </form>;

  return <div className="page-content ob-page pa-page">
    <header className="ob-hello">
      <div><p>Crédito liberado para a próxima compra. Nada é aprovado sozinho: cada compra passa pela análise.</p><h1>Crédito pré-aprovado</h1></div>
      <SearchForm to="/operador/pre-aprovados" className="ob-search" role="search">
        {filter !== "active" && <input type="hidden" name="filtro" value={filter} />}
        <label className="screen-reader-only" htmlFor="preapproval-search">Buscar por nome ou CPF</label>
        <input id="preapproval-search" name="q" defaultValue={q} placeholder="Nome ou CPF" />
        <button className="ob-btn is-dark" type="submit">Buscar</button>
      </SearchForm>
    </header>
    {params.preaprovado && <div className="info-banner" role="status">{({ revogado: "Pré-aprovação revogada.", prorrogado: "Validade prorrogada em 30 dias.", editado: "Pré-aprovação atualizada." } as Record<string, string>)[params.preaprovado] ?? "Pré-aprovação concedida."}{params.n && /^\d+$/.test(params.n) ? ` (${params.n})` : ""}</div>}
    {params.erro && <div className="form-error" role="alert">{MESSAGES[params.erro] ?? MESSAGES.preaprovado}</div>}
    {error && <ErrorNote retry>Não foi possível carregar a lista.</ErrorNote>}
    {canCredit && <div className="ob-card pa-bar" role="toolbar" aria-label="Ações de pré-aprovados">
      <ModalAction label="+ Conceder pré-aprovado" title="Conceder pré-aprovado" triggerClassName="ob-btn is-dark">{grantForm()}</ModalAction>
      <Link className="ob-btn" href={href({ sugeridos: !withSuggestions })}>{withSuggestions ? "Ocultar sugeridos" : "Sugeridos pelo histórico"}</Link>
      <span className="pa-sep" aria-hidden="true" />
      <input type="hidden" form="pa-bulk" name="return_to" value={self} />
      <button className="ob-btn" type="submit" form="pa-bulk" formAction={extendPreapprovals}>Prorrogar selecionados</button>
      <button className="ob-btn" type="submit" form="pa-bulk" formAction={revokePreapprovals}>Revogar selecionados</button>
      <CsvButton filename="pre-aprovados.csv" label="Exportar" rows={[["Nome", "CPF", "Valor (R$)", "Parcelas", "Válida até", "Situação"], ...rows.map((row) => [row.full_name ?? "", row.cpf, (Number(row.amount_cents) / 100).toFixed(2).replace(".", ","), row.max_installments ? String(row.max_installments) : "", row.valid_until, row.revoked_at ? "Revogada" : row.valid_until >= today ? "Em vigor" : "Vencida"])]} />
    </div>}
    <div className="pa-top">
      <section className="ob-card ob-dark om-rise" aria-labelledby="pa-big"><span className="ob-label" id="pa-big">Valor liberado</span>
        <span className="pa-bignum"><CountUp value={totalCents} format="brl" /></span>
        <p className="ob-quiet">em {activeOffers.length} cliente(s){expiringSoon ? ` · ${expiringSoon} vencem em 7 dias` : ""}</p>
        <dl className="pa-hero-facts"><div><dt>Média por cliente</dt><dd>{activeOffers.length ? formatCents(Math.round(totalCents / activeOffers.length)) : "—"}</dd></div><div><dt>Maior limite</dt><dd>{activeOffers.length ? formatCents(Math.max(...activeOffers.map((row) => Number(row.amount_cents)))) : "—"}</dd></div><div><dt>Vencem em 7 dias</dt><dd>{expiringSoon}</dd></div></dl></section>
      <section className="ob-card om-rise" aria-labelledby="pa-ring"><h2 id="pa-ring">Viraram compra (90 dias)</h2>
        <div className="pa-ring-row"><div className="ob-ring" style={{ "--v": rate } as CSSProperties} role="img" aria-label={`${rate}% de conversão`}><span>{rate}%</span></div>
          <p className="ob-label">{usedCount} de {recentRows.length} pré-aprovados concedidos nos últimos 90 dias tiveram uma venda concluída depois da oferta.</p></div>
        <nav className="ob-chips" aria-label="Filtros">{(Object.keys(FILTERS) as Filter[]).map((key) => <Link key={key} className="ob-chip" href={href({ filtro: key })} aria-current={key === filter ? "true" : undefined}>{FILTERS[key]}</Link>)}</nav></section>
      <section className="ob-card om-rise pa-campaign" aria-labelledby="pa-camp"><div className="ob-head"><div><h2 id="pa-camp">Campanha de recompra</h2><p>Lista de ligação por loja com os pré-aprovados ativos e mensagem pronta</p></div></div>
        {storeStats.length === 0 ? <div className="ob-ghost">Quando houver pré-aprovados ativos, cada loja aparece aqui com a lista para baixar e a conversão.</div>
          : <ul className="pa-stores">{storeStats.map((store) => <li key={store.id}>
            <span className="pa-store-name"><b>{store.name}</b><small>{store.active.length} ativo(s) · {store.used}/{store.offered} usados</small></span>
            <span className="ob-track" role="img" aria-label={`Conversão de ${store.name}: ${store.rate}%`}><i className="om-grow" style={{ width: `${store.rate}%` }} /></span><b>{store.rate}%</b>
            {canCredit && <span className="pa-store-acts">
              <CsvButton filename={`pre-aprovados-${store.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.csv`} label="Baixar lista" className="ob-chip" rows={listFor(store)} disabled={!store.active.length} />
              <form action={remindStoreAboutOffers}><input type="hidden" name="store_id" value={store.id} /><input type="hidden" name="return_to" value={self} /><button className="ob-chip" type="submit" disabled={!store.active.length}>Lembrar a loja</button></form>
            </span>}</li>)}</ul>}
        <CopyMessage text={WHATSAPP} /></section>
    </div>
    {withSuggestions && <section className="ob-card" aria-labelledby="pa-sug"><div className="ob-head"><div><h2 id="pa-sug">Sugeridos pelo histórico</h2><p>Clientes com 3 ou mais parcelas pagas e nenhuma em atraso, sem pré-aprovado em vigor. É só sugestão: a concessão é sua.</p></div><span className="ob-chip">{suggestions.length}</span></div>
      {suggestions.length ? <ul className="ob-list">{suggestions.map((person) => <li key={person.id}><div><span className="ob-txt"><strong>{person.full_name}</strong><small>CPF {formatCpf(person.cpf)} · {storeName.get(person.store_id) ?? "loja"}</small></span>
        <ModalAction label="Conceder" title={`Conceder a ${person.full_name}`} triggerClassName="ob-chip">{grantForm(person.cpf)}</ModalAction></div></li>)}</ul>
        : <div className="ob-ghost">Nenhum cliente com esse histórico sem oferta em vigor agora.</div>}</section>}
    <p className="ob-quiet">{total} pré-aprovação(ões) · página {page} de {totalPages}</p>
    <form id="pa-bulk" />
    {!error && rows.length === 0 ? <div className="ob-card"><div className="ob-ghost">Nenhum pré-aprovado ativo{q ? " para esta busca" : ""}. Quando um cliente com bom histórico receber crédito liberado, o cupom aparece aqui com limite e validade.</div></div>
      : <ul className="pa-coupons om-stagger">{rows.map((row) => {
        const active = !row.revoked_at && row.valid_until >= today;
        const span = Math.max(1, (Date.parse(`${row.valid_until}T23:59:59-03:00`) - Date.parse(row.created_at)) / 86_400_000);
        const left = Math.max(0, Math.ceil((Date.parse(`${row.valid_until}T23:59:59-03:00`) - Date.parse(`${today}T12:00:00-03:00`)) / 86_400_000));
        const person = personOf.get(row.cpf);
        return <li key={row.id} className={`pa-coupon om-lift${active ? "" : " is-off"}${active && left <= 7 ? " is-soon" : ""}`}>
          <div className="pa-coupon-main">
            <div className="pa-coupon-top"><small>{person ? storeName.get(person.store_id) ?? "Loja" : "Sem cadastro em loja"}</small>{canCredit && active && <label className="pa-pick"><input type="checkbox" form="pa-bulk" name="id" value={row.id} aria-label={`Selecionar ${row.full_name ?? row.cpf}`} /></label>}</div>
            <strong className="pa-amount">{formatCents(Number(row.amount_cents))}</strong>
            <Link className="row-title" href={`${cpfHref(row.cpf)}#pre-aprovado`}>{row.full_name ?? "CPF sem cadastro"}</Link>
            <small className="text-muted">CPF {formatCpf(row.cpf)} · {row.max_installments ? `em até ${row.max_installments}x` : "parcelas pela regra da loja"}{row.note ? ` · ${row.note}` : ""}</small>
            <span className="pa-life" role="img" aria-label={active ? `${left} dia(s) de validade` : "Fora da validade"}><i className="om-grow" style={{ width: `${active ? Math.min(100, left / span * 100) : 0}%` }} /></span>
            <small className="text-muted">{row.revoked_at ? "Revogada" : active ? `Vence em ${left} dia(s) · ${formatDay(row.valid_until)}` : `Venceu em ${formatDay(row.valid_until)}`}{remindedOn.has(row.id) ? ` · lembrete enviado em ${new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" }).format(new Date(remindedOn.get(row.id)!))}` : ""}</small>
          </div>
          <div className="pa-coupon-stub"><b>{row.revoked_at ? "—" : active ? left : 0}</b>dias</div>
          {canCredit && <div className="pa-coupon-acts">
            {active && <form action={extendPreapprovals}><input type="hidden" name="id" value={row.id} /><input type="hidden" name="return_to" value={self} /><button className="ob-chip" type="submit">Prorrogar 30 dias</button></form>}
            {active && <ModalAction label="Editar limite" title="Editar limite" triggerClassName="ob-chip">
              <form action={editPreapproval} className="boleto-form"><input type="hidden" name="id" value={row.id} /><input type="hidden" name="return_to" value={self} />
                <label>Valor (R$)<input name="amount" required inputMode="decimal" defaultValue={(Number(row.amount_cents) / 100).toFixed(2).replace(".", ",")} /></label>
                <label>Parcelas no máximo (opcional)<input name="max_installments" inputMode="numeric" pattern="\d{1,2}" defaultValue={row.max_installments ?? ""} /></label>
                <label>Válida até<input name="valid_until" type="date" required min={today} defaultValue={row.valid_until} /></label>
                <button className="button-primary" type="submit">Salvar</button></form></ModalAction>}
            {active && person && <form action={remindStoreAboutOffers}><input type="hidden" name="store_id" value={person.store_id} /><input type="hidden" name="return_to" value={self} /><button className="ob-chip" type="submit">Avisar a loja</button></form>}
            <Link className="ob-chip" href={`${cpfHref(row.cpf)}#pre-aprovado`}>Ver cliente</Link>
            {active && <ConfirmAction action={revokePreapproval} hidden={{ id: row.id, return_to: self }} label="Revogar" warning="A loja e o cliente deixam de ver a oferta." confirmLabel="Confirmo a revogação" />}
          </div>}
        </li>;
      })}</ul>}
    <ListPagination page={page} count={total} pageSize={PAGE_SIZE} href={(n) => href({ pagina: n })} label="Paginação" />
  </div>;
}
