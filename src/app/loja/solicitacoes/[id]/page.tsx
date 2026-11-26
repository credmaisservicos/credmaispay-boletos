import { ModalAction } from "@/components/modal-action";
import { maskPhone } from "@/lib/ui/masks";
import { ApplicationManagementMenu } from "@/components/application-management-menu";
import { ActionMenu } from "@/components/action-menu";
import { Suspense } from "react";
import { SignatureCard } from "@/components/store/signature-card";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Banknote, Check, CheckCircle2, FilePlus2, FileText, Hourglass, House, IdCard, Landmark, LifeBuoy, MessageCircle, Phone, ReceiptText, RotateCcw, type LucideIcon } from "lucide-react";
import { CopyProtocol } from "@/components/store/copy-protocol";
import { StoreApplicationStatus, StoreStatusPill } from "@/components/store/store-status";
import { PrintCarnetButton } from "@/components/billing/print-carnet-button";
import { OtherLateNotice } from "@/components/store/other-late-notice";
import { cancelApplication } from "@/app/actions/cancellations";
import { CancelForm } from "@/components/cancel-form";
import { RatingCard } from "@/components/rating-card";
import { WaitTimer } from "@/components/wait-timer";
import { VerificationCard, type VerificationRow } from "@/components/verification-card";
import { EntryChargeCard, type EntrySale } from "@/components/billing/entry-charge-card";
import { AgreementCard, type AgreementView } from "@/components/billing/agreement-card";
import { PortalLinkCard } from "@/components/billing/portal-link-card";
import { ContractCard, type SaleContract } from "@/components/billing/contract-card";
import { ApplicationChat, type ApplicationMessage } from "@/components/application-chat";
import { CounterAccept } from "@/components/store/counter-accept";
import { DeliveryCard, type Delivery } from "@/components/store/delivery-card";
import { transferApplication } from "@/app/actions/wave2";
import { CancellationRequestCard, type CancellationRequest } from "@/components/store/cancellation-request";
import { SaleNextAction } from "@/components/store/next-step-card";
import { StoreCrumb } from "@/components/store/store-crumb";
import { ErrorNote } from "@/components/ui";
import { applicationListHref, applicationListQuery, applicationReturnParam, fichasListHref, fichasListQuery, fichasReturnParam } from "@/lib/store/application-list-return";
import { sealQuery } from "@/lib/security/document-ref.mjs";
import { storeSaleStep } from "@/lib/workflow/store-sale";
import { AdvanceCard } from "@/components/store/advance-card";
import { AnalysisTimeNote } from "@/components/store/analysis-time";
import { PrecheckRunner } from "@/components/store/precheck-runner";
import { DocumentPrecheckNote, type DocumentPrecheck } from "@/components/document-precheck-note";
import { aiReviewConfigured } from "@/lib/ai/credit-review";
import { IdentityLinkForm } from "@/components/identity-link-form";
import type { SaleCancellationPreview } from "@/components/cancel-form";
import { storeCan } from "@/lib/store/permissions";
import { lateChargesCents, readCollectionPolicy } from "@/lib/billing/late-charges";
import { frequencyLabel } from "@/lib/billing/payment-terms";
import { requireStoreCan } from "@/lib/store/context";
import { AutoRefresh } from "@/components/auto-refresh";
import { AUDIT_EVENT_LABELS, DOCUMENT_LABELS, formatCents, formatCpf, formatDateTime, formatDay, formatStatementMonths, installmentDisplay, todayInBrazil } from "@/lib/ui/labels";

/** Customer code confirmed in the last 24 hours (enables the contract acceptance at the counter). */
const verifiedWithinDay = (dates: (string | null)[]) => dates.some((date) => date !== null && Date.parse(date) > Date.now() - 24 * 3600_000);

/** A pre-check still "pending" after 3 minutes was interrupted and may be asked again (same rule as the database). */
const stalePrecheck = (createdAt: string) => Date.parse(createdAt) < Date.now() - 3 * 60_000;

type DocumentAccess ={ accessed_at: string; document_type: string | null; actor: string; actor_kind: string };

const DECISION_LABELS: Record<string, string> = { approved: "Aprovada", rejected: "Recusada", needs_information: "Pedido de informações" };

/** What the current status means for the store, in one line under the progress steps. */
const STATUS_HELP: Record<string, string> = {
  draft: "Rascunho: ainda não foi enviada. Termine a ficha e envie para a análise.",
  submitted: "Na fila da análise: o operador CredMaisPay vai abrir a ficha em breve.",
  in_review: "Em análise: o operador CredMaisPay está conferindo os dados e os documentos.",
  needs_information: "Sua vez: o operador pediu um dado ou documento. Envie para a análise continuar.",
  approved: "Aprovada: conclua a venda com o cliente antes do fim da validade.",
  sale_completed: "Venda concluída: a CredMaisPay antecipa à loja o valor da venda menos a comissão e cobra as parcelas do cliente.",
  rejected: "Recusada pela análise da CredMaisPay. Você pode enviar uma nova proposta com outras condições.",
  cancelled: "Cancelada: a análise foi encerrada e a solicitação fica no histórico.",
};

/** Icon shown as the document thumbnail, by document type. */
const DOCUMENT_ICONS: Record<string, LucideIcon> = { identity: IdCard, address: House, bank_statement: Landmark, payslip: Banknote, other_income: Banknote };

/** "há 12 min", "há 3 h", "há 2 dia(s)" since an instant. */
function elapsed(iso: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 60_000));
  return minutes < 60 ? `há ${minutes} min` : minutes < 1440 ? `há ${Math.floor(minutes / 60)} h` : `há ${Math.floor(minutes / 1440)} dia(s)`;
}

