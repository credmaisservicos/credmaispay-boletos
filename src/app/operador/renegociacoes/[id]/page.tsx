import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminAlert, AdminBadge, AdminHeading, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { ErrorNote } from "@/components/ui";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { decideCase } from "@/app/actions/case-followup";
import { formatCents, formatDateTime } from "@/lib/ui/labels";
import { caseDecision, type CaseRenegotiation } from "@/lib/case-followup-types";
import "./operator-renegotiation.css";

export default async function CaseRenegotiationPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ erro?: string; salvo?: string }> }) {
  const { client, membership } = await requireOperator();
  const [{ id }, query] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { data, error } = await client.rpc("case_followup_renegotiation", { p_request_id: id });
  const item = data as CaseRenegotiation | null;
  if (!error && !item) notFound();
  const canDecide = operatorCan(membership.operator_role, "finance");
  const changed = item && Number(item.total_cents) !== Number(item.current_balance_cents);
  const requestActive = item && ["open", "answered"].includes(item.request_status);
  // Money in cents: what the customer would pay (entry + parts) against the balance the server computes now.
  const proposedTotal = item ? Number(item.entry_cents) + item.installments.reduce((sum, amount) => sum + Number(amount), 0) : 0;
  const gap = item ? proposedTotal - Number(item.current_balance_cents) : 0;
  return <AdminScreen><div className="orr-page">
    {error && <ErrorNote retry>Não foi possível consultar a proposta e o saldo atual.</ErrorNote>}
    {query.salvo && <AdminAlert tone="success">Decisão registrada. Nenhum acordo foi criado e a dívida permanece no fluxo normal.</AdminAlert>}
    {query.erro && <AdminAlert tone="danger">{query.erro === "changed" ? "O saldo mudou ou a proposta está desatualizada. Confira os valores e solicite uma nova proposta antes de prosseguir." : query.erro === "already_decided" ? "Este pedido já tem uma decisão registrada. Confira o histórico abaixo." : "Não foi possível registrar. O atendimento pode estar encerrado ou a compra inativa. Atualize e confira."}</AdminAlert>}
    {!item && <Link className="a2-button" href="/operador/atendimentos">Voltar aos atendimentos</Link>}
    {item && <>
      <AdminHeading eyebrow={`Renegociação · ${formatDateTime(item.created_at)}`} title={item.customer_name} description={`Protocolo #${item.request_id.toUpperCase()}`} actions={<><Link className="a2-button" href="/operador/atendimentos">Atendimentos</Link><Link className="a2-button is-primary" href={`/operador/solicitacoes/${item.application_id}?aba=venda#acordo`}>Abrir compra</Link></>} />
      <div className="orr-status"><AdminBadge tone={item.decision ? "info" : requestActive ? "warning" : "neutral"}>{item.decision ? "Decidida" : requestActive ? "Aguardando decisão" : "Encerrada"}</AdminBadge>{item.sale_status !== "active" && <AdminBadge tone="danger">Compra não ativa</AdminBadge>}<Link href={`/operador/atendimentos?q=${encodeURIComponent(item.customer_name)}&filtro=todos`}>Ver atendimentos deste cliente</Link></div>
      <div className="orr-grid">
          <AdminPanel title="Saldo atual e proposta" description="Saldo recalculado agora pelo servidor e valores enviados pelo cliente.">
            <div className="orr-comparison">
              <article><span>Saldo atual</span><strong>{formatCents(item.current_balance_cents)}</strong><small>Com multa e juros de hoje · saldo no pedido {formatCents(item.total_cents)}</small></article>
              <span aria-hidden="true">→</span>
              <article><span>Total proposto</span><strong>{formatCents(proposedTotal)}</strong><small>{Number(item.entry_cents) > 0 ? `Entrada ${formatCents(item.entry_cents)} + ` : "Sem entrada · "}{item.installments.length} parcela(s)</small></article>
            </div>
            <div className="orr-difference"><span>{gap < 0 ? "Proposta abaixo do saldo" : gap > 0 ? "Proposta acima do saldo" : "Proposta igual ao saldo"}</span><strong>{formatCents(Math.abs(gap))}</strong></div>
            <ul className="orr-installments" aria-label="Parcelas propostas">
              {Number(item.entry_cents) > 0 && <li><span>Entrada</span><b>{formatCents(item.entry_cents)}</b></li>}
              {item.installments.map((amount, index) => <li key={index}><span>Parcela {index + 1}</span><b>{formatCents(amount)}</b></li>)}
            </ul>
            {changed && <AdminAlert tone="danger">O saldo mudou {formatCents(Math.abs(Number(item.current_balance_cents) - Number(item.total_cents)))} desde o pedido. Peça uma nova proposta antes de prosseguir. Esta revisão não altera a dívida.</AdminAlert>}
            {item.sale_status !== "active" && <AdminAlert tone="warning">A compra não está ativa. Não é possível registrar nova decisão financeira.</AdminAlert>}
            {!requestActive && <AdminAlert tone="warning">O pedido está encerrado ou cancelado. Não é possível registrar uma decisão nova neste atendimento.</AdminAlert>}
          </AdminPanel>
        <aside>
          {item.decision ? <AdminPanel title="Decisão humana registrada"><p><AdminBadge>{caseDecision(item.decision.outcome)}</AdminBadge> · {formatDateTime(item.decision.created_at)}</p><p>Saldo conferido na decisão: <strong>{formatCents(item.decision.balance_cents)}</strong></p><p className="orr-preserve"><strong>Motivo interno</strong><br />{item.decision.reason}</p><p className="orr-preserve"><strong>Mensagem ao cliente</strong><br />{item.decision.public_message}</p><p className="orr-note">O registro permanece na auditoria. Esta decisão não confirma acordo; uma nova proposta exige novo pedido.</p></AdminPanel>
          : canDecide && item.sale_status === "active" && requestActive ? <AdminPanel title="Registrar decisão" description="A decisão fica registrada no histórico. Nenhuma parcela ou dívida muda nesta etapa."><form action={decideCase} className="orr-decision-form">
            <input type="hidden" name="id" value={item.request_id} /><input type="hidden" name="expected_total" value={item.current_balance_cents} />
            <label className="orr-field">Resultado<select id="case-outcome" name="outcome" required defaultValue={changed ? "revise" : ""}><option value="" disabled>Selecione</option><option value="proceed" disabled={Boolean(changed) || Number(item.current_balance_cents) < 1}>Prosseguir para formalização</option><option value="revise">Pedir revisão da proposta</option><option value="declined">Não aceitar esta proposta</option></select></label>
            <label className="orr-field">Motivo interno<textarea id="case-reason" name="reason" required minLength={3} maxLength={1000} rows={3} /><small>Visível somente aos operadores autorizados.</small></label>
            <label className="orr-field">Mensagem ao cliente<textarea id="case-public" name="public_message" required minLength={3} maxLength={500} rows={3} /><small>Esta mensagem será mostrada no app do cliente.</small></label>
            <p className="orr-note">A proposta é analisada por uma pessoa. Registrar não cria acordo nem altera parcelas. Diferença atual: {gap === 0 ? "nenhuma" : `${formatCents(Math.abs(gap))} ${gap < 0 ? "abaixo" : "acima"} do saldo`}.</p>
            <label className="orr-confirm"><input type="checkbox" required /> Conferi o saldo atual ({formatCents(item.current_balance_cents)}) e a proposta ({formatCents(proposedTotal)}).</label>
            <AdminSubmit className="is-primary" pendingLabel="Registrando…">Registrar decisão</AdminSubmit>
          </form></AdminPanel> : <AdminAlert tone="warning">A decisão financeira é reservada ao financeiro e ao administrador.</AdminAlert>}
        </aside>
      </div>
    </>}
  </div></AdminScreen>;
}
