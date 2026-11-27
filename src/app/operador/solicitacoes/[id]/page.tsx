import { cpfHref, sealDocument } from "@/lib/security/document-ref.mjs";
import { customerComparisonHref, SIMILARITY_LABELS, type SimilarityReason } from "@/lib/operator/customer-similarity";
import { ModalAction } from "@/components/modal-action";
import { maskCep, maskPhone } from "@/lib/ui/masks";
import { AsaasBoletoForm } from "@/components/billing/asaas-boleto-form";
import { ApplicationManagementMenu } from "@/components/application-management-menu";
import { SignatureCard } from "@/components/store/signature-card";
import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { notFound } from "next/navigation";
import { ArrowLeft, Clock3, FileText, LifeBuoy, MessageSquare, Phone, ReceiptText, ShieldAlert } from "lucide-react";
import { registerInstallmentBoleto, startApplicationReview } from "@/app/actions/applications";
import { cancelApplication, cancelInstallment, cancelSale } from "@/app/actions/cancellations";
import { writeOffInstallment } from "@/app/actions/compliance";
import { reverseWriteOff, withdrawAgreementProposal } from "@/app/actions/operator-edits";
import { ConfirmAction } from "@/components/confirm-action";
import { loadCpfLinks } from "@/lib/operator/customers";
import { CancelForm } from "@/components/cancel-form";
import { DecisionForm } from "@/components/decision-form";
import { COMPANY_REPRESENTATION_LABEL, CompanyCreditContext, type ApprovalCompany } from "@/components/operator/company-approval";
import { queueReturnHref, queueReturnLabel } from "@/app/operador/queue-context";
import { EntryChargeCard, type EntrySale } from "@/components/billing/entry-charge-card";
import { AgreementCard, type AgreementView } from "@/components/billing/agreement-card";
import { AgreementForm } from "@/components/billing/agreement-form";
import { readCollectionPolicy } from "@/lib/billing/late-charges";
import { operatorCan } from "@/lib/operator/permissions";
import { addDays } from "@/lib/ui/dates";
import { PortalLinkCard } from "@/components/billing/portal-link-card";
import { ContractCard, type SaleContract } from "@/components/billing/contract-card";
import { ManualPaymentForm } from "@/components/billing/manual-payment-form";
import { ReversalNotice, ReversePaymentForm } from "@/components/billing/reverse-payment-form";
import { AssignmentCard, ChecklistCard, NotesCard, ReopenCard } from "@/components/operator/analysis-tools";
import { DocumentPreview } from "@/components/operator/document-preview";
import { documentSrc } from "@/lib/preview/document-src.mjs";
import { isPreviewMode } from "@/lib/preview/client";
import { IdentityLinkForm } from "@/components/identity-link-form";
import { VerificationCard, type VerificationRow } from "@/components/verification-card";
import { flagDocument } from "@/app/actions/improvements";
import { CollectionContactForm, CollectionHistory, type CollectionContact } from "@/components/billing/collection-contact";
import { ApplicationStatus, StatusSteps } from "@/components/ui";
import { formatInstallmentBreakdown, frequencyLabel, storeMaxInstallments } from "@/lib/billing/payment-terms";
import { requireOperator } from "@/lib/operator/context";
import { contactLinks } from "@/lib/operator/service-rules.mjs";
import { CountUp } from "@/components/operator/count-up";
import { assignApplication } from "@/app/actions/improvements";
import { setApplicationPriorityOnSheet } from "@/app/actions/application-detail";
import { DetailNavigation } from "./tab-hash-redirect";
import "./ficha-solicitacao.css";
import { ApplicationChat, type ApplicationMessage } from "@/components/application-chat";
import { sendCollectionNow } from "@/app/actions/collection-send";
import { confirmAgreementProposal, notifyStoreAboutLateCustomer } from "@/app/actions/wave2";
import { AnalysisInsights, type Commitment, type Signal } from "@/components/operator/analysis-insights";
import { BureauCard } from "@/components/operator/bureau-card";
import { CapacityCard } from "@/components/operator/capacity-card";
import { AiReviewCard, type AiReview } from "@/components/operator/ai-review-card";
import { DocumentPrecheckNote, type DocumentPrecheck } from "@/components/document-precheck-note";
import { CANCEL_BLOCKED, SALE_CANCEL_REASONS, SaleCancellationEffect, type SaleCancellationPreview } from "@/components/cancel-form";
import { aiRequestDraft } from "@/lib/ai/findings";
import { FieldAgentNote } from "@/components/operator/field-agent-note";
import { TaskQuickAdd } from "@/components/operator/task-quick-add";
import { NextStepCard } from "@/components/store/next-step-card";
import { operatorApplicationWorkflow } from "@/lib/workflow/operator-application";
import { APPLICATION_STATUS_LABELS, AUDIT_EVENT_LABELS, DOCUMENT_LABELS, formatCents, formatCpf, formatDateTime, formatDay, formatStatementMonths, installmentDisplay, todayInBrazil, waitLabel } from "@/lib/ui/labels";

const DECISION_LABELS: Record<string, string> = { approved: "Aprovada", rejected: "Recusada", needs_information: "Pedido de informações" };
const REQUESTED_DOCUMENT_LABELS: Record<string, string> = { ...DOCUMENT_LABELS, bank_statement: "Extratos bancários", income: "Comprovante de renda", other: "Outro documento" };

