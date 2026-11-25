import { searchTerm } from "@/lib/security/document-ref.mjs";
import { ActionMenu } from "@/components/action-menu";
import { SearchForm } from "@/components/search-form";
import Link from "next/link";
import { Trash2 } from "lucide-react";
import { ErrorNote } from "@/components/ui";
import { CountUp } from "@/components/operator/count-up";
import { frequencyLabel } from "@/lib/billing/payment-terms";
import { ListPagination, positivePage } from "@/components/list-pagination";
import { deleteRequestsView, saveRequestsView } from "@/app/actions/operator-saved-filters";
import { APPLICATION_GROUPS as GROUPS, filterApplications } from "@/lib/operator/application-list";
import { normalizeSavedRequestsView } from "@/lib/operator/saved-requests-view";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { loadApplicationRows } from "@/lib/queries/applications";
import { selectByIds } from "@/lib/queries/batch";
import { APPLICATION_STATUS_LABELS, applicationStatusClass, formatCents, formatCpf, formatDateTime, todayInBrazil } from "@/lib/ui/labels";
import { ApplicationsTable, type TableRow } from "./applications-table";
import "./solicitacoes.css";

const OPEN = ["submitted", "in_review", "needs_information"];
const clock = () => Date.now();
const dayOf = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(iso));
const percent = (part: number, whole: number) => whole ? Math.round(part / whole * 100) : 0;

