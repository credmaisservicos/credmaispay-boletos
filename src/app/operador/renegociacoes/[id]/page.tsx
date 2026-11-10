import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { ErrorNote } from "@/components/ui";
import { PendingSubmit } from "@/components/pending-submit";
import { decideCase } from "@/app/actions/case-followup";
import { formatCents, formatDateTime } from "@/lib/ui/labels";
import { caseDecision, type CaseRenegotiation } from "@/lib/case-followup-types";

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
  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Atendimento · renegociação</p><h1>Analisar proposta</h1><p>A decisão registra a análise humana. Formalização e aceite seguem o fluxo normal da compra.</p></div></div>
    <Link className="row-subtle-link" href="/operador/atendimentos">Voltar aos atendimentos</Link>
    {error && <ErrorNote retry>Não foi possível consultar a proposta e o saldo atual.</ErrorNote>}
    {query.salvo && <p className="info-banner mt-4" role="status">Decisão registrada. Nenhum acordo foi criado e a dívida permanece no fluxo normal.</p>}
    {query.erro && <p className="form-error mt-4" role="alert">{query.erro === "changed" ? "O saldo mudou ou a proposta está desatualizada. Confira os valores e solicite uma nova proposta antes de prosseguir." : query.erro === "already_decided" ? "Este pedido já tem uma decisão registrada. Confira o histórico abaixo." : "Não foi possível registrar. O atendimento pode estar encerrado ou a compra inativa. Atualize e confira."}</p>}
    {item && <>
      <section className="detail-card mt-4"><h2>{item.customer_name}</h2><p className="form-microcopy break-all">Protocolo #{item.request_id.toUpperCase()} · {formatDateTime(item.created_at)}</p>
        <dl className="renegotiation-facts mt-4 grid gap-4 sm:grid-cols-4"><div><dt>Total consultado no pedido</dt><dd className="text-xl font-semibold">{formatCents(item.total_cents)}</dd></div><div><dt>Saldo atual do servidor</dt><dd className="text-xl font-semibold">{formatCents(item.current_balance_cents)}</dd></div><div><dt>Entrada proposta</dt><dd className="text-xl font-semibold">{formatCents(item.entry_cents)}</dd></div><div><dt>Parcelas propostas</dt><dd className="text-xl font-semibold">{item.installments.length}</dd></div></dl>
        <ol className="form-microcopy mt-3 flex flex-wrap gap-x-4 gap-y-1">{item.installments.map((amount, index) => <li key={index}>Parcela {index + 1}: <strong>{formatCents(amount)}</strong></li>)}</ol>
        {changed && <p className="form-error mt-4" role="alert">Diferença de {formatCents(Number(item.current_balance_cents) - Number(item.total_cents))} entre o saldo atual e o pedido. Para prosseguir, o cliente precisa enviar uma proposta atualizada. Revisar ou não aceitar este pedido não altera a dívida.</p>}
        {item.sale_status !== "active" && <p className="info-banner mt-4">A compra não está ativa. Não é possível registrar nova decisão financeira.</p>}
        {!requestActive && <p className="info-banner mt-4">O pedido está encerrado ou cancelado. Não é possível registrar uma decisão nova neste atendimento.</p>}
      </section>
      {item.decision ? <section className="detail-card mt-4"><h2>Decisão humana registrada</h2><p className="mt-2"><strong>{caseDecision(item.decision.outcome)}</strong> · {formatDateTime(item.decision.created_at)}</p><p>Saldo conferido na decisão: {formatCents(item.decision.balance_cents)}</p><p className="mt-3 whitespace-pre-wrap"><strong>Motivo interno:</strong> {item.decision.reason}</p><p className="mt-3 whitespace-pre-wrap"><strong>Mensagem ao cliente:</strong> {item.decision.public_message}</p><p className="form-microcopy mt-3">O registro é preservado para auditoria; uma nova proposta exige novo pedido. Esta decisão não confirma acordo.</p></section>
      : canDecide && item.sale_status === "active" && requestActive ? <section className="panel mt-4"><div className="panel-header"><h2>Registrar decisão</h2></div><form action={decideCase} className="grid gap-4 p-4 sm:p-5">
        <input type="hidden" name="id" value={item.request_id} /><input type="hidden" name="expected_total" value={item.current_balance_cents} />
        <div className="form-field"><label htmlFor="case-outcome">Resultado da análise</label><select id="case-outcome" name="outcome" required defaultValue={changed ? "revise" : ""}><option value="" disabled>Selecione</option><option value="proceed" disabled={Boolean(changed) || Number(item.current_balance_cents) < 1}>Prosseguir para formalização</option><option value="revise">Revisar proposta</option><option value="declined">Proposta não aceita</option></select></div>
        <div className="form-field"><label htmlFor="case-reason">Motivo interno da decisão</label><textarea id="case-reason" name="reason" required minLength={3} maxLength={1000} rows={3} /><p className="form-microcopy">Visível somente aos operadores autorizados.</p></div>
        <div className="form-field"><label htmlFor="case-public">Mensagem ao cliente</label><textarea id="case-public" name="public_message" required minLength={3} maxLength={500} rows={3} /><p className="form-microcopy">Este texto aparece no app junto do resultado. Não inclua anotações internas.</p></div>
        <p className="form-microcopy">A proposta é analisada por uma pessoa. Registrar não cria acordo, não muda parcelas e não representa aceite do cliente.</p><div><PendingSubmit className="button-primary" pendingLabel="Registrando…">Registrar decisão humana</PendingSubmit></div>
      </form></section> : <p className="info-banner mt-4">A decisão financeira é reservada ao financeiro e ao administrador.</p>}
      <div className="mt-4 flex flex-wrap gap-4"><Link className="row-subtle-link" href={`/operador/solicitacoes/${item.application_id}#acordo`}>Abrir compra e formalização</Link><Link className="row-subtle-link" href={`/operador/atendimentos?q=${encodeURIComponent(item.customer_name)}&filtro=todos`}>Ver atendimentos deste cliente</Link></div>
    </>}
  </div>;
}
