import { sealDocument } from "@/lib/security/document-ref.mjs";
import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { queueReturnHref, queueReturnLabel } from "@/app/operador/queue-context";
import type { Commitment } from "@/lib/operator/analysis-insights";
import { CHECKLIST_ITEMS, COMPANY_CHECKLIST_ITEMS } from "@/lib/operator/analysis-checklist";
import { COMPANY_REPRESENTATION_LABEL, type ApprovalCompany } from "@/lib/operator/company-approval";
import { type AnalysisDocument } from "./operator-document-viewer";
import { aiRequestDraft } from "@/lib/ai/findings";
import { AdminAlert, AdminHeading, AdminScreen } from "@/components/operator/admin-ui";
import { requireOperator } from "@/lib/operator/context";
import { loadCpfLinks } from "@/lib/operator/customers";
import { operatorCan } from "@/lib/operator/permissions";
import { selectByIds } from "@/lib/queries/batch";
import { DOCUMENT_LABELS, formatStatementMonths, todayInBrazil } from "@/lib/ui/labels";
import { nextAnalysis, parseSeen } from "@/lib/operator/analysis-next";

export const clock = () => Date.now();

export const VIEWER_WINDOW_MS = 3 * 60_000;

export const DOCUMENT_GROUP: Record<string, string> = {
  identity: "identity",
  address: "address",
  bank_statement: "bank_statement",
  payslip: "income",
  other_income: "income",
};

export type AnalysisAiReview = {
  recommendation: string;
  summary: string;
  points: unknown;
  auto_result: string | null;
  documents_ok?: boolean;
  document_findings?: unknown;
};

