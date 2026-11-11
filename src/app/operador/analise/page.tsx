import Link from "next/link";
import { AnalysisShortcuts } from "@/components/operator/analysis-shortcuts";
import { ArrowRight, CheckCircle2, Clock3, ExternalLink, Store } from "lucide-react";
import { DecisionForm } from "@/components/decision-form";
import { queueReturnHref } from "@/app/operador/queue-context";
import { AnalysisInsights, type Commitment, type Signal } from "@/components/operator/analysis-insights";
import { BureauCard } from "@/components/operator/bureau-card";
import { AiReviewCard, type AiReview } from "@/components/operator/ai-review-card";
import type { DocumentPrecheck } from "@/components/document-precheck-note";
import { aiRequestDraft } from "@/lib/ai/findings";
import { FieldAgentNote } from "@/components/operator/field-agent-note";
import { DocumentViewer, type ViewerDocument } from "@/components/operator/document-viewer";
import { ApplicationStatus } from "@/components/ui";
import { frequencyLabel, storeMaxInstallments } from "@/lib/billing/payment-terms";
import { requireOperator } from "@/lib/operator/context";
import { loadCpfLinks } from "@/lib/operator/customers";
import { operatorCan } from "@/lib/operator/permissions";
import { selectByIds } from "@/lib/queries/batch";
import { DOCUMENT_LABELS, formatCents, formatCpf, formatDay, formatMonth, todayInBrazil, waitLabel } from "@/lib/ui/labels";

