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
import { APPLICATION_GROUPS as GROUPS, operatorApplicationGroup } from "@/lib/operator/application-list";
import { normalizeSavedRequestsView } from "@/lib/operator/saved-requests-view";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { APPLICATION_PAGE_SIZE, loadApplicationRequestList, requestGroupCount } from "@/lib/queries/applications";
import { parseUnitId } from "@/lib/store/active-unit.mjs";
import { APPLICATION_STATUS_LABELS, applicationStatusClass, formatCents, formatCpf, formatDateTime, todayInBrazil } from "@/lib/ui/labels";
import { maskCpfLastTwo } from "@/lib/ui/masks";
import { ApplicationsTable, type TableRow } from "./applications-table";
import "./solicitacoes.css";

const OPEN = ["submitted", "in_review", "needs_information"];
const percent = (part: number, whole: number) => whole ? Math.round(part / whole * 100) : 0;

export default async function OperatorApplicationsPage({ searchParams }: { searchParams: Promise<{ q?: string; filtro?: string; loja?: string; pagina?: string; comparar?: string; taxa?: string; atribuidas?: string; erro?: string; salvo?: string; removido?: string; ref?: string }> }) {
  const { client, user, membership } = await requireOperator();
  const canCredit = operatorCan(membership.operator_role, "credit");
  const params = await searchParams;
  const { term: rawQuery, ref } = searchTerm(params);
  const storeFilter = typeof params.loja === "string" ? parseUnitId(params.loja) : null;
  const compare = params.comparar === "1", byStore = params.taxa === "1";
  const group = operatorApplicationGroup(params.filtro);
  const [result, { data: savedViews, error: savedViewsError }] = await Promise.all([
    loadApplicationRequestList(client, {
      p_operator: true, p_store_id: storeFilter, p_query: rawQuery, p_statuses: group.statuses,
      p_page: positivePage(params.pagina),
    }),
    client.from("operator_saved_filters").select("id, name, query").eq("user_id", user.id).eq("page", "solicitacoes").order("created_at", { ascending: false }).limit(10),
  ]);
  const { page, count } = result;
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
  const storeName = result.store_name;
  const current = result.current_funnel;
  const previous = compare ? result.previous_funnel : null;
  const FUNNEL = ["Enviadas", "Aprovadas", "Contrato aceito", "Venda concluída"];

  const today = todayInBrazil();
  const days = Array.from({ length: 90 }, (_, index) => {
    const key = todayInBrazil(index - 89);
    return { key, count: result.daily[key] ?? 0 };
  });
  const peak = Math.max(1, ...days.map((item) => item.count));
  const heatLevel = (count: number) => count === 0 ? 0 : count / peak > 0.66 ? 3 : count / peak > 0.33 ? 2 : 1;

  const tableRows: TableRow[] = result.items.map((row) => {
    const sent = row.submitted_at ?? row.created_at;
    return {
      id: row.id, protocol: row.protocol, customer: row.customer_name ?? "Cliente",
      cpf: row.cpf ? (canCredit ? formatCpf(row.cpf) : maskCpfLastTwo(row.cpf)) : "—",
      store: row.store_name ?? "Loja", storeId: row.store_id, amount: formatCents(row.proposed_sale_amount_cents),
      terms: `${row.proposed_installment_count} × ${formatCents(row.proposed_installment_cents)} · ${frequencyLabel(row.proposed_payment_frequency)}`,
      status: row.status, statusLabel: APPLICATION_STATUS_LABELS[row.status] ?? row.status, statusClass: applicationStatusClass(row.status),
      sentAt: sent, sentLabel: formatDateTime(sent), assigned: row.assigned_to ? (row.assigned_to === user.id ? "me" : "other") : null,
      analyst: row.assigned_to ? row.analyst_name ?? "Equipe" : "", open: OPEN.includes(row.status),
    };
  });
  const firstOpen = result.first_open_id;
  const returnTo = hrefFor({ pagina: page });

  return <div className="page-content ob-page sl-page">
    <header className="ob-hello">
      <h1>Todas as solicitações</h1>
      <div className="ob-acts">
        {canCredit && firstOpen && <Link className="ob-btn is-dark" href={`/operador/analise?${new URLSearchParams({ id: firstOpen, queue_return: returnTo })}`} title="A análise segue a fila do analista; o filtro escolhe só a primeira ficha">Abrir em sequência</Link>}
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
          <input id="operator-search" name="q" type="search" defaultValue={ref && !canCredit ? "" : rawQuery} maxLength={100} autoComplete="off"
            placeholder={canCredit ? "Cliente, telefone, CPF, protocolo ou loja" : "Cliente, telefone, protocolo ou loja"} />
        </label>
        <label className="ob-list-field" htmlFor="operator-status">Situação
          <select id="operator-status" name="filtro" defaultValue={group.key}>{GROUPS.map((item) => <option key={item.key} value={item.key}>{item.label}{!result.error && " (" + requestGroupCount(result.status_counts, item.statuses) + ")"}</option>)}</select>
        </label>
        <button className="ob-btn is-dark" type="submit">Aplicar</button>
      </SearchForm>
      {!result.error && <div className="ob-list-meta">
        <span>{count} {count === 1 ? "solicitação" : "solicitações"}</span>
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
        : <ApplicationsTable rows={tableRows} canCredit={canCredit} userId={user.id} returnTo={returnTo} />}
      <ListPagination page={page} count={count} pageSize={APPLICATION_PAGE_SIZE} href={(next) => hrefFor({ pagina: next })} label="Páginas de solicitações" />
    </section>
    {!result.error && <details className="ob-card sl-insights" id="indicadores" open={compare || byStore}>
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
        <p className="ob-quiet">Os gráficos consideram a loja e a busca atuais. O filtro de situação aplica-se à lista.</p>
        {byStore && <section className="ob-card" aria-labelledby="sl-rate"><div className="ob-head"><div><h2 id="sl-rate">Taxa de aprovação por loja</h2><p>Aprovadas ou vendidas sobre enviadas, 30 dias</p></div></div>
          {result.store_rates.length === 0 ? <div className="ob-ghost">Nenhuma loja enviou ficha em 30 dias. As taxas aparecem aqui.</div>
            : <ul className="ob-bars">{result.store_rates.map((row) => <li key={row.id}><Link href={`/operador/solicitacoes?loja=${row.id}`}><span>{row.name}</span><span className="ob-track"><i className="om-grow" style={{ width: `${percent(row.approved, row.sent)}%` }} /></span><b>{percent(row.approved, row.sent)}%</b></Link></li>)}</ul>}</section>}
      </div>
    </details>}
  </div>;
}
