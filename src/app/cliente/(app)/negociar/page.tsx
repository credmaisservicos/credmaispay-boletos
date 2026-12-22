import Link from "next/link";
import { customerRpc, customerToken, purchaseOutstandingCents, requireCustomerOverview } from "@/lib/customer/session";
import { formatCents } from "@/lib/ui/labels";
import { parseMoneyCents } from "@/lib/ui/money";
import { boundedInteger } from "@/lib/customer-field-modules.mjs";
import { sendRenegotiation } from "@/app/actions/customer-field-modules";
import { PendingSubmit } from "@/components/pending-submit";
import { BackToAccount } from "../back-to-account";
import { paymentListHref } from "../navigation.mjs";
import { customerDemoActive } from "@/lib/customer/demo";
type Quote = { total_cents: number; entry_cents: number; installments: number[]; as_of: string } | { error: string };
export default async function Negotiate({searchParams}:{searchParams:Promise<{compra?:string;entrada?:string;parcelas?:string;capacidade?:string;erro?:string}>}) {
 const [overview,token,params]=await Promise.all([requireCustomerOverview(),customerToken(),searchParams]);
 const demo = !token && await customerDemoActive();
 const purchases=overview.purchases.filter(p=>p.status==="active");
 const sale=purchases.find(p=>p.sale_id===params.compra)??purchases[0];
 const entry=parseMoneyCents(params.entrada??"0"),count=boundedInteger(params.parcelas??"1",0,48),capacity=parseMoneyCents(params.capacidade??"0");
 const valid=Number.isSafeInteger(entry)&&entry>=0&&count!==null&&Number.isSafeInteger(capacity)&&capacity>=0;
 const quote=token&&sale&&valid?await customerRpc<Quote>("customer_renegotiation",{p_token:token,p_sale_id:sale.sale_id,p_entry:entry,p_count:count,p_capacity:capacity,p_submit:false}):null;
 const emptyBalance = sale ? purchaseOutstandingCents(sale) === 0 : false;
 const issue = !valid ? "Confira o valor de entrada, a parcela máxima e a quantidade de parcelas." : !quote ? "Não foi possível consultar a dívida desta compra. Tente novamente em instantes." : "error" in quote && quote.error === "invalid_session" ? "Sua sessão terminou. Entre de novo para simular." : emptyBalance ? "Esta compra não mostra saldo em aberto para renegociar." : "Revise a entrada e o número de parcelas. O saldo precisa caber nas condições informadas.";
 const proposal = quote && !("error" in quote) ? quote : null;
 return <><BackToAccount /><div className="capp-page-heading"><h1 className="capp-title">Renegociar uma compra</h1><p>Simule outra entrada e parcelas. Você decide se quer enviar a proposta para a CredCompras analisar.</p></div>
 {params.erro&&<p className="capp-toast is-bad" role="alert">{params.erro==="changed"?"O saldo mudou. Simule novamente antes de enviar.":"Não foi possível enviar. Confira os valores e tente novamente."}</p>}
 {!token?<div className="capp-empty"><strong>{demo ? "Disponível apenas na conta real" : "Entre para renegociar"}</strong><small>{demo ? "A demonstração não consulta sua dívida nem envia propostas." : "Entre com sua conta para consultar sua dívida e enviar uma proposta."}</small><Link href={demo ? "/cliente/inicio" : "/cliente"} className="capp-button">{demo ? "Voltar ao início" : "Entrar na minha conta"}</Link></div>:purchases.length===0?<div className="capp-empty"><strong>Nenhuma compra ativa para renegociar</strong><small>Se tem uma dúvida sobre uma compra encerrada, fale com a CredCompras.</small><Link href="/cliente/atendimento" className="capp-button is-secondary">Falar com o atendimento</Link></div>:<div className="capp-finance-split">
 <form method="get" className="capp-card capp-form"><h2 className="capp-form-title">Simular condições</h2><label htmlFor="neg-sale">Compra</label><select name="compra" id="neg-sale" defaultValue={sale?.sale_id}>{purchases.map(p=><option key={p.sale_id} value={p.sale_id}>{p.product} · {p.store}</option>)}</select>
 <label htmlFor="neg-entry">Entrada que pode pagar (R$)</label><input name="entrada" id="neg-entry" inputMode="decimal" required defaultValue={params.entrada??"0,00"}/>
 <label htmlFor="neg-count">Quantidade de parcelas mensais (0 a 48)</label><input name="parcelas" id="neg-count" type="number" min="0" max="48" defaultValue={params.parcelas??"1"}/><p className="capp-muted">Use 0 para calcular pela parcela que cabe no seu bolso.</p>
 <label htmlFor="neg-capacity">Parcela máxima que cabe por mês (R$, opcional)</label><input name="capacidade" id="neg-capacity" inputMode="decimal" defaultValue={params.capacidade??"0,00"}/><button className="capp-button">Simular distribuição</button></form>
 {proposal?<section className="capp-finance-feature" aria-labelledby="negotiation-review-title"><div className="capp-finance-feature-head"><h2 id="negotiation-review-title">Revisar simulação</h2><span className="capp-pill is-info">Simulação</span></div>
 <p className="capp-muted">{sale?.product} · {sale?.store}</p>
 <p className="capp-muted">Custo total da proposta</p><strong className="capp-finance-amount sensitive-value">{formatCents(proposal.total_cents)}</strong>
 <p className="capp-muted">Saldo consultado em {proposal.as_of.split("-").reverse().join("/")}, com os encargos registrados. Se mudar um campo, simule novamente antes de enviar.</p>
 <details className="capp-details" open={proposal.installments.length <= 6}><summary className="disclosure-button">Ver entrada e {proposal.installments.length} parcelas</summary><ol className="capp-plan-list"><li><span>Entrada</span><strong className="sensitive-value">{formatCents(proposal.entry_cents)}</strong></li>{proposal.installments.map((amount, index)=><li key={index}><span>Parcela {index+1}</span><strong className="sensitive-value">{formatCents(amount)}</strong></li>)}</ol></details>
 <form action={sendRenegotiation} className="capp-form"><input type="hidden" name="sale_id" value={sale?.sale_id}/><input type="hidden" name="entry" value={(proposal.entry_cents/100).toFixed(2)}/><input type="hidden" name="count" value={proposal.installments.length}/><input type="hidden" name="total" value={proposal.total_cents}/><p className="capp-muted">Os pagamentos atuais continuam em vigor até a confirmação do acordo.</p><label className="capp-check"><input type="checkbox" name="confirm" value="yes" required/> Quero enviar esta proposta para análise humana.</label><PendingSubmit className="capp-button" pendingLabel="Enviando proposta…">Enviar proposta para análise</PendingSubmit></form></section>:<p className="capp-toast is-bad" role="alert">{issue}</p>}</div>}
 <nav className="capp-finance-toolbar" aria-label="Depois da simulação"><Link href="/cliente/atendimento#pedidos" className="capp-button is-secondary">Acompanhar minha proposta</Link>{sale && <Link href={paymentListHref({ status: "atraso", purchase: sale.sale_id })} className="capp-back-link action-control">Ver pagamentos da compra</Link>}</nav></>;
}
