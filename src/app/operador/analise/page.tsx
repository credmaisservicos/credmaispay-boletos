import { PendingSubmit } from "@/components/pending-submit";
import { cpfHref, sealDocument } from "@/lib/security/document-ref.mjs";
import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ArrowRight, CheckCircle2, Clock3, ExternalLink, Eye, Store } from "lucide-react";
import { AnalysisShortcuts, ViewHeartbeat } from "@/components/operator/analysis-shortcuts";
import { queueReturnHref, queueReturnLabel } from "@/app/operador/queue-context";
import type { Commitment, Signal } from "@/components/operator/analysis-insights";
import { BureauCard } from "@/components/operator/bureau-card";
import { CapacityCard } from "@/components/operator/capacity-card";
import { AiReviewCard, type AiReview } from "@/components/operator/ai-review-card";
import { CHECKLIST_ITEMS, COMPANY_CHECKLIST_ITEMS } from "@/components/operator/analysis-tools";
import { CountUp } from "@/components/operator/count-up";
import { CreditDecision } from "@/components/operator/credit-decision";
import { COMPANY_REPRESENTATION_LABEL, CompanyCreditContext, type ApprovalCompany } from "@/components/operator/company-approval";
import { CreditViewer, type CreditDocument } from "@/components/operator/credit-viewer";
import { isPreviewMode } from "@/lib/preview/client";
import { ModalAction } from "@/components/modal-action";
import { ConfirmAction } from "@/components/confirm-action";
import { aiRequestDraft } from "@/lib/ai/findings";
import { FieldAgentNote } from "@/components/operator/field-agent-note";
import { ApplicationStatus, ErrorNote } from "@/components/ui";
import { addApplicationInternalNote, saveChecklistInSequence } from "@/app/actions/credit-queue";
import { setCreditLimit } from "@/app/actions/improvements";
import { addCpfRestrictionDetailed } from "@/app/actions/credit-lists";
import { RESTRICTION_CATEGORIES } from "@/lib/operator/restriction-csv.mjs";
import { grantPreapproval } from "@/app/actions/preapprovals";
import { frequencyLabel, storeMaxInstallments } from "@/lib/billing/payment-terms";
import { requireOperator } from "@/lib/operator/context";
import { loadCpfLinks } from "@/lib/operator/customers";
import { operatorCan } from "@/lib/operator/permissions";
import { selectByIds } from "@/lib/queries/batch";
import { maskCpfLastTwo } from "@/lib/ui/masks";
import { APPLICATION_STATUS_LABELS, AUDIT_EVENT_LABELS, DOCUMENT_LABELS, formatCents, formatCpf, formatDateTime, formatDay, formatStatementMonths, todayInBrazil, waitLabel } from "@/lib/ui/labels";
import { nextAnalysis, parseSeen } from "@/lib/operator/analysis-next";
import "./workspace.css";

const clock = () => Date.now();
/** "Viewing" ping window: the same 3 minutes the board uses. */
const VIEWER_WINDOW_MS = 3 * 60_000;
/** Document type to the requested-document group of the decision form. */
const DOCUMENT_GROUP: Record<string, string> = { identity: "identity", address: "address", bank_statement: "bank_statement", payslip: "income", other_income: "income" };

