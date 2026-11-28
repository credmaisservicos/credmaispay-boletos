import "server-only";
import type { AgreementView } from "@/components/billing/agreement-card";
import type { CancellationRequest } from "@/components/store/cancellation-request";
import type { requireStoreCan } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import type { AuditedSaleContract } from "@/lib/contracts/template";

export async function loadStoreApplication({ client, membership, storeId }: Awaited<ReturnType<typeof requireStoreCan>>, id: string) {
  const { data: application } = await client.from("applications").select("id, archived_at, discarded_at, protocol, status, customer_id, customer_waiting, proposed_cash_price_cents, proposed_sale_amount_cents, proposed_entry_cents, proposed_installment_count, proposed_installment_cents, proposed_payment_frequency, proposed_first_due_on, sale_description, submitted_at, created_at, updated_at")
      .eq("id", id).eq("store_id", storeId).maybeSingle();
  if (!application) return null;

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
    client.from("sales").select("id, status, sale_amount_cents, entry_cents, installment_count, installment_cents, payment_frequency, addon_rate_bps, total_installments_cents, commission_rate_bps, commission_cents, entry_status, entry_charge_id, entry_pix_copy_paste, entry_charge_expires_at, entry_charge_method, entry_paid_at, payout_model, late_fee_bps, late_interest_monthly_bps")
      .eq("application_id", id).maybeSingle(),
    client.from("audit_events").select("id, event_type, created_at")
      .eq("application_id", id).neq("event_type", "document.accessed").neq("event_type", "contract.accessed").order("created_at", { ascending: false }).limit(20),
    client.from("customer_verifications").select("channel, destination_hint, created_at, expires_at, verified_at, attempts").eq("application_id", id).order("created_at", { ascending: false }).limit(10),
    client.from("document_reviews").select("document_id, issue").eq("application_id", id),
    client.from("application_ratings").select("rating, comment").eq("application_id", id).maybeSingle(),
    client.from("application_messages").select("id, author_side, body, created_at").eq("application_id", id).order("created_at").limit(200),
    client.from("document_ai_prechecks").select("document_id, status, summary, findings, created_at").eq("application_id", id),
    membership.role === "store_admin" ? client.rpc("store_member_emails", { p_store_id: storeId }) : Promise.resolve({ data: [] }),
    client.rpc("collection_policy_calendar"),
    client.rpc("store_effective_fees").maybeSingle<{ commission_rate_bps: number | null }>(),
    client.rpc("application_document_access", { p_application_id: id }),
  ]);
  if (!customer) return null;

  const [
    { data: cancellationRows }, { data: cancellationPreview }, { data: delivery, error: deliveryError },
    { data: installments }, { data: contractRow, error: contractError }, { data: agreementRows }, { data: portalLink },
    { data: advance, error: advanceError }, { data: payoutStore, error: payoutStoreError },
    { data: automatic }, { data: cancelBlocker },
  ] = await Promise.all([
    sale ? client.from("sale_cancellation_requests").select("id, kind, reason, status, created_at, decided_at, decision_note").eq("sale_id", sale.id).order("created_at", { ascending: false }) : Promise.resolve({ data: [] as CancellationRequest[] }),
    sale && sale.status === "active" && storeCan(membership, "vendas_cancelar")
      ? client.rpc("sale_cancellation_preview", { p_sale_id: sale.id }) : Promise.resolve({ data: null }),
    sale ? client.from("sale_deliveries").select("product_serial, delivered_on, scheduled_on, warranty_months, checklist, notes").eq("sale_id", sale.id).maybeSingle() : Promise.resolve({ data: null, error: null }),
    sale
      ? client.from("installments").select("id, installment_number, due_on, amount_cents, status, boleto_url, digitable_line, agreement_id")
        .eq("sale_id", sale.id).order("installment_number", { ascending: true })
      : { data: [] },
    sale && storeCan(membership, "documentos_ler")
      ? client.rpc("read_audited_sale_contract", { p_sale_id: sale.id }).maybeSingle<AuditedSaleContract>()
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
    sale && sale.payout_model === "advance" && storeCan(membership, "repasses_ler") ? client.from("stores").select("payout_method").eq("id", storeId).maybeSingle() : { data: null, error: null },
    sale ? client.from("pix_automatic_authorizations").select("status, copy_paste, expires_at").eq("sale_id", sale.id).order("created_at", { ascending: false }).limit(1).maybeSingle()
      : { data: null },
    sale && sale.status === "active" ? client.rpc("sale_cancel_blocker", { p_sale_id: sale.id }) : { data: null },
  ]);
  const agreementRow = agreementRows?.[0];
  const { data: agreementInstallments } = agreementRow
    ? await client.from("agreement_installments").select("id, number, is_entry, due_on, amount_cents, status, paid_at, paid_amount_cents, boleto_url, digitable_line").eq("agreement_id", agreementRow.id).order("number")
    : { data: [] };
  const agreement: AgreementView | null = agreementRow ? { ...agreementRow, installments: agreementInstallments ?? [] } as AgreementView : null;

  return { application, customer, documents, documentsError, decisions, sale, events, verifications, flags, flagsError,
    rating, messageRows, precheckRows, members, feeSettings, storeFees, documentAccess, automatic, cancellationRows, cancellationPreview,
    delivery, deliveryError, installments, contractRow, contractError: contractError?.code === "P0002" ? null : contractError,
    portalLink, advance, advanceError, payoutStore, payoutStoreError, cancelBlocker, agreement };
}
