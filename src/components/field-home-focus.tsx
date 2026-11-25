import { Suspense } from "react";
import Link from "next/link";
import { CalendarClock, Phone } from "lucide-react";
import { loadFieldModules } from "@/lib/customer-field-modules-data";

const day = (value: string) => value.split("-").reverse().join("/");

/** Scheduled returns use the same scope and filters as Agenda. */
async function FieldHomeData() {
  const { panel, stores } = await loadFieldModules(undefined, {}, true);
  if (!panel) return <section className="ob-card"><p className="rua-empty" role="alert">Não foi possível carregar os retornos agendados.</p><Link className="rua-link" href="/rua/agenda">Abrir agenda</Link></section>;
  const storesBySlug = new Map(stores?.map((store) => [store.slug, store.name]));
  const next = panel.opportunities.filter((item) => item.return_on).sort((a, b) => a.return_on!.localeCompare(b.return_on!)).slice(0, 4);
  return <section className="ob-card" aria-labelledby="rua-next-title">
      <div className="ob-head"><h2 id="rua-next-title">Retornos agendados</h2><Link className="rua-link" href="/rua/agenda">Ver agenda</Link></div>
      {next.length === 0 ? <div className="rua-empty"><strong>Nenhum retorno agendado</strong>Cadastre um contato com a data de retorno e ele aparece aqui.<Link href="/rua/oportunidades" className="ob-btn is-dark">Cadastrar contato</Link></div>
        : <div className="rua-list">{next.map((item) => {
          const late = item.return_on! < panel.today;
          return <div className="rua-visit" key={item.id}>
            <CalendarClock size={20} aria-hidden />
            <div><Link className="rua-visit-name" href={`/rua/agenda?foco=${item.id}#${item.id}`} aria-label={"Abrir retorno de " + item.full_name}>{item.full_name}</Link><small className={late ? "is-late" : undefined}>{late ? "Retorno vencido: " : item.return_on === panel.today ? "Hoje · " : ""}{day(item.return_on!)} · {item.interest}</small>{storesBySlug.has(item.store_slug) && <small>{storesBySlug.get(item.store_slug)}</small>}</div>
            {item.phone && <a className="rua-icon-btn" href={`tel:${item.phone}`} aria-label={`Ligar para ${item.full_name}`}><Phone size={18} aria-hidden /></a>}
          </div>;
        })}</div>}
      {Boolean(panel.alerts.overdue || panel.alerts.today || panel.alerts.uncontacted) && <div className="ob-chips">
        {panel.alerts.overdue > 0 && <Link className="ob-chip" href="/rua/agenda?retorno=overdue">{panel.alerts.overdue} vencido{panel.alerts.overdue === 1 ? "" : "s"}</Link>}
        {panel.alerts.today > 0 && <Link className="ob-chip" href="/rua/agenda?retorno=today">{panel.alerts.today} para hoje</Link>}
        {panel.alerts.uncontacted > 0 && <Link className="ob-chip" href="/rua/oportunidades?retorno=uncontacted">{panel.alerts.uncontacted} sem contato</Link>}
      </div>}
    </section>;
}

export function FieldHomeFocus() {
  return <Suspense fallback={<section className="ob-card om-shimmer rua-skeleton" aria-busy="true" aria-label="Carregando os retornos agendados" />}><FieldHomeData /></Suspense>;
}
