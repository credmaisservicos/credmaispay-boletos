import { fieldHref } from "@/lib/commercial-alerts.mjs";
import { FieldAlertSummary } from "@/components/commercial-alerts";
import { FieldListFilters, FieldListPagination, FieldContactHistory } from "@/components/commercial-alerts-field";
import Link from "next/link";
import { PendingSubmit } from "@/components/pending-submit";
import { logFieldContact } from "@/app/actions/customer-field-modules";
import { loadFieldModules, FIELD_STAGES } from "@/lib/customer-field-modules-data";
import { FieldModuleFeedback } from "../oportunidades/customer-field-modules-ui";
export default async function Agenda({searchParams}:{searchParams:Promise<Record<string,string|undefined>>}){
 const params=await searchParams;
 const {panel,filters}=await loadFieldModules(undefined,params,true);
 if(!panel)return <section className="capp-card"><p role="alert">Não foi possível carregar a agenda. Tente novamente.</p></section>;
 const pending=panel.focused&&!panel.opportunities.some(o=>o.id===panel.focused!.id)?[panel.focused,...panel.opportunities]:panel.opportunities;
 return <><h1 className="capp-title">Agenda comercial</h1><FieldModuleFeedback error={params.erro} saved={params.salvo}/><p className="capp-muted">Retornos e contatos da carteira acessível. Registre o resultado e escolha o próximo retorno; deixar a data vazia conclui o agendamento atual.</p><Link href="/rua/oportunidades" className="capp-button">Cadastrar ou editar oportunidade</Link>
 <FieldAlertSummary alerts={panel.alerts}/><FieldListFilters filters={filters} panel={panel}/><FieldContactHistory filters={filters} panel={panel} path="/rua/agenda"/><p className="capp-muted">{panel.count} registro(s) encontrados; 25 por página.</p>
 {pending.length===0?<p className="capp-empty">Nenhum contato pendente.</p>:pending.map(item=><article className="capp-card" key={item.id} id={item.id}><h2>{item.full_name}</h2><p>{item.interest} · {item.owner_name}</p><p className={`capp-pill ${item.return_on&&item.return_on<panel.today?"is-bad":""}`}>{item.return_on?`${item.return_on<panel.today?"Retorno vencido: ":"Retorno: "}${item.return_on.split("-").reverse().join("/")}`:"Sem data de retorno"}</p><p className="capp-muted">{FIELD_STAGES[item.stage]}</p><a href={`tel:${item.phone}`} className="capp-button is-secondary">Ligar para o contato</a>
 <Link className="capp-back" href={`${fieldHref("/rua/agenda",{...filters,focus:item.id,historyPage:1})}#historico`}>Ver histórico completo</Link><details><summary className="disclosure-button">Registrar resultado ou reagendar</summary><form action={logFieldContact} className="capp-form"><input type="hidden" name="id" value={item.id}/><label htmlFor={`kind-${item.id}`}>Tipo do contato</label><select name="kind" id={`kind-${item.id}`}><option value="visit">Visita realizada</option><option value="call">Ligação</option><option value="message">Mensagem</option></select><label htmlFor={`result-${item.id}`}>Resultado</label><textarea name="result" id={`result-${item.id}`} required minLength={3} maxLength={500} rows={3}/><label htmlFor={`date-${item.id}`}>Novo retorno (opcional)</label><input name="return_on" id={`date-${item.id}`} type="date" defaultValue={item.return_on??undefined} min="2020-01-01" max="2099-12-31"/><PendingSubmit className="capp-button">Salvar contato e retorno</PendingSubmit></form></details></article>)}<FieldListPagination filters={filters} panel={panel} path="/rua/agenda"/></>;
}
