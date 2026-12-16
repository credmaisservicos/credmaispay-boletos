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
import { AdminAlert, AdminBadge, AdminEmpty, AdminHeading, AdminMetric, AdminMetrics, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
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
import "./operator-analysis.css";

const clock = () => Date.now();
/** "Viewing" ping window: the same 3 minutes the board uses. */
const VIEWER_WINDOW_MS = 3 * 60_000;
/** Document type to the requested-document group of the decision form. */
const DOCUMENT_GROUP: Record<string, string> = { identity: "identity", address: "address", bank_statement: "bank_statement", payslip: "income", other_income: "income" };
type AnalysisAiReview = { recommendation: string; summary: string; points: unknown; auto_result: string | null; documents_ok?: boolean; document_findings?: unknown };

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
  if (queueError || assignmentError) return <AdminScreen width="readable">
    <AdminHeading eyebrow="Análise de crédito" title="Fila indisponível" description="Não foi possível conferir a fila e os responsáveis por cada solicitação." />
    <AdminAlert tone="danger">Atualize a página. Se o problema continuar, consulte a fila principal.</AdminAlert>
    <Link className="a2-button is-secondary" href={queueReturn}>{returnLabel}</Link>
  </AdminScreen>;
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
    return <AdminScreen>
      <AdminHeading eyebrow="Análise em sequência" title="Nenhuma ficha disponível" description="As solicitações atribuídas a você aparecerão aqui." actions={<Link className="a2-button is-secondary" href={queueReturn}>{returnLabel}</Link>} />
      {params.feito && <AdminAlert tone="success">Decisão registrada.</AdminAlert>}
      <AdminMetrics>
        <AdminMetric label="Decisões hoje" value={today.toLocaleString("pt-BR")} hint={`${week.toLocaleString("pt-BR")} nos últimos 7 dias`} />
        <AdminMetric label="Tempo médio por ficha" value={avg === null ? "—" : `${avg} min`} hint="Últimos 7 dias, da abertura à decisão" />
        <AdminMetric label="Aguardando a loja" value={(waitingStore ?? 0).toLocaleString("pt-BR")} hint="Solicitações com pedido de documento ou ajuste" />
        {canCredit && <AdminMetric label="Restrições de CPF ativas" value={(openRestricted ?? 0).toLocaleString("pt-BR")} hint="Avisos para apoiar a análise" />}
      </AdminMetrics>
      <div className="a2-analysis-empty-grid">
        <AdminPanel title="Enquanto isso" description="Acesse outra parte do trabalho da equipe.">
          <nav className="a2-analysis-links"><Link href="/operador/fila?filtro=informacao">Solicitações aguardando a loja <span>→</span></Link>{canCredit && <Link href="/operador/restricoes">Restrições de CPF <span>→</span></Link>}<Link href="/operador/solicitacoes">Todas as solicitações <span>→</span></Link></nav>
        </AdminPanel>
        <AdminPanel title="Últimas decisões" description="Decisões registradas por você">
          {(recentDecisions ?? []).length ? <ol className="a2-analysis-recent">{recentDecisions!.map((row) => <li key={`${row.application_id}-${row.created_at}`}><Link href={`/operador/solicitacoes/${row.application_id}`}><strong>{decisionLabel[row.action] ?? row.action}</strong><time>{formatDateTime(row.created_at)}</time><span>Reabrir ficha →</span></Link></li>)}</ol> : <AdminEmpty title="Sem decisões recentes" description="As decisões concluídas aparecerão aqui." />}
        </AdminPanel>
      </div>
      <AdminPanel title="Atalhos da sequência" description="As teclas apenas selecionam a opção; nenhuma envia uma decisão.">
        <ul className="a2-shortcuts"><li><kbd>A</kbd> Aprovar</li><li><kbd>J</kbd> Pedir ajuste</li><li><kbd>R</kbd> Recusar</li><li><kbd>N</kbd> Próxima ficha</li><li><kbd>D</kbd> Documentos</li></ul>
      </AdminPanel>
    </AdminScreen>;
  }

  const { data: application } = await client.from("applications").select("id, protocol, status, store_id, customer_id, customer_waiting, submitted_at, created_at, proposed_sale_amount_cents, proposed_cash_price_cents, proposed_entry_cents, proposed_installment_count, proposed_installment_cents, proposed_payment_frequency, proposed_first_due_on, buyer_company, sale_description, store_notes").eq("id", currentId).maybeSingle();
  if (!application) return <AdminScreen width="readable"><AdminHeading title="Solicitação não encontrada" description="A ficha pode ter sido removida da fila ou você não tem acesso a ela." /><div className="a2-heading-actions"><Link className="a2-button is-primary" href={`/operador/analise?${queueContext}`}>Próxima ficha</Link><Link className="a2-button is-secondary" href={queueReturn}>{returnLabel}</Link></div></AdminScreen>;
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
  const review = aiReview as AnalysisAiReview | null;
  const aiRequest = aiRequestDraft(strings(review?.document_findings), precheckLines.filter((line) => line.status === "attention"));
  const viewerDocuments: AnalysisDocument[] = (documents ?? []).map((document) => { const precheck = precheckOf.get(document.id); return {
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

  return <AdminScreen>
    <OperatorViewHeartbeat applicationId={application.id} />
    <AdminHeading eyebrow={`Análise em sequência · ${position ? `ficha ${position} de ${ordered.length}` : "ficha aberta diretamente"} · ${application.protocol}`} title={company?.legal_name ?? customer?.full_name ?? "Cliente"} description={`${store?.name ?? "Loja não identificada"}${application.submitted_at ? ` · recebida ${waitLabel(application.submitted_at)}` : ""}${application.customer_waiting && application.status === "submitted" ? " · cliente aguardando na loja" : ""}`} actions={<><AdminBadge tone={application.status === "approved" || application.status === "sale_completed" ? "success" : application.status === "rejected" ? "danger" : application.customer_waiting ? "warning" : "neutral"}>{APPLICATION_STATUS_LABELS[application.status] ?? application.status}</AdminBadge><Link className="a2-button is-secondary" href={queueReturn}>{returnLabel}</Link><Link className="a2-button is-secondary" href={`/operador/solicitacoes/${application.id}?${queueContext}`}>Ficha completa</Link>{nextHref && <Link className="a2-button is-primary" href={nextHref}>Próxima ficha</Link>}</>} />
    {params.feito && <AdminAlert tone="success">Decisão registrada. A próxima ficha da sequência está aberta.</AdminAlert>}
    {params.limite && <AdminAlert tone="success">Limite do CPF salvo.</AdminAlert>}
    {params.restricao === "ok" && <AdminAlert tone="success">CPF incluído na lista de restrição. É um aviso para a análise; não decide o crédito.</AdminAlert>}
    {params.restricao && params.restricao !== "ok" && <AdminAlert tone="danger">{params.restricao === "duplicado" ? "Este CPF já está na lista de restrição." : "Não foi possível incluir a restrição. Confira o motivo e a validade."}</AdminAlert>}
    {params.erro === "limite" && <AdminAlert tone="danger">Não foi possível salvar o limite. Confira o valor.</AdminAlert>}
    {params.capacidade && <AdminAlert tone={params.capacidade === "ok" ? "success" : "warning"}>{params.capacidade === "ok" ? "Ajuste de capacidade registrado." : "Confira o ajuste de capacidade e tente novamente."}</AdminAlert>}
    {viewers.length > 0 && <AdminAlert tone="info">{viewers.join(", ")} também {viewers.length > 1 ? "estão" : "está"} com esta ficha aberta.</AdminAlert>}
    {restriction && <AdminAlert tone="warning"><strong>CPF na lista de restrição interna:</strong> {restriction.reason}. É um aviso; a decisão é sua.</AdminAlert>}
    {creditLimit && <AdminAlert tone="info">Limite manual deste CPF: <strong>{formatCents(Number(creditLimit.limit_cents))}</strong>{creditLimit.reason ? ` · ${creditLimit.reason}` : ""}.</AdminAlert>}
    {takenByOther && <AdminAlert tone="warning">Outra pessoa da equipe assumiu esta solicitação. Só ela ou um administrador pode decidir.</AdminAlert>}
    {linkedLate.length > 0 && <AdminAlert tone="warning"><strong>CPF vinculado a outro CPF com valor vencido:</strong> {linkedLate.map((link) => `${formatCpf(link.other)} (${formatCents(link.overdue)} vencido)`).join(" · ")}. <Link href={`${cpfHref(customer!.cpf)}#mesma-pessoa`}>Ver vínculos</Link></AdminAlert>}

    <div className="a2-analysis-toolbar">
      <OperatorAnalysisControls nextHref={nextHref} canDecide={canDecide} />
      {personalRef && canCredit && <Link className="a2-button is-secondary" href={`/operador/consultas?ref=${personalRef}`}>Consultar bureau</Link>}
      {!company && <details className="a2-action-disclosure"><summary>Compras anteriores · {earlier.length}</summary><div>{earlier.length ? <ul className="a2-analysis-history-list">{earlier.map((row) => <li key={row.id}><Link href={`/operador/solicitacoes/${row.id}`}><strong>{formatCents(row.proposed_sale_amount_cents)} · {APPLICATION_STATUS_LABELS[row.status] ?? row.status}</strong><small>{earlierStoreName.get(row.store_id) ?? "Loja"} · {row.protocol} · {formatDay(row.created_at.slice(0, 10))}</small></Link></li>)}</ul> : <p>Nenhuma ficha anterior deste CPF.</p>}{canCredit && customer && <Link href={cpfHref(customer.cpf)}>Histórico completo do CPF</Link>}</div></details>}
      {!company && customer && canCredit && <details className="a2-action-disclosure"><summary>Ações do CPF</summary><div className="a2-cpf-tools">
        <details><summary>Incluir na lista de restrição</summary><form action={addCpfRestrictionDetailed}><input type="hidden" name="cpf" value={customer.cpf} /><input type="hidden" name="back" value={back} /><label className="a2-field">Categoria<select name="category" defaultValue="outro">{Object.entries(RESTRICTION_CATEGORIES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label><label className="a2-field">Motivo (5 a 500 caracteres)<textarea name="reason" rows={3} minLength={5} maxLength={500} required /></label><label className="a2-field">Validade (opcional)<input name="expires_on" type="date" min={todayInBrazil(1)} /></label><p>É um aviso para o analista; não recusa a solicitação.</p><AdminSubmit className="is-primary">Incluir restrição</AdminSubmit></form></details>
        <details><summary>Definir limite do CPF</summary><form action={setCreditLimit}><input type="hidden" name="cpf" value={customer.cpf} /><input type="hidden" name="return_to" value={back} /><label className="a2-field">Limite (R$)<input name="limit" inputMode="decimal" defaultValue={creditLimit ? (Number(creditLimit.limit_cents) / 100).toFixed(2).replace(".", ",") : ""} placeholder="Ex.: 2.000,00" /></label><label className="a2-field">Motivo (opcional)<input name="reason" maxLength={300} defaultValue={creditLimit?.reason ?? ""} /></label><AdminSubmit className="is-primary">Salvar limite</AdminSubmit></form>
          {creditLimit && <details><summary>Remover limite manual</summary><form action={setCreditLimit}><input type="hidden" name="cpf" value={customer.cpf} /><input type="hidden" name="return_to" value={back} /><input type="hidden" name="remove" value="1" /><label><input type="checkbox" required /> Confirmo remover o limite; a análise deixará de avisar quando a proposta ultrapassá-lo.</label><AdminSubmit className="is-secondary">Remover limite</AdminSubmit></form></details>}
        </details>
        <details><summary>Conceder pré-aprovado</summary><form action={grantPreapproval}><input type="hidden" name="cpf" value={customer.cpf} /><input type="hidden" name="return_to" value={back} /><label className="a2-field">Valor pré-aprovado (R$)<input name="amount" inputMode="decimal" required placeholder="Ex.: 1.500,00" /></label><label className="a2-field">Máximo de parcelas (opcional)<input name="max_installments" type="number" min={1} max={24} /></label><label className="a2-field">Válido até<input name="valid_until" type="date" required min={today} max={todayInBrazil(366)} /></label><label className="a2-field">Observação interna (opcional)<input name="note" maxLength={300} /></label><p>Cada compra do cliente ainda passa pela análise.</p><AdminSubmit className="is-primary">Conceder pré-aprovação</AdminSubmit></form></details>
      </div></details>}
      <a className="a2-button is-secondary" href="#analysis-note">Nota interna</a>
    </div>

    <ol className="a2-analysis-checklist" aria-label={`Checklist: ${checkedCount} de ${checklistItems.length} itens conferidos`}>{checklistItems.map((item) => <li key={item.key} data-done={checked.has(item.key)}>{item.label}</li>)}</ol>
    <div className="a2-analysis-facts">
      <AdminPanel title={company ? "Representante" : "Cliente"}><strong>{customer?.full_name ?? "—"}</strong><p>{age !== null ? `${age} anos · ` : ""}{!company && `${customer?.occupation ?? "Profissão não informada"} · `}{customer?.city ? `${customer.city}/${customer.state ?? ""}` : "Cidade não informada"}</p><p>CPF {customer ? canCredit ? formatCpf(customer.cpf) : maskCpfLastTwo(customer.cpf) : "—"}{!company && ` · ${earlier.length} ficha(s) anterior(es)`}</p></AdminPanel>
      <AdminPanel title="Proposta"><strong className="a2-analysis-amount">{formatCents(application.proposed_sale_amount_cents)}</strong><p>{application.proposed_installment_count}× {formatCents(application.proposed_installment_cents)} · {frequencyLabel(application.proposed_payment_frequency).toLowerCase()} · entrada {formatCents(application.proposed_entry_cents)}</p><p>1º vencimento: {formatDay(application.proposed_first_due_on)}</p>{application.sale_description && <p>Produto: {application.sale_description}</p>}{application.store_notes && <p>Nota da loja: {application.store_notes}</p>}{lastDecision && <p>Última decisão: {({ approved: "aprovada", rejected: "recusada", needs_information: "pedido de informações" } as Record<string, string>)[lastDecision.action] ?? lastDecision.action}{lastDecision.reason ? ` · ${lastDecision.reason}` : ""}</p>}</AdminPanel>
      {!company && <AdminPanel title="Comprometimento de renda" description="Sinal de apoio, sem decisão automática."><strong className="a2-analysis-amount">{ratio === null ? "—" : `${Math.round(ratio * 100)}%`}</strong><p>{commit ? `${formatCents(Number(commit.proposed_monthly_cents))} desta proposta${Number(commit.other_monthly_cents) ? ` + ${formatCents(Number(commit.other_monthly_cents))} de ${commit.other_sales} compra(s) ativa(s)` : ""}${commit.income_cents ? ` · renda ${formatCents(Number(commit.income_cents))}` : " · renda não informada"}` : "Sem dados de renda."}</p>{ratio !== null && <progress max="100" value={Math.min(100, Math.round(ratio * 100))} aria-label={`${Math.round(ratio * 100)}% da renda`} />}</AdminPanel>}
      <AdminPanel title="Documento e ficha" description="A leitura automática é sugestão; confirme no arquivo.">{viewerDocuments.length ? <ul className="a2-analysis-doc-status">{viewerDocuments.map((document) => <li key={document.id}><span>{document.label}</span><AdminBadge tone={document.flagged || document.precheck?.matchesForm === false ? "warning" : document.precheck?.matchesForm ? "success" : "neutral"}>{document.flagged ? "Problema marcado" : document.precheck === null ? "Sem leitura" : document.precheck.status === "pending" ? "Em leitura" : document.precheck.matchesForm === false ? "Conferir" : document.precheck.matchesForm ? "Parece conferir" : "Inconclusivo"}</AdminBadge></li>)}</ul> : <p>Nenhum documento ativo.</p>}</AdminPanel>
      {!company && <AdminPanel title="Sinais para conferir"><div className="a2-analysis-signals">{(signals as Signal[] | null ?? []).length === 0 && !restriction && linkedLate.length === 0 && <AdminBadge tone="success">Nenhum sinal encontrado</AdminBadge>}{restriction && <AdminBadge tone="warning">CPF na lista de restrição interna</AdminBadge>}{linkedLate.length > 0 && <AdminBadge tone="warning">CPF vinculado com valor vencido</AdminBadge>}{((signals ?? []) as Signal[]).map((signal) => <AdminAlert key={signal.kind} tone="warning">{signal.text}</AdminAlert>)}</div><p className="a2-muted-copy">A decisão é sua; nenhum sinal aprova, recusa ou bloqueia.</p></AdminPanel>}
      <OperatorFieldAgentNote client={client} applicationId={application.id} />
      {company && <AdminPanel title="Crédito da empresa" description="Confira a titularidade dos extratos e os poderes de representação."><strong>{company.legal_name}</strong><p>CNPJ {company.cnpj} · Representante: {customer?.full_name ?? "Não identificado"}</p>{canCredit && companyRef && <Link className="a2-button is-secondary" href={`/operador/consultas?ref=${companyRef}`}>Consultar CNPJ</Link>}</AdminPanel>}
    </div>
    <AdminPanel title="Documentos da solicitação" description="Aberturas são auditadas. Setas trocam arquivos; + e − ajustam o zoom." className="a2-analysis-document-panel"><OperatorDocumentViewer key={application.id} documents={viewerDocuments} canCredit={canCredit} preview={await isPreviewMode()} /></AdminPanel>
    <div className="a2-analysis-columns"><div className="a2-analysis-support">
      {!company && <OperatorAiSummary review={review} prechecks={precheckLines} />}
      {!company && <OperatorCapacityPanel client={client} applicationId={application.id} canCredit={canCredit} back="analise" notice={params.capacidade} />}
      {!company && customer && personalRef && <AdminPanel title="Consulta de crédito" description="O resultado fica restrito à equipe e não é enviado à IA."><p>O bureau usa o CPF salvo na ficha e respeita os limites de custo.</p><Link className="a2-button is-secondary" href={`/operador/consultas?ref=${personalRef}`}>Abrir consultas do CPF</Link></AdminPanel>}
      <AdminPanel title="Histórico da ficha" description="Eventos recentes, sem as aberturas auditadas de documentos.">{(events ?? []).length ? <details className="a2-analysis-details"><summary>Ver {events!.length} eventos</summary><ol>{(events ?? []).map((event) => <li key={event.id}><time>{formatDateTime(event.created_at)}</time> · {AUDIT_EVENT_LABELS[event.event_type] ?? event.event_type}{event.actor_id === user.id ? " · você" : event.actor_id && operatorName.has(event.actor_id) ? ` · ${operatorName.get(event.actor_id)}` : ""}</li>)}</ol></details> : <p>Nenhum evento registrado ainda.</p>}</AdminPanel>
      <AdminPanel title="Nota interna" description="Visível apenas à equipe CredMaisPay; a loja não recebe estas notas." className="a2-analysis-note">
        {(noteRows ?? []).length > 0 && <ol className="a2-analysis-notes">{((noteRows ?? []) as { id: string; body: string; created_at: string; author_id: string }[]).map((note) => <li key={note.id}><strong>{note.author_id === user.id ? "Você" : operatorName.get(note.author_id) ?? "Operador"} · {formatDateTime(note.created_at)}</strong><p>{note.body}</p></li>)}</ol>}
        <form action={addApplicationInternalNote}><input type="hidden" name="application_id" value={application.id} /><label className="a2-field"><span className="screen-reader-only">Nova nota</span><textarea name="body" rows={3} maxLength={2000} required placeholder="Registre um contato ou informação útil para a equipe." /></label><AdminSubmit className="is-secondary">Adicionar nota</AdminSubmit></form>
      </AdminPanel>
    </div>
    <aside className="a2-analysis-decision" aria-label="Decisão de crédito"><AdminPanel title="Registrar decisão" description="A decisão é humana. Após confirmar, você pode desfazer por 8 segundos.">
      {canDecide ? <><p className="a2-decision-context"><strong>{checkedCount} de {checklistItems.length} itens conferidos</strong>{currentStep >= 0 && <span>Próximo: {checklistItems[currentStep].label}</span>}<span>{nextHref ? "Há outra ficha na sequência." : "Última ficha disponível."} <Link href={queueReturn}>{returnLabel}</Link></span></p><OperatorCreditDecision key={application.id} company={company} exposure={creditExposure?.[0]} storeExposure={storeExposure?.[0]} applicationId={application.id} customerName={customer?.full_name ?? "Cliente"} proposedAmount={application.proposed_sale_amount_cents} cashPrice={application.proposed_cash_price_cents} proposedEntry={application.proposed_entry_cents} proposedInstallmentCount={application.proposed_installment_count} paymentFrequency={application.proposed_payment_frequency} defaultAddonRateBps={rate} maxInstallments={storeMaxInstallments(settings, store?.segment)} today={today} validDays={Number(settings?.approval_valid_days ?? 7)} incomeCents={application.buyer_company ? null : customer?.monthly_income_cents ?? null} queueReturn={queueReturn} aiRequest={company ? null : aiRequest} /></> : <AdminAlert tone={takenByOther ? "warning" : "info"}>{takenByOther ? "Outra pessoa assumiu esta ficha." : application.status === "submitted" ? "A decisão está disponível apenas para analistas e administradores." : "Esta solicitação não está na fila de análise."}</AdminAlert>}
      {canDecide && application.status === "submitted" && <p className="a2-muted-copy">Ao decidir, esta solicitação ficará atribuída a você.</p>}
      <details className="a2-checklist-editor"><summary>Checklist · {checkedCount}/{checklistItems.length} conferidos</summary><form action={saveChecklistInSequence}><input type="hidden" name="application_id" value={application.id} /><fieldset><legend>Itens de conferência</legend>{checklistItems.map((item) => <label key={item.key}><input type="checkbox" name="items" value={item.key} defaultChecked={checked.has(item.key)} />{item.label}</label>)}</fieldset><AdminSubmit className="is-secondary">Salvar checklist</AdminSubmit></form></details>
      <p className="a2-muted-copy">Atalhos: A aprovar · J pedir ajuste · R recusar · N próxima · D documentos. Nenhum atalho envia a decisão.</p>
    </AdminPanel></aside></div>
  </AdminScreen>;
}
