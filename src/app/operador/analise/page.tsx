import { cpfHref, sealDocument } from "@/lib/security/document-ref.mjs";
import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { OperatorAnalysisControls, OperatorViewHeartbeat } from "./operator-analysis-controls";
import { queueReturnHref, queueReturnLabel } from "@/app/operador/queue-context";
import type { Commitment, Signal } from "@/lib/operator/analysis-insights";
import { OperatorCapacityPanel } from "./operator-capacity-panel";
import { OperatorAiSummary } from "./operator-ai-summary";
import { CHECKLIST_ITEMS, COMPANY_CHECKLIST_ITEMS } from "@/lib/operator/analysis-checklist";
import { OperatorCreditDecision } from "./operator-credit-decision";
import { COMPANY_REPRESENTATION_LABEL, type ApprovalCompany } from "@/lib/operator/company-approval";
import { OperatorDocumentViewer, type AnalysisDocument } from "./operator-document-viewer";
import { isPreviewMode } from "@/lib/preview/client";
import { aiRequestDraft } from "@/lib/ai/findings";
import { OperatorFieldAgentNote } from "./operator-field-agent-note";
import { AdminAlert, AdminBadge, AdminHeading, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { addApplicationInternalNote, saveChecklistInSequence } from "@/app/actions/credit-queue";
import { setCreditLimit } from "@/app/actions/improvements";
import { addCpfRestrictionDetailed } from "@/app/actions/credit-lists";
import { RESTRICTION_CATEGORIES } from "@/lib/operator/restriction-csv.mjs";
import { grantPreapproval } from "@/app/actions/preapprovals";
import { storeMaxInstallments } from "@/lib/billing/payment-terms";
import { requireOperator } from "@/lib/operator/context";
import { loadCpfLinks } from "@/lib/operator/customers";
import { operatorCan } from "@/lib/operator/permissions";
import { selectByIds } from "@/lib/queries/batch";
import { maskCpfLastTwo } from "@/lib/ui/masks";
import {
  APPLICATION_STATUS_LABELS,
  AUDIT_EVENT_LABELS,
  DOCUMENT_LABELS,
  formatCents,
  formatCpf,
  formatDateTime,
  formatDay,
  formatStatementMonths,
  todayInBrazil,
} from "@/lib/ui/labels";
import { nextAnalysis, parseSeen } from "@/lib/operator/analysis-next";
import "./operator-analysis.css";

const clock = () => Date.now();
/** "Viewing" ping window: the same 3 minutes the board uses. */
const VIEWER_WINDOW_MS = 3 * 60_000;
/** Document type to the requested-document group of the decision form. */
const DOCUMENT_GROUP: Record<string, string> = {
  identity: "identity",
  address: "address",
  bank_statement: "bank_statement",
  payslip: "income",
  other_income: "income",
};
type AnalysisAiReview = {
  recommendation: string;
  summary: string;
  points: unknown;
  auto_result: string | null;
  documents_ok?: boolean;
  document_findings?: unknown;
};

/** Analysis mode: facts on the left, the document large in the center, the human decision on the right; "next" goes down the queue. */
export default async function AnalysisModePage({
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
    return (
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
    );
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
    return (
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
    );
  }

  const { data: application } = await client
    .from("applications")
    .select(
      "id, protocol, status, store_id, customer_id, customer_waiting, submitted_at, created_at, origin, proposed_sale_amount_cents, proposed_cash_price_cents, proposed_entry_cents, proposed_installment_count, proposed_installment_cents, proposed_payment_frequency, proposed_first_due_on, buyer_company, sale_description, store_notes",
    )
    .eq("id", currentId)
    .maybeSingle();
  if (!application)
    return (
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
    );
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

  return (
    <div className="seq open">
      <div className="seq-head">
        <Link className="icon-btn" href={queueReturn} aria-label={`Voltar para ${returnLabel}`}>
          <span aria-hidden="true">←</span>
        </Link>
        <div>
          <h2>Analisar em sequência</h2>
          <div className="small" style={{ color: "#9db8dc" }}>
            Ficha {position || 1} de {ordered.length} · {application.protocol} · {store?.name ?? "Loja"}
          </div>
        </div>
        <div className="seq-prog">
          <div className="progress-track">
            <div
              className="progress-fill"
              style={{ width: `${ordered.length ? Math.round(((position - 1) / ordered.length) * 100) : 0}%` }}
            />
          </div>
        </div>
        <span className="small" style={{ color: "#c9dbf2" }}>
          A aprovar · I informação · R recusar · Esc sair
        </span>
      </div>
      <div className="credit-analysis-page">
        <OperatorViewHeartbeat applicationId={application.id} />
        {(params.feito || params.limite || params.restricao === "ok" || params.capacidade === "ok") && (
          <div className="analysis-feedback" role="status">
            {params.feito
              ? "Decisão registrada. A próxima ficha está aberta."
              : params.limite
                ? "Limite do CPF salvo."
                : params.restricao === "ok"
                  ? "CPF incluído na lista interna."
                  : "Ajuste de capacidade registrado."}
          </div>
        )}
        {(params.restricao && params.restricao !== "ok") ||
        params.erro === "limite" ||
        (params.capacidade && params.capacidade !== "ok") ||
        viewers.length > 0 ||
        restriction ||
        takenByOther ||
        linkedLate.length > 0 ? (
          <details className="analysis-alert-strip">
            <summary>
              <span className="analysis-alert-label">Atenção nesta ficha</span>
              {restriction && <span className="analysis-alert-chip is-warning">CPF em lista</span>}
              {takenByOther && <span className="analysis-alert-chip is-warning">Ficha assumida</span>}
              {linkedLate.length > 0 && <span className="analysis-alert-chip is-warning">Vínculos em atraso</span>}
              {viewers.length > 0 && <span className="analysis-alert-chip is-info">{viewers.length} visualizando</span>}
              {params.erro === "limite" && <span className="analysis-alert-chip is-danger">Limite não salvo</span>}
              {params.restricao && params.restricao !== "ok" && <span className="analysis-alert-chip is-danger">Restrição não salva</span>}
              {params.capacidade && params.capacidade !== "ok" && (
                <span className="analysis-alert-chip is-warning">Capacidade pendente</span>
              )}
            </summary>
            <ul>
              {params.restricao && params.restricao !== "ok" && (
                <li>
                  {params.restricao === "duplicado"
                    ? "Este CPF já está na lista de restrição."
                    : "Não foi possível incluir o aviso. Confira o motivo e a validade."}
                </li>
              )}
              {params.erro === "limite" && <li>Não foi possível salvar o limite. Confira o valor.</li>}
              {params.capacidade && params.capacidade !== "ok" && <li>Confira o ajuste de capacidade e tente novamente.</li>}
              {viewers.length > 0 && (
                <li>
                  {viewers.join(", ")} também {viewers.length > 1 ? "estão" : "está"} com esta ficha aberta.
                </li>
              )}
              {restriction && (
                <li>
                  <strong>CPF na lista interna:</strong> {restriction.reason}. Este sinal não bloqueia a análise.
                </li>
              )}
              {takenByOther && <li>Outra pessoa assumiu esta solicitação. Só ela ou um administrador pode decidir.</li>}
              {linkedLate.length > 0 && (
                <li>
                  <strong>Vínculos com parcelas vencidas:</strong>{" "}
                  {linkedLate.map((link) => formatCpf(link.other) + " · " + formatCents(link.overdue)).join(" · ")}.{" "}
                  <Link href={cpfHref(customer!.cpf) + "#mesma-pessoa"}>Conferir vínculos</Link>
                </li>
              )}
            </ul>
          </details>
        ) : null}
        {params.feito && <AdminAlert tone="success">Decisão registrada. A próxima ficha da sequência está aberta.</AdminAlert>}
        {params.limite && <AdminAlert tone="success">Limite do CPF salvo.</AdminAlert>}
        {params.restricao === "ok" && (
          <AdminAlert tone="success">CPF incluído na lista interna. É um aviso; a decisão continua sendo sua.</AdminAlert>
        )}
        {params.restricao && params.restricao !== "ok" && (
          <AdminAlert tone="danger">
            {params.restricao === "duplicado"
              ? "Este CPF já está na lista de restrição."
              : "Não foi possível incluir o aviso. Confira o motivo e a validade."}
          </AdminAlert>
        )}
        {params.erro === "limite" && <AdminAlert tone="danger">Não foi possível salvar o limite. Confira o valor.</AdminAlert>}
        {params.capacidade && (
          <AdminAlert tone={params.capacidade === "ok" ? "success" : "warning"}>
            {params.capacidade === "ok" ? "Ajuste de capacidade registrado." : "Confira o ajuste de capacidade e tente novamente."}
          </AdminAlert>
        )}
        {viewers.length > 0 && (
          <AdminAlert tone="info">
            {viewers.join(", ")} também {viewers.length > 1 ? "estão" : "está"} com esta ficha aberta.
          </AdminAlert>
        )}
        {restriction && (
          <AdminAlert tone="warning">
            <strong>CPF na lista interna:</strong> {restriction.reason}. Este sinal não bloqueia a análise.
          </AdminAlert>
        )}
        {takenByOther && (
          <AdminAlert tone="warning">Outra pessoa assumiu esta solicitação. Só ela ou um administrador pode decidir.</AdminAlert>
        )}
        {linkedLate.length > 0 && (
          <AdminAlert tone="warning">
            <strong>Vínculos com parcelas vencidas:</strong>{" "}
            {linkedLate.map((link) => formatCpf(link.other) + " · " + formatCents(link.overdue)).join(" · ")}.{" "}
            <Link href={cpfHref(customer!.cpf) + "#mesma-pessoa"}>Conferir vínculos</Link>
          </AdminAlert>
        )}

        <OperatorAnalysisControls nextHref={nextHref} queueReturn={queueReturn} canDecide={canDecide} showButtons={false} />
        <div className="seq-grid">
          <main className="seq-col facts">
            <AdminPanel
              title="Resumo"
              description="Fatos principais da ficha."
              actions={
                !company && customer && personalRef ? (
                  <Link className="a2-button is-secondary" href={"/operador/consultas?ref=" + personalRef}>
                    Consultar CPF
                  </Link>
                ) : undefined
              }
              className="analysis-summary-card"
            >
              {!company && <OperatorAiSummary review={review} prechecks={precheckLines} embedded />}
              <div className="analysis-summary-person">
                <strong>{customer?.full_name ?? company?.legal_name ?? "Cliente"}</strong>
                <span>
                  {age !== null ? `${age} anos · ` : ""}
                  {customer?.city ? `${customer.city}/${customer.state ?? ""}` : "Cidade não informada"}
                </span>
                {customer && <span>CPF {canCredit ? formatCpf(customer.cpf) : maskCpfLastTwo(customer.cpf)}</span>}
              </div>
              <dl className="credit-analysis-data analysis-summary-data">
                <div>
                  <dt>Renda mensal declarada</dt>
                  <dd>{customer?.monthly_income_cents ? formatCents(customer.monthly_income_cents) : "Não informada"}</dd>
                </div>
                <div>
                  <dt>Proposta</dt>
                  <dd>
                    {application.proposed_sale_amount_cents == null
                      ? "Valor a definir"
                      : `${formatCents(application.proposed_sale_amount_cents)} · ${application.proposed_installment_count}× ${formatCents(application.proposed_installment_cents)} · ${Number(application.proposed_entry_cents) > 0 ? formatCents(application.proposed_entry_cents) : "sem entrada"}`}
                  </dd>
                </div>
                {application.sale_description && (
                  <div>
                    <dt>Produto</dt>
                    <dd>{application.sale_description}</dd>
                  </div>
                )}
                <div>
                  <dt>Loja</dt>
                  <dd>{store?.name ?? "Loja não informada"}</dd>
                </div>
                {application.store_notes && (
                  <div>
                    <dt>Nota da loja</dt>
                    <dd>{application.store_notes}</dd>
                  </div>
                )}
              </dl>
              {application.origin === "online_form" && <span className="analysis-origin-tag">Ficha online · termos estimados</span>}
              {!company && ratio !== null && (
                <div className="credit-analysis-commitment">
                  <p>
                    <span>Comprometimento estimado da renda</span>
                    <strong>{Math.round(ratio * 100)}%</strong>
                  </p>
                  <span className="credit-analysis-meter" aria-hidden="true">
                    <i style={{ width: Math.min(100, Math.round(ratio * 100)) + "%" }} />
                  </span>
                  <small>
                    {commit?.income_cents
                      ? "Parcela de " +
                        formatCents(Number(commit.proposed_monthly_cents)) +
                        " sobre renda de " +
                        formatCents(Number(commit.income_cents))
                      : "Renda ainda não confirmada"}
                  </small>
                </div>
              )}
              {lastDecision && (
                <p className="credit-analysis-last-decision">
                  Última decisão:{" "}
                  {({ approved: "aprovada", rejected: "recusada", needs_information: "pedido de informações" } as Record<string, string>)[
                    lastDecision.action
                  ] ?? lastDecision.action}
                  {lastDecision.reason ? " · " + lastDecision.reason : ""}
                </p>
              )}
              {!company && (
                <details className="analysis-folded-section">
                  <summary>
                    Sinais
                    {((signals as Signal[] | null) ?? []).length + (restriction ? 1 : 0) + linkedLate.length
                      ? ` (${((signals as Signal[] | null) ?? []).length + (restriction ? 1 : 0) + linkedLate.length})`
                      : ": nenhum"}
                  </summary>
                  <ul>
                    {restriction && (
                      <li>
                        <AdminBadge tone="warning">Lista interna</AdminBadge> {restriction.reason}
                      </li>
                    )}
                    {linkedLate.map((link) => (
                      <li key={link.other}>
                        <AdminBadge tone="warning">Vínculo em atraso</AdminBadge> {formatCpf(link.other)} · {formatCents(link.overdue)}
                      </li>
                    ))}
                    {((signals ?? []) as Signal[]).map((signal) => (
                      <li key={signal.kind}>{signal.text}</li>
                    ))}
                  </ul>
                </details>
              )}
            </AdminPanel>
            {!company && (
              <details className="analysis-capacity-fold" open={Boolean(params.capacidade && params.capacidade !== "ok")}>
                <summary>Capacidade de pagamento</summary>
                <OperatorCapacityPanel
                  client={client}
                  applicationId={application.id}
                  canCredit={canCredit}
                  back="analise"
                  notice={params.capacidade}
                />
              </details>
            )}

            {company && (
              <AdminPanel title="Crédito da empresa" description="Confira a titularidade dos extratos e os poderes de representação.">
                <strong>{company.legal_name}</strong>
                <p>
                  CNPJ {company.cnpj} · Representante: {customer?.full_name ?? "Não identificado"}
                </p>
                {canCredit && companyRef && (
                  <Link className="a2-button is-secondary" href={"/operador/consultas?ref=" + companyRef}>
                    Consultar CNPJ
                  </Link>
                )}
              </AdminPanel>
            )}
            <OperatorFieldAgentNote client={client} applicationId={application.id} />

            <div className="credit-analysis-lower-grid">
              <AdminPanel
                className="credit-analysis-customer"
                title={company ? "Representante" : "Dados do cliente"}
                actions={
                  !company && customer && personalRef ? (
                    <Link className="a2-button is-secondary" href={"/operador/consultas?ref=" + personalRef}>
                      Consultar CPF
                    </Link>
                  ) : undefined
                }
                description={
                  (age !== null ? age + " anos · " : "") +
                  (!company ? (customer?.occupation ?? "Profissão não informada") + " · " : "") +
                  (customer?.city ? customer.city + "/" + (customer.state ?? "") : "Cidade não informada")
                }
              >
                <dl className="credit-analysis-data">
                  <div>
                    <dt>CPF</dt>
                    <dd>{customer ? (canCredit ? formatCpf(customer.cpf) : maskCpfLastTwo(customer.cpf)) : "—"}</dd>
                  </div>
                  <div>
                    <dt>Renda mensal informada</dt>
                    <dd>{customer?.monthly_income_cents ? formatCents(customer.monthly_income_cents) : "Não informada"}</dd>
                  </div>
                  <div>
                    <dt>Proposta</dt>
                    <dd>
                      {application.proposed_sale_amount_cents == null
                        ? "valor a definir com a loja"
                        : `${formatCents(application.proposed_sale_amount_cents)} · ${application.proposed_installment_count}× ${formatCents(application.proposed_installment_cents)}`}
                    </dd>
                  </div>
                  <div>
                    <dt>Entrada</dt>
                    <dd>{Number(application.proposed_entry_cents) > 0 ? formatCents(application.proposed_entry_cents) : "Sem entrada"}</dd>
                  </div>
                  {application.sale_description && (
                    <div>
                      <dt>Produto</dt>
                      <dd>{application.sale_description}</dd>
                    </div>
                  )}
                  {application.store_notes && (
                    <div>
                      <dt>Nota da loja</dt>
                      <dd>{application.store_notes}</dd>
                    </div>
                  )}
                </dl>
                {!company && ratio !== null && (
                  <div className="credit-analysis-commitment">
                    <p>
                      <span>Comprometimento estimado da renda</span>
                      <strong>{Math.round(ratio * 100)}%</strong>
                    </p>
                    <span className="credit-analysis-meter" aria-hidden="true">
                      <i style={{ width: Math.min(100, Math.round(ratio * 100)) + "%" }} />
                    </span>
                    <small>
                      {commit?.income_cents
                        ? "Parcela de " +
                          formatCents(Number(commit.proposed_monthly_cents)) +
                          " sobre renda de " +
                          formatCents(Number(commit.income_cents))
                        : "Renda ainda não confirmada"}
                    </small>
                  </div>
                )}
                {lastDecision && (
                  <p className="credit-analysis-last-decision">
                    Última decisão:{" "}
                    {({ approved: "aprovada", rejected: "recusada", needs_information: "pedido de informações" } as Record<string, string>)[
                      lastDecision.action
                    ] ?? lastDecision.action}
                    {lastDecision.reason ? " · " + lastDecision.reason : ""}
                  </p>
                )}
              </AdminPanel>

              <details className="analysis-note-fold">
                <summary>Nota interna · {(noteRows ?? []).length}</summary>
                <AdminPanel title="Nota interna" description="Só a equipe CredCompras vê estas notas." className="credit-analysis-note">
                  {(noteRows ?? []).length > 0 && (
                    <ol className="credit-analysis-notes">
                      {((noteRows ?? []) as { id: string; body: string; created_at: string; author_id: string }[])
                        .slice(0, 3)
                        .map((note) => (
                          <li key={note.id}>
                            <strong>
                              {note.author_id === user.id ? "Você" : (operatorName.get(note.author_id) ?? "Operador")} ·{" "}
                              {formatDateTime(note.created_at)}
                            </strong>
                            <p>{note.body}</p>
                          </li>
                        ))}
                    </ol>
                  )}
                  <form action={addApplicationInternalNote} id="analysis-note">
                    <input type="hidden" name="application_id" value={application.id} />
                    <label className="a2-field">
                      <span className="screen-reader-only">Nova nota</span>
                      <textarea name="body" rows={2} maxLength={2000} required placeholder="Contato ou informação útil para a equipe." />
                    </label>
                    <AdminSubmit className="is-secondary">Adicionar nota</AdminSubmit>
                  </form>
                </AdminPanel>
              </details>
            </div>

            <details className="credit-analysis-tools">
              <summary>
                Histórico e ações do CPF · {earlier.length} compras · {(events ?? []).length} eventos
              </summary>
              <div className="credit-analysis-tools-grid">
                <section>
                  <h3>Compras anteriores · {earlier.length}</h3>
                  {earlier.length ? (
                    <ul className="credit-analysis-history">
                      {earlier.map((row) => (
                        <li key={row.id}>
                          <Link href={"/operador/solicitacoes/" + row.id}>
                            <strong>
                              {formatCents(row.proposed_sale_amount_cents)} · {APPLICATION_STATUS_LABELS[row.status] ?? row.status}
                            </strong>
                            <small>
                              {earlierStoreName.get(row.store_id) ?? "Loja"} · {row.protocol} · {formatDay(row.created_at.slice(0, 10))}
                            </small>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p>Nenhuma ficha anterior deste CPF.</p>
                  )}
                  {canCredit && customer && (
                    <Link className="credit-analysis-more" href={cpfHref(customer.cpf)}>
                      Ver histórico completo do CPF
                    </Link>
                  )}
                </section>
                <section>
                  <h3>Eventos registrados · {(events ?? []).length}</h3>
                  {(events ?? []).length ? (
                    <ol className="credit-analysis-events">
                      {(events ?? []).map((event) => (
                        <li key={event.id}>
                          <time>{formatDateTime(event.created_at)}</time>
                          <span>
                            {AUDIT_EVENT_LABELS[event.event_type] ?? event.event_type}
                            {event.actor_id === user.id
                              ? " · você"
                              : event.actor_id && operatorName.has(event.actor_id)
                                ? " · " + operatorName.get(event.actor_id)
                                : ""}
                          </span>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p>Nenhum evento registrado.</p>
                  )}
                </section>
                {canCredit && customer && !company && (
                  <section>
                    <h3>Ações do CPF</h3>
                    <p>
                      {creditLimit
                        ? "Limite manual: " +
                          formatCents(Number(creditLimit.limit_cents)) +
                          (creditLimit.reason ? " · " + creditLimit.reason : "")
                        : "Sem limite manual"}
                      {restriction ? " · Restrição: " + restriction.reason : ""}
                    </p>
                    <div className="credit-analysis-cpf-tools">
                      <details>
                        <summary>Incluir na lista de restrição</summary>
                        <form action={addCpfRestrictionDetailed}>
                          <input type="hidden" name="cpf" value={customer.cpf} />
                          <input type="hidden" name="back" value={back} />
                          <label className="a2-field">
                            Categoria
                            <select name="category" defaultValue="outro">
                              {Object.entries(RESTRICTION_CATEGORIES).map(([key, label]) => (
                                <option key={key} value={key}>
                                  {label}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="a2-field">
                            Motivo
                            <textarea name="reason" rows={2} minLength={5} maxLength={500} required />
                          </label>
                          <label className="a2-field">
                            Validade
                            <input name="expires_on" type="date" min={todayInBrazil(1)} />
                          </label>
                          <AdminSubmit className="is-primary">Incluir aviso</AdminSubmit>
                        </form>
                      </details>
                      <details>
                        <summary>Definir limite do CPF</summary>
                        <form action={setCreditLimit}>
                          <input type="hidden" name="cpf" value={customer.cpf} />
                          <input type="hidden" name="return_to" value={back} />
                          <label className="a2-field">
                            Limite (R$)
                            <input
                              name="limit"
                              inputMode="decimal"
                              defaultValue={creditLimit ? (Number(creditLimit.limit_cents) / 100).toFixed(2).replace(".", ",") : ""}
                            />
                          </label>
                          <label className="a2-field">
                            Motivo
                            <input name="reason" maxLength={300} defaultValue={creditLimit?.reason ?? ""} />
                          </label>
                          <AdminSubmit className="is-primary">Salvar limite</AdminSubmit>
                        </form>
                        {creditLimit && (
                          <details>
                            <summary>Remover limite manual</summary>
                            <form action={setCreditLimit}>
                              <input type="hidden" name="cpf" value={customer.cpf} />
                              <input type="hidden" name="return_to" value={back} />
                              <input type="hidden" name="remove" value="1" />
                              <label>
                                <input type="checkbox" required /> Confirmo remover o limite manual deste CPF.
                              </label>
                              <AdminSubmit className="is-secondary">Remover limite</AdminSubmit>
                            </form>
                          </details>
                        )}
                      </details>
                      <details>
                        <summary>Conceder pré-aprovado</summary>
                        <form action={grantPreapproval}>
                          <input type="hidden" name="cpf" value={customer.cpf} />
                          <input type="hidden" name="return_to" value={back} />
                          <label className="a2-field">
                            Valor (R$)
                            <input name="amount" inputMode="decimal" required />
                          </label>
                          <label className="a2-field">
                            Máximo de parcelas
                            <input name="max_installments" type="number" min={1} max={24} />
                          </label>
                          <label className="a2-field">
                            Válido até
                            <input name="valid_until" type="date" required min={today} max={todayInBrazil(366)} />
                          </label>
                          <label className="a2-field">
                            Observação interna
                            <input name="note" maxLength={300} />
                          </label>
                          <p>Cada compra do cliente ainda passa pela análise.</p>
                          <AdminSubmit className="is-primary">Conceder pré-aprovação</AdminSubmit>
                        </form>
                      </details>
                    </div>
                  </section>
                )}
              </div>
            </details>
          </main>

          <section className="seq-col doc" aria-label="Documento">
            <h2 className="screen-reader-only">Documento</h2>
            <OperatorDocumentViewer
              key={application.id}
              documents={viewerDocuments}
              canCredit={canCredit}
              preview={await isPreviewMode()}
            />
          </section>

          <aside className="seq-col decide" aria-label="Decisão de crédito">
            <AdminPanel title="Decisão" description="Você decide; a IA apenas sugere." className="credit-analysis-decision-panel">
              {canDecide ? (
                <>
                  {application.proposed_sale_amount_cents != null ? (
                    <OperatorCreditDecision
                      key={application.id}
                      company={company}
                      exposure={creditExposure?.[0]}
                      storeExposure={storeExposure?.[0]}
                      applicationId={application.id}
                      customerName={customer?.full_name ?? "Cliente"}
                      proposedAmount={application.proposed_sale_amount_cents}
                      cashPrice={application.proposed_cash_price_cents}
                      proposedEntry={application.proposed_entry_cents}
                      proposedInstallmentCount={application.proposed_installment_count}
                      paymentFrequency={application.proposed_payment_frequency}
                      defaultAddonRateBps={rate}
                      maxInstallments={storeMaxInstallments(settings, store?.segment)}
                      today={today}
                      validDays={Number(settings?.approval_valid_days ?? 7)}
                      incomeCents={application.buyer_company ? null : (customer?.monthly_income_cents ?? null)}
                      queueReturn={queueReturn}
                      nextHref={nextHref}
                      aiRequest={company ? null : aiRequest}
                    />
                  ) : (
                    <AdminAlert tone="warning">O valor da venda ainda precisa ser definido com a loja antes da decisão.</AdminAlert>
                  )}
                </>
              ) : (
                <AdminAlert tone={takenByOther ? "warning" : "info"}>
                  {takenByOther
                    ? "Outra pessoa assumiu esta ficha."
                    : application.status === "submitted"
                      ? "A decisão está disponível apenas para analistas e administradores."
                      : "Esta solicitação não está na fila de análise."}
                </AdminAlert>
              )}
              {canDecide && application.status === "submitted" && (
                <p className="credit-analysis-hint">Ao decidir, esta ficha ficará atribuída a você.</p>
              )}
              {canDecide && (
                <details className="credit-analysis-checklist-fold">
                  <summary>
                    Checklist {checkedCount} de {checklistItems.length}
                  </summary>
                  <form action={saveChecklistInSequence}>
                    <input type="hidden" name="application_id" value={application.id} />
                    <fieldset>
                      <legend>Itens conferidos</legend>
                      {checklistItems.map((item) => (
                        <label key={item.key}>
                          <input type="checkbox" name="items" value={item.key} defaultChecked={checked.has(item.key)} />
                          {item.label}
                        </label>
                      ))}
                    </fieldset>
                    <AdminSubmit className="is-secondary">Salvar checklist</AdminSubmit>
                  </form>
                </details>
              )}
              {canCredit && customer && !company && (
                <div className="credit-analysis-actions-secondary">
                  <Link className="a2-button is-secondary" href={cpfHref(customer.cpf)}>
                    Histórico do CPF
                  </Link>
                  {creditLimit && <span>Limite manual · {formatCents(Number(creditLimit.limit_cents))}</span>}
                </div>
              )}
            </AdminPanel>
          </aside>
        </div>
      </div>
    </div>
  );
}