export default async function OperatorApplicationsPage({ searchParams }: { searchParams: Promise<{ q?: string; filtro?: string; loja?: string; pagina?: string; comparar?: string; taxa?: string; atribuidas?: string; erro?: string; salvo?: string; removido?: string; ref?: string }> }) {
  const { client, user, membership } = await requireOperator();
  const canCredit = operatorCan(membership.operator_role ?? "admin", "credit");
  const params = await searchParams;
  const { term: rawQuery, ref } = searchTerm(params);
  const storeFilter = params.loja && /^[0-9a-f-]{36}$/i.test(params.loja) ? params.loja : undefined;
  const compare = params.comparar === "1", byStore = params.taxa === "1";

  // The search runs in the database (customer, CPF or protocol), so older requests are found too.
  const result = await loadApplicationRows(client, { limit: 3000, ascending: false, storeId: storeFilter, search: rawQuery });
  const { group, matches, filtered } = filterApplications(result, rawQuery, params.filtro);
  const pageSize = 50;
  const page = Math.min(positivePage(params.pagina), Math.max(1, Math.ceil(filtered.length / pageSize)));
  const pageRows = filtered.slice((page - 1) * pageSize, page * pageSize);
  const hrefFor = (next: { key?: string; pagina?: number; comparar?: boolean; taxa?: boolean; ref?: false }) => {
    const search = new URLSearchParams();
    const key = next.key ?? group.key;
    if (key !== "todas") search.set("filtro", key);
    if (ref && next.ref !== false) search.set("ref", ref); else if (rawQuery && !ref) search.set("q", rawQuery);
    if (storeFilter) search.set("loja", storeFilter);
    if ((next.comparar ?? compare)) search.set("comparar", "1");
    if ((next.taxa ?? byStore)) search.set("taxa", "1");
    if (next.pagina && next.pagina > 1) search.set("pagina", String(next.pagina));
    const value = search.toString();
    return value ? `/operador/solicitacoes?${value}` : "/operador/solicitacoes";
  };
  // A saved view never keeps the sealed CPF/CNPJ search (the reference expires); the export does.
  const currentQuery = normalizeSavedRequestsView(hrefFor({ ref: false }).split("?")[1] ?? "");
  const exportQuery = hrefFor({}).split("?")[1] ?? "";
  const exportHref = `/operador/solicitacoes/exportar${exportQuery ? `?${exportQuery}` : ""}`;
  const storeName = storeFilter ? result.stores.get(storeFilter) : undefined;

  // Funnel (30 days) and heat map (90 days) come from the loaded requests; contracts are counted in the database.
  const now = clock();
  const since = new Date(now - 30 * 86_400_000).toISOString(), sincePrevious = new Date(now - 60 * 86_400_000).toISOString();
  const cohort = (from: string, to: string) => matches.filter((row) => row.status !== "draft" && row.submitted_at && Date.parse(row.submitted_at) >= Date.parse(from) && Date.parse(row.submitted_at) < Date.parse(to));
  const stage = (rows: typeof matches, contracts: number) => [rows.length, rows.filter((row) => ["approved", "sale_completed"].includes(row.status)).length, contracts, rows.filter((row) => row.status === "sale_completed").length];
  const contractCount = (from: string, to: string) => client.from("sale_contracts").select("id", { count: "exact", head: true }).eq("status", "accepted").gte("accepted_at", from).lt("accepted_at", to).then(({ count }) => count ?? 0);
  const future = new Date(now + 86_400_000).toISOString();
  const [contracts, previousContracts, assignmentResult, { data: savedViews, error: savedViewsError }] = await Promise.all([
    contractCount(since, future),
    compare ? contractCount(sincePrevious, since) : Promise.resolve(0),
    selectByIds<{ application_id: string; user_id: string }>(client, "application_assignments", "application_id, user_id", pageRows.map((row) => row.id), "application_id"),
    client.from("operator_saved_filters").select("id, name, query").eq("user_id", user.id).eq("page", "solicitacoes").order("created_at", { ascending: false }).limit(10),
  ]);
  const { data: analysts } = await selectByIds<{ user_id: string; display_name: string | null }>(client, "user_memberships", "user_id, display_name", [...new Set(assignmentResult.data.map((row) => row.user_id))], "user_id");
  const analystName = new Map(analysts.map((row) => [row.user_id, row.display_name ?? "Operador"]));
  const current = stage(cohort(since, future), contracts);
  const previous = compare ? stage(cohort(sincePrevious, since), previousContracts) : null;
  const FUNNEL = ["Enviadas", "Aprovadas", "Contrato aceito", "Venda concluída"];

  const today = todayInBrazil();
  const perDay = new Map<string, number>();
  for (const row of matches) if (row.status !== "draft" && row.submitted_at) perDay.set(dayOf(row.submitted_at), (perDay.get(dayOf(row.submitted_at)) ?? 0) + 1);
  const days = Array.from({ length: 90 }, (_, index) => { const key = todayInBrazil(index - 89); return { key, count: perDay.get(key) ?? 0 }; });
  const peak = Math.max(1, ...days.map((item) => item.count));
  const heatLevel = (count: number) => count === 0 ? 0 : count / peak > 0.66 ? 3 : count / peak > 0.33 ? 2 : 1;

  const sentThirty = cohort(since, future);
  const rateByStore = [...new Set(sentThirty.map((row) => row.store_id))].map((id) => {
    const rows = sentThirty.filter((row) => row.store_id === id);
    const approved = rows.filter((row) => ["approved", "sale_completed"].includes(row.status)).length;
    return { id, name: result.stores.get(id) ?? "Loja", sent: rows.length, approved, rate: percent(approved, rows.length) };
  }).sort((a, b) => b.sent - a.sent).slice(0, 10);

  const assigned = new Map(assignmentResult.data.map((row) => [row.application_id, row.user_id]));
  const tableRows: TableRow[] = pageRows.map((row) => {
    const cpf = result.customerCpfs.get(row.customer_id);
    const sent = row.submitted_at ?? row.created_at;
    const owner = assigned.get(row.id);
    return {
      id: row.id, protocol: row.protocol, customer: result.customers.get(row.customer_id) ?? "Cliente", cpf: cpf ? formatCpf(cpf) : "—",
      store: result.stores.get(row.store_id) ?? "Loja", storeId: row.store_id, amount: formatCents(row.proposed_sale_amount_cents),
      terms: `${row.proposed_installment_count} × ${formatCents(row.proposed_installment_cents)} · ${frequencyLabel(row.proposed_payment_frequency)}`,
      status: row.status, statusLabel: APPLICATION_STATUS_LABELS[row.status] ?? row.status, statusClass: applicationStatusClass(row.status),
      sentAt: sent, sentLabel: formatDateTime(sent), assigned: owner ? (owner === user.id ? "me" : "other") : null, analyst: owner ? analystName.get(owner) ?? "Equipe" : "", open: OPEN.includes(row.status),
    };
  });
  const firstOpen = filtered.find((row) => OPEN.includes(row.status));

  return <div className="page-content ob-page sl-page">
    <header className="ob-hello">
      <h1>Todas as solicitações</h1>
      <div className="ob-acts">
        {canCredit && firstOpen && <Link className="ob-btn is-dark" href={`/operador/analise?id=${firstOpen.id}`} title="A análise segue a fila do analista; o filtro escolhe só a primeira ficha">Abrir em sequência</Link>}
        {(storeFilter || canCredit) && <ActionMenu label="Mais opções" title="Solicitações">
          {storeFilter && <Link href="/operador/solicitacoes" className="button-secondary">Ver todas as lojas</Link>}
          {canCredit && <a className="button-secondary" href={exportHref}>Exportar lista filtrada (CSV)</a>}
        </ActionMenu>}
      </div>
    </header>
    {params.atribuidas && <div className="info-banner" role="status">{params.atribuidas} solicitação(ões) assumida(s) por você.</div>}
    {(params.salvo || params.removido) && <div className="info-banner" role="status">{params.salvo ? "Visão salva." : "Visão removida."}</div>}
    {params.erro && <div className="form-error" role="alert">{params.erro === "selecao" ? "Marque ao menos uma solicitação." : params.erro === "filtro" ? "Não foi possível salvar ou remover a visão. Use um nome de até 40 caracteres (limite de 10 filtros por operador)." : "Não foi possível atribuir. Atualize a página e tente de novo."}</div>}
    <section className="ob-card sl-list" aria-labelledby="sl-title">
      <div className="ob-head"><div><h2 id="sl-title">Lista de solicitações</h2>{storeFilter && <p>{storeName ?? "Loja selecionada"}</p>}</div></div>
      <SearchForm key={hrefFor({})} to="/operador/solicitacoes" className="ob-list-tools" role="search">
        {storeFilter && <input type="hidden" name="loja" value={storeFilter} />}
        {compare && <input type="hidden" name="comparar" value="1" />}
        {byStore && <input type="hidden" name="taxa" value="1" />}
        <label className="ob-list-field ob-list-search" htmlFor="operator-search">Buscar solicitação
          <input id="operator-search" name="q" type="search" defaultValue={rawQuery} maxLength={100} autoComplete="off" placeholder="Cliente, CPF, protocolo ou loja" />
        </label>
        <label className="ob-list-field" htmlFor="operator-status">Situação
          <select id="operator-status" name="filtro" defaultValue={group.key}>{GROUPS.map((item) => <option key={item.key} value={item.key}>{item.label} ({item.statuses ? matches.filter((row) => item.statuses!.includes(row.status)).length : matches.length})</option>)}</select>
        </label>
        <button className="ob-btn is-dark" type="submit">Aplicar</button>
      </SearchForm>
      {!result.error && <div className="ob-list-meta">
        <span>{filtered.length} {filtered.length === 1 ? "solicitação" : "solicitações"}{matches.length >= 3000 && " · recorte de até 3.000 registros"}</span>
        {(rawQuery || group.key !== "todas") && <Link href={storeFilter ? "/operador/solicitacoes?loja=" + storeFilter : "/operador/solicitacoes"}>Limpar filtros</Link>}
      </div>}
      <details className="sl-saved">
        <summary className="ob-chip">Visões salvas</summary>
        <div className="sl-views">
          {savedViewsError ? <p className="form-error" role="alert">Não foi possível carregar as visões salvas.</p> : (savedViews ?? []).map((view) => {
            const query = normalizeSavedRequestsView(view.query);
            return <span key={view.id} className="sl-view">
              {query === null ? <span className="ob-chip">{view.name} (inválida)</span> : <Link className="ob-chip" href={query ? `/operador/solicitacoes?${query}` : "/operador/solicitacoes"} aria-current={query === (currentQuery ?? "") ? "true" : undefined}>Visão: {view.name}</Link>}
              <form action={deleteRequestsView}><input type="hidden" name="id" value={view.id} /><input type="hidden" name="query" value={currentQuery ?? ""} />
                <button className="sl-view-x" type="submit" aria-label={`Remover visão ${view.name}`}><Trash2 size={14} aria-hidden="true" /></button></form></span>;
          })}
          {!savedViewsError && (savedViews ?? []).length < 10 && currentQuery !== null && <details className="sl-view-new"><summary className="ob-chip">Salvar filtro atual</summary>
            <form action={saveRequestsView} className="sl-view-form"><label className="screen-reader-only" htmlFor="sl-view-name">Nome da visão</label>
              <input id="sl-view-name" name="name" required maxLength={40} placeholder="Ex.: abertas da loja X" /><input type="hidden" name="query" value={currentQuery} />
              <button className="ob-btn is-dark" type="submit">Salvar visão atual</button></form></details>}
        </div>
      </details>
      {result.error && <ErrorNote>Falha ao carregar solicitações.</ErrorNote>}
      {!result.error && tableRows.length === 0 ? <div className="ob-ghost">Nenhuma solicitação encontrada{rawQuery || group.key !== "todas" ? " neste filtro" : ""}. Quando uma loja enviar uma ficha, ela aparece nesta lista.</div>
        : <ApplicationsTable rows={tableRows} canCredit={canCredit} userId={user.id} returnTo={hrefFor({ pagina: page })} />}
      <ListPagination page={page} count={filtered.length} pageSize={pageSize} href={(next) => hrefFor({ pagina: next })} label="Páginas de solicitações" />
    </section>
    <details className="ob-card sl-insights" id="indicadores" open={compare || byStore}>
      <summary>Indicadores das solicitações</summary>
      <div className="sl-insights-body">
        <div className="ob-acts">
          <Link className="ob-btn" href={hrefFor({ comparar: !compare }) + "#indicadores"}>{compare ? "Ocultar comparação" : "Comparar períodos"}</Link>
          <Link className="ob-btn" href={hrefFor({ taxa: !byStore }) + "#indicadores"}>{byStore ? "Ocultar taxa por loja" : "Taxa por loja"}</Link>
        </div>
        <div className="sl-top">
          <section className="ob-card om-rise" aria-labelledby="sl-funnel"><div className="ob-head"><div><h2 id="sl-funnel">Funil de 30 dias</h2><p>Fichas enviadas até a venda concluída</p></div><span className="ob-chip">30 dias</span></div>
            <ol className="sl-funnel">{FUNNEL.map((label, index) => <li key={label} style={{ width: `${Math.max(46, current[0] ? Math.min(100, percent(current[index], current[0])) : 100 - index * 14)}%` }} className="om-grow"><span>{label}</span><b><CountUp value={current[index]} /></b>{previous && <small>antes: {previous[index]}</small>}</li>)}</ol>
            <p className="ob-quiet">{current[0] ? `${percent(current[3], current[0])}% das fichas enviadas viraram venda.` : "Sem fichas enviadas nos últimos 30 dias. Quando as lojas enviarem, o funil se enche aqui."}</p></section>
          <section className="ob-card om-rise" aria-labelledby="sl-heat"><div className="ob-head"><div><h2 id="sl-heat">Envios por dia</h2><p>Últimos 90 dias · cada quadrado é um dia</p></div><span className="ob-chip">pico {Math.max(0, ...days.map((item) => item.count))}</span></div>
            <ol className="sl-heat" aria-label="Fichas enviadas por dia, últimos 90 dias">{days.map((item, index) => <li key={item.key} className={`l${heatLevel(item.count)}${item.key === today ? " is-today" : ""}`} style={{ animationDelay: `${index * 6}ms` }} title={`${item.key.split("-").reverse().join("/")}: ${item.count} ficha(s)`}><span className="screen-reader-only">{item.key.split("-").reverse().join("/")}: {item.count}</span></li>)}</ol>
            <p className="ob-quiet">Mais escuro, mais fichas. O contorno azul é hoje.</p></section>
        </div>
        {byStore && <section className="ob-card" aria-labelledby="sl-rate"><div className="ob-head"><div><h2 id="sl-rate">Taxa de aprovação por loja</h2><p>Aprovadas ou vendidas sobre enviadas, 30 dias</p></div></div>
          {rateByStore.length === 0 ? <div className="ob-ghost">Nenhuma loja enviou ficha em 30 dias. As taxas aparecem aqui.</div>
            : <ul className="ob-bars">{rateByStore.map((row) => <li key={row.id}><Link href={`/operador/solicitacoes?loja=${row.id}`}><span>{row.name}</span><span className="ob-track"><i className="om-grow" style={{ width: `${row.rate}%` }} /></span><b>{row.rate}%</b></Link></li>)}</ul>}</section>}
      </div>
    </details>
  </div>;
}
