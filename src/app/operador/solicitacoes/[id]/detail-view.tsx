import { sealDocument } from "@/lib/security/document-ref.mjs";
import { type SimilarityReason } from "@/lib/operator/customer-similarity";
import { notFound } from "next/navigation";
import { loadOperatorApplication, type OperatorApplicationDetailQuery } from "@/lib/operator/load-application";
import { COMPANY_REPRESENTATION_LABEL, type ApprovalCompany } from "@/components/operator/company-approval";
import { queueReturnHref } from "@/app/operador/queue-context";
import { addDays } from "@/lib/ui/dates";
import { isPreviewMode } from "@/lib/preview/client";
import { type CollectionContact } from "@/components/billing/collection-contact";
import { requireOperator } from "@/lib/operator/context";
import { contactLinks } from "@/lib/operator/service-rules.mjs";
import { type AiReview } from "@/components/operator/ai-review-card";
import { type DocumentPrecheck } from "@/components/document-precheck-note";
import { aiRequestDraft } from "@/lib/ai/findings";
import { operatorApplicationWorkflow } from "@/lib/workflow/operator-application";
import { DOCUMENT_LABELS, formatCents, formatStatementMonths } from "@/lib/ui/labels";
import type { SupabaseClient } from "@supabase/supabase-js";

export const DECISION_LABELS: Record<string, string> = {
  approved: "Aprovada",
  rejected: "Recusada",
  needs_information: "Pedido de informações",
};

export const REQUESTED_DOCUMENT_LABELS: Record<string, string> = {
  ...DOCUMENT_LABELS,
  bank_statement: "Extratos bancários",
  income: "Comprovante de renda",
  other: "Outro documento",
};

export function Data({ label, value }: { label: string; value: string }) {
  return (
    <div className="data-item">
      <small>{label}</small>
      <strong>{value || "—"}</strong>
    </div>
  );
}

