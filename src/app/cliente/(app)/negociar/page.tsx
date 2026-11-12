import Link from "next/link";
import { customerRpc, customerToken, requireCustomerOverview } from "@/lib/customer/session";
import { formatCents } from "@/lib/ui/labels";
import { parseMoneyCents } from "@/lib/ui/money";
import { boundedInteger, renegotiationPlan } from "@/lib/customer-field-modules.mjs";
import { sendRenegotiation } from "@/app/actions/customer-field-modules";
import { PendingSubmit } from "@/components/pending-submit";
import { BackToAccount } from "../back-to-account";
type Quote={total_cents:number;entry_cents:number;installments:number[];as_of:string;error?:string};
export default async function Negotiate({searchParams}:{searchParams:Promise<{compra?:string;entrada?:string;parcelas?:string;capacidade?:string;erro?:string}>}) {
 const [overview,token,params]=await Promise.all([requireCustomerOverview(),customerToken(),searchParams]);
 const purchases=overview.purchases.filter(p=>p.status==="active");
 const sale=purchases.find(p=>p.sale_id===params.compra)??purchases[0];
 const entry=parseMoneyCents(params.entrada??"0"),count=boundedInteger(params.parcelas??"1",0,48),capacity=parseMoneyCents(params.capacidade??"0");
 const valid=Number.isSafeInteger(entry)&&entry>=0&&count!==null&&Number.isSafeInteger(capacity)&&capacity>=0;
 const quote=token&&sale&&valid?await customerRpc<Quote>("customer_renegotiation",{p_token:token,p_sale_id:sale.sale_id,p_entry:entry,p_count:count,p_capacity:capacity,p_submit:false}):null;
 const plan=quote&&!quote.error?renegotiationPlan(Number(quote.total_cents),Number(quote.entry_cents),quote.installments.length,0):null;
 return <><BackToAccount /><div className="capp-page-heading"><h1 className="capp-title">Propor renegociação</h1><p>Escolha uma compra e veja como distribuir a dívida atual. A CredMaisPay analisa seu pedido. A simulação não altera parcelas nem confirma um acordo.</p></div>
 {params.erro&&<p className="capp-toast is-bad" role="alert">{params.erro==="changed"?"O saldo mudou. Simule novamente antes de enviar.":"Não foi possível enviar. Confira os valores e tente novamente."}</p>}
 {!token?<div className="capp-empty"><strong>Entre para renegociar</strong><small>Entre com sua conta para consultar sua dívida e enviar uma proposta.</small><Link href="/cliente" className="capp-button">Entrar na minha conta</Link></div>:purchases.length===0?<div className="capp-empty"><strong>Nenhuma compra ativa para renegociar</strong><small>Se tem uma dúvida sobre uma compra encerrada, fale com a CredMaisPay.</small><Link href="/cliente/atendimento" className="capp-button is-secondary">Falar com o atendimento</Link></div>:<>
 <form method="get" className="capp-card capp-form"><label htmlFor="neg-sale">Compra</label><select name="compra" id="neg-sale" defaultValue={sale?.sale_id}>{purchases.map(p=><option key={p.sale_id} value={p.sale_id}>{p.product} · {p.store}</option>)}</select>
 <label htmlFor="neg-entry">Entrada que pode pagar (R$)</label><input name="entrada" id="neg-entry" inputMode="decimal" required defaultValue={params.entrada??"0,00"}/>
 <label htmlFor="neg-count">Quantidade de parcelas mensais (0 a 48)</label><input name="parcelas" id="neg-count" type="number" min="0" max="48" defaultValue={params.parcelas??"1"}/><p className="capp-muted">Use 0 para calcular pela parcela que cabe no seu bolso.</p>
 <label htmlFor="neg-capacity">Parcela máxima que cabe por mês (R$, opcional)</label><input name="capacidade" id="neg-capacity" inputMode="decimal" defaultValue={params.capacidade??"0,00"}/><button className="capp-button">Simular distribuição</button></form>
 {quote&&plan?<section className="capp-card"><div className="capp-money-summary"><span>Dívida consultada</span><strong className="sensitive-value">{formatCents(Number(quote.total_cents))}</strong></div><p className="capp-muted">Saldo em {quote.as_of.split("-").reverse().join("/")}, com encargos registrados até essa data. Sem desconto e sem novos juros nesta simulação. A equipe confirmará as datas e condições.</p><ol className="capp-plan-list"><li><span>Entrada</span><strong className="sensitive-value">{formatCents(Number(quote.entry_cents))}</strong></li>{plan.installments.map((amount: number,index: number)=><li key={index}><span>Parcela {index+1}</span><strong className="sensitive-value">{formatCents(Number(amount))}</strong></li>)}</ol><p><strong>Total: <span className="sensitive-value">{formatCents(Number(quote.total_cents))}</span></strong></p>
 <form action={sendRenegotiation} className="capp-form"><input type="hidden" name="sale_id" value={sale?.sale_id}/><input type="hidden" name="entry" value={(quote.entry_cents/100).toFixed(2)}/><input type="hidden" name="count" value={plan.installments.length}/><input type="hidden" name="total" value={quote.total_cents}/><label className="capp-check"><input type="checkbox" name="confirm" value="yes" required/> Quero enviar esta proposta para análise humana.</label><PendingSubmit className="capp-button">Enviar proposta para análise</PendingSubmit></form></section>:<p className="capp-toast is-bad" role="alert">Não foi possível simular. A entrada precisa ser menor que a dívida, e o restante deve caber em até 48 parcelas. Confira os valores ou tente novamente.</p>}</>}
 <Link href="/cliente/atendimento#pedidos" className="capp-button is-secondary">Acompanhar protocolos no atendimento</Link></>;
}
