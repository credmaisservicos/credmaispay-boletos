import Link from "next/link";
import type { CSSProperties } from "react";
import { CountUp } from "@/components/operator/count-up";
import { redirect } from "next/navigation";
import { Target, Trophy } from "lucide-react";
import { deleteGoal } from "@/app/actions/store-edits";
import { StoreGoalForm } from "./goal-form";
import "./desempenho.css";
import { ErrorNote, FilterChips } from "@/components/ui";
import { StoreToast } from "@/components/store/store-toast";
import { ConfirmAction } from "@/components/confirm-action";
import { ListPagination } from "@/components/list-pagination";
import { requireStore } from "@/lib/store/context";
import { PERFORMANCE_PERIODS, PERFORMANCE_SORTS, performanceHref, readPerformanceFilters } from "@/lib/store/performance-filters";
import { formatCents, formatDay, formatMonth, todayInBrazil } from "@/lib/ui/labels";
import { StoreCrumb } from "@/components/store/store-crumb";

type Row = { user_id: string; email: string; role: string; applications: number; approved: number; rejected: number; sales: number; sales_cents: number };
type Goal = { user_id: string | null; target_cents: number; done_cents: number };
/** The RPC returns a display name in email when available; otherwise omit the e-mail domain. */
const personName = (name: string) => name.includes("@") ? name.split("@")[0] : name;
const ERRORS: Record<string, string> = {
  remover: "Não foi possível remover a meta. Tente novamente.",
  meta: "Informe uma meta em reais maior que zero.",
  pessoa: "Não foi possível confirmar a pessoa nesta loja. Atualize a página antes de tentar novamente.",
  consulta: "Não foi possível consultar a meta atual. Nenhuma alteração foi feita. Tente novamente.",
  salvar: "Não foi possível confirmar o salvamento da meta. Atualize a página e confira o valor.",
};

function range(key: string) {
  const today = todayInBrazil();
  const [year, month] = today.split("-").map(Number);
  const pad = (value: number) => String(value).padStart(2, "0");
  if (key === "30") return [todayInBrazil(-29), today];
  if (key === "90") return [todayInBrazil(-89), today];
  if (key === "anterior") {
    const previous = month === 1 ? [year - 1, 12] : [year, month - 1];
    const last = new Date(Date.UTC(previous[0], previous[1], 0)).getUTCDate();
    return [`${previous[0]}-${pad(previous[1])}-01`, `${previous[0]}-${pad(previous[1])}-${pad(last)}`];
  }
  return [`${year}-${pad(month)}-01`, today];
}