export async function loadAnalysisView({
  searchParams,
}: {
  searchParams: Promise<{
    id?: string;
    feito?: string;
    bureau?: string;
    capacidade?: string;
    queue_return?: string;
    limite?: string;
    seen?: string;
    erro?: string;
    restricao?: string;
  }>;
}) {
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
  const { data: queueRows, error: queueError } = await raw
    .from("applications")
    .select("id, status, customer_waiting, submitted_at, operator_priority")
    .in("status", ["in_review", "submitted"])
    .order("status")
    .order("operator_priority", { ascending: false, nullsFirst: false })
    .order("customer_waiting", { ascending: false })
    .order("submitted_at")
    .order("id")
    .limit(300);
  const queue = (queueRows ?? []) as {
    id: string;
    status: string;
    customer_waiting: boolean;
    submitted_at: string | null;
    operator_priority: boolean | null;
  }[];
  const requested = params.id && /^[0-9a-f-]{36}$/i.test(params.id) ? params.id : null;
  const { data: assignments, error: assignmentError } = await selectByIds<{ application_id: string; user_id: string }>(
    client,
    "application_assignments",
    "application_id, user_id",
    requested ? [...queue.map((row) => row.id), requested] : queue.map((row) => row.id),
    "application_id",
  );
  if (queueError || assignmentError)
    return {
      early: (
        <AdminScreen width="readable">
          <AdminHeading
            eyebrow="Análise de crédito"
            title="Fila indisponível"
            description="Não foi possível conferir a fila e os responsáveis por cada solicitação."
          />
          <AdminAlert tone="danger">Atualize a página. Se o problema continuar, consulte a fila principal.</AdminAlert>
          <Link className="a2-button is-secondary" href={queueReturn}>
            {returnLabel}
          </Link>
        </AdminScreen>
      ),
    };
  const assignee = new Map(assignments.map((row) => [row.application_id, row.user_id]));
  const rank = (row: { status: string; customer_waiting: boolean; operator_priority: boolean | null }) =>
    row.status === "in_review" ? 0 : row.operator_priority ? 1 : row.customer_waiting ? 2 : 3;
  const ordered = queue
    .filter((row) => !assignee.has(row.id) || assignee.get(row.id) === user.id)
    .sort((a, b) => rank(a) - rank(b) || String(a.submitted_at).localeCompare(String(b.submitted_at)));
  const currentId = requested ?? (params.feito ? (ordered.find((row) => row.id !== params.feito)?.id ?? null) : (ordered[0]?.id ?? null));
  const next = nextAnalysis(ordered, currentId, params.feito, parseSeen(params.seen));
  const nextHref = next.id ? `/operador/analise?id=${next.id}&seen=${next.seen.join(",")}&${queueContext}` : null;

  if (!currentId) {
    const startHref = ordered[0] ? `/operador/analise?id=${ordered[0].id}&${queueContext}` : queueReturn;
    return {
      early: (
        <AdminScreen>
          <header className="screen-head">
            <div className="titles">
              <h1>Analisar em modo sequência</h1>
              <div className="lede">
                Uma ficha por vez: fatos à esquerda, documento no meio, decisão à direita. Depois de decidir, a próxima abre sozinha.
              </div>
            </div>
          </header>
          <div className="card card-pad" style={{ maxWidth: 640 }}>
            <h2 className="section-title">{ordered.length} fichas esperando</h2>
            <p className="muted" style={{ margin: "6px 0 16px" }}>
              A sequência começa por quem está esperando na loja. As teclas <span className="kbd">A</span>, <span className="kbd">I</span> e{" "}
              <span className="kbd">R</span> só selecionam a decisão — a confirmação é sempre um clique seu.
            </p>
            <Link className="btn btn-primary btn-lg" href={startHref}>
              <span aria-hidden="true">♢</span>Começar a analisar
            </Link>
          </div>
        </AdminScreen>
      ),
    };
  }

  const { data: application } = await client
    .from("applications")
    .select(
      "id, protocol, status, store_id, customer_id, customer_waiting, submitted_at, created_at, origin, proposed_sale_amount_cents, proposed_cash_price_cents, proposed_entry_cents, proposed_installment_count, proposed_installment_cents, proposed_payment_frequency, proposed_first_due_on, buyer_company, sale_description, store_notes",
    )
    .eq("id", currentId)
    .maybeSingle();
  if (!application)
    return {
      early: (
        <AdminScreen width="readable">
          <AdminHeading
            title="Solicitação não encontrada"
            description="A ficha pode ter sido removida da fila ou você não tem acesso a ela."
          />
          <div className="a2-heading-actions">
            <Link className="a2-button is-primary" href={`/operador/analise?${queueContext}`}>
              Próxima ficha
            </Link>
            <Link className="a2-button is-secondary" href={queueReturn}>
              {returnLabel}
            </Link>
          </div>
        </AdminScreen>
      ),
    };
  const company = application.buyer_company as ApprovalCompany | null;
  const companyRef = company ? sealDocument(company.cnpj) : null;
  const [
    { data: customer },
    { data: store },
    { data: documents },
    { data: flags },
    { data: settings },
    { data: commitment },
    { data: signals },
    { data: lastDecision },
    { data: aiReview },
    { data: checklist },
    { data: events },
    { data: noteRows },
    { data: viewerRows },
    { data: team },
  ] = await Promise.all([
    client
      .from("customers")
      .select("full_name, cpf, birth_date, phone, email, city, state, occupation, monthly_income_cents")
      .eq("id", application.customer_id)
      .maybeSingle(),
    client.from("stores").select("name, city, state, segment").eq("id", application.store_id).maybeSingle(),
    client
      .from("application_documents")
      .select("id, document_type, mime_type, statement_month, additional_statement_months")
      .eq("application_id", application.id)
      .eq("active", true)
      .neq("document_type", "prescription")
      .order("document_type")
      .order("statement_month"),
    client.from("document_reviews").select("document_id, issue").eq("application_id", application.id),
    client
      .from("platform_settings")
      .select(
        "default_addon_rate_bps, default_weekly_rate_bps, default_fortnightly_rate_bps, approval_valid_days, max_installments, max_installments_by_segment",
      )
      .eq("singleton", true)
      .maybeSingle(),
    company ? { data: null } : client.rpc("application_income_commitment", { p_application_id: application.id }),
    company ? { data: null } : client.rpc("application_attention_signals", { p_application_id: application.id }),
    client
      .from("application_decisions")
      .select("action, reason, created_at")
      .eq("application_id", application.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    client
      .from("application_ai_reviews")
      .select("recommendation, summary, points, auto_result, created_at, documents_ok, document_findings")
      .eq("application_id", application.id)
      .maybeSingle(),
    client.from("application_checklists").select("items").eq("application_id", application.id).maybeSingle(),
    client
      .from("audit_events")
      .select("id, event_type, created_at, actor_id")
      .eq("application_id", application.id)
      .neq("event_type", "document.accessed")
      .order("created_at", { ascending: false })
      .limit(12),
    raw
      .from("operator_internal_notes")
      .select("id, body, created_at, author_id")
      .eq("entity", "application")
      .eq("entity_id", application.id)
      .order("created_at", { ascending: false })
      .limit(20),
    raw
      .from("application_viewers")
      .select("user_id")
      .eq("application_id", application.id)
      .neq("user_id", user.id)
      .gte("seen_at", new Date(clock() - VIEWER_WINDOW_MS).toISOString()),
    client.from("user_memberships").select("user_id, display_name").eq("role", "operator").eq("active", true).limit(100),
  ]);
  const operatorName = new Map((team ?? []).map((member) => [member.user_id, member.display_name ?? "Operador"]));
  const personalRef = canCredit && !company && customer ? sealDocument(customer.cpf) : null;
  const [linkedLate, { data: restriction }, { data: creditLimit }, { data: sameCpf }, { data: creditExposure }] =
    customer && !company
      ? await Promise.all([
          canCredit ? loadCpfLinks(client, customer.cpf).then((links) => links.filter((link) => link.overdue > 0)) : [],
          canCredit
            ? client.from("cpf_restrictions").select("reason").eq("cpf", customer.cpf).is("removed_at", null).maybeSingle()
            : { data: null },
          canCredit ? client.from("cpf_credit_limits").select("limit_cents, reason").eq("cpf", customer.cpf).maybeSingle() : { data: null },
          client.from("customers").select("id").eq("cpf", customer.cpf).limit(50),
          canCredit ? client.rpc("cpf_credit_exposure", { p_application_id: application.id }) : { data: null },
        ])
      : [[], { data: null }, { data: null }, { data: null }, { data: null }];
  const { data: earlierRows } = await selectByIds<{
    id: string;
    protocol: string;
    status: string;
    store_id: string;
    proposed_sale_amount_cents: number;
    created_at: string;
  }>(
    client,
    "applications",
    "id, protocol, status, store_id, proposed_sale_amount_cents, created_at",
    (sameCpf ?? []).map((row) => row.id),
    "customer_id",
  );
  const earlier = earlierRows
    .filter((row) => row.id !== application.id)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, 20);
  const { data: earlierStores } = await selectByIds<{ id: string; name: string }>(
    client,
    "stores",
    "id, name",
    earlier.map((row) => row.store_id),
  );
  const earlierStoreName = new Map(earlierStores.map((row) => [row.id, row.name]));
  const takenByOther = assignee.has(application.id) && assignee.get(application.id) !== user.id && !isAdmin;
  const canDecide = ["submitted", "in_review"].includes(application.status) && canCredit && !takenByOther;
  const { data: storeExposure } = canDecide
    ? await client.rpc("store_credit_portfolios", { p_store_ids: [application.store_id] })
    : { data: null };
  const viewers = [
    ...new Set(((viewerRows ?? []) as { user_id: string }[]).map((row) => operatorName.get(row.user_id) ?? "Alguém da equipe")),
  ];
  const flagOf = new Map((flags ?? []).map((row) => [row.document_id, row.issue as string]));
  const { data: precheckRows } = await client
    .from("document_ai_prechecks")
    .select("document_id, status, summary, findings, matches_form, created_at")
    .eq("application_id", application.id);
  const precheckOf = new Map((precheckRows ?? []).map((row) => [row.document_id, row]));
  const strings = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);
  const docLabel = (document: NonNullable<typeof documents>[number]) =>
    `${company && document.document_type === "other_income" ? COMPANY_REPRESENTATION_LABEL : (DOCUMENT_LABELS[document.document_type] ?? document.document_type)}${document.statement_month ? ` · ${formatStatementMonths(document)}` : ""}`;
  const precheckLines = (documents ?? []).flatMap((document) => {
    const row = precheckOf.get(document.id);
    return row
      ? [
          {
            type: document.document_type,
            label: docLabel(document),
            status: row.status,
            summary: row.summary,
            findings: strings(row.findings),
          },
        ]
      : [];
  });
  const review = aiReview as AnalysisAiReview | null;
  const aiRequest = aiRequestDraft(
    strings(review?.document_findings),
    precheckLines.filter((line) => line.status === "attention"),
  );
  const viewerDocuments: AnalysisDocument[] = (documents ?? []).map((document) => {
    const precheck = precheckOf.get(document.id);
    return {
      id: document.id,
      mime: document.mime_type,
      label: docLabel(document),
      group: DOCUMENT_GROUP[document.document_type] ?? "other",
      flagged: flagOf.get(document.id) ?? null,
      precheck: precheck
        ? { status: precheck.status, summary: precheck.summary, findings: strings(precheck.findings), matchesForm: precheck.matches_form }
        : null,
    };
  });
  const rate =
    application.proposed_payment_frequency === "weekly"
      ? (settings?.default_weekly_rate_bps ?? 999)
      : application.proposed_payment_frequency === "fortnightly"
        ? (settings?.default_fortnightly_rate_bps ?? 899)
        : (settings?.default_addon_rate_bps ?? 1299);
  const age = customer?.birth_date
    ? Math.floor((Date.parse(`${todayInBrazil()}T12:00:00Z`) - Date.parse(`${customer.birth_date}T12:00:00Z`)) / (365.25 * 86_400_000))
    : null;
  const position = ordered.findIndex((row) => row.id === currentId) + 1;
  const checked = new Set((checklist?.items as string[] | undefined) ?? []);
  const checklistItems = company ? COMPANY_CHECKLIST_ITEMS : CHECKLIST_ITEMS;
  const checkedCount = checklistItems.filter((item) => checked.has(item.key)).length;
  const commit = commitment as Commitment | null;
  const ratio = commit?.ratio === null || commit?.ratio === undefined ? null : Number(commit.ratio);
  const back = `/operador/analise?id=${application.id}&${queueContext}`;
  const today = todayInBrazil();
  return {
    searchParams,
    client,
    membership,
    user,
    raw,
    params,
    queueReturn,
    returnLabel,
    queueContext,
    canCredit,
    isAdmin,
    queueRows,
    queueError,
    queue,
    requested,
    assignments,
    assignmentError,
    assignee,
    rank,
    ordered,
    currentId,
    next,
    nextHref,
    application,
    company,
    companyRef,
    customer,
    store,
    documents,
    flags,
    settings,
    commitment,
    signals,
    lastDecision,
    aiReview,
    checklist,
    events,
    noteRows,
    viewerRows,
    team,
    operatorName,
    personalRef,
    linkedLate,
    restriction,
    creditLimit,
    sameCpf,
    creditExposure,
    earlierRows,
    earlier,
    earlierStores,
    earlierStoreName,
    takenByOther,
    canDecide,
    storeExposure,
    viewers,
    flagOf,
    precheckRows,
    precheckOf,
    strings,
    docLabel,
    precheckLines,
    review,
    aiRequest,
    viewerDocuments,
    rate,
    age,
    position,
    checked,
    checklistItems,
    checkedCount,
    commit,
    ratio,
    back,
    today,
  };
}

export type AnalysisView = Exclude<Awaited<ReturnType<typeof loadAnalysisView>>, { early: unknown }>;