/** Analysis mode: facts on the left, the document large in the center, the human decision on the right; "next" goes down the queue. */
export default async function AnalysisModePage({ searchParams }: { searchParams: Promise<{ id?: string; feito?: string; bureau?: string; capacidade?: string; queue_return?: string; limite?: string; seen?: string; erro?: string; restricao?: string }> }) {
  const { client, membership, user } = await requireOperator();
  const raw = client as unknown as SupabaseClient;
  const params = await searchParams;
  const queueReturn = queueReturnHref(params.queue_return);
  const returnLabel = queueReturnLabel(queueReturn);
  const queueContext = `queue_return=${encodeURIComponent(queueReturn)}`;
  const canCredit = operatorCan(membership.operator_role, "credit");
  const isAdmin = operatorCan(membership.operator_role, "admin");

  // Queue order: my reviews in progress first, then manual priority, customers waiting in the store, then the oldest.
  // Applications another analyst took stay with them (they only open here by direct link).
  const { data: queueRows, error: queueError } = await raw.from("applications").select("id, status, customer_waiting, submitted_at, operator_priority")
    .in("status", ["in_review", "submitted"]).order("status").order("operator_priority", { ascending: false, nullsFirst: false })
    .order("customer_waiting", { ascending: false }).order("submitted_at").order("id").limit(300);
  const queue = (queueRows ?? []) as { id: string; status: string; customer_waiting: boolean; submitted_at: string | null; operator_priority: boolean | null }[];
  const requested = params.id && /^[0-9a-f-]{36}$/i.test(params.id) ? params.id : null;
  const { data: assignments, error: assignmentError } = await selectByIds<{ application_id: string; user_id: string }>(client, "application_assignments", "application_id, user_id", requested ? [...queue.map((row) => row.id), requested] : queue.map((row) => row.id), "application_id");
  if (queueError || assignmentError) return <div className="page-content ob-page">
    <h1>Análise em sequência</h1><ErrorNote retry>Não foi possível conferir a fila e seus responsáveis.</ErrorNote>
    <Link href={queueReturn} className="ob-btn">{returnLabel}</Link>
  </div>;
  const assignee = new Map(assignments.map((row) => [row.application_id, row.user_id]));
  const rank = (row: { status: string; customer_waiting: boolean; operator_priority: boolean | null }) => row.status === "in_review" ? 0 : row.operator_priority ? 1 : row.customer_waiting ? 2 : 3;
  const ordered = queue.filter((row) => !assignee.has(row.id) || assignee.get(row.id) === user.id)
    .sort((a, b) => rank(a) - rank(b) || String(a.submitted_at).localeCompare(String(b.submitted_at)));
  const currentId = requested ?? ordered.find((row) => row.id !== params.feito)?.id ?? null;
  const next = nextAnalysis(ordered, currentId, params.feito, parseSeen(params.seen));
  const nextHref = next.id ? `/operador/analise?id=${next.id}&seen=${next.seen.join(",")}&${queueContext}` : null;

  if (!currentId) {
    const [{ data: stats }, { count: waitingStore }, { count: openRestricted }, { data: recentDecisions }] = await Promise.all([
      client.rpc("analyst_stats"),
      client.from("applications").select("id", { count: "exact", head: true }).eq("status", "needs_information"),
      canCredit ? client.from("cpf_restrictions").select("id", { count: "exact", head: true }).is("removed_at", null) : { count: null },
      client.from("application_decisions").select("application_id, action, created_at").eq("operator_id", user.id).order("created_at", { ascending: false }).limit(5),
    ]);
    const today = stats ? Number(stats.today) : 0;
    const week = stats ? Number(stats.week) : 0;
    const avg = stats?.avg_minutes_week != null ? Number(stats.avg_minutes_week) : null;
    const decisionLabel: Record<string, string> = { approved: "Aprovada", rejected: "Recusada", needs_information: "Pedido de ajuste" };
    // Empty queue: a resting workspace with the analyst's numbers, what to do meanwhile and the keyboard map.
    return <div className="page-content ob-page aw-empty">
      <div className="ob-hello"><div><p>Analisar em sequência</p><h1>Nenhuma ficha disponível para você</h1></div><div className="ob-acts"><Link className="ob-btn is-dark" href={queueReturn}>{returnLabel} <ArrowRight size={16} aria-hidden="true" /></Link></div></div>
      {params.feito && <div className="info-banner" role="status"><CheckCircle2 size={14} className="mr-1 inline" /> Decisão registrada.</div>}
      <div className="aw-empty-grid om-stagger">
        <section className="ob-card ob-dark aw-empty-hero" aria-labelledby="aw-empty-title">
          <svg viewBox="0 0 120 120" className="aw-empty-check" aria-hidden="true"><circle cx="60" cy="60" r="52" pathLength="1000" className="om-draw" /><path d="M38 62 l15 15 l30 -32" pathLength="1000" className="om-draw" style={{ animationDelay: ".5s" }} /></svg>
          <div><h2 id="aw-empty-title" className="ob-dark-title">Aguardando ficha para análise</h2><p>Consulte a fila para acompanhar fichas atribuídas à equipe. A sequência inclui as fichas disponíveis para você.</p></div>
          <span className="aw-empty-live"><span className="om-live" aria-hidden="true" /> Esperando novas fichas</span>
        </section>
        <section className="ob-card aw-empty-stat"><span className="ob-label">Suas decisões hoje</span><CountUp className="ob-big" value={today} /><span className="ob-quiet">{week} nos últimos 7 dias</span></section>
        <section className="ob-card aw-empty-stat"><span className="ob-label">Tempo médio por ficha</span><span className="ob-big">{avg === null ? "—" : `${avg} min`}</span><span className="ob-quiet">da abertura à decisão, 7 dias</span></section>
        <section className="ob-card aw-empty-next" aria-labelledby="aw-next-title">
          <h2 id="aw-next-title">Enquanto isso</h2>
          <ul className="ob-list">
            <li><Link href="/operador/fila?filtro=informacao"><span className="ob-ico">{waitingStore ?? 0}</span><span className="ob-txt"><strong>Aguardando a loja</strong><small>fichas com pedido de documento ou ajuste</small></span><ArrowRight size={15} aria-hidden="true" /></Link></li>
            {canCredit && <li><Link href="/operador/restricoes"><span className="ob-ico">{openRestricted ?? 0}</span><span className="ob-txt"><strong>Restrições de CPF</strong><small>lista de atenção em vigor</small></span><ArrowRight size={15} aria-hidden="true" /></Link></li>}
            <li><Link href="/operador/cobranca-hoje"><span className="ob-ico">$</span><span className="ob-txt"><strong>Cobrança de hoje</strong><small>vencidas e promessas</small></span><ArrowRight size={15} aria-hidden="true" /></Link></li>
            <li><Link href="/operador/solicitacoes"><span className="ob-ico">≡</span><span className="ob-txt"><strong>Todas as solicitações</strong><small>funil e histórico</small></span><ArrowRight size={15} aria-hidden="true" /></Link></li>
          </ul>
        </section>
        <section className="ob-card aw-empty-recent" aria-labelledby="aw-recent-title">
          <h2 id="aw-recent-title">Suas últimas decisões</h2>
          {(recentDecisions ?? []).length === 0 ? <p className="ob-ghost">Suas decisões aparecem aqui, com o link para reabrir a ficha.</p>
            : <ol className="aw-empty-timeline">{(recentDecisions ?? []).map((row) => <li key={`${row.application_id}-${row.created_at}`}><Link href={`/operador/solicitacoes/${row.application_id}`}><strong>{decisionLabel[row.action] ?? row.action}</strong><small>{formatDateTime(row.created_at)}</small></Link></li>)}</ol>}
        </section>
        <section className="ob-card aw-empty-keys" aria-labelledby="aw-keys-title">
          <h2 id="aw-keys-title">Atalhos da sequência</h2>
          <dl className="aw-keymap"><div><dt><kbd>A</kbd></dt><dd>Aprovar</dd></div><div><dt><kbd>J</kbd></dt><dd>Pedir ajuste</dd></div><div><dt><kbd>R</kbd></dt><dd>Recusar</dd></div><div><dt><kbd>N</kbd></dt><dd>Próxima ficha</dd></div><div><dt><kbd>D</kbd></dt><dd>Documentos</dd></div></dl>
          <p className="ob-quiet">As teclas só escolhem a opção; a decisão é sempre confirmada por você.</p>
        </section>
      </div>
    </div>;
  }

  const { data: application } = await client.from("applications").select("id, protocol, status, store_id, customer_id, customer_waiting, submitted_at, created_at, proposed_sale_amount_cents, proposed_cash_price_cents, proposed_entry_cents, proposed_installment_count, proposed_installment_cents, proposed_payment_frequency, proposed_first_due_on, buyer_company, sale_description, store_notes").eq("id", currentId).maybeSingle();
  if (!application) return <div className="page-content"><p className="empty-state">Solicitação não encontrada.</p><Link href={`/operador/analise?${queueContext}`} className="button-secondary">Próxima da fila</Link><Link href={queueReturn} className="button-secondary">{returnLabel}</Link></div>;
  const company = application.buyer_company as ApprovalCompany | null;
  const companyRef = company ? sealDocument(company.cnpj) : null;
  const [{ data: customer }, { data: store }, { data: documents }, { data: flags }, { data: settings }, { data: commitment }, { data: signals }, { data: lastDecision }, { data: aiReview }, { data: checklist }, { data: events }, { data: noteRows }, { data: viewerRows }, { data: team }] = await Promise.all([
    client.from("customers").select("full_name, cpf, birth_date, phone, email, city, state, occupation, monthly_income_cents").eq("id", application.customer_id).maybeSingle(),
    client.from("stores").select("name, city, state, segment").eq("id", application.store_id).maybeSingle(),
    client.from("application_documents").select("id, document_type, mime_type, statement_month, additional_statement_months").eq("application_id", application.id).eq("active", true).neq("document_type", "prescription").order("document_type").order("statement_month"),
    client.from("document_reviews").select("document_id, issue").eq("application_id", application.id),
    client.from("platform_settings").select("default_addon_rate_bps, default_weekly_rate_bps, default_fortnightly_rate_bps, approval_valid_days, max_installments, max_installments_by_segment").eq("singleton", true).maybeSingle(),
    company ? { data: null } : client.rpc("application_income_commitment", { p_application_id: application.id }),
    company ? { data: null } : client.rpc("application_attention_signals", { p_application_id: application.id }),
    client.from("application_decisions").select("action, reason, created_at").eq("application_id", application.id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    client.from("application_ai_reviews").select("recommendation, summary, points, auto_result, created_at, documents_ok, document_findings").eq("application_id", application.id).maybeSingle(),
    client.from("application_checklists").select("items").eq("application_id", application.id).maybeSingle(),
    client.from("audit_events").select("id, event_type, created_at, actor_id").eq("application_id", application.id).neq("event_type", "document.accessed").order("created_at", { ascending: false }).limit(12),
    raw.from("operator_internal_notes").select("id, body, created_at, author_id").eq("entity", "application").eq("entity_id", application.id).order("created_at", { ascending: false }).limit(20),
    raw.from("application_viewers").select("user_id").eq("application_id", application.id).neq("user_id", user.id).gte("seen_at", new Date(clock() - VIEWER_WINDOW_MS).toISOString()),
    client.from("user_memberships").select("user_id, display_name").eq("role", "operator").eq("active", true).limit(100),
  ]);
  const operatorName = new Map((team ?? []).map((member) => [member.user_id, member.display_name ?? "Operador"]));
  const personalRef = canCredit && !company && customer ? sealDocument(customer.cpf) : null;
  const [linkedLate, { data: restriction }, { data: creditLimit }, { data: sameCpf }, { data: creditExposure }] = customer && !company ? await Promise.all([
    canCredit ? loadCpfLinks(client, customer.cpf).then((links) => links.filter((link) => link.overdue > 0)) : [],
    canCredit ? client.from("cpf_restrictions").select("reason").eq("cpf", customer.cpf).is("removed_at", null).maybeSingle() : { data: null },
    canCredit ? client.from("cpf_credit_limits").select("limit_cents, reason").eq("cpf", customer.cpf).maybeSingle() : { data: null },
    client.from("customers").select("id").eq("cpf", customer.cpf).limit(50),
    canCredit ? client.rpc("cpf_credit_exposure", { p_application_id: application.id }) : { data: null },
  ]) : [[], { data: null }, { data: null }, { data: null }, { data: null }];
  const { data: earlierRows } = await selectByIds<{ id: string; protocol: string; status: string; store_id: string; proposed_sale_amount_cents: number; created_at: string }>(client, "applications", "id, protocol, status, store_id, proposed_sale_amount_cents, created_at", (sameCpf ?? []).map((row) => row.id), "customer_id");
  const earlier = earlierRows.filter((row) => row.id !== application.id).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 20);
  const { data: earlierStores } = await selectByIds<{ id: string; name: string }>(client, "stores", "id, name", earlier.map((row) => row.store_id));
  const earlierStoreName = new Map(earlierStores.map((row) => [row.id, row.name]));
  const takenByOther = assignee.has(application.id) && assignee.get(application.id) !== user.id && !isAdmin;
  const canDecide = ["submitted", "in_review"].includes(application.status) && canCredit && !takenByOther;
  const { data: storeExposure } = canDecide ? await client.rpc("store_credit_portfolios", { p_store_ids: [application.store_id] }) : { data: null };
  const viewers = [...new Set(((viewerRows ?? []) as { user_id: string }[]).map((row) => operatorName.get(row.user_id) ?? "Alguém da equipe"))];
  const flagOf = new Map((flags ?? []).map((row) => [row.document_id, row.issue as string]));
  const { data: precheckRows } = await client.from("document_ai_prechecks").select("document_id, status, summary, findings, matches_form, created_at").eq("application_id", application.id);
  const precheckOf = new Map((precheckRows ?? []).map((row) => [row.document_id, row]));
  const strings = (value: unknown) => Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
  const docLabel = (document: NonNullable<typeof documents>[number]) => `${company && document.document_type === "other_income" ? COMPANY_REPRESENTATION_LABEL : DOCUMENT_LABELS[document.document_type] ?? document.document_type}${document.statement_month ? ` · ${formatStatementMonths(document)}` : ""}`;
  const precheckLines = (documents ?? []).flatMap((document) => { const row = precheckOf.get(document.id); return row ? [{
    type: document.document_type, label: docLabel(document), status: row.status, summary: row.summary, findings: strings(row.findings) }] : []; });
  const aiRequest = aiRequestDraft(strings((aiReview as AiReview | null)?.document_findings), precheckLines.filter((line) => line.status === "attention"));
  const viewerDocuments: CreditDocument[] = (documents ?? []).map((document) => { const precheck = precheckOf.get(document.id); return {
    id: document.id, mime: document.mime_type, label: docLabel(document), group: DOCUMENT_GROUP[document.document_type] ?? "other", flagged: flagOf.get(document.id) ?? null,
    precheck: precheck ? { status: precheck.status, summary: precheck.summary, findings: strings(precheck.findings), matchesForm: precheck.matches_form } : null,
  }; });
  const rate = application.proposed_payment_frequency === "weekly" ? settings?.default_weekly_rate_bps ?? 999
    : application.proposed_payment_frequency === "fortnightly" ? settings?.default_fortnightly_rate_bps ?? 899 : settings?.default_addon_rate_bps ?? 1299;
  const age = customer?.birth_date ? Math.floor((Date.parse(`${todayInBrazil()}T12:00:00Z`) - Date.parse(`${customer.birth_date}T12:00:00Z`)) / (365.25 * 86_400_000)) : null;
  const position = ordered.findIndex((row) => row.id === currentId) + 1;
  const checked = new Set((checklist?.items as string[] | undefined) ?? []);
  const checklistItems = company ? COMPANY_CHECKLIST_ITEMS : CHECKLIST_ITEMS;
  const checkedCount = checklistItems.filter((item) => checked.has(item.key)).length;
  const currentStep = checklistItems.findIndex((item) => !checked.has(item.key));
  const commit = commitment as Commitment | null;
  const ratio = commit?.ratio === null || commit?.ratio === undefined ? null : Number(commit.ratio);
  const back = `/operador/analise?id=${application.id}&${queueContext}`;
  const today = todayInBrazil();

  return <div className="page-content ob-page analysis-mode">
    <ViewHeartbeat applicationId={application.id} />
    <div className="ob-hello">
      <div><p>{position ? `Analisar em sequência · ficha ${position} de ${ordered.length}` : "Ficha aberta diretamente"} · {application.protocol}</p><h1>{company?.legal_name ?? customer?.full_name ?? "Cliente"}</h1>
        <p className="aw-meta"><ApplicationStatus status={application.status} /><span><Store size={13} className="inline" /> {store?.name}</span>{application.submitted_at && <span><Clock3 size={13} className="inline" /> {waitLabel(application.submitted_at)}</span>}{application.customer_waiting && application.status === "submitted" && <span className="aw-chip is-hot">Cliente aguardando na loja</span>}</p></div>
      <div className="ob-acts">
        <Link className="ob-btn" href={queueReturn}>{returnLabel}</Link>
        <Link className="ob-btn" href={`/operador/solicitacoes/${application.id}?${queueContext}`}><ExternalLink size={14} /> Ficha completa</Link>
        {nextHref && <Link className="ob-btn" href={nextHref}>Pular para a próxima <ArrowRight size={14} aria-hidden="true" /></Link>}
      </div>
    </div>
    {params.feito && <div className="info-banner" role="status"><CheckCircle2 size={14} className="mr-1 inline" /> Decisão registrada. Esta é a próxima da fila.</div>}
    {params.limite && <div className="info-banner" role="status">Limite do CPF salvo.</div>}
    {params.restricao === "ok" && <div className="info-banner" role="status">CPF incluído na lista de restrição. Segue como aviso; a decisão é sua.</div>}
    {params.restricao && params.restricao !== "ok" && <div className="form-error" role="alert">{params.restricao === "duplicado" ? "Este CPF já está na lista de restrição." : "Não foi possível incluir a restrição. Confira o motivo (5 a 500 caracteres) e a validade."}</div>}
    {params.erro === "limite" && <div className="form-error" role="alert">Não foi possível salvar o limite. Confira o valor.</div>}
    {viewers.length > 0 && <div className="info-banner" role="status"><Eye size={14} className="mr-1 inline" /> {viewers.join(", ")} também {viewers.length > 1 ? "estão" : "está"} com esta ficha aberta agora.</div>}
    {restriction && <div className="form-error" role="alert"><strong>CPF na lista de restrição da CredMaisPay:</strong> {restriction.reason}. É um aviso; a decisão é sua.</div>}
    {creditLimit && <div className="info-banner" role="status">Limite manual deste CPF: <strong>{formatCents(Number(creditLimit.limit_cents))}</strong>{creditLimit.reason ? ` · ${creditLimit.reason}` : ""}.</div>}
    {takenByOther && <div className="info-banner" role="status">Outra pessoa da equipe assumiu esta solicitação. Só ela (ou um administrador) pode decidir.</div>}
    {linkedLate.length > 0 && <div className="form-error" role="alert"><strong>CPF vinculado a outro CPF da mesma pessoa com valor vencido:</strong> {linkedLate.map((link) => `${formatCpf(link.other)} (${formatCents(link.overdue)} vencido)`).join(" · ")}. É um aviso; a decisão é sua. <Link className="table-link action-control" href={`${cpfHref(customer!.cpf)}#mesma-pessoa`}>Ver vínculos</Link></div>}

    <ol className="aw-stepper" aria-label={`Checklist da análise: ${checkedCount} de ${checklistItems.length} conferidos`}>{checklistItems.map((item, step) =>
      <li key={item.key} className={checked.has(item.key) ? "is-done" : step === currentStep ? "is-current" : undefined} title={item.label}><i className={step === currentStep ? "om-breathe" : undefined} /><span>{item.label}</span></li>)}</ol>

    <div className="aw-bar" role="toolbar" aria-label="Ações da análise">
      <AnalysisShortcuts nextHref={nextHref} canDecide={canDecide} />
      {canDecide && <span className="aw-sep" aria-hidden="true" />}
      {!company && customer && personalRef && <Link className="aw-btn" href={`/operador/consultas?ref=${personalRef}`}>Consultar bureau</Link>}
      {!company && customer && canCredit && <details className="aw-cpf-actions">
        <summary className="aw-btn">Ações do CPF</summary>
        <div className="aw-cpf-buttons">
        <ModalAction label="Incluir restrição" title="Incluir CPF na lista de restrição" subtitle="Só avisa o analista; nunca recusa sozinha." triggerClassName="aw-btn"><form action={addCpfRestrictionDetailed} className="decision-form">
        <input type="hidden" name="cpf" value={customer.cpf} /><input type="hidden" name="back" value={back} />
        <div className="form-field"><label htmlFor="restriction-category">Categoria</label><select id="restriction-category" name="category" defaultValue="outro">{Object.entries(RESTRICTION_CATEGORIES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div>
        <div className="form-field"><label htmlFor="restriction-reason">Motivo (de 5 a 500 caracteres)</label><textarea id="restriction-reason" name="reason" rows={3} minLength={5} maxLength={500} required /></div>
        <div className="form-field"><label htmlFor="restriction-until">Validade (opcional)</label><input id="restriction-until" name="expires_on" type="date" min={todayInBrazil(1)} /></div>
        <p className="form-microcopy">Depois de salvar, você continua nesta ficha.</p>
        <div><PendingSubmit className="button-primary">Incluir restrição</PendingSubmit></div></form></ModalAction>
        <ModalAction label="Definir limite do CPF" title="Limite de crédito do CPF" triggerClassName="aw-btn"><form action={setCreditLimit} className="decision-form">
        <input type="hidden" name="cpf" value={customer.cpf} /><input type="hidden" name="return_to" value={back} />
        <div className="form-field"><label htmlFor="limit">Limite (R$)</label><input id="limit" name="limit" inputMode="decimal" defaultValue={creditLimit ? (Number(creditLimit.limit_cents) / 100).toFixed(2).replace(".", ",") : ""} placeholder="Ex.: 2.000,00" /></div>
        <div className="form-field"><label htmlFor="limit-reason">Motivo (opcional)</label><input id="limit-reason" name="reason" maxLength={300} defaultValue={creditLimit?.reason ?? ""} /></div>
        <div className="inline-actions"><PendingSubmit className="button-primary">Salvar limite</PendingSubmit></div></form>
        {creditLimit && <div className="mt-2"><ConfirmAction action={setCreditLimit} hidden={{ cpf: customer.cpf, return_to: back, remove: "1" }} label="Remover limite" warning="O CPF fica sem limite manual: a análise deixa de avisar quando a proposta passa do valor." confirmLabel="Confirmo a remoção do limite" /></div>}</ModalAction>
        <ModalAction label="Conceder pré-aprovado" title="Pré-aprovação" subtitle="Uma oferta: cada compra ainda passa pela análise." triggerClassName="aw-btn" wide><form action={grantPreapproval} className="decision-form">
        <input type="hidden" name="cpf" value={customer.cpf} /><input type="hidden" name="return_to" value={back} />
        <div className="form-field"><label htmlFor="pre-amount">Valor pré-aprovado (R$)</label><input id="pre-amount" name="amount" inputMode="decimal" required placeholder="Ex.: 1.500,00" /></div>
        <div className="form-field"><label htmlFor="pre-installments">Máximo de parcelas (opcional)</label><input id="pre-installments" name="max_installments" type="number" min={1} max={24} /></div>
        <div className="form-field"><label htmlFor="pre-until">Válido até</label><input id="pre-until" name="valid_until" type="date" required min={today} max={todayInBrazil(366)} /></div>
        <div className="form-field"><label htmlFor="pre-note">Observação interna (opcional)</label><input id="pre-note" name="note" maxLength={300} /></div>
        <div><PendingSubmit className="button-primary">Conceder pré-aprovação</PendingSubmit></div></form></ModalAction>
        </div>
      </details>}
      <span className="aw-sep" aria-hidden="true" />
      {!company && <ModalAction label={`Compras anteriores (${earlier.length})`} title="Fichas anteriores deste CPF" subtitle="Em todas as lojas." triggerClassName="aw-btn">
        {earlier.length ? <ul className="ob-list">{earlier.map((row) => <li key={row.id}><Link href={`/operador/solicitacoes/${row.id}`}><span className="ob-txt"><strong>{formatCents(row.proposed_sale_amount_cents)} · {APPLICATION_STATUS_LABELS[row.status] ?? row.status}</strong><small>{earlierStoreName.get(row.store_id) ?? "Loja"} · {row.protocol} · {formatDay(row.created_at.slice(0, 10))}</small></span></Link></li>)}</ul> : <p className="ob-label">Nenhuma ficha anterior deste CPF.</p>}
        {canCredit && customer && <p><Link className="table-link action-control" href={cpfHref(customer.cpf)}>Histórico completo do CPF</Link></p>}
      </ModalAction>}
      <a className="aw-btn" href="#analysis-note">Nota interna</a>
    </div>

    <div className="aw-ws" key={application.id}>
      <div className="aw-facts om-stagger">
        <section className="ob-card aw-fact"><span className="ob-label">{company ? "Representante da empresa" : "Cliente"}</span><strong>{customer?.full_name ?? "—"}</strong>
          <span className="ob-label">{age !== null ? `${age} anos · ` : ""}{!company && `${customer?.occupation ?? "profissão não informada"} · `}{customer?.city ? `${customer.city}/${customer.state ?? ""}` : "cidade não informada"}</span>
          <span className="ob-label">CPF {customer ? (canCredit ? formatCpf(customer.cpf) : maskCpfLastTwo(customer.cpf)) : "—"}{!company && ` · ${earlier.length} ficha(s) anterior(es)`}</span></section>
        <section className="ob-card aw-fact"><span className="ob-label">Proposta</span><strong><CountUp value={application.proposed_sale_amount_cents} format="brl" /></strong>
          <span className="ob-label">{application.proposed_installment_count}× {formatCents(application.proposed_installment_cents)} · {frequencyLabel(application.proposed_payment_frequency).toLowerCase()} · entrada {formatCents(application.proposed_entry_cents)}</span>
          <span className="ob-label">1º vencimento {formatDay(application.proposed_first_due_on)}</span>
          {application.sale_description && <span className="ob-label">Produto: {application.sale_description}</span>}
          {application.store_notes && <span className="ob-label">Nota da loja: {application.store_notes}</span>}
          {lastDecision && <span className="ob-label">Última decisão: {({ approved: "aprovada", rejected: "recusada", needs_information: "pedido de informações" } as Record<string, string>)[lastDecision.action] ?? lastDecision.action}{lastDecision.reason ? ` · ${lastDecision.reason}` : ""}</span>}</section>
        {!company && <section className="ob-card aw-fact"><span className="ob-label">Comprometimento da renda</span>
          <strong>{ratio === null ? "—" : <CountUp value={Math.round(ratio * 100)} format="percent" />}</strong>
          <span className="ob-label">{commit ? `${formatCents(Number(commit.proposed_monthly_cents))} desta proposta${Number(commit.other_monthly_cents) ? ` + ${formatCents(Number(commit.other_monthly_cents))} de ${commit.other_sales} outra(s) compra(s) ativa(s)` : ""}${commit.income_cents ? ` · renda ${formatCents(Number(commit.income_cents))}` : " · renda não informada"}` : "Sem dados de renda."}</span>
          {ratio !== null && <div className="aw-track" role="img" aria-label={`${Math.round(ratio * 100)}% da renda`}><i className="om-grow" style={{ width: `${Math.min(100, Math.round(ratio * 100))}%` }} /></div>}</section>}
        <section className="ob-card aw-fact"><span className="ob-label">Documento × ficha (leitura automática, só sugestão)</span>
          {viewerDocuments.length === 0 ? <span className="ob-label">Nenhum documento ativo.</span> : viewerDocuments.map((document) => <div key={document.id} className="aw-match"><span>{document.label}</span><b className={document.flagged || document.precheck?.matchesForm === false ? "is-bad" : undefined}>{document.flagged ? "problema" : document.precheck === null ? "—" : document.precheck.status === "pending" ? "lendo" : document.precheck.matchesForm === false ? "confira" : document.precheck.matchesForm ? "confere" : "—"}</b></div>)}</section>
        <section className="ob-card aw-fact"><span className="ob-label">Sinais para conferir</span>
          {(signals as Signal[] | null ?? []).length === 0 && !restriction && linkedLate.length === 0 ? <div className="aw-signal is-ok">Nenhum sinal encontrado.</div> : null}
          {restriction && <div className="aw-signal">CPF na lista de restrição interna.</div>}
          {linkedLate.length > 0 && <div className="aw-signal">CPF vinculado com valor vencido.</div>}
          {((signals ?? []) as Signal[]).map((signal) => <div key={signal.kind} className="aw-signal">{signal.text}</div>)}
          <span className="ob-label">Apoio à análise. A decisão é sua; nada aqui aprova, recusa ou bloqueia.</span></section>
        <FieldAgentNote client={client} applicationId={application.id} />
        {!company && <AiReviewCard review={aiReview as AiReview | null} prechecks={precheckLines} />}
        {!company && <CapacityCard client={client} applicationId={application.id} canCredit={canCredit} back="analise" notice={params.capacidade} />}
        {company && <CompanyCreditContext company={company} representative={customer?.full_name ?? "Não identificado"} queryRef={canCredit ? companyRef : null} />}
        {!company && <BureauCard client={client} applicationId={application.id} canCredit={canCredit} back="analise" notice={params.bureau} />}
      </div>

      <div className="aw-center">
        <section className="ob-card om-rise aw-viewer" id="analysis-documents" aria-labelledby="analysis-documents-title" tabIndex={-1}>
          <h2 id="analysis-documents-title">Documentos da solicitação</h2>
          <CreditViewer key={application.id} documents={viewerDocuments} canCredit={canCredit} preview={await isPreviewMode()} />
        </section>
        <section className="ob-card" aria-labelledby="timeline-title"><h2 id="timeline-title">Linha do tempo da ficha</h2>
          {(events ?? []).length ? <ol className="aw-timeline">{(events ?? []).map((event) => <li key={event.id}><b>{formatDateTime(event.created_at)}</b> {AUDIT_EVENT_LABELS[event.event_type] ?? event.event_type}{event.actor_id === user.id ? " · você" : event.actor_id && operatorName.has(event.actor_id) ? ` · ${operatorName.get(event.actor_id)}` : ""}</li>)}</ol> : <p className="ob-label">Nenhum evento registrado ainda.</p>}</section>
        <section className="ob-card" id="analysis-note" tabIndex={-1} aria-labelledby="note-title"><h2 id="note-title">Nota interna</h2><p className="ob-label">Visível só para a equipe CredMaisPay; a loja nunca vê.</p>
          {(noteRows ?? []).length > 0 && <ol className="aw-timeline">{((noteRows ?? []) as { id: string; body: string; created_at: string; author_id: string }[]).map((note) => <li key={note.id}><b>{note.author_id === user.id ? "Você" : operatorName.get(note.author_id) ?? "Operador"} · {formatDateTime(note.created_at)}</b> {note.body}</li>)}</ol>}
          <form action={addApplicationInternalNote} className="aw-note"><input type="hidden" name="application_id" value={application.id} />
            <label className="screen-reader-only" htmlFor="note-body">Nova nota</label><textarea id="note-body" name="body" rows={2} maxLength={2000} required placeholder="Ex.: liguei para a loja, cliente confirmou a renda." />
            <PendingSubmit className="ob-btn">Adicionar nota</PendingSubmit></form></section>
      </div>

      <aside className="ob-card ob-dark om-rise aw-decide" aria-label="Decisão">
        {canDecide && <>
          <p className="aw-who"><strong>{customer?.full_name ?? "Cliente"}</strong><span>{store?.name} · {application.protocol}</span></p>
          <section className="aw-decision-context" aria-label="Conferência registrada">
            <strong>{checkedCount} de {checklistItems.length} itens conferidos</strong>
            {currentStep >= 0 && <small>Falta conferir: {checklistItems[currentStep].label}</small>}
            <small>{nextHref ? "Há outra ficha na sequência." : "Última ficha disponível na sequência."} <Link className="table-link" href={queueReturn}>{returnLabel}</Link></small>
          </section>
          <CreditDecision key={application.id} company={company} exposure={creditExposure?.[0]} storeExposure={storeExposure?.[0]} applicationId={application.id} customerName={customer?.full_name ?? "Cliente"} proposedAmount={application.proposed_sale_amount_cents} cashPrice={application.proposed_cash_price_cents} proposedEntry={application.proposed_entry_cents} proposedInstallmentCount={application.proposed_installment_count} proposedInstallmentCents={application.proposed_installment_cents} paymentFrequency={application.proposed_payment_frequency} defaultAddonRateBps={rate} maxInstallments={storeMaxInstallments(settings, store?.segment)} today={today} validDays={Number(settings?.approval_valid_days ?? 7)} incomeCents={application.buyer_company ? null : customer?.monthly_income_cents ?? null} queueReturn={queueReturn} aiRequest={company ? null : aiRequest} />
          <form action={saveChecklistInSequence} className="aw-check"><input type="hidden" name="application_id" value={application.id} />
            <fieldset><legend>Checklist de apoio à decisão</legend>{checklistItems.map((item) => <label key={item.key}><input type="checkbox" name="items" value={item.key} defaultChecked={checked.has(item.key)} /> {item.label}</label>)}</fieldset>
            <PendingSubmit className="ob-white-btn">Salvar checklist</PendingSubmit></form>
        </>}
        {application.status === "submitted" && !takenByOther && !canCredit && <p>A análise de crédito é feita por analistas ou administradores.</p>}
        {canDecide && application.status === "submitted" && <p>Ao registrar a decisão, a solicitação fica com você.</p>}
        {!["submitted", "in_review"].includes(application.status) && <p>Esta solicitação não está na fila de análise.</p>}
        {takenByOther && <p>Outra pessoa da equipe assumiu esta solicitação.</p>}
        <p className="aw-keys">Atalhos: <kbd>A</kbd> aprovar · <kbd>J</kbd> ajuste · <kbd>R</kbd> recusar · <kbd>N</kbd> próxima · <kbd>D</kbd> documentos. Nenhum atalho envia a decisão.</p>
      </aside>
    </div>
  </div>;
}