/** Period ranking and current-month goals are independent reads with explicit time references. */
export default async function StoreTeamPerformancePage({ searchParams }: { searchParams: Promise<{ periodo?: string; meta?: string; erro?: string; q?: string; ordem?: string; pagina?: string }> }) {
  const { client, membership, storeId, user } = await requireStore();
  if (membership.role !== "store_admin") redirect("/loja");
  const params = await searchParams, filters = readPerformanceFilters(params);
  const [from, to] = range(filters.period);
  const [{ data, error }, { data: insights, error: goalError }, { data: accessRows, error: accessError }, { data: activeRows, error: activeError }] = await Promise.all([
    client.rpc("store_team_performance", { p_from: from, p_to: to }),
    client.rpc("store_insights", { p_days: 30 }),
    client.rpc("store_member_access", { p_store_id: storeId }),
    client.from("user_memberships").select("user_id").eq("store_id", storeId).eq("active", true).in("role", ["store_admin", "store_staff"]),
  ]);
  const emails = new Map(((accessRows ?? []) as { user_id: string; email: string }[]).map(row => [row.user_id, row.email]));
  const rankingUnavailable = Boolean(error || !data);
  const allRows = (rankingUnavailable ? [] : (data as Row[])).map(row => ({ ...row, applications: Number(row.applications), approved: Number(row.approved), rejected: Number(row.rejected), sales: Number(row.sales), sales_cents: Number(row.sales_cents) }))
    .sort((a, b) => b.sales_cents - a.sales_cents || b.applications - a.applications || a.email.localeCompare(b.email, "pt-BR"));
  const ranks = new Map(allRows.map((row, index) => [row.user_id, index + 1]));
  const term = filters.term.toLocaleLowerCase("pt-BR");
  const rows = allRows.filter(row => !term || `${row.email} ${emails.get(row.user_id) ?? ""}`.toLocaleLowerCase("pt-BR").includes(term)).sort((a, b) => {
    const diff = filters.sort === "vendas" ? b.sales - a.sales : filters.sort === "enviadas" ? b.applications - a.applications : filters.sort === "nome" ? 0 : b.sales_cents - a.sales_cents || b.applications - a.applications;
    return diff || personName(a.email).localeCompare(personName(b.email), "pt-BR");
  });
  const pageSize = 20, page = Math.min(filters.page, Math.max(1, Math.ceil(rows.length / pageSize)));
  const href = (nextPage: number) => performanceHref({ ...filters, page: nextPage });
  const total = allRows.reduce((sum, row) => ({ cents: sum.cents + row.sales_cents, sales: sum.sales + row.sales, applications: sum.applications + row.applications }), { cents: 0, sales: 0, applications: 0 });
  const rawGoals = (insights as { goals?: Goal[] } | null)?.goals;
  const goals = Array.isArray(rawGoals) ? rawGoals : [];
  const goalsUnavailable = Boolean(goalError || !Array.isArray(rawGoals) || goals.some(goal => !Number.isFinite(Number(goal.target_cents)) || Number(goal.target_cents) <= 0 || !Number.isFinite(Number(goal.done_cents)) || Number(goal.done_cents) < 0));
  const month = `${todayInBrazil().slice(0, 7)}-01`;
  const returnFields = { periodo: filters.period, q: filters.term, ordem: filters.sort, pagina: String(page) };
  const activePeople = new Set(activeError ? [] : (activeRows ?? []).map(row => row.user_id));
  const hasTeam = !activeError && (activePeople.size > 1 || (activePeople.size === 1 && !activePeople.has(user.id)));
  const people = [{ user_id: null as string | null, email: "Loja (total)" }, ...(hasTeam ? allRows.filter(row => activePeople.has(row.user_id) || goals.some(goal => goal.user_id === row.user_id)).map(row => ({ user_id: row.user_id as string | null, email: row.email })) : [])];

  const topCents = Math.max(1, ...allRows.map(row => row.sales_cents));
  return <div className="page-content store-list-page store-performance ob-page dp-page">
    <header className="ob-hello om-rise"><div><StoreCrumb parent="Relatórios" href="/loja/relatorios">Desempenho de {formatDay(from)} a {formatDay(to)}</StoreCrumb><h1>{hasTeam ? "Metas e ranking" : "Meta da loja"}</h1><p>{hasTeam ? "Acompanhe as vendas da loja, o desempenho da equipe e as metas do mês." : "Acompanhe o valor vendido e o avanço da meta mensal da ótica."}</p></div><div className="ob-acts"><Link className="ob-btn is-dark" href="#metas">Meta do mês</Link></div></header>
    <StoreToast message={params.meta ? `${params.meta === "removida" ? "Meta removida." : "Meta salva."} Referência: ${formatMonth(month)}.` : null} />
    {params.erro && <div className="form-error" role="alert">{ERRORS[params.erro] ?? "Não foi possível concluir a alteração. Atualize a página e tente novamente."}</div>}
    {!goalsUnavailable && (() => { const storeGoal = goals.find(item => item.user_id === null); if (!storeGoal) return <section className="ob-card dp-goal om-rise"><div className="dp-goal-body"><svg className="dp-gauge" viewBox="0 0 220 130" aria-hidden><path d="M20 120 A90 90 0 0 1 200 120" stroke="var(--surface-soft)" strokeWidth="16" fill="none" strokeLinecap="round" /><text x="110" y="112" textAnchor="middle">0%</text></svg><div className="dp-goal-text"><h2>Meta da loja em {formatMonth(month)}</h2><p className="ob-quiet">Nenhuma meta definida. Defina uma meta mensal e o medidor enche conforme a equipe vende.</p><div className="ob-acts"><Link className="ob-chip is-on" href="#metas">Definir meta</Link><Link className="ob-chip" href="/loja/tutorial/metas-e-ranking">Guia: metas e ranking</Link></div></div></div></section>; const done = Number(storeGoal.done_cents), target = Number(storeGoal.target_cents), percent = Math.round(done / target * 100); return <section className="ob-card dp-goal om-rise"><div className="dp-goal-body"><svg className="dp-gauge" viewBox="0 0 220 130" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, percent)} aria-label="Avanço da meta da loja"><path d="M20 120 A90 90 0 0 1 200 120" stroke="var(--surface-soft)" strokeWidth="16" fill="none" strokeLinecap="round" /><path className="om-draw" style={{ "--om-to": 1000 - Math.min(100, percent) * 10 } as CSSProperties} d="M20 120 A90 90 0 0 1 200 120" stroke="var(--ink)" strokeWidth="16" fill="none" strokeLinecap="round" pathLength={1000} /><text x="110" y="112" textAnchor="middle">{percent}%</text></svg>
      <div className="dp-goal-text"><h2>Meta da loja em {formatMonth(month)}</h2><p className="dp-goal-money">{formatCents(done)} <span>de {formatCents(target)}</span></p><p className="ob-quiet">{done < target ? `Faltam ${formatCents(target - done)} para a meta.` : "Meta atingida."}</p><Link className="ob-chip" href="#metas">{hasTeam ? "Ver metas da equipe" : "Ajustar meta da loja"}</Link></div></div></section>; })()}
    <section className="detail-card om-rise" id="metas">
      <div className="form-panel-heading"><span className="form-step"><Target size={16} aria-hidden="true" /></span><div><h2>{hasTeam ? "Metas" : "Meta"} de {formatMonth(month)}</h2><p>{hasTeam ? "Valores vendidos no mês, independentemente dos filtros do ranking." : "Defina o valor que a loja quer vender no mês."}</p></div></div>
      {goalsUnavailable ? <ErrorNote retry>Não foi possível consultar as metas atuais. A edição fica indisponível até os valores carregarem.</ErrorNote> : <>
        {activeError && <ErrorNote retry>Não foi possível confirmar as pessoas com acesso ativo. Novas metas individuais ficam indisponíveis até a consulta ser recuperada.</ErrorNote>}
        {rankingUnavailable && <ErrorNote retry>A meta geral está disponível. As metas individuais dependem da identificação da equipe, que não pôde ser carregada.</ErrorNote>}
        <ul className="goal-list om-stagger">{people.map(person => {
          const goal = goals.find(item => item.user_id === person.user_id);
          const target = Number(goal?.target_cents ?? 0), done = Number(goal?.done_cents ?? 0);
          const percent = target > 0 ? Math.round(done / target * 100) : 0;
          const title = person.user_id ? personName(person.email) : person.email;
          const canSetGoal = person.user_id === null || activePeople.has(person.user_id);
          return <li key={person.user_id ?? "loja"} className="store-goal-card"><div className="goal-head"><h3>{title}</h3><span>{goal ? `${formatCents(done)} de ${formatCents(target)} · ${percent}%` : "Sem meta definida"}</span></div>
            {goal && <><progress max={100} value={Math.min(100, percent)} aria-label={`Meta mensal de ${title}`} aria-valuetext={`${percent}% da meta de ${formatCents(target)}`} /><p className="form-microcopy">{done < target ? `Faltam ${formatCents(target - done)} para atingir a meta.` : done > target ? `Meta superada em ${formatCents(done - target)}.` : "Meta atingida."}</p></>}
            {canSetGoal ? <details className="store-goal-edit"><summary className="disclosure-button">{goal ? "Editar meta mensal" : "Definir meta mensal"}</summary><StoreGoalForm draftKey={`${user.id}:${storeId}:${person.user_id ?? "loja"}:${month}`} userId={person.user_id} month={month} monthLabel={formatMonth(month)} target={goal ? (target / 100).toFixed(2).replace(".", ",") : ""} returnFields={returnFields} /></details> : <p className="form-microcopy">Acesso ativo não confirmado. A meta existente permanece disponível para consulta.</p>}
            {goal && <ConfirmAction action={deleteGoal} hidden={{ ...returnFields, ...(person.user_id ? { user_id: person.user_id } : {}) }} label="Remover meta mensal" warning={`Remove a meta de ${title} de ${formatMonth(month)}. Vendas e histórico financeiro são preservados.`} confirmLabel="Confirmo a remoção desta meta" />}
          </li>;
        })}</ul>
      </>}
      {hasTeam && <Link className="button-secondary" href="#ranking">Ver ranking da equipe</Link>}
    </section>
    {hasTeam && <section className="ob-card performance-period om-rise" aria-label="Escolher período"><div className="ob-head"><div><h2>Período do ranking</h2><p>{formatDay(from)} a {formatDay(to)}. Metas mensais não mudam com este filtro.</p></div></div><FilterChips active={filters.period} items={PERFORMANCE_PERIODS.map(item => ({ key: item.key, label: item.label, href: performanceHref({ ...filters, period: item.key, page: 1 }) }))} /></section>}
    {rankingUnavailable ? <ErrorNote retry>Não foi possível carregar o desempenho. Totais e ranking estão indisponíveis.</ErrorNote> : hasTeam && <div className="podium-band">
      <section className="panel podium" aria-labelledby="podium-title"><h2 id="podium-title">Pódio do período</h2>
        {(() => { const top = [...allRows].sort((a, b) => b.sales_cents - a.sales_cents).slice(0, 3); return top.length === 0 || top[0].sales_cents === 0 ? <p className="board-empty">Ninguém vendeu ainda neste período. O pódio aparece com a primeira venda.</p> : <ol className="podium-steps dp-podium">{[top[1], top[0], top[2]].map((row, index) => row ? <li key={row.user_id} className={`is-${index === 1 ? "first" : index === 0 ? "second" : "third"}`}>
          <span className="store-initials">{personName(row.email).split(/\s+/).filter(Boolean).slice(0, 2).map((word: string) => word[0]).join("").toUpperCase()}</span>
          <strong>{personName(row.email)}</strong><small>{formatCents(row.sales_cents)} · {row.sales} venda(s)</small>
          <i aria-hidden="true">{index === 1 ? "1º" : index === 0 ? "2º" : "3º"}</i></li> : <li key={`empty-${index}`} className="is-empty" aria-hidden="true" />)}</ol>; })()}
      </section>
      <dl className="money-hero-facts field-facts om-stagger"><div><dt>Valor vendido</dt><dd>{formatCents(total.cents)}</dd></div><div><dt>Vendas</dt><dd><CountUp value={total.sales} /></dd></div><div><dt>Solicitações enviadas</dt><dd><CountUp value={total.applications} /></dd></div><div><dt>Pessoas no ranking</dt><dd><CountUp value={allRows.length} /></dd></div></dl>
    </div>}
    {hasTeam && <section className="ob-card dp-ranking om-rise" id="ranking">
      <div className="ob-head"><div><h2>Ranking da equipe</h2><p>Posição por valor vendido no período. A busca e a ordenação não alteram a posição geral.</p></div></div>
      {accessError && <ErrorNote retry>Não foi possível consultar os e-mails da equipe. A busca por e-mail pode deixar pessoas de fora. Use o nome exibido ou tente novamente.</ErrorNote>}
      <form method="get" className="search-form" role="search"><input type="hidden" name="periodo" value={filters.period} /><label className="store-filter-field" htmlFor="performance-search">Nome ou e-mail<input id="performance-search" type="search" name="q" maxLength={100} defaultValue={filters.term} placeholder="Buscar pessoa…" /></label><label className="store-filter-field" htmlFor="performance-sort">Ordenar por<select id="performance-sort" name="ordem" defaultValue={filters.sort}>{PERFORMANCE_SORTS.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}</select></label><button className="button-secondary" type="submit">Aplicar</button>{(filters.term || filters.sort !== "valor") && <Link className="button-secondary" href={performanceHref({ ...filters, term: "", sort: "valor", page: 1 })}>Limpar busca e ordem</Link>}</form>
      {!rankingUnavailable && <p className="store-result-summary">{rows.length ? `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, rows.length)} de ${rows.length} pessoa(s) neste filtro` : filters.term ? "Nenhuma pessoa encontrada. Ajuste a busca ou limpe os filtros." : "Nenhuma pessoa disponível neste período."}</p>}
      {!rankingUnavailable && rows.length > 0 && <ol className="dp-cards om-stagger" aria-label="Ranking da equipe">{rows.slice((page - 1) * pageSize, page * pageSize).map(row => { const rank = ranks.get(row.user_id) ?? 0, decidedCount = row.approved + row.rejected; return <li key={row.user_id} className={`dp-card${rank === 1 && row.sales_cents > 0 ? " is-top" : ""}`}>
        <span className="dp-card-avatar" aria-hidden="true">{personName(row.email).split(/[\s._-]+/).filter(Boolean).slice(0, 2).map((word: string) => word[0]).join("").toUpperCase()}</span>
        <div className="dp-card-who"><strong>{rank}º · {personName(row.email)}{rank === 1 && row.sales_cents > 0 && <Trophy size={14} aria-label="Maior valor vendido" />}</strong><small>{row.role === "store_admin" ? "Responsável" : "Funcionário"}{emails.get(row.user_id) && emails.get(row.user_id) !== row.email ? ` · ${emails.get(row.user_id)}` : ""}</small></div>
        <div className="dp-card-money"><strong>{formatCents(row.sales_cents)}</strong><small>{row.sales} venda(s)</small><span className="dp-share" aria-hidden><i className="om-grow" style={{ width: `${Math.round(row.sales_cents / topCents * 100)}%` }} /></span></div>
        <dl className="dp-card-facts"><div><dt>Enviadas</dt><dd>{row.applications}</dd></div><div><dt>Aprovadas</dt><dd>{row.approved}</dd></div><div><dt>Recusadas</dt><dd>{row.rejected}</dd></div><div><dt>Aprovação</dt><dd>{decidedCount ? `${Math.round(row.approved / decidedCount * 100)}%` : "—"}</dd></div></dl>
      </li>; })}</ol>}
      {!rankingUnavailable && <ListPagination page={page} count={rows.length} pageSize={pageSize} href={href} label="Páginas do ranking" />}
    </section>}
  </div>;
}
