import Link from "next/link";
import { ArrowLeft, Phone } from "lucide-react";
import { PendingSubmit } from "@/components/pending-submit";
import { submitOpportunityForm } from "@/app/actions/customer-field-modules";
import { loadFieldModules, FIELD_STAGES } from "@/lib/customer-field-modules-data";
import { formatDateTime } from "@/lib/ui/labels";
import { fieldFilters, fieldHref } from "@/lib/commercial-alerts.mjs";

const KINDS: Record<string, string> = { call: "Ligação", message: "Mensagem", visit: "Visita", email: "E-mail" };

/** Contact profile: identity and status on top, facts and recent contacts, actions kept in reach. */
export default async function OpportunityFicha({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<Record<string, string | undefined>>}){
 const [route,query]=await Promise.all([params,searchParams]);
 const {panel,stores}=await loadFieldModules(undefined,{foco:route.id});
 const back = fieldHref("/rua/oportunidades", fieldFilters(query));
 const item=panel?.focused?.owner_id===panel?.me.id?panel?.focused:null;
 if(!item)return <section className="capp-card"><p role="alert">Oportunidade indisponível para seu acesso.</p><Link href={back} className="capp-button is-secondary">Voltar às oportunidades</Link></section>;
 return <div className="ob-page">
 <Link href={back} className="rua-link"><ArrowLeft size={16} aria-hidden /> Voltar às oportunidades</Link>
 {query.erro&&<p className="capp-toast is-bad" role="alert">{query.erro==="enviada"?"A ficha já foi enviada. Consulte as fichas no painel.":"Não foi possível enviar. Confira o CPF e a autorização e tente novamente."}</p>}
 <section className="ob-card ob-dark om-rise" aria-label="Contato">
  <div className="rua-id"><span className="rua-avatar" aria-hidden>{item.full_name.trim().charAt(0).toUpperCase()}</span><div><h1>{item.full_name}</h1><p>{item.interest}</p></div></div>
  <div className="ob-chips"><span className="rua-pill is-good">{FIELD_STAGES[item.stage]}</span>{item.return_on&&<span className="rua-pill">Retorno {item.return_on.split("-").reverse().join("/")}</span>}{item.pre_application_id&&<span className="rua-pill">Ficha enviada</span>}</div>
 </section>
 <section className="ob-card" aria-labelledby="ficha-dados"><h2 id="ficha-dados">Dados do contato</h2>
  <dl className="rua-summary"><div><dt>Telefone</dt><dd>{item.phone}</dd></div><div><dt>Loja</dt><dd>{stores?.find((store) => store.slug === item.store_slug)?.name ?? item.store_slug}</dd></div></dl>
  {item.notes&&<p className="rua-empty">{item.notes}</p>}
  <p className="rua-empty">O cadastro comercial será usado na ficha nativa. A loja completa a proposta e a equipe analisa o crédito.</p>
 </section>
 <section className="ob-card" aria-labelledby="ficha-contatos"><h2 id="ficha-contatos">Contatos recentes</h2>
  {item.contacts.length===0?<div className="rua-empty"><strong>Nenhum contato registrado</strong>Registre a ligação ou a visita para montar o histórico.<Link href={`/rua/agenda?foco=${item.id}`} className="ob-btn">Registrar contato</Link></div>
  :<ol className="rua-timeline">{item.contacts.slice(0,5).map(contact=><li key={contact.id}><strong>{KINDS[contact.kind]??"Contato"}</strong><small>{formatDateTime(contact.created_at)}</small>{contact.result&&<span>{contact.result}</span>}</li>)}</ol>}
 </section>
 <section className="ob-card" aria-labelledby="ficha-envio"><h2 id="ficha-envio">Ficha de crédito</h2>
  {item.pre_application_id?<p className="capp-toast" role="status">Ficha enviada. <Link href={`/rua#ficha-${item.pre_application_id}`} className="rua-link">Acompanhar protocolo {item.pre_application_id.slice(0, 8).toUpperCase()}</Link></p>:<form action={submitOpportunityForm} className="capp-form"><input type="hidden" name="id" value={item.id}/><label htmlFor="op-cpf">CPF do cliente</label><input id="op-cpf" name="cpf" required inputMode="numeric" maxLength={14}/><label className="capp-check"><input name="consent" type="checkbox" value="yes" required/> O cliente autorizou a loja e a CredMaisPay a usar seus dados para analisar o crédito.</label><p className="capp-muted">O CPF será enviado somente à ficha nativa, fora do registro de oportunidade. A próxima tela permite enviar os documentos pelo fluxo protegido existente.</p><PendingSubmit className="capp-button">Enviar ficha à loja</PendingSubmit></form>}
 </section>
 <div className="rua-sticky"><a className="ob-btn is-dark" href={`tel:${item.phone}`}><Phone size={16} aria-hidden /> Ligar</a><Link className="ob-btn" href={`/rua/agenda?foco=${item.id}`}>Registrar contato</Link></div>
 </div>;
}
