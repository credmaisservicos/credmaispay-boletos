import Link from "next/link";
import { ListToolbar } from "@/components/ui/list-toolbar";
import { PageHeader } from "@/components/chronicle/page-header";
import { ModalAction } from "@/components/modal-action";
import { redirect } from "next/navigation";
import { Download } from "lucide-react";
import { deleteGoal } from "@/app/actions/store-edits";
import { StoreGoalForm } from "./goal-form";
import "./desempenho.css";
import { ErrorNote, FilterChips } from "@/components/ui";
import { StoreToast } from "@/components/store/store-toast";
import { ConfirmAction } from "@/components/confirm-action";
import { ListPagination } from "@/components/list-pagination";
import { requireStore } from "@/lib/store/context";
import { PERFORMANCE_PERIODS, PERFORMANCE_SORTS, filterPerformanceRows, performanceHref, performanceName as personName, performanceRange, readPerformanceFilters, type PerformancePerson, type PerformanceRow } from "@/lib/store/performance-filters";
import { formatCents, formatDay, formatMonth, todayInBrazil } from "@/lib/ui/labels";
import { StoreCrumb } from "@/components/store/store-crumb";

type Goal = { user_id: string | null; target_cents: number; done_cents: number };
const ERRORS: Record<string, string> = {
  remover: "Não foi possível remover a meta. Tente novamente.",
  meta: "Informe uma meta em reais maior que zero.",
  pessoa: "Não foi possível confirmar a pessoa nesta loja. Atualize a página antes de tentar novamente.",
  consulta: "Não foi possível consultar a meta atual. Nenhuma alteração foi feita. Tente novamente.",
  salvar: "Não foi possível confirmar o salvamento da meta. Atualize a página e confira o valor.",
};