export default async function StoreApplicationDetailPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ gestao?: string; erro?: string; cancelado?: string; entrada?: string; venda?: string; enviada?: string; codigo?: string; verificado?: string; pedido?: string; mensagem?: string; entrega?: string; transferida?: string; voltar?: string; voltarFichas?: string }>;
}) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { client, membership, storeId, storeName } = await requireStoreCan("propostas_ler");
  const [{ data: application }, query] = await Promise.all([
    // (query keeps every flag; the old names below come from it)
    client.from("applications").select("id, archived_at, discarded_at, protocol, status, customer_id, customer_waiting, proposed_sale_amount_cents, proposed_entry_cents, proposed_installment_count, proposed_installment_cents, proposed_payment_frequency, proposed_first_due_on, sale_description, submitted_at, created_at, updated_at")
      .eq("id", id).maybeSingle(),
    searchParams,
  ]);
  if (!application) notFound();

  const today = todayInBrazil();
  const [
    { data: customer }, { data: documents, error: documentsError }, { data: decisions }, { data: sale }, { data: events },
    { data: verifications }, { data: flags, error: flagsError }, { data: rating }, { data: messageRows },
    { data: precheckRows }, { data: members },
    { data: feeSettings }, { data: storeFees }, { data: documentAccess },
  ] = await Promise.all([
    client.from("customers").select("full_name, cpf, birth_date, phone, email, postal_code, address_line, address_number, address_complement, neighborhood, city, state, occupation, monthly_income_cents")
      .eq("id", application.customer_id).maybeSingle(),
    client.from("application_documents").select("id, document_type, file_name, file_size_bytes, mime_type, statement_month, additional_statement_months, active, created_at")
      .eq("application_id", id).neq("document_type", "prescription").order("created_at", { ascending: false }),
    client.from("application_decisions").select("id, action, reason, requested_documents, approved_sale_amount_cents, approved_entry_cents, approved_installment_count, approved_installment_cents, approved_payment_frequency, approved_addon_rate_bps, approved_total_installments_cents, valid_until, created_at")
      .eq("application_id", id).order("created_at", { ascending: false }).limit(10),
    client.from("sales").select("id, status, sale_amount_cents, entry_cents, installment_count, installment_cents, payment_frequency, addon_rate_bps, total_installments_cents, commission_rate_bps, commission_cents, entry_status, entry_charge_id, entry_pix_copy_paste, entry_charge_expires_at, entry_charge_method, entry_paid_at, payout_model")
      .eq("application_id", id).maybeSingle(),
    client.from("audit_events").select("id, event_type, created_at")
      .eq("application_id", id).neq("event_type", "document.accessed").order("created_at", { ascending: false }).limit(20),
    client.from("customer_verifications").select("channel, destination_hint, created_at, expires_at, verified_at, attempts").eq("application_id", id).order("created_at", { ascending: false }).limit(10),
    client.from("document_reviews").select("document_id, issue").eq("application_id", id),
    client.from("application_ratings").select("rating, comment").eq("application_id", id).maybeSingle(),
    client.from("application_messages").select("id, author_side, body, created_at").eq("application_id", id).order("created_at").limit(200),
    client.from("document_ai_prechecks").select("document_id, status, summary, findings, created_at").eq("application_id", id),
    membership.role === "store_admin" ? client.rpc("store_member_emails", { p_store_id: storeId }) : Promise.resolve({ data: [] }),
    client.from("platform_settings").select("commission_rate_bps, late_fee_bps, late_interest_monthly_bps").eq("singleton", true).maybeSingle(),
    client.rpc("store_effective_fees").maybeSingle<{ commission_rate_bps: number | null }>(),
    client.rpc("application_document_access", { p_application_id: id }),
  ]);
  if (!customer) notFound();
  const { data: automatic } = sale
    ? await client.from("pix_automatic_authorizations").select("status, copy_paste, expires_at").eq("sale_id", sale.id).order("created_at", { ascending: false }).limit(1).maybeSingle()
    : { data: null };
  const { erro, cancelado, entrada, venda, enviada } = query;
  const [
    { data: cancellationRows }, { data: cancellationPreview }, { data: delivery, error: deliveryError },
    { data: installments }, { data: contractRow, error: contractError }, { data: agreementRows }, { data: portalLink },
    { data: advance, error: advanceError }, { data: payoutStore },
  ] = await Promise.all([
    sale ? client.from("sale_cancellation_requests").select("id, kind, reason, status, created_at, decided_at, decision_note").eq("sale_id", sale.id).order("created_at", { ascending: false }) : Promise.resolve({ data: [] as CancellationRequest[] }),
    sale && sale.status === "active" && storeCan(membership, "vendas_cancelar")
      ? client.rpc("sale_cancellation_preview", { p_sale_id: sale.id }) : Promise.resolve({ data: null }),
    sale ? client.from("sale_deliveries").select("product_serial, delivered_on, scheduled_on, warranty_months, checklist, notes").eq("sale_id", sale.id).maybeSingle() : Promise.resolve({ data: null, error: null }),
    sale
      ? client.from("installments").select("id, installment_number, due_on, amount_cents, status, boleto_url, digitable_line, agreement_id")
        .eq("sale_id", sale.id).order("installment_number", { ascending: true })
      : { data: [] },
    sale
      ? client.from("sale_contracts").select("status, template_version, body, body_sha256, accepted_pdf_sha256, accepted_channel, created_at, accepted_at, accepted_name, accepted_ip, accepted_user_agent").eq("sale_id", sale.id).maybeSingle()
      : { data: null, error: null },
    sale
      ? client.from("agreements").select("id, status, original_cents, late_charges_cents, discount_cents, total_cents, entry_cents, store_share_cents, note, created_at")
        .eq("sale_id", sale.id).neq("status", "cancelled").order("created_at", { ascending: false }).limit(1)
      : { data: [] },
    sale
      ? client.from("customer_portal_links").select("created_at, last_viewed_at, view_count").eq("sale_id", sale.id).is("revoked_at", null).gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false }).limit(1).maybeSingle()
      : { data: null },
    // The store's advance for this sale (financeiro permission only; the other profiles never see advances).
    sale && sale.payout_model === "advance" && storeCan(membership, "repasses_ler")
      ? client.from("store_payouts").select("id, status, amount_cents, created_at, approved_at, completed_at").eq("store_id", storeId).eq("sale_id", sale.id).eq("source", "advance").order("created_at", { ascending: false }).order("id").limit(1).maybeSingle()
      : { data: null, error: null },
    sale && sale.payout_model === "advance" && storeCan(membership, "repasses_ler") ? client.from("stores").select("payout_method").eq("id", storeId).maybeSingle() : { data: null },
  ]);
  const { data: cancelBlocker } = sale && sale.status === "active" ? await client.rpc("sale_cancel_blocker", { p_sale_id: sale.id }) : { data: null };
  const precheckOf = new Map(((precheckRows ?? []) as DocumentPrecheck[]).map((row) => [row.document_id, row]));
  const verificationRows = (verifications ?? []) as VerificationRow[];
  const verifiedRecently = verifiedWithinDay(verificationRows.map((row) => row.verified_at));
  const flagByDocument = new Map((flags ?? []).map((row) => [row.document_id, row.issue as string]));
  const decision = decisions?.[0];
  const policy = readCollectionPolicy(feeSettings);
  // The store's own commission (per-store terms) wins over the platform default.
  const commissionBps = Number(storeFees?.commission_rate_bps ?? feeSettings?.commission_rate_bps ?? 0);
  const agreementRow = agreementRows?.[0];
  const { data: agreementInstallments } = agreementRow
    ? await client.from("agreement_installments").select("id, number, is_entry, due_on, amount_cents, status, paid_at, paid_amount_cents, boleto_url, digitable_line").eq("agreement_id", agreementRow.id).order("number")
    : { data: [] };
  const agreement: AgreementView | null = agreementRow ? { ...agreementRow, installments: agreementInstallments ?? [] } as AgreementView : null;
  const approvalValid = decision?.action === "approved" && decision.valid_until >= today;
  const activeDocuments = (documents ?? []).filter((document) => document.active);
  const identityCaptureAvailable = activeDocuments.some((document) => document.document_type === "identity" && ["image/jpeg", "image/png"].includes(document.mime_type));
  const replacedDocuments = (documents ?? []).filter((document) => !document.active);
  const paidCount = (installments ?? []).filter((item) => item.status === "paid").length;
  const phoneDigits = customer.phone.replace(/\D/g, "");
  const canSell = storeCan(membership, "propostas_complementar");
  const canSensitive = storeCan(membership, "vendas_concluir");
  const canReadContract = storeCan(membership, "documentos_ler");
  const canEditDelivery = storeCan(membership, "pos_venda_ler") && storeCan(membership, "pos_venda_editar");
  const listQuery = applicationListQuery(query.voltar);
  const fichasQuery = fichasListQuery(query.voltarFichas, sealQuery);
  const contextualQuery = applicationReturnParam(listQuery);
  const detailPath = `/loja/solicitacoes/${id}`;
  const detailsHref = contextualQuery ? `${detailPath}?${contextualQuery}` : detailPath;
  const chatReturn = [contextualQuery, fichasReturnParam(fichasQuery)].filter(Boolean).join("&");
  const chatHref = chatReturn ? `${detailPath}?${chatReturn}` : detailPath;
  const saleHref = contextualQuery ? `${detailPath}/venda?${contextualQuery}` : `${detailPath}/venda`;
  const summaryHref = contextualQuery ? `${detailPath}/resumo?${contextualQuery}` : `${detailPath}/resumo`;
  const canRedo = canSell && !application.discarded_at && (["rejected", "cancelled"].includes(application.status) || (application.status === "approved" && !approvalValid));
  const newForCustomer = `/loja/solicitacoes/nova?cliente=${application.customer_id}`;
  const nextSaleStep = storeSaleStep({
    detailHref: detailsHref, saleHref, approved: application.status === "approved" && approvalValid, approvalUntil: decision?.valid_until,
    sale, contractStatus: contractRow?.status, contractUnavailable: Boolean(contractError), contractRestricted: !canReadContract,
    canAccept: storeCan(membership, "propostas_aceite"), canComplete: canSensitive, canEditDelivery,
    delivery, deliveryUnavailable: Boolean(deliveryError),
  });
  // AI pre-check (advisory): runs for documents without one while the application is still open at the counter.
  const precheckOpen = ["draft", "submitted", "in_review", "needs_information"].includes(application.status) && storeCan(membership, "documentos_ler")
    && aiReviewConfigured();
  const precheckPending = precheckOpen ? activeDocuments.filter((document) => !precheckOf.has(document.id)).map((document) => document.id) : [];
  const precheckRetry = precheckOpen ? activeDocuments.filter((document) => {
    const row = precheckOf.get(document.id);
    return row && (row.status === "unavailable" || (row.status === "pending" && stalePrecheck(row.created_at)));
  }).map((document) => document.id) : [];

  const primaryAction = canSell && !application.discarded_at && ["needs_information", "draft"].includes(application.status)
    ? <Link className="button-primary" href={`/loja/solicitacoes/nova?retomar=${application.id}${contextualQuery ? `&${contextualQuery}` : ""}`}>{application.status === "draft" ? "Continuar preenchimento" : "Enviar documentos"}</Link>
    : null;
  const moreActions = <>
    {phoneDigits.length >= 10 && <a className="button-secondary" href={`tel:+55${phoneDigits}`}><Phone size={16} aria-hidden /> Ligar</a>}
    <PrintCarnetButton label="Imprimir" />
    {sale && <Link href={summaryHref} className="button-secondary"><ReceiptText size={16} aria-hidden /> Resumo e recibo</Link>}
    {canRedo && <Link className="button-secondary" href={`${newForCustomer}${contextualQuery ? `&${contextualQuery}` : ""}`}>Nova solicitação para este cliente</Link>}
    <Link href={`/loja/suporte?solicitacao=${application.id}#novo`} className="button-secondary"><LifeBuoy size={16} aria-hidden /> Falar com a CredMaisPay</Link>
  </>;

  // Reminders the seller sends from the counter: WhatsApp text only, nothing is sent by the system.
  const firstName = customer.full_name.split(/\s+/)[0];
  const wa = (text: string) => phoneDigits.length >= 10 ? `https://wa.me/55${phoneDigits}?text=${encodeURIComponent(text)}` : null;
  const entryPending = Boolean(sale && sale.status === "active" && sale.entry_charge_method !== "store_pix" && sale.entry_cents > 0 && !["paid", "not_required", "cancelled"].includes(sale.entry_status));
  const redoHref = `${newForCustomer}&valor=${(application.proposed_sale_amount_cents / 100).toFixed(2)}&entrada=${(application.proposed_entry_cents / 100).toFixed(2)}&parcelas=${application.proposed_installment_count}&frequencia=${application.proposed_payment_frequency}${contextualQuery ? `&${contextualQuery}` : ""}`;
  const awaitingAccept = Boolean(sale && sale.status === "active" && contractRow?.status === "pending");
  const renewVerification = awaitingAccept && !verifiedRecently;
  const lastVerificationAt = verificationRows.find((row) => row.verified_at)?.verified_at;
  const requestDocumentsHref = application.status === "needs_information" ? wa(`Olá, ${firstName}! Aqui é da ${storeName}. Para continuar a análise do seu crediário, precisamos de mais informações${decision?.reason ? `: ${decision.reason}` : ""}. Pode enviar por aqui ou trazer na loja?`) : null;
  const reminders = [
    ...(application.status === "approved" && approvalValid ? [{ label: "Avisar da aprovação", href: wa(`Boa notícia, ${firstName}! Seu crediário foi aprovado na ${storeName}. A aprovação vale até ${formatDay(decision!.valid_until)}. Venha à loja para concluir a compra.`) }] : []),
    ...(awaitingAccept ? [{ label: "Lembrar do aceite do contrato", href: wa(`Olá, ${firstName}! Falta só aceitar o contrato da sua compra na ${storeName}. Leva um minuto, pelo celular ou aqui na loja.`) }] : []),
    ...(entryPending && sale ? [{ label: "Lembrar da entrada", href: wa(`Olá, ${firstName}! A entrada de ${formatCents(sale.entry_cents)} da sua compra na ${storeName} ainda está pendente. Posso mandar o Pix?`) }] : []),
    ...(sale && sale.status === "active" ? [{ label: "Enviar resumo", href: wa(`Resumo da sua compra na ${storeName}: ${sale.installment_count}x de ${formatCents(sale.installment_cents)} (${frequencyLabel(sale.payment_frequency).toLowerCase()}), total das parcelas ${formatCents(sale.total_installments_cents)}${sale.entry_cents > 0 ? `, entrada de ${formatCents(sale.entry_cents)}` : ""}. Protocolo ${application.protocol}.`) }] : []),
  ];
  const HERO_TITLE: Record<string, string> = { draft: "Termine a ficha", submitted: "Na fila da análise", in_review: "Em análise agora", needs_information: "A análise pediu informações", approved: approvalValid ? "Aprovada: conclua a venda" : "Aprovação expirada", sale_completed: "Venda concluída", rejected: "Recusada pela análise", cancelled: "Solicitação cancelada" };

  // Vertical timeline (sent, review, decision, sale): same progress rule as the status steps, times from the records.
  const eventAt = (type: string) => (events ?? []).find((event) => event.event_type === type)?.created_at ?? null;
  const closed = application.status === "rejected" || application.status === "cancelled";
  const reached = application.status === "sale_completed" ? 4 : application.status === "approved" ? 3 : closed ? 2
    : ["submitted", "in_review", "needs_information"].includes(application.status) ? 1 : 0;
  const finalDecision = (decisions ?? []).find((item) => item.action === "approved" || item.action === "rejected");
  const askedAt = application.status === "needs_information" ? (decisions ?? []).find((item) => item.action === "needs_information")?.created_at ?? null : null;
  const timeline = [
    { label: "Enviada para análise", at: application.submitted_at ?? eventAt("application.submitted"), wait: "Ainda não enviada" },
    { label: application.status === "needs_information" ? "Falta informação: sua vez" : "Em análise", at: askedAt ?? eventAt("application.review_started"), wait: "Na fila da análise" },
    { label: application.status === "rejected" ? "Recusada" : application.status === "cancelled" ? "Cancelada" : application.status === "approved" && !approvalValid ? "Aprovação expirada" : finalDecision?.action === "approved" ? "Aprovada" : "Decisão", at: application.status === "cancelled" ? null : finalDecision?.created_at ?? null, wait: "Aguardando a decisão" },
    { label: application.status === "approved" && approvalValid ? "Concluir venda: sua vez" : "Venda concluída", at: eventAt("sale.completed"), wait: application.status === "approved" && approvalValid ? `Aprovação vale até ${formatDay(decision!.valid_until)}` : "Depois da aprovação" },
  ].map((step, index) => ({ ...step, state: closed && index === 2 ? "failed" : index < reached ? "done" : index === reached && !closed ? (application.status === "needs_information" && index === 1 ? "turn" : "current") : "todo" }));
  const documentState = (id: string) => flagByDocument.has(id) ? <StoreStatusPill tone="bad" icon={RotateCcw}>Reenviar</StoreStatusPill>
    : ["approved", "sale_completed"].includes(application.status) ? <StoreStatusPill tone="good" icon={Check}>Aceito</StoreStatusPill>
    : closed ? null : <StoreStatusPill tone="warn" icon={Hourglass}>Pendente</StoreStatusPill>;

  // What the analyst asked for: requested document groups plus documents marked with a problem.
  const missing = application.status === "needs_information" ? [
    ...((decision?.requested_documents as string[] | undefined) ?? []).map((group) => `Enviar ${({ identity: "identidade", address: "comprovante de endereço", bank_statement: "os três extratos", income: "comprovante de renda", other: "outro documento" } as Record<string, string>)[group] ?? group}`),
    ...activeDocuments.filter((document) => flagByDocument.has(document.id)).map((document) => `Reenviar ${(DOCUMENT_LABELS[document.document_type] ?? "documento").toLowerCase()}: ${flagByDocument.get(document.id)}`),
  ] : [];

  // Landing state right after sending (?enviada=1): protocol, what happens next and the two follow-ups.
  const justSent = Boolean(enviada) && ["submitted", "in_review"].includes(application.status);

  return <div className="page-content ob-page lv-page">
    {awaitingAccept && <AutoRefresh seconds={8} />}
    <div className="no-print"><StoreCrumb parent={fichasQuery ? "Fichas online" : "Solicitações"} href={fichasQuery ? fichasListHref(fichasQuery) : applicationListHref(listQuery)}>{application.protocol}</StoreCrumb></div>
    {justSent && <section className="ob-card ob-dark lv-sent om-rise" role="status" aria-labelledby="sent-title">
      <div className="ob-head"><h2 id="sent-title"><CheckCircle2 size={18} aria-hidden /> Solicitação enviada para análise</h2><span className="om-live" aria-hidden="true" /></div>
      <div className="lv-sent-protocol"><span className="ob-label">Protocolo</span><strong>{application.protocol}</strong><CopyProtocol value={application.protocol} className="ob-btn" /></div>
      <ol className="lv-sent-steps">
        <li><strong>Análise humana</strong><span>A equipe da CredMaisPay confere os dados, os documentos e a proposta{application.customer_waiting ? ". O cliente aguardando na loja tem prioridade na fila" : ""}.</span></li>
        <li><strong>Se faltar algo</strong><span>A solicitação volta para a sua vez com o pedido da análise. Você responde e envia por esta ficha.</span></li>
        <li><strong>Como a loja fica sabendo</strong><span>A decisão aparece nesta ficha, em Notificações e num aviso no painel aberto. Aprovada, conclua a venda com o cliente dentro da validade.</span></li>
      </ol>
      <div className="lv-sent-acts no-print">
        <a className="ob-btn is-dark" href="#dados-solicitacao"><FileText size={16} aria-hidden /> Abrir ficha</a>
        {storeCan(membership, "propostas_criar") && <Link className="ob-btn" href={contextualQuery ? `/loja/solicitacoes/nova?${contextualQuery}` : "/loja/solicitacoes/nova"}><FilePlus2 size={16} aria-hidden /> Nova solicitação</Link>}
      </div>
    </section>}
    {query.gestao && <p className="info-banner" role="status">Proposta atualizada.</p>}
    {query.erro === "gestao" && <p className="form-error" role="alert">Não foi possível concluir. Só propostas encerradas podem ser arquivadas; descarte exige rascunho sem histórico enviado. Para duplicar, restaure primeiro o cadastro do cliente.</p>}
    {application.archived_at && <p className="info-banner" role="status">Proposta arquivada. Contratos, cobranças e saldos permanecem disponíveis.</p>}
    {application.discarded_at && <p className="info-banner" role="status">Rascunho descartado. Restaure pelo menu Ações antes de continuar.</p>}
    <header className="ob-hello scroll-mt-24" id="dados-solicitacao" tabIndex={-1}>
      <div>
        {!justSent && <p className="flex flex-wrap items-center gap-2">Solicitação {application.protocol}<CopyProtocol value={application.protocol} className="ob-chip no-print" /></p>}
        <h1 className="break-words">{customer.full_name}</h1>
        <p className="flex flex-wrap items-center gap-2"><StoreApplicationStatus status={application.status === "approved" && !approvalValid ? "expired" : application.status} /><span>Criada em {formatDateTime(application.created_at)}</span>{application.customer_waiting && ["submitted", "in_review"].includes(application.status) && <WaitTimer since={application.submitted_at ?? application.created_at} />}</p>
      </div>
      <div className="inline-actions ob-acts no-print">
        {sale?.payout_model === "advance" && storeCan(membership, "repasses_ler") && <a className="button-secondary" href="#antecipacao">Conferir repasse</a>}
        {application.status === "draft" && primaryAction}
        {canRedo && <Link href={redoHref} className="button-primary">Refazer com ajustes</Link>}
        {phoneDigits.length >= 10 && <a className="icon-action" href={`https://wa.me/55${phoneDigits}`} target="_blank" rel="noreferrer" aria-label={`WhatsApp de ${customer.full_name}`} title="WhatsApp"><MessageCircle size={17} aria-hidden /></a>}
        {canSell
          ? <ApplicationManagementMenu id={application.id} status={application.status} archived={Boolean(application.archived_at)} discarded={Boolean(application.discarded_at)}>{moreActions}</ApplicationManagementMenu>
          : <ActionMenu title="Ações da proposta">{moreActions}</ActionMenu>}
      </div>
    </header>

    {erro === "contrato" && <div className="form-error" role="alert">A venda não foi concluída porque o modelo do contrato não está configurado. Avise a CredMaisPay para configurá-lo e tente novamente.</div>}
    {erro === "venda" && <div className="form-error" role="alert">Não foi possível concluir a venda. Confira se a aprovação está válida e se a primeira parcela vence entre hoje e os próximos 90 dias.</div>}
    {venda && <div className="info-banner" role="status">Venda concluída. Confira o próximo passo desta compra.</div>}
    {nextSaleStep && <div id={application.status === "approved" ? "concluir" : undefined} className="scroll-mt-24" tabIndex={application.status === "approved" ? -1 : undefined}>
      <SaleNextAction step={nextSaleStep} />
      {canSensitive && application.status === "approved" && approvalValid && commissionBps > 0 && <p className="status-explainer">Valor previsto para a loja: {formatCents(decision!.approved_sale_amount_cents - Math.round(decision!.approved_sale_amount_cents * commissionBps / 10000))} após a comissão de {(commissionBps / 100).toFixed(2).replace(".", ",")}%. Acompanhe a liberação em Recebimentos.</p>}
    </div>}
    {application.status === "needs_information" && <section className="ob-card lv-asked scroll-mt-24" id="pendencia" tabIndex={-1} aria-labelledby="asked-title">
      <div className="ob-head"><h2 id="asked-title">A análise pediu informações{askedAt ? <small> · {formatDateTime(askedAt)}</small> : null}</h2></div>
      {decision?.reason && <blockquote>{decision.reason}</blockquote>}
      {missing.length > 0 ? <ul className="lv-asked-list">{missing.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul> : !decision?.reason && <p>Confira o pedido na <a className="table-link" href="#conversa">conversa com o analista</a>.</p>}
      {(documentsError || flagsError) && <ErrorNote retry>Não foi possível conferir todos os anexos e marcações da análise. Tente novamente antes de reenviar.</ErrorNote>}
      {canSell ? <p className="ob-quiet">Envie o que foi pedido. Os documentos que você mantiver continuam valendo.</p> : <p className="ob-quiet">Peça a quem tem autorização de venda para responder ao pedido.</p>}
      <div className="ob-acts no-print">{primaryAction}{requestDocumentsHref && <a className="button-secondary" href={requestDocumentsHref} target="_blank" rel="noreferrer"><MessageCircle size={16} aria-hidden /> Pedir pelo WhatsApp</a>}</div>
    </section>}

    <div className="lv-split lv-ficha-top">
    {STATUS_HELP[application.status] && <section className="ob-card ob-dark lv-next" aria-labelledby="next-action">
      <div className="ob-head"><h2 id="next-action">{nextSaleStep || application.status === "needs_information" ? "Condições da proposta" : HERO_TITLE[application.status] ?? "Situação da solicitação"}</h2>{["submitted", "in_review"].includes(application.status) && <span className="om-live" aria-hidden="true" />}</div>
      {!nextSaleStep && application.status !== "needs_information" && <p>{application.discarded_at ? "Restaure o rascunho pelo menu Ações para voltar ao preenchimento." : application.status === "approved" && !approvalValid ? "Abra uma nova solicitação para consultar outras condições." : STATUS_HELP[application.status]}{application.submitted_at && ["submitted", "in_review"].includes(application.status) ? ` Enviada ${elapsed(application.submitted_at)}.` : ""}</p>}
      {application.status === "draft" && !canSell && !application.discarded_at && <p className="text-muted">Peça a quem tem autorização de venda para continuar o preenchimento.</p>}
      <dl className="lv-facts om-stagger">
        <div><dt>Valor da venda</dt><dd>{formatCents(application.proposed_sale_amount_cents)}</dd></div>
        <div><dt>Entrada</dt><dd>{formatCents(application.proposed_entry_cents)}</dd></div>
        <div><dt>Parcelamento</dt><dd>{application.proposed_installment_count} × {formatCents(application.proposed_installment_cents)}</dd></div>
        <div><dt>1º vencimento</dt><dd>{formatDay(application.proposed_first_due_on)}</dd></div>
      </dl>
      {reminders.length > 0 && <div className="lv-quick no-print">{reminders.map((item) => item.href ? <a key={item.label} className="ob-chip" href={item.href} target="_blank" rel="noreferrer"><MessageCircle size={16} aria-hidden /> {item.label}</a> : null)}{phoneDigits.length < 10 && <small className="ob-quiet">Atualize o telefone do cliente para enviar pelo WhatsApp.</small>}</div>}
    </section>}
    <section className="ob-card" aria-labelledby="timeline-title">
      <div className="ob-head"><h2 id="timeline-title">Andamento</h2></div>
      <ol className="lv-vtimeline">{timeline.map((step, index) => <li key={index} className={`is-${step.state}`} aria-current={step.state === "current" || step.state === "turn" ? "step" : undefined}>
        <span className="lv-vt-dot" aria-hidden="true">{step.state === "done" ? <Check size={12} /> : index + 1}</span>
        <div><strong>{step.label}</strong><small>{step.at ? formatDateTime(step.at) : step.state === "done" ? "Concluída" : step.wait}</small></div>
      </li>)}</ol>
    </section>
    </div>
    {["submitted", "in_review"].includes(application.status) && <Suspense fallback={null}><AnalysisTimeNote client={client} /></Suspense>}
    {["draft", "submitted", "in_review", "needs_information", "approved"].includes(application.status) && <OtherLateNotice client={client} customerId={application.customer_id} exceptSaleId={sale?.id} />}
    {application.status !== "draft" && <ApplicationChat applicationId={application.id} messages={(messageRows ?? []) as ApplicationMessage[]} side="store" back={chatHref} error={erro === "mensagem"} />}

    {enviada && !justSent && <div className="info-banner" role="status">Solicitação enviada para análise. A CredMaisPay avisa aqui assim que houver decisão.</div>}
    {entrada && <div className="info-banner" role="status">{sale?.entry_charge_method === "store_pix" ? "Pix de repasse gerado. Este código é da loja para a CredMaisPay; não o envie ao cliente." : "Pix da entrada gerado. Envie o código ao cliente."}</div>}
    {cancelado && <div className="info-banner" role="status">Solicitação cancelada. Ela continua no histórico com o motivo registrado.</div>}
    {erro === "entrada-uncertain" && <div className="form-error mb-4" role="alert">O Asaas pode ter recebido o pedido, mas não confirmou o resultado. Não tente gerar outra cobrança; peça à CredMaisPay para conferir a autorização antes de continuar.</div>}
    {erro === "cancelamento" && <div className="form-error mb-4" role="alert">Não foi possível cancelar. Informe o motivo, confirme e verifique se a solicitação ainda pode ser cancelada.</div>}
    {erro === "entrega" && <div className="form-error mb-4" role="alert">Não foi possível salvar os dados da entrega. Confira os campos e tente de novo.</div>}
    {erro === "transferir" && <div className="form-error mb-4" role="alert">Não foi possível transferir a solicitação. Escolha um vendedor ativo da loja e tente de novo.</div>}
    {query.entrega && <div className="info-banner" role="status">Dados da entrega salvos.</div>}
    {query.transferida && <div className="info-banner" role="status">Solicitação transferida. O vendedor foi avisado.</div>}
    {query.pedido && <div className="info-banner" role="status">{query.pedido === "desistiu" ? "Pedido de cancelamento retirado. A venda continua ativa." : "Pedido de cancelamento enviado. A CredMaisPay avisa aqui quando decidir."}</div>}
    {erro === "desistir-cancelamento" && <div className="form-error mb-4" role="alert">Não foi possível retirar o pedido. Ele pode já ter sido decidido pela CredMaisPay.</div>}
    {erro === "pedido-cancelamento" && <div className="form-error mb-4" role="alert">Não foi possível enviar o pedido. Informe o motivo (5 a 280 caracteres) e confira se a venda está ativa.</div>}
    {(flags ?? []).length > 0 && ["submitted", "in_review", "draft"].includes(application.status) && <div className="form-error" role="alert">A análise marcou {(flags ?? []).length} documento(s) com problema. <a className="table-link" href="#documentos">Confira os documentos anexados</a> e acompanhe o pedido da análise.</div>}

    <div className="detail-main">
      <div>
        <section className="detail-card">
          <h2>Proposta enviada</h2><p>{application.sale_description || "Venda parcelada"}</p>
          <div className="detail-data-grid">
            <Data label="Valor da venda" value={formatCents(application.proposed_sale_amount_cents)} />
            <Data label="Entrada proposta" value={formatCents(application.proposed_entry_cents)} />
            <Data label="Parcelamento" value={`${application.proposed_installment_count} × ${formatCents(application.proposed_installment_cents)} · ${frequencyLabel(application.proposed_payment_frequency)}`} />
            <Data label="Primeiro vencimento sugerido" value={formatDay(application.proposed_first_due_on)} />
          </div>
          {decision && <div className="mt-5 border-t border-line pt-4">
            <h2>Resposta da análise</h2>
            <p className="status-explainer">{decision.action === "approved" ? `Aprovada até ${formatDay(decision.valid_until)}.` : decision.action === "rejected" ? "Solicitação recusada. A decisão é da CredMaisPay; você pode enviar uma nova solicitação com outras condições." : "O operador pediu informações adicionais."}</p>
            {decision.action === "approved" && <div className="detail-data-grid mt-4">
              <Data label="Valor aprovado" value={formatCents(decision.approved_sale_amount_cents)} />
              <Data label="Entrada aprovada" value={formatCents(decision.approved_entry_cents)} />
              <Data label="Frequência aprovada" value={frequencyLabel(decision.approved_payment_frequency ?? application.proposed_payment_frequency)} />
              <Data label="Acréscimo por parcela" value={`${(decision.approved_addon_rate_bps / 100).toFixed(2).replace(".", ",")}%`} />
              <Data label="Parcelamento" value={`${decision.approved_installment_count} × até ${formatCents(decision.approved_installment_cents)}`} />
              <Data label="Total das parcelas" value={formatCents(decision.approved_total_installments_cents)} />
            </div>}
            {decision.reason && <p className="decision-reason mt-3">{decision.reason}</p>}
            {decision.action === "approved" && !approvalValid && application.status === "approved" && <p className="decision-reason mt-3">A validade da aprovação terminou e a venda não pode mais ser concluída com ela. Envie uma nova solicitação para este cliente.</p>}
          </div>}
        </section>

        {sale && <section className="detail-card">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div><h2>Parcelas da venda</h2><p className="mt-1.5 text-xs text-muted">{frequencyLabel(sale.payment_frequency)} · total {formatCents(sale.total_installments_cents)} · acréscimo de {((sale.addon_rate_bps ?? 0) / 100).toFixed(2).replace(".", ",")}% por parcela · {paidCount}/{sale.installment_count} pagas</p>{Number(sale.commission_cents) > 0 && <p className="mt-1 text-xs text-muted">Comissão CredMaisPay de {(Number(sale.commission_rate_bps) / 100).toFixed(2).replace(".", ",")}% sobre o produto: {formatCents(Number(sale.commission_cents))}.{sale.payout_model === "advance" && storeCan(membership, "repasses_ler") && <> <a className="underline" href="#antecipacao">Conferir líquido e situação do repasse</a>.</>}</p>}</div>
            <Link href={`/crediario/carnes/${sale.id}`} className="button-secondary"><ReceiptText size={16} /> Abrir carnê</Link>
          </div>
          {(() => {
            const open = (installments ?? []).filter((item) => item.status !== "paid" && item.status !== "cancelled" && !item.agreement_id);
            const next = [...open].sort((a, b) => a.due_on.localeCompare(b.due_on))[0];
            const late = open.filter((item) => item.due_on < today);
            return <div className="detail-data-grid mt-3">
              <Data label="Saldo em aberto" value={formatCents(open.reduce((sum, item) => sum + Number(item.amount_cents), 0))} />
              <Data label="Próximo vencimento" value={next ? `${formatDay(next.due_on)} · ${formatCents(Number(next.amount_cents))}` : "Nenhum"} />
              <Data label="Pagas" value={`${paidCount} de ${sale.installment_count}`} />
              <Data label="Em atraso" value={late.length ? `${late.length} parcela(s)` : "Nenhuma"} />
            </div>;
          })()}
          <ul className="store-financial-cards store-installment-cards" aria-label="Parcelas da venda">{(installments ?? []).map((item) => {
            const display = installmentDisplay(item.status, item.due_on, today);
            const href = typeof item.boleto_url === "string" && item.boleto_url.startsWith("https://") ? item.boleto_url : null;
            return <li key={item.id}>
              <div className="store-financial-card-heading"><strong>Parcela {item.installment_number}/{sale.installment_count}</strong><strong className="store-financial-amount">{formatCents(item.amount_cents)}</strong></div>
              <p>Vencimento: {formatDay(item.due_on)}</p>
              <span className={`status-pill ${item.agreement_id ? "status-review" : display.tone}`}>{item.agreement_id ? "Renegociada" : display.label}</span>
              {display.overdue && !item.agreement_id && <p>Valor atualizado: <strong>{formatCents(item.amount_cents + lateChargesCents(item.amount_cents, item.due_on, today, policy))}</strong></p>}
              {href ? <a className="button-secondary" href={href} target="_blank" rel="noreferrer">Abrir boleto</a> : <p>{item.status === "scheduled" ? "Aguardando emissão pela CredMaisPay" : "Boleto não disponível"}</p>}
            </li>;
          })}</ul>
          <div className="store-financial-table mt-3 overflow-x-auto"><table className="installment-table min-w-[540px]"><thead><tr><th>Parcela</th><th>Vencimento</th><th>Valor</th><th>Situação</th><th>Boleto</th></tr></thead><tbody>
            {(installments ?? []).map((item) => {
              const display = installmentDisplay(item.status, item.due_on, today);
              const href = typeof item.boleto_url === "string" && item.boleto_url.startsWith("https://") ? item.boleto_url : null;
              return <tr key={item.id}><td>{item.installment_number}/{sale.installment_count}</td><td>{formatDay(item.due_on)}</td><td className="font-bold">{formatCents(item.amount_cents)}</td><td>{item.agreement_id ? <span className="status-pill status-review">Renegociada</span> : <span className={`status-pill ${display.tone}`}>{display.label}</span>}{display.overdue && !item.agreement_id && <small>atualizado {formatCents(item.amount_cents + lateChargesCents(item.amount_cents, item.due_on, today, policy))}</small>}</td><td>{href ? <a className="table-link action-control" href={href} target="_blank" rel="noreferrer">Abrir boleto</a> : <span className="text-muted">{item.status === "scheduled" ? "Aguardando emissão pela CredMaisPay" : "—"}</span>}</td></tr>;
            })}
          </tbody></table></div>
        </section>}
        {sale && sale.payout_model === "advance" && storeCan(membership, "repasses_ler") && <AdvanceCard sale={sale} contract={contractRow} payout={advance} protocol={application.protocol} hasPayoutAccount={Boolean(payoutStore?.payout_method)} unavailable={Boolean(advanceError)} />}
        {sale && agreement && <AgreementCard agreement={agreement} area="store" applicationId={application.id} today={today} policy={policy} payoutModel={sale.payout_model} />}

        <section className="detail-card">
          <h2>Dados do cliente</h2><p>Informações enviadas pela equipe da loja.</p>
          <div className="detail-data-grid">
            <Data label="CPF" value={formatCpf(customer.cpf)} /><Data label="Nascimento" value={customer.birth_date ? formatDay(customer.birth_date) : "—"} />
            <Data label="Telefone" value={customer.phone ? maskPhone(customer.phone) : customer.phone} /><Data label="E-mail" value={customer.email} />
            <Data label="Endereço" value={[customer.address_line, customer.address_number ?? "s/n", customer.address_complement].filter(Boolean).join(", ")} />
            <Data label="Bairro / cidade" value={[customer.neighborhood, customer.city, customer.state].filter(Boolean).join(" · ")} />
            <Data label="Profissão" value={customer.occupation ?? "—"} /><Data label="Renda mensal informada" value={customer.monthly_income_cents == null ? "—" : formatCents(customer.monthly_income_cents)} />
          </div>
        </section>
      </div>

      <aside className="side-stack">
        {canSell && ["approved", "sale_completed"].includes(application.status) && <div className="lv-stack [&_#verificacao]:scroll-mt-24">
          <VerificationCard applicationId={application.id} rows={renewVerification ? verificationRows.filter((row) => !row.verified_at) : verificationRows} canSend query={{ codigo: query.codigo, verificado: query.verificado, erro: query.erro }} />
          {renewVerification && lastVerificationAt && <p className="status-explainer">A confirmação de {formatDateTime(lastVerificationAt)} passou de 24 horas. Envie outro código para o aceite no balcão.</p>}
        </div>}
        {storeCan(membership, "propostas_aceite") && sale && sale.status === "active" && contractRow?.status === "pending" && <CounterAccept saleId={sale.id} body={contractRow.body} sha256={contractRow.body_sha256} verified={verifiedRecently} />}
        {sale && sale.entry_cents > 0 && sale.entry_status !== "not_required" && <div id="entrada"><EntryChargeCard sale={sale as EntrySale} applicationId={application.id} error={erro} automatic={automatic} canCharge={canSensitive} /></div>}
        {canEditDelivery && sale && sale.status !== "cancelled" && (deliveryError
          ? <section className="detail-card" id="entrega"><h2>Entrega do produto</h2><p role="alert">Não foi possível carregar o andamento da entrega.</p><a href={`${detailsHref}#entrega`} className="button-secondary">Tentar novamente</a></section>
          : <DeliveryCard saleId={sale.id} delivery={delivery as Delivery | null} back={detailsHref} />)}
        {storeCan(membership, "propostas_aceite") && sale && sale.status !== "cancelled" && contractRow?.status !== "pending" && <PortalLinkCard saleId={sale.id} customerPhone={customer.phone} active={portalLink ? { createdAt: portalLink.created_at, lastViewedAt: portalLink.last_viewed_at, views: portalLink.view_count } : null} />}
        {sale && <Suspense fallback={null}><SignatureCard client={client} saleId={sale.id} storeId={storeId} customerName={customer.full_name} canSign={sale.status !== "cancelled"} /></Suspense>}
        {sale && canReadContract && <div id="contrato-status">{contractError
          ? <section className="detail-card"><h2>Contrato</h2><p role="alert">Não foi possível carregar o status do contrato.</p><a href={`${detailsHref}#contrato-status`} className="button-secondary">Tentar novamente</a></section>
          : <><ContractCard contract={contractRow as SaleContract | null} area="store" saleId={sale.id} applicationId={application.id} canManage={false} />{contractRow?.status !== "accepted" && contractRow?.status !== "pending" && <Link href={`/loja/suporte?solicitacao=${application.id}#novo`} className="button-secondary">Pedir ajuda com o contrato</Link>}</>}</div>}
        {sale && <CancellationRequestCard saleId={sale.id} requests={(cancellationRows ?? []) as CancellationRequest[]} back={`/loja/solicitacoes/${application.id}`} saleActive={sale.status === "active"} blocked={cancelBlocker as string | null} preview={cancellationPreview as SaleCancellationPreview | null} canRequest={storeCan(membership, "vendas_cancelar")} />}
        {membership.role === "store_admin" && ((members ?? []) as { user_id: string; email: string }[]).length > 1 && <section className="detail-card no-print"><h2>Vendedor responsável</h2><ModalAction label="Transferir para outro vendedor" title="Transferir para outro vendedor"><p>O vendedor escolhido passa a ser o dono desta solicitação (útil quando cada funcionário vê só as suas).</p>
          <form action={transferApplication} className="inline-actions"><input type="hidden" name="application_id" value={application.id} /><label htmlFor="application-seller">Novo vendedor responsável</label><select id="application-seller" name="user_id" required defaultValue="">{[<option key="none" value="" disabled>Escolha…</option>, ...((members ?? []) as { user_id: string; email: string }[]).map((member) => <option key={member.user_id} value={member.user_id}>{member.email}</option>)]}</select><button className="button-secondary" type="submit">Transferir</button></form></ModalAction></section>}

        <section className="detail-card scroll-mt-24" id="documentos" tabIndex={-1}>
          <h2>Documentos anexados</h2><p>Cada abertura fica registrada na auditoria.{precheckOpen ? " A conferência da IA ajuda a revisar os arquivos. A decisão cabe à análise de crédito." : ""}</p>
          {(precheckPending.length > 0 || precheckRetry.length > 0) && <PrecheckRunner pending={precheckPending} retry={precheckRetry} />}
          <div className="documents-list-light">
            {activeDocuments.map((document) => { const Icon = DOCUMENT_ICONS[document.document_type] ?? FileText; const extension = /\.([a-z0-9]{2,4})$/i.exec(document.file_name ?? "")?.[1]?.toUpperCase(); return <div key={document.id} className={`doc-item ${flagByDocument.has(document.id) ? "is-flagged" : ""}`}><a className="document-link action-control lv-doc" href={`/api/documentos/${document.id}`} target="_blank" rel="noreferrer">
              <span className="lv-doc-thumb" aria-hidden="true"><Icon size={18} />{extension && <b>{extension}</b>}</span>
              <span className="lv-doc-name">{DOCUMENT_LABELS[document.document_type] ?? document.document_type}{document.document_type === "bank_statement" && document.statement_month ? ` · ${formatStatementMonths(document)}` : ""}<small>Enviado em {formatDateTime(document.created_at)}</small></span>
              {documentState(document.id)}<small>Abrir</small>
            </a>{flagByDocument.has(document.id) && <small className="document-flag">Problema apontado pela análise: {flagByDocument.get(document.id)}</small>}<DocumentPrecheckNote precheck={precheckOf.get(document.id)} /></div>; })}
            {documentsError ? <ErrorNote retry>Não foi possível carregar os anexos.</ErrorNote> : activeDocuments.length === 0 && <p className="text-xs text-muted">Nenhum documento ativo.</p>}
          </div>
          {canSell && ["submitted", "in_review", "needs_information"].includes(application.status) && <div className="mt-3">
            <h3 className="insights-title">Conferência de identidade</h3>
            <IdentityLinkForm applicationId={application.id} canCapture={identityCaptureAvailable} />
          </div>}
          {replacedDocuments.length > 0 && <details className="mt-3"><summary className="cursor-pointer text-xs font-semibold text-muted disclosure-button">{replacedDocuments.length} arquivo{replacedDocuments.length === 1 ? "" : "s"} substituído{replacedDocuments.length === 1 ? "" : "s"}</summary>
            <div className="documents-list-light mt-2">{replacedDocuments.map((document) => <a key={document.id} className="document-link superseded-document" href={`/api/documentos/${document.id}`} target="_blank" rel="noreferrer">
              <span className="document-link-main"><FileText size={15} /><span>{DOCUMENT_LABELS[document.document_type] ?? document.document_type}</span></span><small>{formatDateTime(document.created_at)}</small>
            </a>)}</div>
          </details>}
        </section>

        <details className="detail-card">
          <summary className="cursor-pointer disclosure-button"><h2 className="inline">Acessos aos documentos</h2></summary><p className="mt-1.5 mb-3 text-xs text-muted">Quem abriu os documentos desta solicitação (até 200 mais recentes).</p>
          {((documentAccess ?? []) as DocumentAccess[]).length === 0 && <p className="text-xs text-muted">Nenhum acesso registrado.</p>}
          <ol className="timeline">
            {((documentAccess ?? []) as DocumentAccess[]).map((row, index) => <li key={index}><strong>{row.document_type ? DOCUMENT_LABELS[row.document_type] ?? row.document_type : "Documento"}</strong><span>{row.actor}</span><small>{formatDateTime(row.accessed_at)}</small></li>)}
          </ol>
        </details>

        {storeCan(membership, "vendas_cancelar") && ["draft", "submitted", "in_review", "needs_information", "approved"].includes(application.status) && <section className="detail-card">
          <CancelForm action={cancelApplication} hidden={{ application_id: application.id }} summary="Cancelar solicitação" warning="Use quando o cliente desistir. A análise é encerrada e a aprovação, se houver, deixa de valer." button="Cancelar solicitação" reasons={["Cliente desistiu da compra", "Cliente comprou à vista", "Dados enviados com erro", "Produto indisponível", "Condições não atenderam o cliente"]} />
        </section>}

        {decision && <RatingCard applicationId={application.id} rating={rating ?? null} />}
        <details className="detail-card">
          <summary className="cursor-pointer disclosure-button"><h2 className="inline">Histórico</h2></summary><p className="mt-1.5 mb-3 text-xs text-muted">Eventos registrados desta solicitação.</p>
          {(events ?? []).length === 0 && (decisions ?? []).length === 0 && <p className="text-xs text-muted">Nenhum evento registrado ainda.</p>}
          <ol className="timeline">
            {(events ?? []).map((event) => <li key={event.id}><strong>{AUDIT_EVENT_LABELS[event.event_type] ?? event.event_type}</strong><small>{formatDateTime(event.created_at)}</small></li>)}
          </ol>
          {(decisions ?? []).length > 1 && <details className="mt-3"><summary className="cursor-pointer text-xs font-semibold text-muted disclosure-button">Decisões anteriores</summary>
            <ol className="timeline mt-2">{decisions!.slice(1).map((item) => <li key={item.id}><strong>{DECISION_LABELS[item.action] ?? item.action}</strong>{item.reason && <span>{item.reason}</span>}<small>{formatDateTime(item.created_at)}</small></li>)}</ol>
          </details>}
        </details>
      </aside>
    </div>
  </div>;
}

function Data({ label, value }: { label: string; value: string }) {
  return <div className="data-item"><small>{label}</small><strong>{value || "—"}</strong></div>;
}
