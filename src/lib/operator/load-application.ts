import "server-only";
import type { AgreementView } from "@/components/billing/agreement-card";
import { readCollectionPolicy } from "@/lib/billing/late-charges";
import type { requireOperator } from "@/lib/operator/context";
import { loadCpfLinks } from "@/lib/operator/customers";
import { operatorCan } from "@/lib/operator/permissions";
import { todayInBrazil } from "@/lib/ui/labels";
import { maskCpfLastTwo } from "@/lib/ui/masks";
import type { AuditedSaleContract } from "@/lib/contracts/template";

export type OperatorApplicationDetailQuery = {
  gestao?: string; perda?: string; erro?: string; boleto?: string; baixa?: string; cancelado?: string;
  entrada?: string; acordo?: string; contrato?: string; contato?: string; atribuida?: string;
  checklist?: string; nota?: string; reaberta?: string; documento?: string; cobranca?: string;
  via?: string; motivo?: string; proposta?: string; decidida?: string; promessa?: string;
  bureau?: string; capacidade?: string; queue_return?: string; aba?: string; mensagem?: string;
  anexo?: string; prioridade?: string; tarefa?: string; pedir?: string; revisao2?: string;
};

export async function loadOperatorApplication(
  { client, membership: operatorMembership, user }: Awaited<ReturnType<typeof requireOperator>>,
  id: string,
  searchParams: Promise<OperatorApplicationDetailQuery>,
) {
  const [{ data: application }, query] = await Promise.all([
    client.from("applications").select("id, archived_at, discarded_at, protocol, store_id, status, customer_waiting, customer_id, operator_priority, origin, proposed_cash_price_cents, proposed_sale_amount_cents, proposed_entry_cents, proposed_installment_count, proposed_installment_cents, proposed_payment_frequency, proposed_first_due_on, buyer_company, sale_description, submitted_at, created_at")
      .eq("id", id).maybeSingle(),
    searchParams,
  ]);
  if (!application) return null;
  const company = Boolean(application.buyer_company);
  const canCredit = operatorCan(operatorMembership.operator_role, "credit");
  const canFinance = operatorCan(operatorMembership.operator_role, "finance");
  const [
    { data: customer }, { data: store }, { data: documents }, { data: decisions }, { data: sale },
    { data: commitment }, { data: signals }, { count: openedDocuments },
    { data: assignment }, { data: checklist }, { data: notes }, { data: flags },
    { data: nextRows }, { data: aiReview }, similarity, { data: precheckRows }, { data: verifications },
    { data: reviewRows, error: secondReviewError },
  ] = await Promise.all([
    client.from("customers").select("full_name, cpf, birth_date, phone, email, postal_code, address_line, address_number, address_complement, neighborhood, city, state, occupation, monthly_income_cents")
      .eq("id", application.customer_id).maybeSingle(),
    client.from("stores").select("id, name, slug, segment, phone, whatsapp").eq("id", application.store_id).maybeSingle(),
    client.from("application_documents").select("id, document_type, file_name, file_size_bytes, mime_type, statement_month, additional_statement_months, active, created_at, storage_removed_at")
      .eq("application_id", id).neq("document_type", "prescription").order("created_at", { ascending: false }),
    client.from("application_decisions").select("id, action, reason, requested_documents, approved_sale_amount_cents, approved_entry_cents, approved_installment_count, approved_installment_cents, approved_payment_frequency, approved_addon_rate_bps, approved_total_installments_cents, valid_until, created_at")
      .eq("application_id", id).order("created_at", { ascending: false }).limit(10),
    client.from("sales").select("id, status, installment_count, entry_cents, entry_status, entry_charge_id, entry_pix_copy_paste, entry_charge_expires_at, entry_charge_method, entry_paid_at, entry_paid_method, payment_frequency, payout_model, late_fee_bps, late_interest_monthly_bps").eq("application_id", id).maybeSingle(),
    company ? { data: null } : client.rpc("application_income_commitment", { p_application_id: id }),
    company ? { data: null } : client.rpc("application_attention_signals", { p_application_id: id }),
    client.from("audit_events").select("id", { count: "exact", head: true }).eq("application_id", id).eq("event_type", "document.accessed"),
    client.from("application_assignments").select("user_id, assigned_at").eq("application_id", id).maybeSingle(),
    client.from("application_checklists").select("items, updated_at").eq("application_id", id).maybeSingle(),
    client.from("application_notes").select("id, author_id, body, created_at").eq("application_id", id).order("created_at", { ascending: false }).limit(50),
    client.from("document_reviews").select("document_id, issue, flagged_at").eq("application_id", id),
    canCredit ? client.from("applications").select("id").eq("status", "submitted").neq("id", id).order("customer_waiting", { ascending: false }).order("submitted_at", { ascending: true }).limit(1) : { data: [] },
    client.from("application_ai_reviews").select("recommendation, summary, points, auto_result, created_at, documents_ok, document_findings").eq("application_id", id).maybeSingle(),
    !company && canCredit ? client.rpc("operator_customer_similarity_badges", { p_application_ids: [id] }) : null,
    client.from("document_ai_prechecks").select("document_id, status, summary, findings, created_at").eq("application_id", id),
    client.from("customer_verifications").select("channel, destination_hint, created_at, expires_at, verified_at, attempts").eq("application_id", id).order("created_at", { ascending: false }).limit(10),
    canCredit && ["approved", "sale_completed", "expired"].includes(application.status)
      ? client.rpc("credit_second_review_status", { p_application_id: id })
      : { data: null, error: null },
  ]);
  if (!customer) return null;
  const hasAdvance = canFinance && sale?.payout_model === "advance";
  // Preserve tab selection on return from an action and show only sections the operator can use.
  const hasAny = (...keys: (keyof typeof query)[]) => keys.some((key) => Boolean(query[key]));
  const { erro } = query;
  const saleResult = hasAny("boleto", "baixa", "cancelado", "entrada", "contrato", "acordo", "perda") || erro?.startsWith("entrada-") || ["perda", "desfazer-perda", "contrato", "acordo-baixa", "acordo-cancelar", "acordo-cobranca", "baixa", "boleto", "cancelamento", "cobranca", "parcela-cobranca", "nao-cancelavel"].includes(erro ?? "");
  const billingResult = hasAny("contato", "cobranca", "proposta", "promessa") || ["contato", "proposta", "promessa", "retirar"].includes(erro ?? "");
  const tabs: [string, string][] = [["analise", "Análise"]];
  if (sale) tabs.push(["venda", "Venda e parcelas"], ["cobranca", "Cobrança"]);
  if (hasAdvance) tabs.push(["antecipacao", "Antecipação"]);
  tabs.push(["conversa", "Conversa"], ["historico", "Linha do tempo"]);
  const wanted = query.aba ?? (query.mensagem || query.anexo || erro === "mensagem" ? "conversa" : saleResult ? "venda" : billingResult ? "cobranca" : "analise");
  const tab = tabs.some(([name]) => name === wanted) ? wanted : "analise";
  const viewSale = tab === "venda" ? sale : null;
  const viewCollection = tab === "cobranca" ? sale : null;
  const viewConversation = tab === "conversa" && application.status !== "draft";
  const inReview = ["submitted", "in_review"].includes(application.status);
  const waitingStore = application.status === "needs_information";
  const canDecide = inReview && canCredit && (!assignment || assignment.user_id === user.id || operatorCan(operatorMembership.operator_role, "admin"));
  const today = todayInBrazil();
  const [
    { data: installments }, { data: automatic }, { data: contractRow, error: contractError }, { data: agreementRows }, { data: payoffs },
    { data: proposals }, { data: portalLink }, { data: restriction }, { data: contactRows }, { data: advance, error: advanceError },
    linkedLate, { data: creditExposure }, { data: storeExposure }, { data: cancellationPreview }, { data: cancelBlocker },
    { data: settings }, { data: policyRow }, { data: replies }, { data: messageRows }, { data: audit }, { data: documentAccess },
  ] = await Promise.all([
    sale ? client.from("installments").select("id, installment_number, due_on, amount_cents, status, boleto_url, agreement_id, written_off_at, paid_method").eq("sale_id", sale.id).order("installment_number", { ascending: true }) : { data: [] },
    viewSale ? client.from("pix_automatic_authorizations").select("status, copy_paste, expires_at").eq("sale_id", viewSale.id).order("created_at", { ascending: false }).limit(1).maybeSingle() : { data: null },
    viewSale ? client.rpc("read_audited_sale_contract", { p_sale_id: viewSale.id }).maybeSingle<AuditedSaleContract>()
      : sale ? client.from("sale_contracts").select("status").eq("sale_id", sale.id).maybeSingle() : { data: null, error: null },
    viewSale ? client.from("agreements").select("id, status, original_cents, late_charges_cents, discount_cents, total_cents, entry_cents, store_share_cents, note, created_at")
      .eq("sale_id", viewSale.id).neq("status", "cancelled").order("created_at", { ascending: false }).limit(1) : { data: [] },
    viewSale ? client.from("sale_payoffs").select("id, status, original_cents, discount_cents, amount_cents, installment_ids, charge_expires_at, paid_at, paid_amount_cents, created_at").eq("sale_id", viewSale.id).order("created_at", { ascending: false }).limit(5) : { data: [] },
    viewCollection ? client.from("agreement_proposals").select("id, status, entry_cents, installment_count, part_cents, total_cents, first_due_on").eq("sale_id", viewCollection.id).order("created_at", { ascending: false }).limit(5) : { data: [] },
    viewSale ? client.from("customer_portal_links").select("created_at, last_viewed_at, view_count").eq("sale_id", viewSale.id).is("revoked_at", null).gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false }).limit(1).maybeSingle() : { data: null },
    !company && canCredit ? client.from("cpf_restrictions").select("reason, created_at").eq("cpf", customer.cpf).is("removed_at", null).maybeSingle() : { data: null },
    viewCollection ? client.from("collection_contacts").select("id, sale_id, installment_id, channel, outcome, promised_on, note, created_at, promise_status").eq("sale_id", viewCollection.id).order("created_at", { ascending: false }).limit(50) : { data: [] },
    tab === "antecipacao" && hasAdvance ? client.from("store_payouts").select("provider_transfer_id").eq("store_id", application.store_id).eq("sale_id", sale.id).eq("source", "advance").order("created_at", { ascending: false }).order("id").limit(1).maybeSingle() : { data: null, error: null },
    !company && canCredit ? loadCpfLinks(client, customer.cpf).then((links) => links.filter((link) => link.overdue > 0)) : [],
    !company && !sale && canCredit ? client.rpc("cpf_credit_exposure", { p_application_id: id }) : { data: null },
    !sale && canCredit ? client.rpc("store_credit_portfolios", { p_store_ids: [application.store_id] }) : { data: null },
    viewSale?.status === "active" ? client.rpc("sale_cancellation_preview", { p_sale_id: viewSale.id }) : { data: null },
    viewSale?.status === "active" ? client.rpc("sale_cancel_blocker", { p_sale_id: viewSale.id }) : { data: null },
    tab === "analise" && canDecide ? client.from("platform_settings").select("default_addon_rate_bps, default_weekly_rate_bps, default_fortnightly_rate_bps, max_installments, max_installments_by_segment, approval_valid_days").eq("singleton", true).maybeSingle() : { data: null },
    viewSale ? client.rpc("collection_policy_calendar") : { data: null },
    viewConversation ? client.from("reply_templates").select("id, title, body").order("title").limit(200) : { data: [] },
    viewConversation ? client.from("application_messages").select("id, author_side, body, created_at").eq("application_id", id).order("created_at").limit(200) : { data: [] },
    tab === "historico" ? client.from("audit_events").select("id, event_type, created_at").eq("application_id", id).neq("event_type", "contract.accessed").order("created_at", { ascending: false }).limit(20) : { data: [] },
    tab === "historico" ? client.rpc("application_document_access", { p_application_id: id }) : { data: null },
  ]);
  const agreementRow = agreementRows?.[0];
  const { data: agreementInstallments } = agreementRow
    ? await client.from("agreement_installments").select("id, number, is_entry, due_on, amount_cents, status, paid_at, paid_amount_cents, boleto_url, digitable_line, paid_method, payment_version").eq("agreement_id", agreementRow.id).order("number")
    : { data: [] };
  const agreement: AgreementView | null = agreementRow ? { ...agreementRow, installments: agreementInstallments ?? [] } as AgreementView : null;
  const policy = readCollectionPolicy(policyRow, sale ?? null);

  return {
    application, query, customer: canCredit ? customer : { ...customer, cpf: maskCpfLastTwo(customer.cpf) },
    store, documents, decisions, sale, commitment, signals, openedDocuments,
    assignment, checklist, notes, flags, nextRows, aiReview, similarity, precheckRows, verifications,
    canCredit, canFinance, hasAdvance, tabs, tab, inReview, waitingStore, canDecide, today,
    installments, automatic, contractRow, contractError, payoffs, proposals, portalLink, restriction, contactRows, advance,
    advanceError, linkedLate, creditExposure, storeExposure, cancellationPreview, cancelBlocker, settings,
    replies, messageRows, audit, documentAccess, agreement, policy, secondReview: reviewRows?.[0], secondReviewError,
  };
}
