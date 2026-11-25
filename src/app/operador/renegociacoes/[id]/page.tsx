import { PublicMessagePreview } from "@/components/operator/public-message-preview";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { ErrorNote } from "@/components/ui";
import { CountUp } from "@/components/operator/count-up";
import { PendingSubmit } from "@/components/pending-submit";
import { decideCase } from "@/app/actions/case-followup";
import { formatCents, formatDateTime } from "@/lib/ui/labels";
import { caseDecision, type CaseRenegotiation } from "@/lib/case-followup-types";
import "./proposta.css";

export default async function CaseRenegotiationPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ erro?: string; salvo?: string }> }) {
  const { client, membership } = await requireOperator();
  const [{ id }, query] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { data, error } = await client.rpc("case_followup_renegotiation", { p_request_id: id });
  const item = data as CaseRenegotiation | null;
  if (!error && !item) notFound();
  const canDecide = operatorCan(membership.operator_role ?? "admin", "finance");
  const changed = item && Number(item.total_cents) !== Number(item.current_balance_cents);
  const requestActive = item && ["open", "answered"].includes(item.request_status);
  // Money in cents: what the customer would pay (entry + parts) against the balance the server computes now.
  const proposedTotal = item ? Number(item.entry_cents) + item.installments.reduce((sum, amount) => sum + Number(amount), 0) : 0;
  const gap = item ? proposedTotal - Number(item.current_balance_cents) : 0;
  return <div className="page-content ob-page">
    {error && <ErrorNote retry>Não foi possível consultar a proposta e o saldo atual.</ErrorNote>}
    {query.salvo && <p className="info-banner" role="status">Decisão registrada. Nenhum acordo foi criado e a dívida permanece no fluxo normal.</p>}
    {query.erro && <p className="form-error" role="alert">{query.erro === "changed" ? "O saldo mudou ou a proposta está desatualizada. Confira os valores e solicite uma nova proposta antes de prosseguir." : query.erro === "already_decided" ? "Este pedido já tem uma decisão registrada. Confira o histórico abaixo." : "Não foi possível registrar. O atendimento pode estar encerrado ou a compra inativa. Atualize e confira."}</p>}
    {!item && <Link className="ob-btn" href="/operador/atendimentos">Voltar aos atendimentos</Link>}
    {item && <>
      <header className="ob-card ob-dark rn-head om-rise">
        <p className="ob-label"><Link href="/operador/atendimentos">Atendimentos</Link> · renegociação · {formatDateTime(item.created_at)}</p>
        <h1>{item.customer_name}</h1>
        <p className="ob-label break-all">Protocolo #{item.request_id.toUpperCase()}</p>
        <div className="ob-chips">
          <span className={`ob-chip ${requestActive && !item.decision ? "is-on" : ""}`}>{item.decision ? "Decidida" : requestActive ? "Aguardando decisão" : "Encerrada"}</span>
          {item.sale_status !== "active" && <span className="ob-chip">Compra não ativa</span>}
        </div>
        <div className="ob-acts">
          <Link className="ob-btn" href="/operador/atendimentos">Voltar aos atendimentos</Link>
          <Link className="ob-btn" href={`/operador/solicitacoes/${item.application_id}?aba=venda#acordo`}>Abrir compra e formalização</Link>
          <Link className="ob-btn" href={`/operador/atendimentos?q=${encodeURIComponent(item.customer_name)}&filtro=todos`}>Ver atendimentos deste cliente</Link>
        </div>
      </header>
      <div className="rn-grid">
        <div className="rn-col">
          <section className="ob-card">
            <div className="ob-head"><div><h2>Antes × depois</h2><p>O saldo atual vem do servidor agora; a proposta é a que o cliente enviou.</p></div></div>
            <div className="rn-versus">
              <div className="rn-side"><h3>Antes · saldo atual</h3><b><CountUp value={Number(item.current_balance_cents)} format="brl" /></b><small>Com multa e juros de hoje. No pedido: {formatCents(item.total_cents)}.</small></div>
              <span className="rn-mid" aria-hidden="true">→</span>
              <div className="rn-side is-after"><h3>Depois · proposta</h3><b>{formatCents(proposedTotal)}</b><small>{Number(item.entry_cents) > 0 ? `Entrada ${formatCents(item.entry_cents)} + ` : "Sem entrada, "}{item.installments.length} parcela(s)</small></div>
            </div>
            <div className="rn-diff"><span>{gap < 0 ? "Desconto da proposta sobre o saldo" : gap > 0 ? "Proposta acima do saldo" : "Proposta igual ao saldo"}</span><b>{formatCents(Math.abs(gap))}</b></div>
            <ul className="rn-parts" aria-label="Parcelas propostas">
              {Number(item.entry_cents) > 0 && <li><span>Entrada</span><b>{formatCents(item.entry_cents)}</b></li>}
              {item.installments.map((amount, index) => <li key={index}><span>Parcela {index + 1}</span><b>{formatCents(amount)}</b></li>)}
            </ul>
            {changed && <p className="form-error" role="alert">Diferença de {formatCents(Number(item.current_balance_cents) - Number(item.total_cents))} entre o saldo atual e o pedido. Para prosseguir, o cliente precisa enviar uma proposta atualizada. Revisar ou não aceitar este pedido não altera a dívida.</p>}
            {item.sale_status !== "active" && <p className="info-banner">A compra não está ativa. Não é possível registrar nova decisão financeira.</p>}
            {!requestActive && <p className="info-banner">O pedido está encerrado ou cancelado. Não é possível registrar uma decisão nova neste atendimento.</p>}
          </section>
        </div>
        <aside className="rn-col">
          {item.decision ? <section className="ob-card"><h2>Decisão humana registrada</h2><p><strong>{caseDecision(item.decision.outcome)}</strong> · {formatDateTime(item.decision.created_at)}</p><p>Saldo conferido na decisão: {formatCents(item.decision.balance_cents)}</p><p className="whitespace-pre-wrap"><strong>Motivo interno:</strong> {item.decision.reason}</p><p className="whitespace-pre-wrap"><strong>Mensagem ao cliente:</strong> {item.decision.public_message}</p><p className="ob-label">O registro é preservado para auditoria; uma nova proposta exige novo pedido. Esta decisão não confirma acordo.</p></section>
          : canDecide && item.sale_status === "active" && requestActive ? <section className="ob-card rn-decide"><h2>Registrar decisão</h2><form action={decideCase}>
            <input type="hidden" name="id" value={item.request_id} /><input type="hidden" name="expected_total" value={item.current_balance_cents} />
            <div className="form-field"><label htmlFor="case-outcome">Resultado da análise</label><select id="case-outcome" name="outcome" required defaultValue={changed ? "revise" : ""}><option value="" disabled>Selecione</option><option value="proceed" disabled={Boolean(changed) || Number(item.current_balance_cents) < 1}>Prosseguir para formalização</option><option value="revise">Revisar proposta</option><option value="declined">Proposta não aceita</option></select></div>
            <div className="form-field"><label htmlFor="case-reason">Motivo interno da decisão</label><textarea id="case-reason" name="reason" required minLength={3} maxLength={1000} rows={3} /><p className="form-microcopy">Visível somente aos operadores autorizados.</p></div>
            <PublicMessagePreview id="case-public" required />
            <p className="form-microcopy">A proposta é analisada por uma pessoa. Registrar não cria acordo, não muda parcelas e não representa aceite do cliente.</p>
            <p className="form-microcopy">Proposta {gap === 0 ? "igual ao saldo consultado" : `${formatCents(Math.abs(gap))} ${gap < 0 ? "abaixo" : "acima"} do saldo consultado`}.</p>
            <label className="cancel-confirm"><input type="checkbox" required /> Conferi o saldo atual ({formatCents(item.current_balance_cents)}) e a proposta ({formatCents(proposedTotal)}).</label>
            <div><PendingSubmit className="button-primary" pendingLabel="Registrando…">Registrar decisão humana</PendingSubmit></div>
          </form></section> : <p className="info-banner">A decisão financeira é reservada ao financeiro e ao administrador.</p>}
        </aside>
      </div>
    </>}
  </div>;
}