/** Period ranking and current-month goals are independent reads with explicit time references. */
export default async function StoreTeamPerformancePage({ searchParams }: { searchParams: Promise<{ periodo?: string; meta?: string; erro?: string; q?: string; ordem?: string; pagina?: string }> }) {
  const { client, membership, storeId, user } = await requireStore();
  if (membership.role !== "store_admin") redirect("/loja");
  const params = await searchParams, filters = readPerformanceFilters(params);
  const [from, to] = performanceRange(filters.period, todayInBrazil());
  const [{ data, error, count }, { data: insights, error: goalError }, { data: team, error: teamError }] = await Promise.all([
    client.rpc("store_team_performance", { p_from: from, p_to: to }, { count: "exact" }),
    client.rpc("store_insights", { p_days: 30 }),
    client.rpc("store_reporting_team", { p_report: "performance" }),
  ]);
  const peopleWithAccess = (team ?? []) as PerformancePerson[];
  const emails = new Map(peopleWithAccess.flatMap(row => row.email ? [[row.user_id, row.email] as const] : []));
  const rankingUnavailable = Boolean(error || !data || (typeof count === "number" && count !== data.length));
  const allRows = (rankingUnavailable ? [] : (data as PerformanceRow[])).map(row => ({ ...row, applications: Number(row.applications), approved: Number(row.approved), rejected: Number(row.rejected), sales: Number(row.sales), sales_cents: Number(row.sales_cents) }))
    .sort((a, b) => b.sales_cents - a.sales_cents || b.applications - a.applications || a.email.localeCompare(b.email, "pt-BR"));
  const ranks = new Map(allRows.map((row, index) => [row.user_id, index + 1]));
  const rows = filterPerformanceRows(allRows, emails, filters);
  const exportQuery = new URLSearchParams(performanceHref({ ...filters, page: 1 }).split("?")[1]);
  exportQuery.set("unidade", storeId);
  const pageSize = 20, page = Math.min(filters.page, Math.max(1, Math.ceil(rows.length / pageSize)));
  const href = (nextPage: number) => performanceHref({ ...filters, page: nextPage });
  const total = allRows.reduce((sum, row) => ({ cents: sum.cents + row.sales_cents, sales: sum.sales + row.sales, applications: sum.applications + row.applications }), { cents: 0, sales: 0, applications: 0 });
  const rawGoals = (insights as { goals?: Goal[] } | null)?.goals;
  const goals = Array.isArray(rawGoals) ? rawGoals : [];
  const goalsUnavailable = Boolean(goalError || !Array.isArray(rawGoals) || goals.some(goal => !Number.isFinite(Number(goal.target_cents)) || Number(goal.target_cents) <= 0 || !Number.isFinite(Number(goal.done_cents)) || Number(goal.done_cents) < 0));
  const month = `${todayInBrazil().slice(0, 7)}-01`;
  const returnFields = { periodo: filters.period, q: filters.term, ordem: filters.sort, pagina: String(page) };
  const activePeople = new Set(teamError ? [] : peopleWithAccess.filter(row => row.active).map(row => row.user_id));
  const hasTeam = !teamError && (activePeople.size > 1 || (activePeople.size === 1 && !activePeople.has(user.id)));
  const people = [{ user_id: null as string | null, email: "Loja (total)" }, ...(hasTeam ? allRows.filter(row => activePeople.has(row.user_id) || goals.some(goal => goal.user_id === row.user_id)).map(row => ({ user_id: row.user_id as string | null, email: row.email })) : [])];

  const topCents = Math.max(1, ...allRows.map(row => row.sales_cents));
  const storeGoal = goals.find(item => item.user_id === null);
  const storeTarget = Number(storeGoal?.target_cents ?? 0);
  const storeSales = Number(storeGoal?.done_cents ?? 0);
  const storePercent = storeTarget ? Math.round(storeSales / storeTarget * 100) : 0;
  const podium = [...allRows].sort((a, b) => b.sales_cents - a.sales_cents).filter(row => row.sales_cents > 0).slice(0, 3);
  return <div className="chronicle-page chronicle-queue store-list-page store-performance dp-page">
    <PageHeader title={hasTeam ? "Metas e ranking" : "Meta da loja"} description={hasTeam ? "Acompanhe as vendas da unidade, a meta mensal e o ranking da equipe." : "Acompanhe as vendas e a meta mensal da unidade."}
      lead={<StoreCrumb parent="Relatórios" href="/loja/relatorios">Desempenho</StoreCrumb>}
      actions={<><Link className="chronicle-button" href="#metas">Meta do mês</Link>{hasTeam && <Link className="chronicle-button" href="#ranking">Ranking da equipe</Link>}</>} />
    <StoreToast message={params.meta ? `${params.meta === "removida" ? "Meta removida." : "Meta salva."} Referência: ${formatMonth(month)}.` : null} />
    {params.erro && <div className="form-error" role="alert">{ERRORS[params.erro] ?? "Não foi possível concluir a alteração. Atualize a página e tente novamente."}</div>}
    {!goalsUnavailable && <section className="chronicle-widget dp-goal" aria-label="Progresso da meta mensal">
      <div className="chronicle-widget-header"><div><h2>Meta da loja</h2><p>{formatMonth(month)}</p></div><Link className="chronicle-button" href="/loja/tutorial/metas-e-ranking">Guia de metas</Link></div>
      {storeTarget > 0 ? <>
        <div className="dp-goal-progress"><strong>{formatCents(storeSales)}</strong><span>de {formatCents(storeTarget)} · {storePercent}%</span></div>
        <progress max={100} value={Math.min(100, storePercent)} aria-label="Avanço da meta da loja" aria-valuetext={`${storePercent}%`} />
        <p>{storeSales < storeTarget ? `Faltam ${formatCents(storeTarget - storeSales)} para a meta.` : "Meta atingida."}</p>
      </> : <p>Nenhuma meta definida para este mês.</p>}
    </section>}
    <section className="chronicle-widget" id="metas">
      <div className="chronicle-widget-header"><div><h2>{hasTeam ? "Metas" : "Meta"} de {formatMonth(month)}</h2><p>{hasTeam ? "Valores vendidos no mês, independentemente dos filtros do ranking." : "Defina o valor que a loja quer vender no mês."}</p></div></div>
      {goalsUnavailable ? <ErrorNote retry>Não foi possível consultar as metas atuais. A edição fica indisponível até os valores carregarem.</ErrorNote> : <>
        {teamError && <ErrorNote retry>Não foi possível confirmar as pessoas com acesso ativo. Novas metas individuais ficam indisponíveis até a consulta ser recuperada.</ErrorNote>}
        {rankingUnavailable && <ErrorNote retry>A meta geral está disponível. As metas individuais dependem da identificação da equipe, que não pôde ser carregada.</ErrorNote>}
        <ul className="dp-goal-list">{people.map(person => {
          const goal = goals.find(item => item.user_id === person.user_id);
          const target = Number(goal?.target_cents ?? 0), done = Number(goal?.done_cents ?? 0);
          const percent = target > 0 ? Math.round(done / target * 100) : 0;
          const title = person.user_id ? personName(person.email) : person.email;
          const canSetGoal = person.user_id === null || activePeople.has(person.user_id);
          return <li key={person.user_id ?? "loja"} className="dp-goal-entry"><div className="goal-head"><h3>{title}</h3><span>{goal ? `${formatCents(done)} de ${formatCents(target)} · ${percent}%` : "Sem meta definida"}</span></div>
            {goal && <><progress max={100} value={Math.min(100, percent)} aria-label={`Meta mensal de ${title}`} aria-valuetext={`${percent}% da meta de ${formatCents(target)}`} /><p className="form-microcopy">{done < target ? `Faltam ${formatCents(target - done)} para atingir a meta.` : done > target ? `Meta superada em ${formatCents(done - target)}.` : "Meta atingida."}</p></>}
            {canSetGoal ? <ModalAction key={`${person.user_id ?? "loja"}:${target}:${month}`} label={goal ? "Editar meta mensal" : "Definir meta mensal"} subtitle={title} triggerClassName="chronicle-button"><StoreGoalForm draftKey={`${user.id}:${storeId}:${person.user_id ?? "loja"}:${month}`} userId={person.user_id} month={month} monthLabel={formatMonth(month)} target={goal ? (target / 100).toFixed(2).replace(".", ",") : ""} returnFields={returnFields} /></ModalAction> : <p className="form-microcopy">Acesso ativo não confirmado. A meta existente permanece disponível para consulta.</p>}
            {goal && <ConfirmAction action={deleteGoal} hidden={{ ...returnFields, ...(person.user_id ? { user_id: person.user_id } : {}) }} label="Remover meta mensal" warning={`Remove a meta de ${title} de ${formatMonth(month)}. Vendas e histórico financeiro são preservados.`} confirmLabel="Confirmo a remoção desta meta" />}
          </li>;
        })}</ul>
      </>}
    </section>
    {hasTeam && <section className="chronicle-widget performance-period" aria-label="Escolher período"><div className="chronicle-widget-header"><div><h2>Período do ranking</h2><p>{formatDay(from)} a {formatDay(to)}.</p></div></div><FilterChips active={filters.period} items={PERFORMANCE_PERIODS.map(item => ({ key: item.key, label: item.label, href: performanceHref({ ...filters, period: item.key, page: 1 }) }))} /></section>}
    {rankingUnavailable ? <ErrorNote retry>Não foi possível carregar o desempenho. Totais e ranking estão indisponíveis.</ErrorNote> : hasTeam && <>
      <dl className="chronicle-widget queue-summary" aria-label="Indicadores da equipe"><div><dt>Valor vendido</dt><dd>{formatCents(total.cents)}</dd></div><div><dt>Vendas</dt><dd>{total.sales}</dd></div><div><dt>Solicitações enviadas</dt><dd>{total.applications}</dd></div><div><dt>Pessoas no ranking</dt><dd>{allRows.length}</dd></div></dl>
      <section className="chronicle-widget" aria-labelledby="podium-title"><div className="chronicle-widget-header"><h2 id="podium-title">Pódio do período</h2></div>
        {podium.length ? <ol className="dp-podium-list">{podium.map((row, index) => <li key={row.user_id}><strong>{index + 1}º · {personName(row.email)}</strong><span>{formatCents(row.sales_cents)} · {row.sales} venda(s)</span></li>)}</ol>
          : <p className="form-microcopy">Nenhuma venda no período.</p>}
      </section>
    </>}
    {hasTeam && <section className="chronicle-widget dp-ranking" id="ranking">
      <div className="chronicle-widget-header"><div><h2>Ranking da equipe</h2><p>As posições refletem o valor vendido no período.</p></div>{!rankingUnavailable && <Link className="chronicle-button" href={`/loja/desempenho/exportar?${exportQuery}`}><Download size={16} aria-hidden /> Exportar CSV</Link>}</div>
      <ListToolbar action="/loja/desempenho" label="Buscar pessoa" hidden={{ periodo: filters.period }}
        search={{ name: "q", value: filters.term, maxLength: 100, placeholder: "Nome ou e-mail", id: "performance-search" }}
        sort={{ name: "ordem", value: filters.sort, options: PERFORMANCE_SORTS.map((item) => ({ value: item.key, label: item.label })) }}
        active={filters.term ? [{ label: `Busca: ${filters.term}`, removeHref: performanceHref({ ...filters, term: "", page: 1 }) }] : []}
        clearHref={filters.term || filters.sort !== "valor" ? performanceHref({ ...filters, term: "", sort: "valor", page: 1 }) : undefined} />
      {!rankingUnavailable && <p className="store-result-summary">{rows.length ? `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, rows.length)} de ${rows.length} pessoa(s) neste filtro` : filters.term ? "Nenhuma pessoa encontrada. Ajuste a busca ou limpe os filtros." : "Nenhuma pessoa disponível neste período."}</p>}
      {!rankingUnavailable && rows.length > 0 && <div className="queue-records overflow-x-auto" role="region" aria-label="Ranking da equipe" tabIndex={0}>
        <table className="queue-table data-table store-cards" role="table" aria-label="Vendas e propostas da equipe">
          <thead className="store-card-table-head" role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Pessoa</th><th scope="col" role="columnheader">Valor vendido</th><th scope="col" role="columnheader">Enviadas</th><th scope="col" role="columnheader">Aprovadas</th><th scope="col" role="columnheader">Recusadas</th><th scope="col" role="columnheader">Aprovação</th></tr></thead>
          <tbody role="rowgroup">{rows.slice((page - 1) * pageSize, page * pageSize).map(row => {
            const rank = ranks.get(row.user_id) ?? 0, decidedCount = row.approved + row.rejected;
            return <tr key={row.user_id} role="row">
              <td role="cell"><strong>{rank}º · {personName(row.email)}</strong><small>{row.role === "store_admin" ? "Responsável" : "Funcionário"}{emails.get(row.user_id) && emails.get(row.user_id) !== row.email ? ` · ${emails.get(row.user_id)}` : ""}</small></td>
              <td role="cell" data-label="Valor vendido"><strong>{formatCents(row.sales_cents)}</strong><small>{row.sales} venda(s)</small><span className="dp-share" aria-hidden><i style={{ width: `${Math.round(row.sales_cents / topCents * 100)}%` }} /></span></td>
              <td role="cell" data-label="Enviadas">{row.applications}</td><td role="cell" data-label="Aprovadas">{row.approved}</td><td role="cell" data-label="Recusadas">{row.rejected}</td><td role="cell" data-label="Aprovação">{decidedCount ? `${Math.round(row.approved / decidedCount * 100)}%` : "—"}</td>
            </tr>;
          })}</tbody>
        </table>
      </div>}
      {!rankingUnavailable && <ListPagination page={page} count={rows.length} pageSize={pageSize} href={href} label="Páginas do ranking" />}
    </section>}
  </div>;
}
