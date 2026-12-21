import { searchTerm } from "@/lib/security/document-ref.mjs";
import Link from "next/link";
import { Trash2 } from "lucide-react";
import { Icon } from "@/components/op/icon";
import { ErrorNote } from "@/components/ui";
import { frequencyLabel } from "@/lib/billing/payment-terms";
import { positivePage } from "@/components/list-pagination";
import { deleteRequestsView, saveRequestsView } from "@/app/actions/operator-saved-filters";
import { APPLICATION_GROUPS as GROUPS, operatorApplicationGroup } from "@/lib/operator/application-list";
import { normalizeSavedRequestsView } from "@/lib/operator/saved-requests-view";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { APPLICATION_PAGE_SIZE, loadApplicationRequestList, requestGroupCount } from "@/lib/queries/applications";
import { parseUnitId } from "@/lib/store/active-unit.mjs";
import { APPLICATION_STATUS_LABELS, formatCents, formatCpf, formatDateTime, todayInBrazil } from "@/lib/ui/labels";
import { maskCpfLastTwo } from "@/lib/ui/masks";
import { SearchForm } from "@/components/search-form";
import { AdminAlert, AdminEmpty, AdminPagination, AdminPanel, AdminScreen, AdminWorkspace } from "@/components/operator/admin-ui";
import { OperatorApplicationTable, type ApplicationRow } from "./operator-application-table";
import "./operator-applications.css";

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

  const tableRows: ApplicationRow[] = result.items.map((row) => {
    const sent = row.submitted_at ?? row.created_at;
    return {
      id: row.id, protocol: row.protocol, customer: row.customer_name ?? "Cliente",
      cpf: row.cpf ? (canCredit ? formatCpf(row.cpf) : maskCpfLastTwo(row.cpf)) : "—",
      store: row.store_name ?? "Loja", storeId: row.store_id, amount: formatCents(row.proposed_sale_amount_cents),
      terms: `${row.proposed_installment_count} × ${formatCents(row.proposed_installment_cents)} · ${frequencyLabel(row.proposed_payment_frequency)}`,
      status: row.status, statusLabel: APPLICATION_STATUS_LABELS[row.status] ?? row.status,
      sentAt: sent, sentLabel: formatDateTime(sent), assigned: row.assigned_to ? (row.assigned_to === user.id ? "me" : "other") : null,
      analyst: row.assigned_to ? row.analyst_name ?? "Equipe" : "", open: OPEN.includes(row.status),
    };
  });
  const firstOpen = result.first_open_id;
  const returnTo = hrefFor({ pagina: page });

  return <AdminScreen>
    <div className="oa-page">
    <div className="screen-head"><div className="titles"><h1>Solicitações</h1><div className="lede">{result.error ? "Não foi possível carregar." : `${count} ${count === 1 ? "ficha" : "fichas"}${storeFilter ? ` · ${storeName ?? "loja selecionada"}` : ""}`}</div></div><div className="head-actions">
      {canCredit && firstOpen && <Link className="btn btn-primary" href={`/operador/analise?${new URLSearchParams({ id: firstOpen, queue_return: returnTo })}`}><Icon name="play" size={15} />Iniciar análise</Link>}
      {canCredit && <a className="btn" href={exportHref} download><Icon name="download" size={15} />Exportar</a>}
      {storeFilter && <Link className="btn" href="/operador/solicitacoes"><Icon name="store" size={15} />Todas as lojas</Link>}
      {!result.error && <Link className="btn" href={`${returnTo}#indicadores`}><Icon name="chart" size={15} />Indicadores</Link>}
      <Link className="btn btn-ghost" href={returnTo}><Icon name="refresh" size={15} />Atualizar</Link>
    </div></div>
    {params.atribuidas && <AdminAlert tone="success">{params.atribuidas} solicitação(ões) assumida(s) por você.</AdminAlert>}
    {(params.salvo || params.removido) && <AdminAlert tone="success">{params.salvo ? "Visão salva." : "Visão removida."}</AdminAlert>}
    {params.erro && <AdminAlert tone="danger">{params.erro === "selecao" ? "Marque ao menos uma solicitação." : params.erro === "filtro" ? "Não foi possível salvar ou remover a visão. Use um nome de até 40 caracteres (limite de 10 filtros por operador)." : "Não foi possível atribuir. Atualize a página e tente de novo."}</AdminAlert>}
    <AdminWorkspace filters={<><AdminPanel title="Filtros">
        <SearchForm to="/operador/solicitacoes" className="a2-filter-box" role="search" aria-label="Buscar solicitações">
          <input type="hidden" name="filtro" value={group.key === "todas" ? "" : group.key} />
          <input type="hidden" name="loja" value={storeFilter ?? ""} />
          {compare && <input type="hidden" name="comparar" value="1" />}{byStore && <input type="hidden" name="taxa" value="1" />}
          <label>Cliente, CPF ou protocolo<input type="search" name="q" maxLength={100} defaultValue={ref && !canCredit ? "" : rawQuery} placeholder={canCredit ? "Cliente, telefone, CPF, protocolo ou loja" : "Cliente, telefone ou protocolo"} /></label>
          <div className="a2-filter-actions"><Link className="a2-button is-secondary" href={storeFilter ? `/operador/solicitacoes?loja=${storeFilter}` : "/operador/solicitacoes"}>Limpar</Link><button className="a2-button is-primary" type="submit">Pesquisar</button></div>
        </SearchForm>
    </AdminPanel>
    <AdminPanel title="Visões salvas">
      <div className="sl-saved">
        <div className="sl-views">
          {savedViewsError ? <p className="form-error" role="alert">Não foi possível carregar as visões salvas.</p> : (savedViews ?? []).map((view) => {
            const query = normalizeSavedRequestsView(view.query);
            return <span key={view.id} className="sl-view">
              {query === null ? <span className="a2-badge is-neutral">{view.name} (inválida)</span> : <Link className="a2-button is-secondary" href={query ? `/operador/solicitacoes?${query}` : "/operador/solicitacoes"} aria-current={query === (currentQuery ?? "") ? "true" : undefined}>Visão: {view.name}</Link>}
              <form action={deleteRequestsView}><input type="hidden" name="id" value={view.id} /><input type="hidden" name="query" value={currentQuery ?? ""} />
                <button className="sl-view-x" type="submit" aria-label={`Remover visão ${view.name}`}><Trash2 size={14} aria-hidden="true" /></button></form></span>;
          })}
          {!savedViewsError && (savedViews ?? []).length < 10 && currentQuery !== null && <details className="sl-view-new"><summary className="a2-button is-secondary">Salvar filtro atual</summary>
            <form action={saveRequestsView} className="sl-view-form"><label className="screen-reader-only" htmlFor="sl-view-name">Nome da visão</label>
              <input id="sl-view-name" name="name" required maxLength={40} placeholder="Ex.: abertas da loja X" /><input type="hidden" name="query" value={currentQuery} />
              <button className="a2-button is-primary" type="submit">Salvar visão atual</button></form></details>}
        </div>
      </div>
    </AdminPanel></>}>
    <AdminPanel title="Fila de solicitações" description={storeFilter ? storeName ?? "Loja selecionada" : "Use os filtros para localizar uma ficha."} className="oa-list-panel">
      <div className="oa-filters">
          <nav className="tabs" aria-label="Filtrar por situação">{GROUPS.map((item) => <Link className={`tab${item.key === group.key ? " active" : ""}`} key={item.key} href={hrefFor({ key: item.key })} aria-current={item.key === group.key ? "page" : undefined}>
          {item.label}{!result.error && <span className="t-count">{requestGroupCount(result.status_counts, item.statuses)}</span>}
        </Link>)}</nav>

      </div>
      {(rawQuery || ref || group.key !== "todas") && <div className="oa-active-filters"><span>{ref && !canCredit ? "Busca informada" : rawQuery ? `Busca: ${rawQuery}` : "Filtro de situação aplicado"}</span><Link href={storeFilter ? `/operador/solicitacoes?loja=${storeFilter}` : "/operador/solicitacoes"}>Limpar filtros</Link></div>}
      {!result.error && <p className="oa-result-count">{count} {count === 1 ? "solicitação encontrada" : "solicitações encontradas"}</p>}
      {result.error && <ErrorNote>Falha ao carregar solicitações.</ErrorNote>}
      {!result.error && tableRows.length === 0 ? <AdminEmpty title="Nenhuma ficha encontrada" description={rawQuery || group.key !== "todas" ? "Tente remover alguns filtros." : "As fichas enviadas pelas lojas aparecerão nesta lista."} />
        : !result.error && <OperatorApplicationTable rows={tableRows} canCredit={canCredit} userId={user.id} returnTo={returnTo} />}
      {!result.error && <AdminPagination page={page} count={count} pageSize={APPLICATION_PAGE_SIZE} href={(next) => hrefFor({ pagina: next })} label="Páginas de solicitações" />}
    </AdminPanel>
    </AdminWorkspace>
    {!result.error && <details className="a2-panel oa-insights" id="indicadores" open={compare || byStore}>
      <summary>Indicadores das solicitações</summary>
      <div className="sl-insights-body">
        <div className="oa-insight-actions">
          <Link className="a2-button is-secondary" href={hrefFor({ comparar: !compare }) + "#indicadores"}>{compare ? "Ocultar comparação" : "Comparar períodos"}</Link>
          <Link className="a2-button is-secondary" href={hrefFor({ taxa: !byStore }) + "#indicadores"}>{byStore ? "Ocultar taxa por loja" : "Taxa por loja"}</Link>
        </div>
        <div className="oa-top-insights">
          <AdminPanel title="Funil de 30 dias" description="Fichas enviadas até a venda concluída"><ol className="sl-funnel">{FUNNEL.map((label, index) => <li key={label} style={{ width: `${Math.max(46, current[0] ? Math.min(100, percent(current[index], current[0])) : 100 - index * 14)}%` }}><span>{label}</span><b>{current[index]}</b>{previous && <small>período anterior: {previous[index]}</small>}</li>)}</ol><p className="oa-insight-note">{current[0] ? `${percent(current[3], current[0])}% das fichas enviadas viraram venda.` : "Sem fichas enviadas nos últimos 30 dias."}</p></AdminPanel>
          <AdminPanel title="Envios por dia" description="Últimos 90 dias · cada quadrado representa um dia"><ol className="sl-heat" aria-label="Fichas enviadas por dia, últimos 90 dias">{days.map((item) => <li key={item.key} className={`l${heatLevel(item.count)}${item.key === today ? " is-today" : ""}`} title={`${item.key.split("-").reverse().join("/")}: ${item.count} ficha(s)`}><span className="screen-reader-only">{item.key.split("-").reverse().join("/")}: {item.count}</span></li>)}</ol><p className="oa-insight-note">Pico diário: {peak}</p></AdminPanel>
        </div>
        <p className="oa-insight-note">Os indicadores consideram a loja e a busca atuais. O filtro de situação se aplica à lista.</p>
        {byStore && <AdminPanel title="Taxa de aprovação por loja" description="Aprovadas ou vendidas sobre enviadas nos últimos 30 dias">
          {result.store_rates.length === 0 ? <AdminEmpty title="Ainda sem envios por loja" />
            : <ul className="oa-store-rates">{result.store_rates.map((row) => <li key={row.id}><Link href={`/operador/solicitacoes?loja=${row.id}`}><span>{row.name}</span><span className="oa-rate-track"><i style={{ width: `${percent(row.approved, row.sent)}%` }} /></span><b>{percent(row.approved, row.sent)}%</b></Link></li>)}</ul>}</AdminPanel>}
      </div>
    </details>}
    </div>
  </AdminScreen>;
}
