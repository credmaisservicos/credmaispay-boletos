"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { AlertTriangle, CheckCircle2, FilePlus2, Search, ShieldAlert, UserRound } from "lucide-react";
import { lookupCpf, type CpfLookupState } from "@/app/actions/store-tools";
import { maskCpf } from "@/lib/ui/masks";
import { PreapprovalBadge } from "@/components/store/preapproval-badge";

const money = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);

/** Quick CPF check before filling the form. Information only: the credit decision stays with the analyst. */
export function CpfLookup({ compact = false, allowPaidConsultation }: { compact?: boolean; allowPaidConsultation: boolean }) {
  const [state, action, pending] = useActionState<CpfLookupState, FormData>(lookupCpf, {});
  const [cpf, setCpf] = useState("");
  const raw = cpf.replace(/\D/g, "");
  const result = !pending && state.result?.cpf === raw ? state.result : undefined;
  const tone = !result ? "" : result.restricted || result.late_installments > 0 ? "is-bad" : result.known ? "is-info" : "is-good";
  const hasPendingRequests = Boolean(result?.pending_applications);
  const pendingHref = result?.ref ? `/loja/solicitacoes?filtro=andamento&ref=${encodeURIComponent(result.ref)}` : "/loja/solicitacoes?filtro=andamento";

  return <section className={`detail-card cpf-lookup ${compact ? "is-compact" : ""}`}>
    <div className="form-panel-heading"><span className="form-step"><Search size={15} /></span><div><h2>Consulta rápida de CPF</h2><p>Veja o histórico do cliente no crediário antes de preencher a ficha.</p></div></div>
    <form action={action} className="cpf-lookup-form">
      <label className="screen-reader-only" htmlFor={compact ? "lookup-cpf-compact" : "lookup-cpf"}>CPF do cliente</label>
      <p className="form-microcopy w-full">Consulta gratuita ao histórico da CredMaisPay.</p>
      <input id={compact ? "lookup-cpf-compact" : "lookup-cpf"} name="cpf" inputMode="numeric" autoComplete="off" placeholder="000.000.000-00" value={cpf} readOnly={pending} onChange={(event) => setCpf(maskCpf(event.target.value))} maxLength={14} required />
      <button className="button-primary" type="submit" disabled={pending || raw.length !== 11} aria-busy={pending}><Search size={16} aria-hidden /> {pending ? "Consultando…" : "Consultar CPF"}</button>
      {cpf && <button className="button-secondary" type="button" disabled={pending} onClick={() => setCpf("")}>Limpar CPF</button>}
    </form>
    <p className="form-microcopy" aria-live="polite">{pending ? "Consultando o histórico. Aguarde…" : "Consulta ao histórico da CredMaisPay. Uma consulta paga aos birôs é uma ação separada."}</p>
    {!pending && state.cpf === raw && state.error && <p className="form-error" role="alert">{state.error}</p>}
    {result && <div className={`cpf-result ${tone}`} role="status">
      <div className="cpf-result-head">
        {result.restricted ? <ShieldAlert size={20} /> : result.late_installments > 0 ? <AlertTriangle size={20} /> : result.known ? <UserRound size={20} /> : <CheckCircle2 size={20} />}
        <div>
          <strong>{result.restricted ? "CPF com restrição na CredMaisPay" : result.late_installments > 0 ? "Cliente com parcela em atraso" : result.known ? (result.name ?? "Cliente já conhecido no crediário") : "Nenhum histórico no crediário"}</strong>
          <small>{result.restricted ? "Fale com a CredMaisPay antes de seguir com uma nova proposta." : result.known ? "Resumo das compras deste CPF no crediário CredMaisPay." : "Primeira compra: siga com a ficha normalmente."}</small>
        </div>
      </div>
      {result.preapproval && <p><PreapprovalBadge preapproval={result.preapproval} /></p>}
      {result.known && <dl className="cpf-result-grid">
        <div><dt>Compras ativas</dt><dd>{result.active_purchases}</dd></div>
        <div><dt>Compras quitadas</dt><dd>{result.finished_purchases}</dd></div>
        <div><dt>Em aberto</dt><dd>{money(result.open_cents)}</dd></div>
        <div><dt>Parcelas pagas</dt><dd>{result.paid_installments}</dd></div>
        <div><dt>Em atraso</dt><dd>{result.late_installments}{result.max_days_late ? ` · até ${result.max_days_late} dias` : ""}</dd></div>
        <div><dt>Em análise</dt><dd>{result.pending_applications}</dd></div>
        {result.limit_cents !== null && <div><dt>Limite definido</dt><dd>{money(result.limit_cents)}</dd></div>}
      </dl>}
      <div className="inline-actions">
        {hasPendingRequests && <Link className="button-primary" href={pendingHref}>Acompanhar solicitações em análise</Link>}
        <Link className={hasPendingRequests ? "button-secondary" : "button-primary"} href={result.customer_id ? `/loja/solicitacoes/nova?cliente=${result.customer_id}` : `/loja/solicitacoes/nova?ref=${result.ref ?? ""}`}><FilePlus2 size={16} /> Nova solicitação</Link>
        {result.customer_id && <Link className="button-secondary" href={`/loja/clientes/${result.customer_id}`}>Ver cliente</Link>}
        {!result.restricted && <Link className="button-secondary" href="/loja/simulador">Simular parcelas</Link>}
        {allowPaidConsultation && <Link className="button-secondary" href={`/loja/consultas?ref=${result.ref ?? ""}`}>Consulta paga (SPC/Serasa)</Link>}
      </div>
      <small className="text-muted">Informação de apoio. A decisão de crédito é sempre do analista da CredMaisPay.</small>
    </div>}
  </section>;
}