export async function loadDetailView({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<OperatorApplicationDetailQuery>;
}) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [context, preview] = await Promise.all([requireOperator(), isPreviewMode()]);
  const { client, user } = context;
  const data = await loadOperatorApplication(context, id, searchParams);
  if (!data) notFound();
  const {
    application,
    query,
    customer,
    store,
    documents,
    decisions,
    sale,
    commitment,
    signals,
    openedDocuments,
    assignment,
    checklist,
    notes,
    flags,
    nextRows,
    aiReview,
    similarity,
    precheckRows,
    verifications,
    canCredit,
    canFinance,
    hasAdvance,
    tabs,
    tab,
    inReview,
    waitingStore,
    canDecide,
    today,
    installments,
    automatic,
    contractRow,
    contractError,
    payoffs,
    proposals,
    portalLink,
    restriction,
    contactRows,
    advance,
    advanceError,
    linkedLate,
    creditExposure,
    storeExposure,
    cancellationPreview,
    cancelBlocker,
    settings,
    replies,
    messageRows,
    audit,
    documentAccess,
    agreement,
    policy,
    secondReview,
    secondReviewError,
  } = data;
  const modeResult = canCredit ? await (client as unknown as SupabaseClient).rpc("operator_credit_mode") : { data: null };
  const singleMode = Boolean((modeResult.data as { single?: boolean } | null)?.single);
  const decision = decisions?.[0];
  const { erro, boleto, baixa, cancelado, entrada } = query;
  const queueReturn = queueReturnHref(query.queue_return);
  const company = application.buyer_company as ApprovalCompany | null;
  const companyRef = company && canCredit ? sealDocument(company.cnpj) : null;
  const documentLabel = (type: string) =>
    company && type === "other_income" ? COMPANY_REPRESENTATION_LABEL : (DOCUMENT_LABELS[type] ?? type);
  const requestedLabel = (type: string) =>
    company && (type === "income" || type === "other_income") ? COMPANY_REPRESENTATION_LABEL : (REQUESTED_DOCUMENT_LABELS[type] ?? type);
  const analysisHref = `/operador/analise?queue_return=${encodeURIComponent(queueReturn)}`;
  const openInstallments = (installments ?? [])
    .filter((item) => item.status !== "paid" && item.status !== "cancelled")
    .map((item) => ({ id: item.id, number: item.installment_number, dueOn: item.due_on, amountCents: Number(item.amount_cents) }));
  const contacts = (contactRows ?? []) as CollectionContact[];
  const writeOffCutoff = addDays(today, -90);
  const similarityGroups = Array.isArray(similarity?.data) ? (similarity.data as { group_id: string; reason: SimilarityReason }[]) : [];
  const flagByDocument = new Map((flags ?? []).map((row) => [row.document_id, row]));
  const precheckOf = new Map(((precheckRows ?? []) as DocumentPrecheck[]).map((row) => [row.document_id, row]));
  const nextId = nextRows?.[0]?.id;
  // Re-sent documents: an active file that replaced an older version of the same type (and month).
  const previousVersion = (document: { id: string; document_type: string; statement_month: string | null; created_at: string }) =>
    (documents ?? [])
      .filter(
        (other) =>
          !other.active &&
          other.document_type === document.document_type &&
          (document.document_type !== "bank_statement" || other.statement_month === document.statement_month) &&
          other.created_at < document.created_at,
      )
      .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  const documentOrder = Object.keys(DOCUMENT_LABELS);
  const documentRank = (type: string) => (documentOrder.includes(type) ? documentOrder.indexOf(type) : documentOrder.length);
  const activeDocuments = (documents ?? [])
    .filter((document) => document.active && !document.storage_removed_at)
    .sort(
      (a, b) =>
        Number(flagByDocument.has(b.id)) - Number(flagByDocument.has(a.id)) ||
        documentRank(a.document_type) - documentRank(b.document_type) ||
        (b.statement_month ?? "").localeCompare(a.statement_month ?? ""),
    );
  // AI findings next to the documents, and the "Pedir o que a IA apontou" draft (the analyst edits and sends).
  const strings = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);
  const precheckLines = activeDocuments.flatMap((document) => {
    const row = precheckOf.get(document.id);
    return row
      ? [
          {
            type: document.document_type,
            label: `${documentLabel(document.document_type)}${document.statement_month ? ` · ${formatStatementMonths(document)}` : ""}`,
            status: row.status,
            summary: row.summary,
            findings: strings(row.findings),
          },
        ]
      : [];
  });
  const aiRequest = aiRequestDraft(
    strings((aiReview as AiReview | null)?.document_findings),
    precheckLines.filter((line) => line.status === "attention"),
  );
  const replacedDocuments = (documents ?? []).filter((document) => !document.active || document.storage_removed_at);
  const statementCount = activeDocuments.reduce(
    (total, document) =>
      total +
      (document.document_type === "bank_statement" && document.statement_month ? 1 + document.additional_statement_months.length : 0),
    0,
  );
  const flaggedCount = activeDocuments.filter((document) => flagByDocument.has(document.id)).length;
  const identityCaptureAvailable = activeDocuments.some(
    (document) => document.document_type === "identity" && ["image/jpeg", "image/png"].includes(document.mime_type),
  );
  const receivedAt = application.submitted_at ?? application.created_at;
  const income = customer.monthly_income_cents as number | null;
  const defaultRate =
    application.proposed_payment_frequency === "weekly"
      ? (settings?.default_weekly_rate_bps ?? 999)
      : application.proposed_payment_frequency === "fortnightly"
        ? (settings?.default_fortnightly_rate_bps ?? 899)
        : (settings?.default_addon_rate_bps ?? 1299);

  const prioritized = application.operator_priority;
  const storeLine = contactLinks(store?.whatsapp ?? store?.phone, "", "Olá! Aqui é a CredCompras, sobre uma solicitação da sua loja.");
  // Carnê totals for the sheet (installments replaced by an agreement are counted in the agreement).
  const liveInstallments = (installments ?? []).filter((item) => item.status !== "cancelled" && !item.agreement_id);
  const paidCents = liveInstallments.filter((item) => item.status === "paid").reduce((sum, item) => sum + Number(item.amount_cents), 0);
  const openCents = liveInstallments.filter((item) => item.status !== "paid").reduce((sum, item) => sum + Number(item.amount_cents), 0);
  const lateItems = liveInstallments.filter((item) => item.status !== "paid" && item.due_on < today);
  const lateCents = lateItems.reduce((sum, item) => sum + Number(item.amount_cents), 0);
  const workflow = operatorApplicationWorkflow({
    status: application.status,
    hasSale: Boolean(sale),
    discarded: Boolean(application.discarded_at),
    contractStatus: contractRow?.status ?? null,
    entryCents: Number(sale?.entry_cents ?? 0),
    entryStatus: sale?.entry_status ?? "not_required",
    openInstallments: liveInstallments.filter((item) => item.status !== "paid").length,
    assignedTo: assignment ? (assignment.user_id === user.id ? "me" : "other") : "none",
    canCredit,
    singleMode,
    canDecide,
  });
  const pendingRequest = waitingStore ? (decisions ?? []).find((item) => item.action === "needs_information") : undefined;
  const requestedDocuments: string[] = pendingRequest?.requested_documents ?? [];
  const requestDocuments = canDecide && query.pedir === "documentos";
  const detailPath = `/operador/solicitacoes/${application.id}`;
  const queueContext = query.queue_return ? `&queue_return=${encodeURIComponent(queueReturn)}` : "";
  const tabHref = (name: string) => `${detailPath}?aba=${name}${queueContext}`;
  const analysisAnchor = (anchor: string) => `${tab === "analise" ? "" : tabHref("analise")}#${anchor}`;
  const operatorWorkflow = {
    ...workflow,
    steps: workflow.steps.map((step) => {
      if (!step.href) return step;
      const href = new URL(step.href, `http://local${tabHref("analise")}`);
      if (query.queue_return) href.searchParams.set("queue_return", queueReturn);
      return { ...step, href: `${href.pathname}${href.search}${href.hash}` };
    }),
  };
  const sequenceHref = `/operador/analise?id=${application.id}&queue_return=${encodeURIComponent(queueReturn)}`;
  const ledger = (
    <ul className="sd-ledger" aria-label="Situação do carnê">
      <li>
        <small>Pago</small>
        <b>{formatCents(paidCents)}</b>
      </li>
      <li>
        <small>Em aberto</small>
        <b>{formatCents(openCents)}</b>
      </li>
      <li className={lateCents > 0 ? "is-bad" : ""}>
        <small>Em atraso</small>
        <b>{formatCents(lateCents)}</b>
        <em>{lateItems.length} parcela(s)</em>
      </li>
    </ul>
  );
  return {
    params,
    searchParams,
    id,
    context,
    preview,
    client,
    user,
    data,
    application,
    query,
    customer,
    store,
    documents,
    decisions,
    sale,
    commitment,
    signals,
    openedDocuments,
    assignment,
    checklist,
    notes,
    flags,
    nextRows,
    aiReview,
    similarity,
    precheckRows,
    verifications,
    canCredit,
    canFinance,
    hasAdvance,
    tabs,
    tab,
    inReview,
    waitingStore,
    canDecide,
    today,
    installments,
    automatic,
    contractRow,
    contractError,
    payoffs,
    proposals,
    portalLink,
    restriction,
    contactRows,
    advance,
    advanceError,
    linkedLate,
    creditExposure,
    storeExposure,
    cancellationPreview,
    cancelBlocker,
    settings,
    replies,
    messageRows,
    audit,
    documentAccess,
    agreement,
    policy,
    secondReview,
    secondReviewError,
    decision,
    erro,
    boleto,
    baixa,
    cancelado,
    entrada,
    queueReturn,
    company,
    companyRef,
    documentLabel,
    requestedLabel,
    analysisHref,
    openInstallments,
    contacts,
    writeOffCutoff,
    similarityGroups,
    flagByDocument,
    precheckOf,
    nextId,
    previousVersion,
    documentOrder,
    documentRank,
    activeDocuments,
    strings,
    precheckLines,
    aiRequest,
    replacedDocuments,
    statementCount,
    flaggedCount,
    identityCaptureAvailable,
    receivedAt,
    income,
    defaultRate,
    prioritized,
    storeLine,
    liveInstallments,
    paidCents,
    openCents,
    lateItems,
    lateCents,
    workflow,
    pendingRequest,
    requestedDocuments,
    requestDocuments,
    detailPath,
    queueContext,
    tabHref,
    analysisAnchor,
    operatorWorkflow,
    sequenceHref,
    ledger,
  };
}

export type DetailView = Awaited<ReturnType<typeof loadDetailView>>;