export default async function OperatorApplicationDetailPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ gestao?: string; perda?: string; erro?: string; boleto?: string; baixa?: string; cancelado?: string; entrada?: string; acordo?: string; contrato?: string; contato?: string; atribuida?: string; checklist?: string; nota?: string; reaberta?: string; documento?: string; cobranca?: string; via?: string; motivo?: string; proposta?: string; decidida?: string; promessa?: string; bureau?: string; capacidade?: string; queue_return?: string; aba?: string; mensagem?: string; anexo?: string; prioridade?: string; tarefa?: string; pedir?: string }>;
}) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { client, membership: operatorMembership, user } = await requireOperator();
  const preview = await isPreviewMode();
  const [{ data: application }, query] = await Promise.all([
    client.from("applications").select("id, archived_at, discarded_at, protocol, store_id, status, customer_waiting, customer_id, proposed_cash_price_cents, proposed_sale_amount_cents, proposed_entry_cents, proposed_installment_count, proposed_installment_cents, proposed_payment_frequency, proposed_first_due_on, buyer_company, sale_description, submitted_at, created_at")
      .eq("id", id).maybeSingle(),
    searchParams,
  ]);
  const { erro, boleto, baixa, cancelado, entrada } = query;
  const queueReturn = queueReturnHref(query.queue_return);
  if (!application) notFound();
  const company = application.buyer_company as ApprovalCompany | null;
  const companyRef = company ? sealDocument(company.cnpj) : null;
  const documentLabel = (type: string) => company && type === "other_income" ? COMPANY_REPRESENTATION_LABEL : DOCUMENT_LABELS[type] ?? type;
  const requestedLabel = (type: string) => company && (type === "income" || type === "other_income") ? COMPANY_REPRESENTATION_LABEL : REQUESTED_DOCUMENT_LABELS[type] ?? type;
  const analysisHref = `/operador/analise?queue_return=${encodeURIComponent(queueReturn)}`;
  const [{ data: commitment }, { data: signals }] = await Promise.all([
    company ? { data: null } : client.rpc("application_income_commitment", { p_application_id: id }),
    company ? { data: null } : client.rpc("application_attention_signals", { p_application_id: id }),
  ]);
  const { data: proposals } = await client.from("agreement_proposals").select("id, status, entry_cents, installment_count, part_cents, total_cents, first_due_on").eq("sale_id", (await client.from("sales").select("id").eq("application_id", id).maybeSingle()).data?.id ?? "00000000-0000-0000-0000-000000000000").order("created_at", { ascending: false }).limit(5);
  const { data: replies } = await client.from("reply_templates").select("id, title, body").order("title").limit(200);
  const { data: messageRows } = await client.from("application_messages").select("id, author_side, body, created_at").eq("application_id", id).order("created_at").limit(200);
  const [{ data: customer }, { data: store }, { data: documents }, { data: decisions }, { data: audit }, { data: settings }, { data: sale }] = await Promise.all([
    client.from("customers").select("full_name, cpf, birth_date, phone, email, postal_code, address_line, address_number, address_complement, neighborhood, city, state, occupation, monthly_income_cents")
      .eq("id", application.customer_id).maybeSingle(),
    client.from("stores").select("id, name, slug, segment, phone, whatsapp").eq("id", application.store_id).maybeSingle(),
    client.from("application_documents").select("id, document_type, file_name, file_size_bytes, mime_type, statement_month, additional_statement_months, active, created_at, storage_removed_at")
      .eq("application_id", id).neq("document_type", "prescription").order("created_at", { ascending: false }),
    client.from("application_decisions").select("id, action, reason, requested_documents, approved_sale_amount_cents, approved_entry_cents, approved_installment_count, approved_installment_cents, approved_payment_frequency, approved_addon_rate_bps, approved_total_installments_cents, valid_until, created_at")
      .eq("application_id", id).order("created_at", { ascending: false }).limit(10),
    client.from("audit_events").select("id, event_type, created_at").eq("application_id", id).order("created_at", { ascending: false }).limit(20),
    client.from("platform_settings").select("default_addon_rate_bps, default_weekly_rate_bps, default_fortnightly_rate_bps, max_installments, max_installments_by_segment").eq("singleton", true).maybeSingle(),
    client.from("sales").select("id, status, installment_count, entry_cents, entry_status, entry_charge_id, entry_pix_copy_paste, entry_charge_expires_at, entry_charge_method, entry_paid_at, entry_paid_method, payment_frequency, payout_model, late_fee_bps, late_interest_monthly_bps").eq("application_id", id).maybeSingle(),
  ]);
  if (!customer) notFound();
  const decision = decisions?.[0];
  // Warning only (the decision stays human): has any document of this application been opened yet?
  const { count: openedDocuments } = await client.from("audit_events").select("id", { count: "exact", head: true }).eq("application_id", id).eq("event_type", "document.accessed");
  const { data: installments } = sale
    ? await client.from("installments").select("id, installment_number, due_on, amount_cents, status, boleto_url, agreement_id, written_off_at, paid_method").eq("sale_id", sale.id).order("installment_number", { ascending: true })
    : { data: [] };
  const { data: automatic } = sale
    ? await client.from("pix_automatic_authorizations").select("status, copy_paste, expires_at").eq("sale_id", sale.id).order("created_at", { ascending: false }).limit(1).maybeSingle()
    : { data: null };
  const today = todayInBrazil();
  const { data: contractRow } = sale
    ? await client.from("sale_contracts").select("status, template_version, body, body_sha256, accepted_pdf_sha256, accepted_channel, created_at, accepted_at, accepted_name, accepted_ip, accepted_user_agent").eq("sale_id", sale.id).maybeSingle()
    : { data: null };
  const canCredit = operatorCan(operatorMembership.operator_role, "credit");
  const canFinance = operatorCan(operatorMembership.operator_role, "finance");
  const { data: agreementRows } = sale
    ? await client.from("agreements").select("id, status, original_cents, late_charges_cents, discount_cents, total_cents, entry_cents, store_share_cents, note, created_at")
      .eq("sale_id", sale.id).neq("status", "cancelled").order("created_at", { ascending: false }).limit(1)
    : { data: [] };
  const agreementRow = agreementRows?.[0];
  const { data: payoffs } = sale
    ? await client.from("sale_payoffs").select("id, status, original_cents, discount_cents, amount_cents, installment_ids, charge_expires_at, paid_at, paid_amount_cents, created_at").eq("sale_id", sale.id).order("created_at", { ascending: false }).limit(5)
    : { data: [] };
  const { data: agreementInstallments } = agreementRow
    ? await client.from("agreement_installments").select("id, number, is_entry, due_on, amount_cents, status, paid_at, paid_amount_cents, boleto_url, digitable_line, paid_method, payment_version").eq("agreement_id", agreementRow.id).order("number")
    : { data: [] };
  const agreement: AgreementView | null = agreementRow ? { ...agreementRow, installments: agreementInstallments ?? [] } as AgreementView : null;
  const { data: policyRow } = await client.rpc("collection_policy_calendar");
  const policy = readCollectionPolicy(policyRow, sale ?? null);
  const openInstallments = (installments ?? []).filter((item) => item.status !== "paid" && item.status !== "cancelled")
    .map((item) => ({ id: item.id, number: item.installment_number, dueOn: item.due_on, amountCents: Number(item.amount_cents) }));
  const { data: portalLink } = sale
    ? await client.from("customer_portal_links").select("created_at, last_viewed_at, view_count").eq("sale_id", sale.id).is("revoked_at", null).gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false }).limit(1).maybeSingle()
    : { data: null };
  // Internal CPF restriction (warning only; the decision stays with the analyst) and collection history.
  const [{ data: restriction }, { data: contactRows }, { data: advance, error: advanceError }] = await Promise.all([
    company ? { data: null } : client.from("cpf_restrictions").select("reason, created_at").eq("cpf", customer.cpf).is("removed_at", null).maybeSingle(),
    sale ? client.from("collection_contacts").select("id, sale_id, installment_id, channel, outcome, promised_on, note, created_at, promise_status").eq("sale_id", sale.id).order("created_at", { ascending: false }).limit(50) : Promise.resolve({ data: [] }),
    canFinance && sale?.payout_model === "advance" ? client.from("store_payouts").select("provider_transfer_id").eq("store_id", application.store_id).eq("sale_id", sale.id).eq("source", "advance").order("created_at", { ascending: false }).order("id").limit(1).maybeSingle() : { data: null, error: null },
  ]);
  const contacts = (contactRows ?? []) as CollectionContact[];
  const writeOffCutoff = addDays(today, -90);
  const [linkedLate, { data: documentAccess }] = await Promise.all([
    company ? [] : loadCpfLinks(client, customer.cpf).then((links) => links.filter((link) => link.overdue > 0)),
    client.rpc("application_document_access", { p_application_id: id }),
  ]);
  // Analysis aids: assignment, checklist, internal notes, document flags, CPF credit limit, next in queue.
  const [{ data: assignment }, { data: checklist }, { data: notes }, { data: flags }, { data: creditExposure }, { data: storeExposure }, { data: nextRows }, { data: aiReview }, similarity] = await Promise.all([
    client.from("application_assignments").select("user_id, assigned_at").eq("application_id", id).maybeSingle(),
    client.from("application_checklists").select("items, updated_at").eq("application_id", id).maybeSingle(),
    client.from("application_notes").select("id, author_id, body, created_at").eq("application_id", id).order("created_at", { ascending: false }).limit(50),
    client.from("document_reviews").select("document_id, issue, flagged_at").eq("application_id", id),
    !company && !sale && canCredit ? client.rpc("cpf_credit_exposure", { p_application_id: id }) : { data: null },
    !sale && canCredit ? client.rpc("store_credit_portfolios", { p_store_ids: [application.store_id] }) : { data: null },
    client.from("applications").select("id").eq("status", "submitted").neq("id", id).order("customer_waiting", { ascending: false }).order("submitted_at", { ascending: true }).limit(1),
    client.from("application_ai_reviews").select("recommendation, summary, points, auto_result, created_at, documents_ok, document_findings").eq("application_id", id).maybeSingle(),
    !company && canCredit ? client.rpc("operator_customer_similarity_badges", { p_application_ids: [id] }) : null,
  ]);
  const similarityGroups = Array.isArray(similarity?.data) ? similarity.data as { group_id: string; reason: SimilarityReason }[] : [];
  const flagByDocument = new Map((flags ?? []).map((row) => [row.document_id, row]));
  const [{ data: precheckRows }, { data: cancellationPreview }] = await Promise.all([
    client.from("document_ai_prechecks").select("document_id, status, summary, findings, created_at").eq("application_id", id),
    sale && sale.status === "active" ? client.rpc("sale_cancellation_preview", { p_sale_id: sale.id }) : Promise.resolve({ data: null }),
  ]);
  const { data: cancelBlocker } = sale && sale.status === "active" ? await client.rpc("sale_cancel_blocker", { p_sale_id: sale.id }) : { data: null };
  const precheckOf = new Map(((precheckRows ?? []) as DocumentPrecheck[]).map((row) => [row.document_id, row]));
  const nextId = nextRows?.[0]?.id;
  const { data: verifications } = await client.from("customer_verifications").select("channel, destination_hint, created_at, expires_at, verified_at, attempts").eq("application_id", id).order("created_at", { ascending: false }).limit(10);
  // Re-sent documents: an active file that replaced an older version of the same type (and month).
  const previousVersion = (document: { id: string; document_type: string; statement_month: string | null; created_at: string }) =>
    (documents ?? []).filter((other) => !other.active && other.document_type === document.document_type && (document.document_type !== "bank_statement" || other.statement_month === document.statement_month) && other.created_at < document.created_at)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  const { data: validitySettings } = await client.from("platform_settings").select("approval_valid_days").eq("singleton", true).maybeSingle();
  const documentOrder = Object.keys(DOCUMENT_LABELS);
  const documentRank = (type: string) => documentOrder.includes(type) ? documentOrder.indexOf(type) : documentOrder.length;
  const activeDocuments = (documents ?? []).filter((document) => document.active && !document.storage_removed_at).sort((a, b) =>
    Number(flagByDocument.has(b.id)) - Number(flagByDocument.has(a.id)) ||
    documentRank(a.document_type) - documentRank(b.document_type) ||
    (b.statement_month ?? "").localeCompare(a.statement_month ?? ""));
  // AI findings next to the documents, and the "Pedir o que a IA apontou" draft (the analyst edits and sends).
  const strings = (value: unknown) => Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
  const precheckLines = activeDocuments.flatMap((document) => { const row = precheckOf.get(document.id); return row ? [{
    type: document.document_type, label: `${documentLabel(document.document_type)}${document.statement_month ? ` · ${formatStatementMonths(document)}` : ""}`,
    status: row.status, summary: row.summary, findings: strings(row.findings) }] : []; });
  const aiRequest = aiRequestDraft(strings((aiReview as AiReview | null)?.document_findings), precheckLines.filter((line) => line.status === "attention"));
  const replacedDocuments = (documents ?? []).filter((document) => !document.active || document.storage_removed_at);
  const statementCount = activeDocuments.reduce((total, document) => total + (document.document_type === "bank_statement" && document.statement_month ? 1 + document.additional_statement_months.length : 0), 0);
  const flaggedCount = activeDocuments.filter((document) => flagByDocument.has(document.id)).length;
  const identityCaptureAvailable = activeDocuments.some((document) => document.document_type === "identity" && ["image/jpeg", "image/png"].includes(document.mime_type));
  const receivedAt = application.submitted_at ?? application.created_at;
  const income = customer.monthly_income_cents as number | null;
  const defaultRate = application.proposed_payment_frequency === "weekly" ? settings?.default_weekly_rate_bps ?? 999
    : application.proposed_payment_frequency === "fortnightly" ? settings?.default_fortnightly_rate_bps ?? 899
      : settings?.default_addon_rate_bps ?? 1299;


  const { data: priorityRow } = await (client as unknown as SupabaseClient).from("applications").select("operator_priority").eq("id", id).maybeSingle();
  const prioritized = Boolean((priorityRow as { operator_priority: boolean | null } | null)?.operator_priority);
  const storeLine = contactLinks(store?.whatsapp ?? store?.phone, "", "Olá! Aqui é a CredMaisPay, sobre uma solicitação da sua loja.");
  // Carnê totals for the sheet (installments replaced by an agreement are counted in the agreement).
  const liveInstallments = (installments ?? []).filter((item) => item.status !== "cancelled" && !item.agreement_id);
  const paidCents = liveInstallments.filter((item) => item.status === "paid").reduce((sum, item) => sum + Number(item.amount_cents), 0);
  const openCents = liveInstallments.filter((item) => item.status !== "paid").reduce((sum, item) => sum + Number(item.amount_cents), 0);
  const lateItems = liveInstallments.filter((item) => item.status !== "paid" && item.due_on < today);
  const lateCents = lateItems.reduce((sum, item) => sum + Number(item.amount_cents), 0);
  const workflow = operatorApplicationWorkflow({
    status: application.status,
    hasSale: Boolean(sale),
    contractStatus: contractRow?.status ?? null,
    entryCents: Number(sale?.entry_cents ?? 0),
    entryStatus: sale?.entry_status ?? "not_required",
    openInstallments: liveInstallments.filter((item) => item.status !== "paid").length,
    assignedTo: assignment ? assignment.user_id === user.id ? "me" : "other" : "none",
    canCredit,
  });
  // The tab comes from the link; the result of an action (?baixa, ?contato...) reopens the tab where it happened.
  const inReview = ["submitted", "in_review"].includes(application.status);
  const waitingStore = application.status === "needs_information";
  const pendingRequest = waitingStore ? (decisions ?? []).find((item) => item.action === "needs_information") : undefined;
  const requestedDocuments: string[] = pendingRequest?.requested_documents ?? [];
  const canDecide = inReview && canCredit && (!assignment || assignment.user_id === user.id || operatorCan(operatorMembership.operator_role, "admin"));
  const requestDocuments = canDecide && query.pedir === "documentos";
  const hasAny = (...keys: (keyof typeof query)[]) => keys.some((key) => Boolean(query[key]));
  const saleResult = hasAny("boleto", "baixa", "cancelado", "entrada", "contrato", "acordo", "perda") || erro?.startsWith("entrada-") || ["perda", "desfazer-perda", "contrato", "acordo-baixa", "acordo-cancelar", "acordo-cobranca", "baixa", "boleto", "cancelamento", "cobranca", "parcela-cobranca", "nao-cancelavel"].includes(erro ?? "");
  const billingResult = hasAny("contato", "cobranca", "proposta", "promessa") || ["contato", "proposta", "promessa", "retirar"].includes(erro ?? "");
  const tabs: [string, string][] = [["analise", "Análise"], ...(sale ? [["venda", "Venda e parcelas"], ["cobranca", "Cobrança"]] as [string, string][] : []), ["conversa", "Conversa"], ["historico", "Linha do tempo"]];
  const wanted = query.aba ?? (query.mensagem || query.anexo || erro === "mensagem" ? "conversa" : saleResult ? "venda" : billingResult ? "cobranca" : "analise");
  const tab = tabs.some(([name]) => name === wanted) ? wanted : "analise";
  const detailPath = `/operador/solicitacoes/${application.id}`;
  const queueContext = query.queue_return ? `&queue_return=${encodeURIComponent(queueReturn)}` : "";
  const tabHref = (name: string) => `${detailPath}?aba=${name}${queueContext}`;
  const analysisAnchor = (anchor: string) => `${tab === "analise" ? "" : tabHref("analise")}#${anchor}`;
  const operatorWorkflow = { ...workflow, steps: workflow.steps.map((step) => {
    const href = new URL(step.href, `http://local${tabHref("analise")}`);
    if (query.queue_return) href.searchParams.set("queue_return", queueReturn);
    return { ...step, href: `${href.pathname}${href.search}${href.hash}` };
  }) };
  const sequenceHref = `/operador/analise?id=${application.id}&queue_return=${encodeURIComponent(queueReturn)}`;
  const ledger = <ul className="sd-ledger" aria-label="Situação do carnê">
    <li><small>Pago</small><b>{formatCents(paidCents)}</b></li>
    <li><small>Em aberto</small><b>{formatCents(openCents)}</b></li>
    <li className={lateCents > 0 ? "is-bad" : ""}><small>Em atraso</small><b>{formatCents(lateCents)}</b><em>{lateItems.length} parcela(s)</em></li>
  </ul>;

  return <DetailNavigation current={tab} available={tabs.map(([name]) => name)} queueReturn={queueReturn}>
    <div className="ob-acts sd-back"><Link href={queueReturn} className="ob-btn"><ArrowLeft size={16} aria-hidden="true" />{queueReturnLabel(queueReturn)}</Link>{queueReturnLabel(queueReturn) !== "Voltar às solicitações" && <Link href="/operador/solicitacoes" className="ob-btn">Todas as solicitações</Link>}</div>
    {query.gestao && <p className="info-banner" role="status">Proposta atualizada.</p>}
    {query.erro === "gestao" && <p className="form-error" role="alert">Não foi possível concluir. Só propostas encerradas podem ser arquivadas; descarte exige rascunho sem histórico enviado. Para duplicar, restaure primeiro o cadastro do cliente.</p>}
    {application.archived_at && <p className="info-banner" role="status">Proposta arquivada. Contratos, cobranças e saldos permanecem disponíveis.</p>}
    {application.discarded_at && <p className="info-banner" role="status">Rascunho descartado. Restaure pelo menu Ações antes de continuar.</p>}
    {canCredit && <ApplicationManagementMenu id={application.id} status={application.status} archived={Boolean(application.archived_at)} discarded={Boolean(application.discarded_at)} operator/>}

    <header className="ob-card ob-dark sd-head om-rise">
      <div className="sd-id">
        <p className="ob-label">{application.protocol}</p>
        <h1>{company?.legal_name ?? customer.full_name}</h1>
        <p className="ob-label">{store ? <Link href={`/operador/lojas/${store.id}`}>{store.name}</Link> : "Loja"} · {company ? `Representante: ${customer.full_name}` : `CPF ${formatCpf(customer.cpf)}`} · <Clock3 size={12} className="mr-1 inline" aria-hidden="true" />recebida {formatDateTime(receivedAt)} ({waitLabel(receivedAt)})</p>
        <div className="ob-chips">
          <ApplicationStatus status={application.status} />
          {application.customer_waiting && application.status === "submitted" && <span className="ob-chip">Cliente aguardando na loja</span>}
          {prioritized && <span className="ob-chip is-on">Prioridade</span>}
          {assignment && <span className="ob-chip">{assignment.user_id === user.id ? "Com você" : "Com outro operador"}</span>}
        </div>
        <div className="ob-acts">{nextId && <Link href={analysisHref} className="ob-btn">Próxima da fila →</Link>}{!company && <Link href={cpfHref(customer.cpf)} className="ob-btn">Visão do CPF</Link>}</div>
      </div>
      <dl className="sd-facts">
        <div><dt>Valor da venda</dt><dd className="ob-big"><CountUp value={Number(application.proposed_sale_amount_cents)} format="brl" /></dd></div>
        <div><dt>Entrada</dt><dd>{Number(application.proposed_entry_cents) > 0 ? formatCents(application.proposed_entry_cents) : "Sem entrada"}</dd></div>
        <div><dt>Prazo</dt><dd>{application.proposed_installment_count} × {formatCents(application.proposed_installment_cents)}</dd><small>{frequencyLabel(application.proposed_payment_frequency)} · 1ª em {formatDay(application.proposed_first_due_on)}</small></div>
      </dl>
    </header>
    <div className="sd-bar">
      <nav className="ob-chips" aria-label="Seções da solicitação">
        {tabs.map(([name, label]) => <Link key={name} className="ob-chip" href={tabHref(name)} aria-current={tab === name ? "page" : undefined}>{label}</Link>)}
      </nav>
    </div>
    <div className="ob-acts sd-actions">
      {(inReview || waitingStore) && <Link className="ob-btn is-dark" href={analysisAnchor(waitingStore ? "pendencia" : "documentos")}>{waitingStore ? "Ver pendência" : "Conferir documentos"}</Link>}
      {canDecide && <Link className="ob-btn" href={analysisAnchor("analise")}>Registrar decisão</Link>}
      {canDecide && <Link className="ob-btn" href={`${tabHref("analise")}&pedir=documentos#analise`}>Pedir documentos</Link>}
      {canCredit && application.status === "submitted" && <form action={startApplicationReview}><input type="hidden" name="application_id" value={application.id} /><button className="ob-btn" type="submit">Assumir análise</button></form>}
      {(application.status !== "draft" || storeLine) && <details className="sd-options">
        <summary className="ob-btn">Mais ações <span aria-hidden="true">▾</span></summary>
        <div className="ob-acts">
          {canCredit && inReview && <Link className="ob-btn" href={sequenceHref}>Analisar em sequência</Link>}
          {canCredit && application.status === "in_review" && assignment?.user_id !== user.id && <form action={assignApplication}><input type="hidden" name="application_id" value={application.id} /><button className="ob-btn" type="submit" name="user_id" value={user.id}>Atribuir a mim</button></form>}
          {canCredit && application.status === "submitted" && <form action={setApplicationPriorityOnSheet}><input type="hidden" name="application_id" value={application.id} /><button className="ob-btn" type="submit" name="priority" value={prioritized ? "0" : "1"}>{prioritized ? "Tirar prioridade" : "Marcar prioridade"}</button></form>}
          {application.status !== "draft" && <Link className="ob-btn" href={`${tabHref("conversa")}#conversa`}><MessageSquare size={14} aria-hidden="true" />Abrir conversa</Link>}
          {storeLine && <a className="ob-btn" href={storeLine.tel}><Phone size={14} aria-hidden="true" />Ligar para a loja</a>}
        </div>
      </details>}
    </div>
    <StatusSteps status={application.status} />
    {!inReview && !waitingStore && <NextStepCard steps={operatorWorkflow.steps} closed={operatorWorkflow.closed} emptyText={operatorWorkflow.closed ? "A solicitação foi encerrada. O histórico continua disponível para auditoria." : undefined} />}
    {query.prioridade && <div className="info-banner" role="status">Prioridade atualizada.</div>}
    {erro === "prioridade" && <div className="form-error mb-4" role="alert">Não foi possível mudar a prioridade. Atualize a página e confira o status.</div>}
    {restriction && <div className="form-error mb-4" role="alert"><ShieldAlert size={14} className="mr-1 inline" /><strong>CPF na lista interna de restrição</strong> desde {formatDateTime(restriction.created_at)}: {restriction.reason}. É um aviso para a análise; a decisão continua sua. <Link className="table-link action-control" href="/operador/restricoes">Ver lista</Link></div>}
    {linkedLate.length > 0 && <div className="form-error mb-4" role="alert"><ShieldAlert size={14} className="mr-1 inline" /><strong>CPF vinculado a outro CPF da mesma pessoa com valor vencido:</strong> {linkedLate.map((link) => `${formatCpf(link.other)} (${formatCents(link.overdue)} vencido)`).join(" · ")}. É um aviso; a decisão é sua. <Link className="table-link action-control" href={`${cpfHref(customer.cpf)}#mesma-pessoa`}>Ver vínculos</Link></div>}
    {similarity?.error && <p className="ob-quiet" role="status">Sinais de cadastros parecidos indisponíveis.</p>}
    {similarityGroups.length > 0 && <aside className="info-banner" aria-label="Cadastro parecido">
      <strong>Cadastro parecido</strong><p>Confira os documentos dos cadastros indicados antes de decidir.</p>
      <ul className="flex flex-wrap gap-2">{similarityGroups.map(group => <li key={group.group_id}>
        <Link className="ob-chip" href={customerComparisonHref(group.group_id, application.id)}>{SIMILARITY_LABELS[group.reason]}</Link>
      </li>)}</ul>
    </aside>}
    {query.decidida && <div className="info-banner flex flex-wrap items-center justify-between gap-2" role="status">{waitingStore ? "Pedido enviado. A ficha fica aguardando a loja." : "Decisão registrada e enviada à loja."}{nextId && <Link href={analysisHref} className="button-primary">Analisar a próxima</Link>}</div>}
    {query.contato && <div className="info-banner" role="status">Contato de cobrança registrado.</div>}
    {query.perda && <div className="info-banner" role="status">{query.perda === "desfeita" ? "Baixa como perda desfeita. A parcela voltou à carteira normal." : "Parcela baixada como perda. A dívida continua em aberto e pode ser cobrada; um pagamento depois conta como perda recuperada."}</div>}
    {erro === "perda" && <div className="form-error mb-4" role="alert">Não foi possível baixar como perda. Informe o motivo e confira se a parcela está em aberto há 90 dias ou mais.</div>}
    {erro === "desfazer-perda" && <div className="form-error mb-4" role="alert">Não foi possível desfazer a perda. Informe o motivo e confira se a parcela ainda está em aberto.</div>}
    {query.promessa && <div className="info-banner" role="status">{query.promessa === "kept" ? "Promessa marcada como cumprida." : "Promessa cancelada."}</div>}
    {erro === "promessa" && <div className="form-error mb-4" role="alert">Não foi possível atualizar a promessa. No cancelamento, informe o motivo.</div>}
    {erro === "retirar" && <div className="form-error mb-4" role="alert">Não foi possível retirar a proposta. Informe o motivo e confira se ela ainda aguarda o cliente.</div>}
    {erro === "permissao" && <div className="form-error mb-4" role="alert">Só o financeiro ou um administrador faz esta ação.</div>}
    {query.tarefa && <div className="info-banner" role="status">Lembrete salvo. Ele aparece em <Link className="table-link" href="/operador/tarefas">Tarefas</Link> no horário marcado.</div>}
    {erro === "tarefa" && <div className="form-error" role="alert">Não foi possível salvar o lembrete. Confira o título e a data e tente de novo.</div>}
    {query.atribuida && <div className="info-banner" role="status">Atribuição atualizada.</div>}
    {query.checklist && <div className="info-banner" role="status">Checklist salvo.</div>}
    {query.nota && <div className="info-banner" role="status">Nota interna adicionada.</div>}
    {query.reaberta && <div className="info-banner" role="status">Análise reaberta. Registre a nova decisão.</div>}
    {query.documento && <div className="info-banner" role="status">Marcação do documento salva. A loja vê o aviso na solicitação.</div>}
    {["atribuir", "checklist", "nota", "reabrir", "documento"].includes(query.erro ?? "") && <div className="form-error" role="alert">Não foi possível salvar. Confira os dados e tente de novo.</div>}
    {query.erro === "entrada-uncertain" && <div className="form-error mb-4" role="alert">O Asaas pode ter recebido o pedido, mas não confirmou o resultado. Confira a autorização no Asaas antes de tentar novamente ou liberar outra forma de pagamento.</div>}
    {query.erro === "contato" && <div className="form-error mb-4" role="alert">Não foi possível registrar o contato. Em “Prometeu pagar” e “Pediu retorno”, informe uma data entre hoje e 60 dias.</div>}
    {boleto && <div className="info-banner">Boleto registrado em nome da CredMaisPay. O lembrete sai no vencimento quando os canais estiverem configurados.</div>}
    {query.contrato && <div className="info-banner" role="status">Contrato gerado com o modelo atual. O cliente aceita pelo link do cliente.</div>}
    {query.erro === "contrato" && <div className="form-error mb-4" role="alert">Não foi possível gerar o contrato (cadastre o modelo em Configurações; contratos aceitos não mudam).</div>}
    {query.acordo === "1" && <div className="info-banner" role="status">Acordo criado. As parcelas escolhidas foram substituídas pelas do acordo; o carnê do acordo é emitido automaticamente. Registre o boleto manualmente só se alguma parcela ficar sem emissão.</div>}
    {query.acordo === "cancelado" && <div className="info-banner" role="status">Acordo cancelado. As parcelas originais voltaram a valer.</div>}
    {query.erro === "acordo-cobranca" && <div className="form-error mb-4" role="alert">O acordo aguarda a conferência das parcelas e o cancelamento das cobranças anteriores.</div>}
    {query.erro === "acordo-baixa" && <div className="form-error mb-4" role="alert">Não foi possível dar baixa na parcela do acordo. Confira a data e o valor recebido: ele não pode passar da parcela com multa e juros da data.</div>}
    {query.erro === "acordo-cancelar" && <div className="form-error mb-4" role="alert">Não foi possível cancelar o acordo (informe o motivo; acordos com parcela paga não podem ser cancelados).</div>}
    {entrada && <div className="info-banner" role="status">Pix da entrada gerado. A loja também vê o código na solicitação.</div>}
    {cancelado && <div className="info-banner">Cancelamento registrado na auditoria. Boletos e cobranças abertas no Asaas foram cancelados automaticamente.</div>}
    {erro === "cancelamento" && <div className="form-error mb-4" role="alert">Não foi possível cancelar. Informe o motivo, confirme e verifique o status atual.</div>}
    {erro === "cobranca" && <div className="form-error mb-4" role="alert">A venda continua ativa. Uma cobrança do Asaas não foi cancelada e confirmada; confira o financeiro antes de tentar novamente.</div>}
    {erro === "parcela-cobranca" && <div className="form-error mb-4" role="alert">A parcela continua aberta. Confira se há cobrança aguardando confirmação, pagamento em conjunto, acordo ou débito do Pix Automático agendado ou inconclusivo.</div>}
    {erro === "nao-cancelavel" && <div className="form-error mb-4" role="alert">Esta venda não pode mais ser cancelada porque já foi entregue ou a antecipação foi enviada à loja.</div>}
    <ReversalNotice baixa={baixa} erro={erro} />
    {baixa && baixa !== "desfeita" && <div className="info-banner">Pagamento registrado manualmente. Os lembretes pendentes foram cancelados e o boleto aberto no Asaas é cancelado automaticamente.</div>}
    {erro === "baixa" && <div className="form-error mb-4" role="alert">Não foi possível registrar o pagamento. Confira a data (até hoje), se ainda está em aberto e o valor: ele não pode passar da parcela com multa e juros da data.</div>}
    {erro === "boleto" && <div className="form-error mb-4" role="alert">Não foi possível registrar o boleto. Confira o link HTTPS e se a parcela ainda não tem boleto.</div>}
    {erro === "analise" && <div className="form-error mb-4" role="alert">Não foi possível assumir a análise. Atualize a página e confira o status atual.</div>}

    {tab === "analise" && <>
    {waitingStore && <section className="detail-card sd-pending" id="pendencia" tabIndex={-1} aria-labelledby="sd-pending-title">
      <h2 id="sd-pending-title">Aguardando complemento da loja</h2>
      <p>{pendingRequest ? `Pedido enviado em ${formatDateTime(pendingRequest.created_at)}. ` : ""}A ficha volta à fila de análise quando a loja reenviar a solicitação.</p>
      {pendingRequest?.reason && <p className="sd-request-reason">{pendingRequest.reason}</p>}
      {requestedDocuments.length > 0 ? <ul className="sd-requested-documents" aria-label="Documentos solicitados">
        {requestedDocuments.map((type) => <li key={type}>{requestedLabel(type)}</li>)}
      </ul> : null}
      <Link className="ob-btn" href={`${tabHref("conversa")}#conversa`}><MessageSquare size={14} aria-hidden="true" />Acompanhar conversa</Link>
    </section>}
    <div className="sd-grid">
      <div className="sd-col">
        {company && <CompanyCreditContext company={company} representative={customer.full_name} queryRef={canCredit ? companyRef : null} />}
        <section className="detail-card sd-documents" id="documentos" tabIndex={-1} aria-labelledby="sd-documents-title">
          <h2 id="sd-documents-title">Documentos para conferência</h2>
          <p>{activeDocuments.length} {activeDocuments.length === 1 ? "arquivo ativo" : "arquivos ativos"} · extratos de {statementCount} de 3 meses{flaggedCount > 0 ? ` · ${flaggedCount} com problema` : ""}. Cada abertura é auditada.</p>
          {inReview && openedDocuments === 0 && activeDocuments.length > 0 && <p className="status-explainer">Nenhum documento desta solicitação foi aberto ainda.</p>}
          {activeDocuments.length > 0 ? <ul className="documents-list-light sd-document-list" role="list">
            {activeDocuments.map((document) => {
              const flag = flagByDocument.get(document.id);
              const before = previousVersion(document);
              const label = `${documentLabel(document.document_type)}${document.document_type === "bank_statement" && document.statement_month ? ` · ${formatStatementMonths(document)}` : ""}`;
              return <li key={document.id} className={`doc-item ${flag ? "is-flagged" : ""}`}>
                <div className="document-link">
                  <h3 className="document-link-main"><FileText size={15} aria-hidden="true" /><span>{label}</span></h3>
                  <div className="inline-actions sd-document-actions"><DocumentPreview id={document.id} mime={document.mime_type} label={label} preview={preview} /><a className="table-link action-control" href={documentSrc(document.id, document.mime_type, preview)} target="_blank" rel="noreferrer" aria-label={`Abrir em nova aba: ${label}`}>Abrir em nova aba</a></div>
                </div>
                {flag && <small className="document-flag">Problema informado à loja: {flag.issue}</small>}
                <DocumentPrecheckNote precheck={precheckOf.get(document.id)} />
                {before && <small className="document-resent">Reenviado em {formatDateTime(document.created_at)} · {before.storage_removed_at ? <span>versão anterior removida pela política de retenção</span> : <a className="table-link action-control" href={documentSrc(before.id, document.mime_type, preview)} target="_blank" rel="noreferrer" aria-label={`Ver versão anterior de ${label} em nova aba (${formatDateTime(before.created_at)})`}>Ver versão anterior</a>}</small>}
                {canCredit && <details className="boleto-details"><summary className="row-subtle-link">{flag ? "Alterar marcação" : "Marcar problema"}<span className="screen-reader-only"> em {label}</span></summary>
                  <form action={flagDocument} className="boleto-form"><input type="hidden" name="application_id" value={application.id} /><input type="hidden" name="document_id" value={document.id} />
                    <label>Problema (a loja vê)<input name="issue" maxLength={300} defaultValue={flag?.issue ?? ""} placeholder="Ex.: arquivo ilegível, cortado ou de outra pessoa" /></label>
                    <button className="button-secondary" type="submit">{flag ? "Salvar (vazio remove)" : "Marcar"}</button></form></details>}
              </li>;
            })}
          </ul> : <p className="text-xs text-muted">Nenhum documento ativo.</p>}
          {canCredit && (inReview || waitingStore) && <div className="mt-3">
            <h3 className="insights-title">Conferência de identidade</h3>
            <IdentityLinkForm applicationId={application.id} canCapture={identityCaptureAvailable} />
          </div>}
          {replacedDocuments.length > 0 && <details className="mt-3"><summary className="disclosure-button">Histórico de arquivos ({replacedDocuments.length})</summary>
            <ul className="documents-list-light sd-document-list" role="list">{replacedDocuments.map((document) => {
              const label = `${documentLabel(document.document_type)}${document.statement_month ? ` · ${formatStatementMonths(document)}` : ""}`;
              return <li key={document.id} className="sd-old-document">
                {document.storage_removed_at ? <><strong>{label} · {document.file_name}</strong><small>Arquivo removido pela política de retenção em {formatDateTime(document.storage_removed_at)}.</small></> :
                  <a className="table-link action-control" href={documentSrc(document.id, document.mime_type ?? "application/pdf", preview)} target="_blank" rel="noreferrer">{label} · {formatDateTime(document.created_at)} (nova aba)</a>}
              </li>;
            })}</ul>
          </details>}
        </section>
        <ChecklistCard applicationId={application.id} checked={(checklist?.items as string[] | undefined) ?? []} updatedAt={checklist?.updated_at ?? null} canEdit={canCredit} company={Boolean(company)} />
      </div>
      <div className="sd-col">
        {canDecide && <DecisionForm key={`${application.id}:${requestDocuments}`} requestDocuments={requestDocuments} queueReturn={query.queue_return ? queueReturn : undefined} company={company} exposure={creditExposure?.[0]} storeExposure={storeExposure?.[0]} applicationId={application.id} proposedAmount={application.proposed_sale_amount_cents} cashPrice={application.proposed_cash_price_cents} proposedEntry={application.proposed_entry_cents} proposedInstallmentCount={application.proposed_installment_count} paymentFrequency={application.proposed_payment_frequency} defaultAddonRateBps={defaultRate} maxInstallments={storeMaxInstallments(settings, store?.segment)} today={today} validDays={Number(validitySettings?.approval_valid_days ?? 7)} aiRequest={company ? null : aiRequest} />}
        {inReview && !canDecide && <section className="detail-card" id="analise" tabIndex={-1}>
          <h2>Decisão de crédito</h2>
          <p>{canCredit ? "A solicitação está com outro analista. Somente ele ou um administrador pode registrar a decisão." : "A análise de crédito é feita por analistas e administradores."}</p>
        </section>}
        {!inReview && <section className="detail-card" id="analise" tabIndex={-1}>
          <h2>{waitingStore ? "Decisão em espera" : "Análise encerrada"}</h2>
          <p>{waitingStore ? "A decisão fica disponível quando a loja reenviar a solicitação." : `Situação atual: ${APPLICATION_STATUS_LABELS[application.status] ?? application.status}.`}</p>
        </section>}
      </div>
    </div>
    <div className="sd-grid">
      <div className="sd-col">
        <NotesCard applicationId={application.id} notes={(notes ?? []).map((note) => ({ id: note.id, body: note.body, created_at: note.created_at, mine: note.author_id === user.id }))} />
        <section className="detail-card">
          <h2>Proposta da loja</h2><p>{application.sale_description || "Venda parcelada"}</p>
          <div className="detail-data-grid">
            {application.proposed_cash_price_cents != null && <>
              <Data label="Preço à vista" value={formatCents(application.proposed_cash_price_cents)} />
              <Data label="Comissão incluída" value={formatCents(application.proposed_sale_amount_cents - application.proposed_cash_price_cents)} />
            </>}
            <Data label={application.proposed_cash_price_cents != null ? "Preço no crediário antes dos juros" : "Valor da venda"} value={formatCents(application.proposed_sale_amount_cents)} />
            <Data label="Entrada" value={Number(application.proposed_entry_cents) > 0 ? formatCents(application.proposed_entry_cents) : "Sem entrada"} />
            <Data label="Parcelamento proposto" value={`${application.proposed_installment_count} × ${formatCents(application.proposed_installment_cents)} · ${frequencyLabel(application.proposed_payment_frequency)}`} />
            <Data label="Primeiro vencimento" value={formatDay(application.proposed_first_due_on)} />
            {!company && <Data label="Renda mensal informada" value={income == null ? "—" : formatCents(income)} />}
          </div>
        </section>
        <section className="detail-card">
          <h2>{company ? "Ficha do representante" : "Ficha do cliente"}</h2><p>Dados enviados pela loja {store?.name ?? ""}. A decisão é sempre manual.</p>
          <div className="detail-data-grid">
            <Data label="CPF" value={formatCpf(customer.cpf)} /><Data label="Nascimento" value={customer.birth_date ? formatDay(customer.birth_date) : "—"} />
            <Data label="Telefone" value={customer.phone ? maskPhone(customer.phone) : customer.phone} /><Data label="E-mail" value={customer.email} />
            <Data label="Endereço" value={[customer.address_line, customer.address_number ?? "s/n", customer.address_complement].filter(Boolean).join(", ")} />
            <Data label="Bairro / cidade" value={[customer.neighborhood, customer.city, customer.state].filter(Boolean).join(" · ")} />
            {!company && <Data label="Profissão" value={customer.occupation ?? "—"} />}<Data label="CEP" value={customer.postal_code ? maskCep(customer.postal_code) : "—"} />
          </div>
        </section>
        {decision && decision.id !== pendingRequest?.id && <section className="detail-card">
          <h2>Última decisão</h2><p>{DECISION_LABELS[decision.action] ?? decision.action} em {formatDateTime(decision.created_at)}.</p>
          {decision.action === "approved" && <div className="detail-data-grid mb-4">
            <Data label="Valor aprovado" value={formatCents(decision.approved_sale_amount_cents)} />
            <Data label="Entrada aprovada" value={Number(decision.approved_entry_cents) > 0 ? formatCents(decision.approved_entry_cents) : "Sem entrada"} />
            <Data label="Frequência" value={frequencyLabel(decision.approved_payment_frequency ?? application.proposed_payment_frequency)} />
            <Data label="Acréscimo por parcela" value={`${(decision.approved_addon_rate_bps / 100).toFixed(2).replace(".", ",")}%`} />
            <Data label="Parcelamento" value={formatInstallmentBreakdown(decision.approved_installment_count, decision.approved_total_installments_cents, formatCents)} />
            <Data label="Total das parcelas" value={formatCents(decision.approved_total_installments_cents)} />
            <Data label="Validade" value={formatDay(decision.valid_until)} />
          </div>}
          {decision.action === "approved" && <p className="status-explainer !mt-0 mb-2">Em relação à proposta: valor {Number(decision.approved_sale_amount_cents) === Number(application.proposed_sale_amount_cents) ? "igual" : `${formatCents(Number(decision.approved_sale_amount_cents))} (proposta ${formatCents(Number(application.proposed_sale_amount_cents))})`} · entrada {Number(decision.approved_entry_cents) === Number(application.proposed_entry_cents) ? "igual" : `${formatCents(Number(decision.approved_entry_cents))} (proposta ${formatCents(Number(application.proposed_entry_cents))})`} · parcelas {decision.approved_installment_count === application.proposed_installment_count ? "iguais" : `${decision.approved_installment_count}x (proposta ${application.proposed_installment_count}x)`}.</p>}
          <div className="decision-reason">{decision.reason || (decision.action === "approved" ? "Proposta aprovada." : "Sem observação adicional.")}</div>
          {sale && <Link href={`/crediario/carnes/${sale.id}`} className="button-secondary mt-3"><ReceiptText size={14} /> Abrir carnê da venda</Link>}
        </section>}
      </div>
      <aside className="sd-col">
        {!company && ["submitted", "in_review", "needs_information"].includes(application.status) && <AnalysisInsights commitment={commitment as Commitment | null} signals={(signals ?? []) as Signal[]} />}
        {!company && <AiReviewCard review={aiReview as AiReview | null} prechecks={precheckLines} />}
        {!company && <CapacityCard client={client} applicationId={application.id} canCredit={canCredit} back="detalhe" notice={query.capacidade} />}
        {!company && <BureauCard client={client} applicationId={application.id} canCredit={canCredit} back="detalhe" notice={query.bureau} />}
        <FieldAgentNote client={client} applicationId={application.id} />
        {["approved", "sale_completed"].includes(application.status) && <VerificationCard applicationId={application.id} rows={(verifications ?? []) as VerificationRow[]} canSend={false} query={{}} />}
        {["submitted", "in_review"].includes(application.status) && <AssignmentCard applicationId={application.id} assignedToMe={assignment?.user_id === user.id} assignedToOther={Boolean(assignment && assignment.user_id !== user.id)} assignedAt={assignment?.assigned_at ?? null} canEdit={canCredit} userId={user.id} />}
        {application.status === "rejected" && canCredit && <ReopenCard applicationId={application.id} />}
        {["draft", "submitted", "in_review", "needs_information", "approved"].includes(application.status) && <section className="detail-card">
          <CancelForm action={cancelApplication} hidden={{ application_id: application.id }} summary="Cancelar solicitação" warning="Encerra a solicitação sem decisão de crédito (ex.: cliente desistiu). Fica registrado com o motivo." button="Cancelar solicitação" reasons={["Cliente desistiu da compra", "Loja pediu o cancelamento", "Solicitação duplicada", "Dados enviados com erro", "Outro motivo"]} />
        </section>}
      </aside>
    </div>
    </>}

    {tab === "venda" && sale && <>
      {ledger}
      <div className="sd-grid">
        <div className="sd-col">
        {sale && <section className="detail-card" id="venda">
          <h2>Parcelas e boletos</h2><p>Os boletos são emitidos em nome da CredMaisPay e o carnê sai automaticamente depois do aceite do contrato. Registre aqui o link e a linha digitável só se a emissão estiver pendente ou tiver falhado.</p>
          <div className="overflow-x-auto"><table className="installment-table min-w-[760px]"><thead><tr><th>Parcela</th><th>Vencimento</th><th>Valor</th><th>Situação</th><th>Boleto</th><th>Pagamento</th></tr></thead><tbody>
            {(installments ?? []).map((item) => {
              const display = installmentDisplay(item.status, item.due_on, today);
              const href = typeof item.boleto_url === "string" && item.boleto_url.startsWith("https://") ? item.boleto_url : null;
              return <tr key={item.id}>
                <td>{item.installment_number}/{sale.installment_count}</td>
                <td>{formatDay(item.due_on)}</td>
                <td className="font-bold">{formatCents(item.amount_cents)}</td>
                <td>{item.agreement_id ? <span className="status-pill status-review">Renegociada</span> : <span className={`status-pill ${display.tone}`}>{display.label}</span>}{item.written_off_at && <span className="status-pill status-declined ml-1" title={`Em ${formatDateTime(item.written_off_at)}`}>baixada como perda</span>}</td>
                <td>{href ? <><a className="table-link action-control" href={href} target="_blank" rel="noreferrer">Abrir boleto</a>{canFinance && !["paid", "cancelled"].includes(item.status) && <AsaasBoletoForm kind="installment" id={item.id} reissue />}</> : item.status === "scheduled" ? <>{canFinance && <AsaasBoletoForm kind="installment" id={item.id} />}<ModalAction label="Registrar boleto" title="Registrar boleto"><form action={registerInstallmentBoleto} className="boleto-form"><input type="hidden" name="installment_id" value={item.id} /><input type="hidden" name="return_to" value={`/operador/solicitacoes/${application.id}`} /><label>Link HTTPS do boleto<input name="boleto_url" type="url" pattern="https://.*" placeholder="https://..." required /></label><label>Linha digitável (opcional)<input name="digitable_line" maxLength={120} inputMode="numeric" /></label><button className="button-primary !min-h-9" type="submit">Salvar boleto</button></form></ModalAction></> : <span className="text-muted">—</span>}</td>
                <td>{item.status === "paid" ? <div className="grid gap-1"><span className="text-muted">Pago{item.paid_method === "manual" ? " (baixa manual)" : ""}</span>{canFinance && item.paid_method === "manual" && sale.status !== "cancelled" && <ReversePaymentForm kind="installment" id={item.id} returnTo={`/operador/solicitacoes/${application.id}`} />}</div> : item.status === "cancelled" ? <span className="text-muted">Cancelada</span> : <div className="grid gap-1"><ManualPaymentForm kind="installment" id={item.id} returnTo={`/operador/solicitacoes/${application.id}`} today={today} title={`Parcela ${item.installment_number}/${sale.installment_count} · ${formatCents(Number(item.amount_cents))}`} /><CancelForm action={cancelInstallment} hidden={{ installment_id: item.id, application_id: application.id }} summary="Cancelar parcela" warning="A parcela deixa de ser cobrada e seus lembretes são cancelados e o boleto aberto no Asaas é cancelado automaticamente." button="Cancelar parcela" />{canFinance && !item.written_off_at && item.due_on <= writeOffCutoff && <CancelForm action={writeOffInstallment} hidden={{ installment_id: item.id, return_to: `/operador/solicitacoes/${application.id}` }} summary="Baixar como perda" warning="Marca contábil para parcela vencida há 90 dias ou mais. A dívida não é perdoada: continua em aberto e pode ser cobrada." button="Baixar como perda" />}{canFinance && item.written_off_at && <ConfirmAction action={reverseWriteOff} hidden={{ installment_id: item.id, return_to: `/operador/solicitacoes/${application.id}` }} label="Desfazer perda" warning="Tira a marca contábil de perda (ex.: baixa feita por engano). A parcela continua em aberto na cobrança." confirmLabel="Confirmo desfazer a perda"><label>Motivo (obrigatório)<input name="reason" required minLength={3} maxLength={300} /></label></ConfirmAction>}</div>}</td>
              </tr>;
            })}
          </tbody></table></div>
          {sale.status === "active" && canFinance && !agreement && openInstallments.length > 0 && <div className="mt-4 border-t border-line pt-3" id="acordo"><AgreementForm saleId={sale.id} applicationId={application.id} installments={openInstallments} policy={policy} today={today} maxFirstDue={addDays(today, 90)} /></div>}
          {sale.status === "active" && cancelBlocker && <p className="status-explainer mt-4">{CANCEL_BLOCKED[String(cancelBlocker)] ?? "Esta venda não pode mais ser cancelada."}</p>}{sale.status === "active" && !cancelBlocker && <div className="mt-4 border-t border-line pt-3"><CancelForm action={cancelSale} hidden={{ sale_id: sale.id, application_id: application.id }} summary="Cancelar venda" warning="Cancela as parcelas em aberto, os lembretes e a entrada pendente. Parcelas já pagas são mantidas. Boletos e cobranças abertas no Asaas são cancelados automaticamente." button="Cancelar venda" reasons={SALE_CANCEL_REASONS} preview={<SaleCancellationEffect preview={cancellationPreview as SaleCancellationPreview | null} />} /></div>}
          {sale.status === "cancelled" && <p className="decision-reason mt-3">Venda cancelada.</p>}
        </section>}
        {sale && agreement && <div id="acordo" className="scroll-mt-24"><AgreementCard agreement={agreement} area="operator" applicationId={application.id} today={today} policy={policy} canManage={canFinance} payoutModel={sale.payout_model} /></div>}
        {sale && (payoffs ?? []).length > 0 && <section className="detail-card">
          <h2>Quitação antecipada (Pix do cliente)</h2>
          <p className="status-explainer">O cliente gera no app. As parcelas futuras saem sem o acréscimo; a antecipação da loja não muda.</p>
          <ul className="mt-2 space-y-1 text-sm">{(payoffs ?? []).map((payoff) => <li key={payoff.id}>
            {formatDateTime(payoff.created_at)} · {formatCents(Number(payoff.amount_cents))} (desconto {formatCents(Number(payoff.discount_cents))} sobre {formatCents(Number(payoff.original_cents))}) · {payoff.installment_ids.length} parcela(s) · {payoff.status === "paid" ? `paga em ${formatDateTime(payoff.paid_at!)} (${formatCents(Number(payoff.paid_amount_cents))})` : payoff.status === "replaced" ? "substituída" : `aberta, vale até ${formatDateTime(payoff.charge_expires_at)}`}
          </li>)}</ul>
        </section>}
        </div>
        <aside className="sd-col">
        {canFinance && sale?.payout_model === "advance" && <section className="detail-card" aria-labelledby="sale-payout-title">
          <h2 id="sale-payout-title">Repasse desta venda</h2>
          {advanceError && <p className="panel-error" role="alert">Não foi possível consultar a referência da transferência.</p>}
          <div className="inline-actions">
            <Link className="button-secondary" href={`/operador/repasses?${new URLSearchParams({ loja: application.store_id, q: application.protocol })}#historico`}>Ver repasse no histórico</Link>
            {advance?.provider_transfer_id && <Link className="button-secondary" href={`/operador/conciliacao?${new URLSearchParams({ historico: "1", tipo: "payout_event", ref: advance.provider_transfer_id })}`}>Buscar conferências da transferência</Link>}
          </div>
        </section>}
        {sale && <div id="entrada"><EntryChargeCard sale={sale as EntrySale} applicationId={application.id} error={erro} manual={{ returnTo: `/operador/solicitacoes/${application.id}`, today, canReverse: canFinance && sale.status !== "cancelled" }} automatic={automatic} /></div>}
        {sale && sale.status !== "cancelled" && <PortalLinkCard saleId={sale.id} customerPhone={customer.phone} active={portalLink ? { createdAt: portalLink.created_at, lastViewedAt: portalLink.last_viewed_at, views: portalLink.view_count } : null} />}
        {sale && <ContractCard contract={contractRow as SaleContract | null} area="operator" saleId={sale.id} applicationId={application.id} canManage={canFinance} />}
        {sale && <SignatureCard client={client} saleId={sale.id} storeId={application.store_id} customerName={customer.full_name} canSign={false} />}
        </aside>
      </div>
    </>}

    {tab === "cobranca" && sale && <>
      {ledger}
      <div className="sd-grid">
        <div className="sd-col">
        {sale && <section className="detail-card" id="cobranca">
          <h2>Cobrança: histórico de contatos</h2><p>Ligações, mensagens e promessas de pagamento registradas pela equipe. A loja não vê este histórico.</p>
          {query.cobranca === "enviada" && <p className="info-banner" role="status">Cobrança enviada por {query.via}.</p>}
          {query.cobranca === "falhou" && <p className="form-error" role="alert">Não foi enviada: {query.motivo}.</p>}
          {query.proposta === "retirada" && <p className="info-banner" role="status">Proposta retirada. O cliente não pode mais aceitá-la.</p>}
          {query.proposta && query.proposta !== "retirada" && <p className="info-banner" role="status">Proposta enviada ao cliente (app, WhatsApp e e-mail). Quando ele aceitar, você recebe um aviso e confirma aqui.</p>}
          {query.erro === "proposta" && <p className="form-error" role="alert">Não foi possível criar o acordo da proposta (confira se as parcelas ainda estão em aberto e se não há outro acordo ativo).</p>}
          {(proposals ?? []).filter((row) => ["pending", "accepted"].includes(row.status)).map((row) => <div key={row.id} className="status-explainer">
            Proposta {row.status === "accepted" ? <strong>aceita pelo cliente</strong> : "aguardando o cliente"}: {row.entry_cents > 0 ? `entrada ${formatCents(Number(row.entry_cents))} + ` : ""}{row.installment_count}x {formatCents(Number(row.part_cents))} · total {formatCents(Number(row.total_cents))} · 1ª em {formatDay(row.first_due_on)}
            {row.status === "pending" && canFinance && <div className="mt-1"><ConfirmAction action={withdrawAgreementProposal} hidden={{ id: row.id, return_to: `/operador/solicitacoes/${application.id}` }} label="Retirar proposta" warning="O cliente não consegue mais aceitar esta proposta. Fica registrado na auditoria." confirmLabel="Confirmo a retirada da proposta"><label>Motivo (obrigatório)<input name="reason" required minLength={3} maxLength={300} /></label></ConfirmAction></div>}
            {row.status === "accepted" && <form action={confirmAgreementProposal} className="mt-1"><input type="hidden" name="id" value={row.id} /><input type="hidden" name="back" value={`/operador/solicitacoes/${application.id}`} /><button className="button-primary" type="submit">Criar o acordo aceito</button></form>}
          </div>)}
          {sale.status === "active" && <form action={sendCollectionNow} className="inline-actions mb-3">
            <input type="hidden" name="sale_id" value={sale.id} /><input type="hidden" name="return_to" value={`/operador/solicitacoes/${application.id}#cobranca`} />
            <button className="button-primary" type="submit" name="channel" value="whatsapp">Cobrar agora no WhatsApp</button>
            <button className="button-secondary" type="submit" name="channel" value="email">Cobrar por e-mail</button>
            {canFinance && <>
              <a className="button-secondary" href={`/operador/cobranca/carta?venda=${sale.id}`}>Carta (PDF)</a>
              <a className="button-secondary" href={`/operador/cobranca/carta?venda=${sale.id}&tipo=notificacao`}>Notificação extrajudicial</a>
            </>}
          </form>}
          {sale.status === "active" && <form action={notifyStoreAboutLateCustomer} className="mb-3"><input type="hidden" name="application_id" value={application.id} /><button className="table-link" type="submit">Avisar a loja sobre o atraso (mensagem na conversa)</button></form>}
          {canFinance && <div className="mb-3"><CollectionContactForm saleId={sale.id} returnTo={`/operador/solicitacoes/${application.id}`} today={today} /></div>}
          <CollectionHistory contacts={contacts} canManage={canFinance} returnTo={`/operador/solicitacoes/${application.id}`} />
        </section>}
        </div>
        <aside className="sd-col">
        <TaskQuickAdd applicationId={application.id} saleId={sale?.id} back={`/operador/solicitacoes/${application.id}?aba=cobranca`} />
        </aside>
      </div>
    </>}

    {tab === "conversa" && <div className="sd-grid">
      <div className="sd-col">
        {application.status !== "draft" && <ApplicationChat applicationId={application.id} messages={(messageRows ?? []) as ApplicationMessage[]} side="operator" back={`/operador/solicitacoes/${application.id}`} error={erro === "mensagem"} replies={replies ?? []} replyVars={{ nome: customer.full_name, loja: store?.name, protocolo: application.protocol }} filesAllowed={canCredit} />}
        {application.status === "draft" && <section className="detail-card" id="conversa"><h2>Conversa com a loja</h2><p className="status-explainer">A conversa abre quando a loja envia a solicitação.</p></section>}
      </div>
      <aside className="sd-col">
        <Link href={`/operador/suporte?solicitacao=${application.id}#novo`} className="button-secondary"><LifeBuoy size={14} /> Abrir chamado com a loja sobre esta solicitação</Link>
        {store && <Link href={`/operador/lojas/${store.id}`} className="panel-more !border-0">Ver cadastro da loja {store.name}</Link>}
        <TaskQuickAdd applicationId={application.id} saleId={sale?.id} back={`/operador/solicitacoes/${application.id}?aba=conversa`} />
      </aside>
    </div>}

    {tab === "historico" && <div className="sd-grid is-even">
      <div className="sd-col">
        <section className="detail-card" id="historico">
          <h2>Histórico de atividade</h2><p>Eventos da solicitação para auditoria.</p>
          {(audit ?? []).length === 0 && <p className="text-xs text-muted">Nenhum evento registrado.</p>}
          <ol className="timeline">{(audit ?? []).map((event) => <li key={event.id}><strong>{AUDIT_EVENT_LABELS[event.event_type] ?? event.event_type}</strong><small>{formatDateTime(event.created_at)}</small></li>)}</ol>
          {(decisions ?? []).length > 1 && <details className="mt-3"><summary className="cursor-pointer text-[11px] font-semibold text-muted disclosure-button">Decisões anteriores</summary>
            <ol className="timeline mt-2">{decisions!.slice(1).map((item) => <li key={item.id}><strong>{DECISION_LABELS[item.action] ?? item.action}</strong>{item.reason && <span>{item.reason}</span>}<small>{formatDateTime(item.created_at)}</small></li>)}</ol>
          </details>}
        </section>
      </div>
      <aside className="sd-col">
        <section className="detail-card">
          <h2>Acessos aos documentos</h2><p>Quem abriu cada documento desta solicitação (últimos 200).</p>
          {((documentAccess ?? []) as { accessed_at: string; document_type: string | null; actor: string }[]).length === 0 ? <p className="text-xs text-muted">Nenhum acesso registrado.</p>
            : <ol className="timeline">{((documentAccess ?? []) as { accessed_at: string; document_type: string | null; actor: string }[]).map((row, index) => <li key={`${row.accessed_at}-${index}`}><strong>{row.document_type ? DOCUMENT_LABELS[row.document_type] ?? row.document_type : "Documento"}</strong><span>{row.actor}</span><small>{formatDateTime(row.accessed_at)}</small></li>)}</ol>}
        </section>
      </aside>
    </div>}
  </DetailNavigation>;
}

function Data({ label, value }: { label: string; value: string }) {
  return <div className="data-item"><small>{label}</small><strong>{value || "—"}</strong></div>;
}
