import Link from "next/link";
import { customerRpc } from "@/lib/customer/session";
import { caseDecision, type CasePage, type CaseCustomerDecision } from "@/lib/case-followup-types";
import { formatCents, formatDateTime } from "@/lib/ui/labels";
import { ListPagination } from "@/components/list-pagination";
import { SensitiveText } from "@/app/cliente/(app)/sensitive-text";

export async function CaseCustomerDecisions({ token, page }: { token: string | null; page: number }) {
  if (!token) return null;
  const result = await customerRpc<CasePage<CaseCustomerDecision>>("case_followup_customer_decisions", { p_token: token, p_page: page });
  return <section className="capp-section" id="renegociacoes"><div className="capp-section-head"><h2>Minhas propostas de renegociação</h2></div>
    {!result ? <p className="capp-toast is-bad" role="alert">Não foi possível consultar as decisões. Atualize para tentar novamente.</p> : <>
      {result.count === 0 && <p className="capp-muted">Você ainda não enviou uma proposta estruturada. <Link href="/cliente/negociar" className="capp-back-link action-control">Simular e propor renegociação</Link></p>}
      {result.items.map(item => <article className="capp-card" key={item.request_id}><strong>{item.outcome ? caseDecision(item.outcome) : "Aguardando análise humana"}</strong><p className="capp-muted break-all">Protocolo #{item.request_id.toUpperCase()} · {formatDateTime(item.created_at)}</p><p>Total consultado no pedido: <SensitiveText>{formatCents(item.total_cents)}</SensitiveText></p>{item.public_message && <p className="capp-answer whitespace-pre-wrap"><SensitiveText>{item.public_message}</SensitiveText></p>}{item.decided_at && <p className="capp-muted">Decisão registrada em {formatDateTime(item.decided_at)}</p>}<p className="capp-muted">A decisão não cria acordo. Formalização e seu aceite seguem o fluxo normal; os pagamentos atuais continuam válidos até a conclusão.</p><Link className="capp-button is-secondary" href={`/cliente/compras/${item.sale_id}`}>Abrir compra</Link></article>)}
      <ListPagination page={page} count={result.count} pageSize={20} href={next => `/cliente/atendimento?reneg_pagina=${next}#renegociacoes`} label="Páginas das propostas de renegociação" />
    </>}
  </section>;
}