/** Analysis mode: documents on the left, data, aids and decision on the right; "next" goes down the queue. */
export default async function AnalysisModePage({ searchParams }: { searchParams: Promise<{ id?: string; feito?: string; bureau?: string; queue_return?: string }> }) {
  const { client, membership, user } = await requireOperator();
  const params = await searchParams;
  const queueReturn = queueReturnHref(params.queue_return);
  const queueContext = `queue_return=${encodeURIComponent(queueReturn)}`;
  const canCredit = operatorCan(membership.operator_role ?? "admin", "credit");
  const isAdmin = operatorCan(membership.operator_role ?? "admin", "admin");

  // Queue order: my reviews in progress first, then customers waiting in the store, then the oldest.
  // Applications another analyst took stay with them (they only open here by direct link).
  const { data: queue } = await client.from("applications").select("id, status, customer_waiting, submitted_at")
    .in("status", ["in_review", "submitted"]).order("submitted_at", { ascending: true }).limit(300);
  const { data: assignments } = await selectByIds<{ application_id: string; user_id: string }>(client, "application_assignments", "application_id, user_id", (queue ?? []).map((row) => row.id), "application_id");
  const assignee = new Map(assignments.map((row) => [row.application_id, row.user_id]));
  const rank = (row: { status: string; customer_waiting: boolean }) => row.status === "in_review" ? 0 : row.customer_waiting ? 1 : 2;
  const ordered = [...(queue ?? [])].filter((row) => !assignee.has(row.id) || assignee.get(row.id) === user.id)
    .sort((a, b) => rank(a) - rank(b) || String(a.submitted_at).localeCompare(String(b.submitted_at)));
  const requested = params.id && /^[0-9a-f-]{36}$/i.test(params.id) ? params.id : null;
  const currentId = requested ?? ordered.find((row) => row.id !== params.feito)?.id ?? null;
  const nextId = ordered.find((row) => row.id !== currentId && row.id !== params.feito)?.id ?? null;
  const nextHref = nextId ? `/operador/analise?id=${nextId}&${queueContext}` : null;

  if (!currentId) {
    const { data: stats } = await client.rpc("analyst_stats");
    return <div className="page-content">
      <div className="page-heading"><div><p className="eyebrow">Analisar em sequência</p><h1>Fila zerada</h1><p>Nenhuma ficha esperando a primeira análise.</p></div></div>
      {params.feito && <div className="info-banner" role="status"><CheckCircle2 size={14} className="mr-1 inline" /> Decisão registrada.</div>}
      <section className="done-card">
        <CheckCircle2 size={40} aria-hidden="true" />
        <div><h2>Tudo analisado por agora</h2><p>Novas fichas entram na fila assim que as lojas enviam. Enquanto isso, confira as que esperam a loja ou a cobrança do dia.</p></div>
        <dl className="inbox-facts">
          <div><dt>Suas decisões hoje</dt><dd>{stats ? Number(stats.today) : 0}</dd></div>
          <div><dt>Em 7 dias</dt><dd>{stats ? Number(stats.week) : 0}</dd></div>
          <div><dt>Tempo médio</dt><dd>{stats?.avg_minutes_week != null ? `${Number(stats.avg_minutes_week)} min` : "—"}</dd></div>
        </dl>
        <div className="inline-actions"><Link className="button-primary" href={queueReturn}>Voltar à fila</Link><Link className="button-secondary" href="/operador/fila?filtro=informacao">Aguardando a loja</Link><Link className="button-secondary" href="/operador/cobranca-hoje">Cobrança de hoje</Link></div>
      </section>
    </div>;
  }

  const { data: application } = await client.from("applications").select("id, protocol, status, store_id, customer_id, customer_waiting, submitted_at, created_at, proposed_sale_amount_cents, proposed_entry_cents, proposed_installment_count, proposed_installment_cents, proposed_payment_frequency, proposed_first_due_on, sale_description, store_notes").eq("id", currentId).maybeSingle();
  if (!application) return <div className="page-content"><p className="empty-state">Solicitação não encontrada.</p><Link href={`/operador/analise?${queueContext}`} className="button-secondary">Próxima da fila</Link><Link href={queueReturn} className="button-secondary">Voltar à fila</Link></div>;
  const [{ data: customer }, { data: store }, { data: documents }, { data: flags }, { data: settings }, { data: commitment }, { data: signals }, { data: lastDecision }, { data: aiReview }] = await Promise.all([
    client.from("customers").select("full_name, cpf, birth_date, phone, email, city, state, occupation, monthly_income_cents").eq("id", application.customer_id).maybeSingle(),
    client.from("stores").select("name, city, state, segment").eq("id", application.store_id).maybeSingle(),
    client.from("application_documents").select("id, document_type, mime_type, statement_month").eq("application_id", application.id).eq("active", true).order("document_type").order("statement_month"),
    client.from("document_reviews").select("document_id, issue").eq("application_id", application.id),
    client.from("platform_settings").select("default_addon_rate_bps, default_weekly_rate_bps, default_fortnightly_rate_bps, approval_valid_days, max_installments, max_installments_by_segment").eq("singleton", true).maybeSingle(),
    client.rpc("application_income_commitment", { p_application_id: application.id }),
    client.rpc("application_attention_signals", { p_application_id: application.id }),
    client.from("application_decisions").select("action, reason, created_at").eq("application_id", application.id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    client.from("application_ai_reviews").select("recommendation, summary, points, auto_result, created_at, documents_ok, document_findings").eq("application_id", application.id).maybeSingle(),
  ]);
  const [linkedLate, { data: restriction }, { data: creditLimit }] = customer ? await Promise.all([
    loadCpfLinks(client, customer.cpf).then((links) => links.filter((link) => link.overdue > 0)),
    client.from("cpf_restrictions").select("reason").eq("cpf", customer.cpf).is("removed_at", null).maybeSingle(),
    client.from("cpf_credit_limits").select("limit_cents, reason").eq("cpf", customer.cpf).maybeSingle(),
  ]) : [[], { data: null }, { data: null }];
  const takenByOther = assignee.has(application.id) && assignee.get(application.id) !== user.id && !isAdmin;
  const flagOf = new Map((flags ?? []).map((row) => [row.document_id, row.issue as string]));
  const { data: precheckRows } = await client.from("document_ai_prechecks").select("document_id, status, summary, findings, created_at").eq("application_id", application.id);
  const precheckOf = new Map(((precheckRows ?? []) as DocumentPrecheck[]).map((row) => [row.document_id, row]));
  const strings = (value: unknown) => Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
  const precheckLines = (documents ?? []).flatMap((document) => { const row = precheckOf.get(document.id); return row ? [{
    type: document.document_type, label: `${DOCUMENT_LABELS[document.document_type] ?? document.document_type}${document.statement_month ? ` · ${formatMonth(document.statement_month)}` : ""}`,
    status: row.status, summary: row.summary, findings: strings(row.findings) }] : []; });
  const aiRequest = aiRequestDraft(strings((aiReview as AiReview | null)?.document_findings), precheckLines.filter((line) => line.status === "attention"));
  const viewerDocuments: ViewerDocument[] = (documents ?? []).map((document) => ({
    id: document.id, mime: document.mime_type,
    label: `${DOCUMENT_LABELS[document.document_type] ?? document.document_type}${document.statement_month ? ` · ${formatMonth(document.statement_month)}` : ""}`,
    flagged: flagOf.get(document.id) ?? null,
  }));
  const rate = application.proposed_payment_frequency === "weekly" ? settings?.default_weekly_rate_bps ?? 999
    : application.proposed_payment_frequency === "fortnightly" ? settings?.default_fortnightly_rate_bps ?? 899 : settings?.default_addon_rate_bps ?? 1299;
  const age = customer?.birth_date ? Math.floor((Date.parse(`${todayInBrazil()}T12:00:00Z`) - Date.parse(`${customer.birth_date}T12:00:00Z`)) / (365.25 * 86_400_000)) : null;

  return <div className="page-content analysis-mode">
    <div className="page-heading">
      <div><p className="eyebrow">Analisar em sequência · ficha {Math.max(1, ordered.findIndex((row) => row.id === currentId) + 1)} de {ordered.length}</p>
        <span className="sequence-progress" role="img" aria-label={`Ficha ${Math.max(1, ordered.findIndex((row) => row.id === currentId) + 1)} de ${ordered.length}`}>{ordered.slice(0, 30).map((row) => <i key={row.id} className={row.id === currentId ? "is-current" : row.customer_waiting ? "is-hot" : undefined} />)}</span><h1>{customer?.full_name ?? "Cliente"}</h1>
        <p className="flex flex-wrap items-center gap-2"><ApplicationStatus status={application.status} /><span><Store size={13} className="inline" /> {store?.name}</span>{application.submitted_at && <span><Clock3 size={13} className="inline" /> {waitLabel(application.submitted_at)}</span>}{application.customer_waiting && application.status === "submitted" && <span className="status-pill status-pending">Cliente aguardando na loja</span>}</p></div>
      <div className="inline-actions">
        <Link className="button-secondary" href={`/operador/solicitacoes/${application.id}?${queueContext}`}><ExternalLink size={14} /> Ficha completa</Link>
        {nextHref && <Link className="button-primary" href={nextHref}>Próxima <ArrowRight size={14} /></Link>}
      </div>
    </div>
    {params.feito && <div className="info-banner" role="status"><CheckCircle2 size={14} className="mr-1 inline" /> Decisão registrada. Esta é a próxima da fila.</div>}
    {restriction && <div className="form-error" role="alert"><strong>CPF na lista de restrição da CredMaisPay:</strong> {restriction.reason}. É um aviso; a decisão é sua.</div>}
    {creditLimit && <div className="info-banner" role="status">Limite manual deste CPF: <strong>{formatCents(Number(creditLimit.limit_cents))}</strong>{creditLimit.reason ? ` · ${creditLimit.reason}` : ""}.</div>}
    {takenByOther && <div className="info-banner" role="status">Outra pessoa da equipe assumiu esta solicitação. Só ela (ou um administrador) pode decidir.</div>}
    {linkedLate.length > 0 && <div className="form-error" role="alert"><strong>CPF vinculado a outro CPF da mesma pessoa com valor vencido:</strong> {linkedLate.map((link) => `${formatCpf(link.other)} (${formatCents(link.overdue)} vencido)`).join(" · ")}. É um aviso; a decisão é sua. <Link className="table-link action-control" href={`/operador/cpf/${customer!.cpf}#mesma-pessoa`}>Ver vínculos</Link></div>}

    {canCredit && <AnalysisShortcuts nextHref={nextHref} />}
    <nav className="analysis-section-links" aria-label="Seções da análise">
      <a href="#analysis-proposal" className="filter-chip">Proposta</a>
      <a href="#analysis-documents" className="filter-chip">Documentos ({viewerDocuments.length})</a>
      {["submitted", "in_review"].includes(application.status) && canCredit && !takenByOther && <a href="#analysis-decision" className="button-primary">Registrar decisão</a>}
    </nav>
    <div className="analysis-grid" key={application.id}>
        <section className="detail-card analysis-proposal" id="analysis-proposal" tabIndex={-1}>
          <h2>Proposta</h2>
          <dl className="analysis-facts">
            <div><dt>Valor</dt><dd>{formatCents(application.proposed_sale_amount_cents)}</dd></div>
            <div><dt>Entrada</dt><dd>{formatCents(application.proposed_entry_cents)}</dd></div>
            <div><dt>Parcelas</dt><dd>{application.proposed_installment_count}x {formatCents(application.proposed_installment_cents)} · {frequencyLabel(application.proposed_payment_frequency).toLowerCase()}</dd></div>
            <div><dt>1º vencimento</dt><dd>{formatDay(application.proposed_first_due_on)}</dd></div>
            <div><dt>CPF</dt><dd>{customer ? formatCpf(customer.cpf) : "—"}</dd></div>
            <div><dt>Idade</dt><dd>{age ?? "—"}</dd></div>
            <div><dt>Profissão</dt><dd>{customer?.occupation ?? "—"}</dd></div>
            <div><dt>Renda</dt><dd>{customer?.monthly_income_cents == null ? "—" : formatCents(customer.monthly_income_cents)}</dd></div>
            <div><dt>Cidade</dt><dd>{customer?.city ? `${customer.city}/${customer.state ?? ""}` : "—"}</dd></div>
          </dl>
          {application.sale_description && <p className="status-explainer">Produto: {application.sale_description}</p>}
          {application.store_notes && <p className="status-explainer">Nota da loja: {application.store_notes}</p>}
          {lastDecision && <p className="status-explainer">Última decisão: {({ approved: "aprovada", rejected: "recusada", needs_information: "pedido de informações" } as Record<string, string>)[lastDecision.action] ?? lastDecision.action}{lastDecision.reason ? ` · ${lastDecision.reason}` : ""}</p>}
        </section>
      <section className="analysis-documents" id="analysis-documents" aria-label="Documentos da solicitação" tabIndex={-1}>
        <DocumentViewer key={application.id} documents={viewerDocuments} />
      </section>
      <div className="side-stack analysis-context">
        <FieldAgentNote client={client} applicationId={application.id} />
        <AiReviewCard review={aiReview as AiReview | null} prechecks={precheckLines} />
        <BureauCard client={client} applicationId={application.id} canCredit={canCredit} back="analise" notice={params.bureau} />
        <AnalysisInsights commitment={commitment as Commitment | null} signals={(signals ?? []) as Signal[]} />
        {application.status === "submitted" && !takenByOther && !canCredit && <p className="status-explainer">A análise de crédito é feita por analistas ou administradores.</p>}
        {application.status === "submitted" && !takenByOther && canCredit && <p className="status-explainer">Ao registrar a decisão, a solicitação fica com você.</p>}
        {["submitted", "in_review"].includes(application.status) && canCredit && !takenByOther && <div id="analysis-decision" tabIndex={-1}>
          <p className="analysis-decision-context"><strong>{customer?.full_name ?? "Cliente"}</strong><span>{store?.name} · {application.protocol}</span></p>
          <DecisionForm key={application.id} queueReturn={queueReturn} mode="analise" applicationId={application.id} proposedAmount={application.proposed_sale_amount_cents} proposedEntry={application.proposed_entry_cents} proposedInstallmentCount={application.proposed_installment_count} paymentFrequency={application.proposed_payment_frequency} defaultAddonRateBps={rate} maxInstallments={storeMaxInstallments(settings, store?.segment)} today={todayInBrazil()} validDays={Number(settings?.approval_valid_days ?? 7)} aiRequest={aiRequest} />
        </div>}
        {!["submitted", "in_review"].includes(application.status) && <p className="status-explainer">Esta solicitação não está na fila de análise.</p>}
      </div>
    </div>
  </div>;
}
