import { Suspense, type CSSProperties } from "react";
import Link from "next/link";
import { CalendarClock, Phone } from "lucide-react";
import { loadFieldModules } from "@/lib/customer-field-modules-data";
import { goalProgress } from "@/lib/field-goal-results.mjs";

const day = (value: string) => value.split("-").reverse().join("/");

/** Street home: scheduled returns before monthly goals (one query, same rules as Agenda and Metas). */
async function FieldHomeData() {
  const { panel } = await loadFieldModules(undefined, {}, true);
  if (!panel) return <section className="ob-card"><p className="rua-empty" role="alert">Não foi possível carregar a meta e as visitas. Tente de novo em instantes.</p></section>;
  const coordinator = panel.me.kind === "coordinator";
  // Seller: own goal. Coordinator: the sum of the team, since each person has a target.
  const goals = coordinator ? panel.goals : panel.goals.filter((goal) => goal.seller_id === panel.me.id);
  const total = goals.reduce((sum, goal) => ({ visits: sum.visits + goal.visits, actualVisits: sum.actualVisits + goal.actual_visits, opportunities: sum.opportunities + goal.opportunities, actualOpportunities: sum.actualOpportunities + goal.actual_opportunities, conversions: sum.conversions + goal.conversions, actualConversions: sum.actualConversions + goal.actual_conversions }), { visits: 0, actualVisits: 0, opportunities: 0, actualOpportunities: 0, conversions: 0, actualConversions: 0 });
  const visits = goalProgress(total.actualVisits, total.visits);
  const percent = Math.min(100, visits.percent ?? 0);
  const month = new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "UTC" }).format(new Date(`${panel.today.slice(0, 7)}-15T12:00:00Z`));
  const meters = [
    { label: "Oportunidades", actual: total.actualOpportunities, target: total.opportunities },
    { label: "Oportunidades com venda", actual: total.actualConversions, target: total.conversions },
  ];
  const next = panel.opportunities.filter((item) => item.return_on).sort((a, b) => a.return_on!.localeCompare(b.return_on!)).slice(0, 4);
  return <>
    <section className="ob-card" aria-labelledby="rua-next-title">
      <div className="ob-head"><h2 id="rua-next-title">Retornos agendados</h2><Link className="rua-link" href="/rua/agenda">Ver agenda</Link></div>
      {next.length === 0 ? <div className="rua-empty"><strong>Nenhum retorno agendado</strong>Cadastre um contato com a data de retorno e ele aparece aqui.<Link href="/rua/oportunidades" className="ob-btn is-dark">Cadastrar contato</Link></div>
        : <div className="rua-list">{next.map((item) => {
          const late = item.return_on! < panel.today;
          return <div className="rua-visit" key={item.id}>
            <CalendarClock size={20} aria-hidden />
            <div><Link className="rua-visit-name" href={`/rua/agenda?foco=${item.id}#${item.id}`} aria-label={"Abrir retorno de " + item.full_name}>{item.full_name}</Link><small className={late ? "is-late" : undefined}>{late ? "Retorno vencido: " : item.return_on === panel.today ? "Hoje · " : ""}{day(item.return_on!)} · {item.interest}</small></div>
            <a className="rua-icon-btn" href={`tel:${item.phone}`} aria-label={`Ligar para ${item.full_name}`}><Phone size={18} aria-hidden /></a>
          </div>;
        })}</div>}
      {Boolean(panel.alerts.overdue || panel.alerts.today || panel.alerts.uncontacted) && <div className="ob-chips">
        {panel.alerts.overdue > 0 && <Link className="ob-chip" href="/rua/agenda?retorno=overdue">{panel.alerts.overdue} vencido{panel.alerts.overdue === 1 ? "" : "s"}</Link>}
        {panel.alerts.today > 0 && <Link className="ob-chip" href="/rua/agenda?retorno=today">{panel.alerts.today} para hoje</Link>}
        {panel.alerts.uncontacted > 0 && <Link className="ob-chip" href="/rua/oportunidades?retorno=uncontacted">{panel.alerts.uncontacted} sem contato</Link>}
      </div>}
    </section>
    <details className="ob-card ob-fold rua-goal">
      <summary className="disclosure-button">Meta de visitas de {month}{coordinator ? " · equipe" : ""}</summary>
      <div className="ob-fold-content">
        <div className="rua-goal-main">
          <div className="ob-ring" style={{ "--v": percent } as CSSProperties} role="img" aria-label={visits.percent === null ? "Sem meta de visitas definida" : `${visits.percent}% da meta de visitas`}><span>{visits.percent === null ? "—" : `${visits.percent}%`}<small>{visits.percent === null ? "sem meta" : "da meta"}</small></span></div>
          <div>
            <strong className="ob-big">{total.actualVisits}{visits.percent === null ? " visitas" : " de " + total.visits}</strong>
            <small>{visits.percent === null ? "Nenhuma meta de visitas definida para este mês." : visits.remaining > 0 ? `Faltam ${visits.remaining} visita${visits.remaining === 1 ? "" : "s"} para a meta.` : "Meta de visitas batida."}</small>
          </div>
        </div>
        <div className="ob-bars">{meters.map((meter) => {
          const progress = goalProgress(meter.actual, meter.target);
          return <div className="rua-meter" key={meter.label}>
            <div className="rua-meter-top"><span>{meter.label}</span><strong>{meter.actual} / {meter.target > 0 ? meter.target : "sem meta"}</strong></div>
            <div className="ob-track" aria-hidden><i className="om-grow" style={{ width: `${Math.min(100, progress.percent ?? 0)}%` }} /></div>
          </div>;
        })}</div>
        <Link href="/rua/metas" className="rua-link">Ver metas do mês</Link>
      </div>
    </details>
  </>;
}

export function FieldHomeFocus() {
  return <Suspense fallback={<section className="ob-card om-shimmer rua-skeleton" aria-busy="true" aria-label="Carregando os retornos agendados" />}><FieldHomeData /></Suspense>;
}
