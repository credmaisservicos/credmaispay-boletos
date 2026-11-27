import { ModalAction } from "@/components/modal-action";
import { ErrorNote } from "@/components/ui";
import { fieldHref } from "@/lib/commercial-alerts.mjs";
import { FieldAlertSummary } from "@/components/commercial-alerts";
import { FieldListFilters, FieldListPagination, FieldContactHistory } from "@/components/commercial-alerts-field";
import Link from "next/link";
import { MessageCircle, Phone } from "lucide-react";
import { FieldContactForm } from "../field-forms";
import { loadFieldModules, FIELD_STAGES, type FieldOpportunity } from "@/lib/customer-field-modules-data";
import { phoneDigits } from "@/lib/store/health";
import { FieldModuleFeedback } from "../oportunidades/customer-field-modules-ui";

const noon = (day: string) => new Date(`${day}T12:00:00Z`);
const brDay = (day: string) => day.split("-").reverse().join("/");

/** Day agenda: overdue and current work before the weekly overview. */
export default async function Agenda({searchParams}:{searchParams:Promise<Record<string,string|undefined>>}){
 const params=await searchParams;
 const {panel,filters}=await loadFieldModules(undefined,params,true);
 if(!panel)return <section className="capp-card"><ErrorNote retry>Não foi possível carregar a agenda.</ErrorNote></section>;
 const pending=panel.focused&&!panel.opportunities.some(o=>o.id===panel.focused!.id)?[panel.focused,...panel.opportunities]:panel.opportunities;
 const groups:{id:string;title:string;hint:string;items:FieldOpportunity[]}[]=[
  {id:"overdue",title:"Vencidos",hint:"Retornos que já passaram da data.",items:pending.filter(o=>o.return_on&&o.return_on<panel.today)},
  {id:"today",title:"Hoje",hint:"Contatos marcados para hoje.",items:pending.filter(o=>o.return_on===panel.today)},
  {id:"next",title:"Próximos dias",hint:"Retornos já agendados.",items:pending.filter(o=>o.return_on&&o.return_on>panel.today).sort((a,b)=>a.return_on!.localeCompare(b.return_on!))},
  {id:"none",title:"Sem data de retorno",hint:"Defina a data para não perder o contato.",items:pending.filter(o=>!o.return_on)},
 ];
 const week=Array.from({length:7},(_,index)=>{const date=noon(panel.today);date.setUTCDate(date.getUTCDate()+index);const key=date.toISOString().slice(0,10);return {key,weekday:new Intl.DateTimeFormat("pt-BR",{weekday:"short",timeZone:"UTC"}).format(date).replace(".",""),number:key.slice(8),count:pending.filter(o=>o.return_on===key).length};});
 const card=(item:FieldOpportunity)=>{
  const phone=phoneDigits(item.phone);
  return <article className="rua-item" key={item.id} id={item.id}>
  <div><h3>{item.full_name}</h3><p>{item.interest} · {item.owner_name}</p></div>
  <p><span className={`rua-pill${item.return_on&&item.return_on<panel.today?" is-bad":""}`}>{item.return_on?`${item.return_on<panel.today?"Retorno vencido: ":"Retorno: "}${brDay(item.return_on)}`:"Sem data de retorno"}</span> {FIELD_STAGES[item.stage]}</p>
  <div className="rua-actions">
   {phone&&<a href={`tel:+${phone}`} className="ob-btn is-dark" aria-label={`Ligar para ${item.full_name}`}><Phone size={16} aria-hidden /> Ligar</a>}
   {phone&&<a href={`https://wa.me/${phone}`} className="ob-btn" target="_blank" rel="noreferrer" aria-label={`Abrir WhatsApp com ${item.full_name}`}><MessageCircle size={16} aria-hidden /> WhatsApp</a>}
   <ModalAction label="Registrar retorno" title="Registrar resultado ou reagendar" triggerClassName="ob-btn"><FieldContactForm item={{id:item.id,return_on:item.return_on}} returnTo={fieldHref("/rua/agenda",{...filters,focus:item.id})} /></ModalAction>
   <Link className="rua-link" href={`${fieldHref("/rua/agenda",{...filters,focus:item.id,historyPage:1})}#historico`}>Histórico</Link></div>
  </article>;
 };
 return <div className="ob-page">
 <div className="ob-hello om-rise"><div><p>{brDay(panel.today)}</p><h1>Agenda comercial</h1></div><div className="ob-acts"><Link href="/rua/oportunidades" className="ob-btn">Gerenciar contatos</Link></div></div>
 <FieldModuleFeedback error={params.erro} saved={params.salvo}/>
 <FieldListFilters filters={filters} panel={panel}/><FieldContactHistory filters={filters} panel={panel} path="/rua/agenda"/>
 {pending.length===0?<section className="ob-card"><div className="rua-empty"><strong>Nenhum contato pendente</strong>Quando você cadastrar um contato com data de retorno, ele aparece aqui no dia certo.<Link href="/rua/oportunidades" className="ob-btn is-dark">Cadastrar contato</Link></div></section>
  :groups.filter(group=>group.items.length>0).map(group=><section className="ob-card" key={group.id} aria-labelledby={`agenda-${group.id}`}><div className="rua-group-title"><div><h2 id={`agenda-${group.id}`}>{group.title}</h2><p className="rua-empty">{group.hint}</p></div><span className="ob-chip is-on">{group.items.length}</span></div>{group.items.map(card)}</section>)}
 <FieldListPagination filters={filters} panel={panel} path="/rua/agenda"/>
 <details className="ob-card"><summary className="disclosure-button">Esta semana</summary><div className="rua-week">{week.map((day,index)=><div key={day.key} className={index===0?"is-today":undefined}><small>{day.weekday}</small><b>{day.number}</b><i className={day.count?"":"is-empty"} aria-hidden /><span className="sr-only">{day.count} retorno{day.count===1?"":"s"} nesta lista</span></div>)}</div></details>
 <FieldAlertSummary alerts={panel.alerts}/>
 </div>;
}
