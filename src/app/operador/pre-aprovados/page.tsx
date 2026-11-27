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
import { ListPagination, positivePage } from "@/components/list-pagination";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { selectByIds } from "@/lib/queries/batch";
import { formatCents, formatCpf, formatDay, todayInBrazil } from "@/lib/ui/labels";
import { CopyMessage } from "./copy-message";
import "./pre-aprovados.css";

const PAGE_SIZE = 50;
const FILTERS = { active: "Em vigor", expiring: "Vencem em 7 dias", history: "Vencidas e revogadas" } as const;
type Filter = keyof typeof FILTERS;
type Row = { id: string; cpf: string; full_name: string | null; amount_cents: number; max_installments: number | null; valid_until: string; note: string | null; created_at: string; revoked_at: string | null; total_count: number };
type Person = { id: string; cpf: string; store_id: string; created_at: string };
type PreapprovalSummary = {
  active_count: number; active_cents: number; largest_cents: number | null; expiring: number;
  recent_count: number; used_count: number;
  stores: { store_id: string; name: string; active: number; offered: number; used: number }[];
};
const MESSAGES: Record<string, string> = { preaprovado: "Não foi possível concluir. Atualize a página e tente de novo.", selecao: "Marque ao menos um cupom.", aviso: "Não foi possível abrir o chamado: nenhum cliente desta loja com oferta em vigor." };
const WHATSAPP = "Olá, {nome}! Aqui é da CredMaisPay. Você tem crédito pré-aprovado de até {valor} para a sua próxima compra na {loja}, válido até {validade}. Passe na loja ou responda esta mensagem para aproveitar. Toda compra passa pela análise normal.";

