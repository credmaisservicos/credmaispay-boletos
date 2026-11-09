import Link from "next/link";
import { PendingSubmit } from "@/components/pending-submit";
import { submitOpportunityForm } from "@/app/actions/customer-field-modules";
import { loadFieldModules } from "@/lib/customer-field-modules-data";
export default async function OpportunityFicha({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{erro?:string}>}){
 const [route,query]=await Promise.all([params,searchParams]);
 const {panel}=await loadFieldModules(undefined,{foco:route.id});
 const item=panel?.focused?.owner_id===panel?.me.id?panel?.focused:null;
 if(!item)return <section className="capp-card"><p role="alert">Oportunidade indisponível para seu acesso.</p><Link href="/rua/oportunidades" className="capp-button is-secondary">Voltar às oportunidades</Link></section>;
 return <><h1 className="capp-title">Ficha do contato</h1><Link href="/rua/oportunidades" className="capp-back">Voltar às oportunidades</Link>{query.erro&&<p className="capp-toast is-bad" role="alert">{query.erro==="enviada"?"A ficha já foi enviada. Consulte as fichas no painel.":"Não foi possível enviar. Confira o CPF e a autorização e tente novamente."}</p>}
 <section className="capp-card"><h2>{item.full_name}</h2><p>{item.interest} · {item.phone}</p><p className="capp-muted">Loja: {item.store_slug}. O cadastro comercial será usado na ficha nativa. A loja completa a proposta e a equipe analisa o crédito.</p>
 {item.pre_application_id?<p className="capp-toast" role="status">Ficha já enviada. Acompanhe o andamento em Oportunidades.</p>:<form action={submitOpportunityForm} className="capp-form"><input type="hidden" name="id" value={item.id}/><input type="hidden" name="first_name" value={item.full_name.split(" ")[0]}/><label htmlFor="op-cpf">CPF do cliente</label><input id="op-cpf" name="cpf" required inputMode="numeric" maxLength={14}/><label className="capp-check"><input name="consent" type="checkbox" value="yes" required/> O cliente autorizou a loja e a CredMaisPay a usar seus dados para analisar o crédito.</label><p className="capp-muted">O CPF será enviado somente à ficha nativa, fora do registro de oportunidade. A próxima tela permite enviar os documentos pelo fluxo protegido existente.</p><PendingSubmit className="capp-button">Enviar ficha à loja</PendingSubmit></form>}</section></>;
}
