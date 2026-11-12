import Link from "next/link";
import { cache } from "react";
import { ErrorNote } from "@/components/ui";
import { requireStoreCan } from "@/lib/store/context";
import { requireRole } from "@/lib/auth/access";

type StoreAlerts = { expired_quotes:number; expiring_quotes:number; overdue_contacts:number; today_contacts:number; new_leads:number; total:number; items:{kind:string;id:string;label:string;href:string;due_date:string}[] };

/** One read per request: the home page starts it early (preload) and the card reuses it. */
export const loadStoreCommercialAlerts = cache(async () => {
 const {client}=await requireStoreCan("vender");
 return client.rpc("store_commercial_alerts");
});

export async function StoreCommercialAlerts() {
 const {data,error}=await loadStoreCommercialAlerts();
 if(error||!data)return <ErrorNote retry>Não foi possível consultar os alertas comerciais. Abra os orçamentos para acompanhar os contatos.</ErrorNote>;
 const alerts=data as StoreAlerts;
 return <section className="panel" aria-label="Alertas comerciais"><div className="panel-header"><div><h2>Contatos para acompanhar</h2><p>{alerts.total} registro(s) precisam de atenção. Um orçamento pode aparecer em mais de uma categoria.</p></div><Link href="/loja/orcamentos" className="button-secondary">Ver orçamentos e interesses</Link></div>
 <div className="p-4 pt-0"><p>{alerts.expired_quotes} orçamento(s) vencido(s) · {alerts.expiring_quotes} vencendo em até 3 dias · {alerts.overdue_contacts} retorno(s) atrasado(s) · {alerts.today_contacts} hoje · {alerts.new_leads} interesse(s) novo(s)</p>
 {alerts.total===0?<p className="side-empty">Nenhum alerta comercial neste momento.</p>:<ul className="space-y-2">{alerts.items.map(item=><li key={`${item.kind}-${item.id}`}><Link className="panel-more" href={item.href}>{item.label}</Link></li>)}</ul>}</div>
 </section>;
}

export async function FieldCommercialAlerts() {
 const {client}=await requireRole(["field_agent"]);
 const month=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit"}).format(new Date());
 const {data,error}=await client.rpc("field_commercial_page",{p_month:`${month}-01`});
 if(error||!data)return <p className="capp-toast is-bad" role="alert">Não foi possível consultar os avisos comerciais.</p>;
 return <FieldAlertSummary alerts={data.alerts}/>;
}

export function FieldAlertSummary({alerts}:{alerts:{overdue:number;today:number;uncontacted:number}}) {
 return <section className="capp-card" aria-label="Avisos comerciais"><h2>Acompanhar contatos</h2><div className="chip-row"><Link className="capp-chip" href="/rua/agenda?retorno=overdue">{alerts.overdue} retorno(s) vencido(s)</Link><Link className="capp-chip" href="/rua/agenda?retorno=today">{alerts.today} retorno(s) hoje</Link><Link className="capp-chip" href="/rua/oportunidades?retorno=uncontacted">{alerts.uncontacted} sem contato registrado</Link></div><p className="capp-muted">Avisos da carteira autorizada; cada categoria considera todos os registros abertos.</p></section>;
}