/** Pre-approved offers per CPF. An offer shown to stores and customers; every purchase still goes to human analysis. */
export default async function PreapprovalsPage({ searchParams }: { searchParams: Promise<{ q?: string; filtro?: string; pagina?: string; preaprovado?: string; n?: string; erro?: string; sugeridos?: string; ref?: string }> }) {
  const { client, membership } = await requireOperator();
  const params = await searchParams;
  const canCredit = operatorCan(membership.operator_role, "credit");
  const { term: q, ref } = searchTerm(params, "q", 80);
  const filter: Filter = typeof params.filtro === "string" && Object.hasOwn(FILTERS, params.filtro) ? params.filtro as Filter : "active";
  const page = positivePage(params.pagina);
  const withSuggestions = params.sugeridos === "1" && canCredit;
  const [{ data, error }, { data: summaryData, error: summaryError }, { data: candidates, error: suggestionsError }] = await Promise.all([
    client.rpc("operator_preapproval_list", { p_query: q, p_filter: filter, p_page: page, p_page_size: PAGE_SIZE }),
    client.rpc("operator_preapproval_summary"),
    withSuggestions ? client.rpc("operator_preapproval_candidates") : Promise.resolve({ data: [], error: null }),
  ]);
  const rows = (data ?? []) as Row[];
  const [reminders, people] = await Promise.all([
    rows.length ? client.from("cpf_preapprovals").select("id, reminded_at").in("id", rows.map((row) => row.id)).not("reminded_at", "is", null) : Promise.resolve({ data: [] }),
    selectByIds<Person>(client, "customers", "id, cpf, store_id, created_at", rows.map((row) => row.cpf), "cpf"),
  ]);
  const remindedOn = new Map((reminders.data ?? []).map((row) => [row.id, row.reminded_at as string]));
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

  const summary = summaryError ? null : summaryData as PreapprovalSummary | null;
  const activeCount = summary?.active_count ?? 0;
  const totalCents = summary?.active_cents ?? 0;
  const expiringSoon = summary?.expiring ?? 0;
  const recentCount = summary?.recent_count ?? 0;
  const usedCount = summary?.used_count ?? 0;
  const rate = recentCount ? Math.round(usedCount / recentCount * 100) : 0;
  const storeStats = (summary?.stores ?? []).map((entry) => ({
    ...entry, rate: entry.offered ? Math.round(entry.used / entry.offered * 100) : 0,
  }));
  const personOf = new Map<string, Person>();
  for (const person of people.data.sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))) {
    if (!personOf.has(person.cpf)) personOf.set(person.cpf, person);
  }
  const { data: storeRows } = await selectByIds<{ id: string; name: string }>(client, "stores", "id, name", [...personOf.values()].map((row) => row.store_id));
  const storeName = new Map(storeRows.map((row) => [row.id, row.name]));
  const suggestions = (candidates ?? []) as { id: string; cpf: string; full_name: string; store_name: string }[];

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
      <button className="ob-btn" type="submit" form="pa-bulk" formAction={extendPreapprovals}>Prorrogar selecionados por 30 dias</button>
      <button className="ob-btn" type="submit" form="pa-bulk" formAction={revokePreapprovals}>Revogar selecionados</button>
      <CsvButton filename="pre-aprovados.csv" label="Exportar" rows={[["Nome", "CPF", "Valor (R$)", "Parcelas", "Válida até", "Situação"], ...rows.map((row) => [row.full_name ?? "", row.cpf, (Number(row.amount_cents) / 100).toFixed(2).replace(".", ","), row.max_installments ? String(row.max_installments) : "", row.valid_until, row.revoked_at ? "Revogada" : row.valid_until >= today ? "Em vigor" : "Vencida"])]} />
    </div>}
    <nav className="ob-chips" aria-label="Filtros">{(Object.keys(FILTERS) as Filter[]).map((key) => <Link key={key} className="ob-chip" href={href({ filtro: key })} aria-current={key === filter ? "true" : undefined}>{FILTERS[key]}</Link>)}</nav>
    {!error && (rows.length > 0 || page === 1) && <p className="ob-quiet">{total} pré-aprovação(ões) · página {page} de {totalPages}</p>}
    <form id="pa-bulk" />
    {!error && rows.length === 0 ? <div className="ob-card"><div className="ob-ghost">{page > 1 ? "Esta página não tem pré-aprovações." : `Nenhum registro neste filtro${q ? " para esta busca" : ""}.`}</div></div>
      : <ul className="pa-coupons om-stagger">{rows.map((row) => {
        const active = !row.revoked_at && row.valid_until >= today;
        const span = Math.max(1, (Date.parse(`${row.valid_until}T23:59:59-03:00`) - Date.parse(row.created_at)) / 86_400_000);
        const left = Math.max(0, Math.ceil((Date.parse(`${row.valid_until}T23:59:59-03:00`) - Date.parse(`${today}T12:00:00-03:00`)) / 86_400_000));
        const person = personOf.get(row.cpf);
        return <li key={row.id} className={`pa-coupon om-lift${active ? "" : " is-off"}${active && left <= 7 ? " is-soon" : ""}`}>
          <div className="pa-coupon-main">
            <div className="pa-coupon-top"><small>{person ? storeName.get(person.store_id) ?? "Loja" : "Sem cadastro em loja"}</small>{canCredit && active && <label className="pa-pick"><input type="checkbox" form="pa-bulk" name="selection" value={`${row.id}:${row.valid_until}`} aria-label={`Selecionar ${row.full_name ?? row.cpf}`} /></label>}</div>
            <strong className="pa-amount">{formatCents(Number(row.amount_cents))}</strong>
            <Link className="row-title" href={`${cpfHref(row.cpf)}#pre-aprovado`}>{row.full_name ?? "CPF sem cadastro"}</Link>
            <small className="text-muted">CPF {formatCpf(row.cpf)} · {row.max_installments ? `em até ${row.max_installments}x` : "parcelas pela regra da loja"}{row.note ? ` · ${row.note}` : ""}</small>
            <span className="pa-life" role="img" aria-label={active ? `${left} dia(s) de validade` : "Fora da validade"}><i className="om-grow" style={{ width: `${active ? Math.min(100, left / span * 100) : 0}%` }} /></span>
            <small className="text-muted">{row.revoked_at ? "Revogada" : active ? `Vence em ${left} dia(s) · ${formatDay(row.valid_until)}` : `Venceu em ${formatDay(row.valid_until)}`}{remindedOn.has(row.id) ? ` · lembrete enviado em ${new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" }).format(new Date(remindedOn.get(row.id)!))}` : ""}</small>
          </div>
          <div className="pa-coupon-stub"><b>{row.revoked_at ? "—" : active ? left : 0}</b>dias</div>
          {canCredit && <div className="pa-coupon-acts">
            {active && <form action={extendPreapprovals}><input type="hidden" name="selection" value={`${row.id}:${row.valid_until}`} /><input type="hidden" name="return_to" value={self} /><button className="ob-chip" type="submit">Prorrogar 30 dias</button></form>}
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
    {!error && (rows.length || page === 1 ? <ListPagination page={page} count={total} pageSize={PAGE_SIZE} href={(n) => href({ pagina: n })} label="Paginação" /> : <Link className="ob-btn" href={href({ pagina: 1 })}>Primeira página</Link>)}
    {summary ? <div className="pa-top">
      <section className="ob-card ob-dark om-rise" aria-labelledby="pa-big"><span className="ob-label" id="pa-big">Valor liberado</span>
        <span className="pa-bignum"><CountUp value={totalCents} format="brl" /></span>
        <p className="ob-quiet">em {activeCount} cliente(s){expiringSoon ? ` · ${expiringSoon} vencem em 7 dias` : ""}</p>
        <dl className="pa-hero-facts"><div><dt>Média por cliente</dt><dd>{activeCount ? formatCents(Math.round(totalCents / activeCount)) : "—"}</dd></div><div><dt>Maior limite</dt><dd>{summary.largest_cents === null ? "—" : formatCents(summary.largest_cents)}</dd></div><div><dt>Vencem em 7 dias</dt><dd>{expiringSoon}</dd></div></dl></section>
      <section className="ob-card om-rise" aria-labelledby="pa-ring"><h2 id="pa-ring">Viraram compra (90 dias)</h2>
        <div className="pa-ring-row"><div className="ob-ring" style={{ "--v": rate } as CSSProperties} role="img" aria-label={`${rate}% de conversão`}><span>{rate}%</span></div>
          <p className="ob-label">{usedCount} de {recentCount} pré-aprovados concedidos nos últimos 90 dias tiveram uma venda concluída depois da oferta.</p></div></section>
      <details className="ob-card om-rise pa-campaign"><summary>Campanha de recompra</summary><p className="ob-quiet">Ofertas e lista de ligação das 12 lojas com mais pré-aprovados ativos.</p>
        {storeStats.length === 0 ? <div className="ob-ghost">Quando houver pré-aprovados ativos, cada loja aparece aqui com a lista para baixar e a conversão.</div>
          : <ul className="pa-stores">{storeStats.map((store) => <li key={store.store_id}>
            <span className="pa-store-name"><b>{store.name}</b><small>{store.active} ativo(s) · {store.used}/{store.offered} usados</small></span>
            <span className="ob-track" role="img" aria-label={`Conversão de ${store.name}: ${store.rate}%`}><i className="om-grow" style={{ width: `${store.rate}%` }} /></span><b>{store.rate}%</b>
            {canCredit && <span className="pa-store-acts">
              {store.active > 0 && <a className="ob-chip" href={`/operador/pre-aprovados/campanha?loja=${store.store_id}`}>Baixar lista</a>}
              <form action={remindStoreAboutOffers}><input type="hidden" name="store_id" value={store.store_id} /><input type="hidden" name="return_to" value={self} /><button className="ob-chip" type="submit" disabled={!store.active}>Lembrar a loja</button></form>
            </span>}</li>)}</ul>}
        <CopyMessage text={WHATSAPP} /></details>
    </div> : <ErrorNote retry>Não foi possível carregar os totais de pré-aprovações.</ErrorNote>}
    {withSuggestions && <section className="ob-card" aria-labelledby="pa-sug"><div className="ob-head"><div><h2 id="pa-sug">Candidatos sem oferta vigente</h2><p>Clientes com 3 ou mais parcelas pagas e nenhuma em atraso, sem pré-aprovado em vigor. É só sugestão: a concessão é sua.</p></div><span className="ob-chip">{suggestions.length}</span></div>
      {suggestionsError ? <ErrorNote retry>Não foi possível carregar os candidatos.</ErrorNote> : suggestions.length ? <ul className="ob-list">{suggestions.map((person) => <li key={person.id}><div><span className="ob-txt"><strong>{person.full_name}</strong><small>CPF {formatCpf(person.cpf)} · {person.store_name}</small></span>
        <ModalAction label="Conceder" title={`Conceder a ${person.full_name}`} triggerClassName="ob-chip">{grantForm(person.cpf)}</ModalAction></div></li>)}</ul>
        : <div className="ob-ghost">Nenhum cliente com esse histórico sem oferta em vigor agora.</div>}</section>}
  </div>;
}
