import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cancelOpenCharge, createBoletoCharge, getBankConfig, internalChargeId } from "./asaas";
import { logger } from "@/lib/logger";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { effectiveDueOn, readCollectionPolicy } from "@/lib/billing/late-charges";
import { todayInBrazil } from "@/lib/ui/labels";
export async function issueBoleto(client: SupabaseClient, kind: "installment" | "agreement_installment" | "fee", id: string, today = todayInBrazil()) {
  const config = getBankConfig();
  if (!config) return { error: "Asaas ainda não está configurado e ativado no servidor." };
  const table = kind === "installment" ? "installments" : kind === "agreement_installment" ? "agreement_installments" : "store_fees";
  const { data: item, error } = await client.from(table).select("*").eq("id", id).maybeSingle();
  if (error || !item || ["paid", "cancelled"].includes(item.status) || (kind === "installment" && item.agreement_id)) return { error: "A cobrança não está disponível para emissão." };
  const previousCharge = kind === "installment" ? item.provider_charge_id : kind === "agreement_installment" ? item.pix_charge_id : item.charge_id;
  if (item.boleto_url && (!previousCharge || !String(previousCharge).startsWith("asaas:"))) return { error: "Este boleto foi registrado manualmente. Confira o cancelamento e a conciliação antes de emitir outra cobrança." };
  let payer: { name: string; document: string };
  let contractRates: { late_fee_bps: number | null; late_interest_monthly_bps: number | null } | undefined;
  if (kind === "fee") {
    const { data: store } = await client.from("stores").select("name, legal_name, cnpj, owner_cpf").eq("id", item.store_id).maybeSingle();
    if (!store) return { error: "Não foi possível conferir o cadastro da loja." };
    payer = { name: store.legal_name || store.name, document: store.cnpj || store.owner_cpf || "" };
  } else {
    const saleId = kind === "installment" ? item.sale_id : (await client.from("agreements").select("sale_id").eq("id", item.agreement_id).maybeSingle()).data?.sale_id;
    const { data: sale } = saleId ? await client.from("sales").select("application_id,status,late_fee_bps,late_interest_monthly_bps").eq("id", saleId).maybeSingle() : { data: null };
    if (!sale || sale.status !== "active") return { error: "A venda não está ativa." };
    contractRates = sale;
    const { data: application } = await client.from("applications").select("customer_id").eq("id", sale.application_id).maybeSingle();
    const { data: customer } = application ? await client.from("customers").select("full_name,cpf").eq("id", application.customer_id).maybeSingle() : { data: null };
    if (!customer) return { error: "Não foi possível conferir o cliente." };
    payer = { name: customer.full_name, document: customer.cpf };
  }
  const { data: settings, error: policyError } = await client.rpc("collection_policy_calendar");
  if (policyError || !settings) return { error: "Não foi possível conferir o calendário, a multa e os juros. Tente novamente." };
  const policy = readCollectionPolicy(settings, contractRates);
  const admin = createSupabaseAdminClient();
  if (!admin) return { error: "Serviço indisponível. Tente novamente antes de emitir outra cobrança." };
  let reservationId: string | null = null;
  if (kind === "installment") {
    const { data: reservation, error: reservationError } = await admin.rpc("reserve_installment_boleto", { p_installment_id: id });
    if (reservationError || reservation?.unavailable || reservation?.busy) {
      return { error: reservation?.busy ? "Outra forma de pagamento está sendo criada para esta venda. Aguarde e atualize a página." : "A parcela já tem uma cobrança ativa ou não está disponível." };
    }
    reservationId = typeof reservation?.reservation_id === "string" ? reservation.reservation_id : null;
    if (!reservationId) return { error: "Não foi possível reservar a emissão. Atualize a página e tente novamente." };
  }
  let chargeId: string | null = null;
  let attachmentAttempted = false;
  const releaseReservation = async () => {
    if (reservationId) await admin.rpc("release_sale_payment_creation", { p_reservation_id: reservationId });
  };
  const cancelUnattached = async () => {
    if (!chargeId) return;
    try {
      if (!(await cancelOpenCharge(config, chargeId))) logger.warn({ kind, id }, "Unattached boleto was already paid or closed");
    } catch (caught) {
      logger.error({ kind, id, code: caught instanceof Error ? caught.message : "unknown" }, "Could not cancel unattached boleto");
    }
  };
  try {
    const contractualDue = String(item.due_on);
    const dueDate = effectiveDueOn(contractualDue < today ? today : contractualDue, policy);
    const charge = await createBoletoCharge(config, { amountCents: Number(item.amount_cents), description: kind === "installment" ? `Parcela ${item.installment_number} - CredCompras` : kind === "agreement_installment" ? `Acordo ${item.number} - CredCompras` : `CredCompras - ${kind} ${id}`, externalReference: `${kind}:${id}`,
      idempotencyKey: `boleto-${kind}-${id}`, previousChargeId: previousCharge ?? undefined, expiresInSeconds: 3 * 86400, dueDate, payer, fineBps: policy.lateFeeBps, interestBps: policy.lateInterestMonthlyBps });
    chargeId = charge.id;
    attachmentAttempted = true;
    const { error: attachError } = await admin.rpc(reservationId ? "attach_reserved_asaas_boleto" : "attach_asaas_boleto", reservationId
      ? { p_reservation_id: reservationId, p_id: id, p_charge: charge.id, p_url: charge.boletoUrl,
        p_line: charge.digitableLine ?? null, p_amount: Number(item.amount_cents), p_copy: charge.copyPaste || null, p_expiry: charge.expiresAt }
      : { p_kind: kind, p_id: id, p_charge: charge.id, p_url: charge.boletoUrl,
      p_line: charge.digitableLine ?? null, p_amount: Number(item.amount_cents), p_copy: charge.copyPaste || null, p_expiry: charge.expiresAt });
    if (attachError) {
      if (attachError.code) { await cancelUnattached(); await releaseReservation(); }
      return { error: "A cobrança foi criada, mas a dívida mudou. Confira a conciliação antes de tentar outra emissão." };
    }
    return { success: "Boleto emitido pelo Asaas. Atualize a página para abrir o documento." };
  } catch {
    if (!attachmentAttempted && chargeId) { await cancelUnattached(); await releaseReservation(); }
    return { error: "Não foi possível concluir a emissão. Confira se há cobrança pendente no Asaas antes de mudar o valor ou a forma de pagamento. Uma tentativa incerta não é recriada automaticamente." };
  }
}

/**
 * Cron: the whole carnet and every renegotiation by boleto. Cancels at Asaas the open boletos no longer owed (paid
 * by other means, renegotiated, cancelled), then issues the waiting ones (migrations 158 and 159 say who is included).
 */
export async function syncCarnetBoletos(today: string) {
  const config = getBankConfig();
  const admin = createSupabaseAdminClient();
  if (!config || !admin) {
    logger.warn({ code: !config ? "asaas_not_configured" : "database_unavailable" }, "Carnet boleto sync unavailable");
    return { issued: 0, cancelled: 0, failed: 1 };
  }
  let issued = 0, cancelled = 0, failed = 0;
  const [staleInstallmentsResult, staleAgreementsResult] = await Promise.all([
    admin.rpc("stale_installment_boletos", { p_environment: config.environment, p_limit: 20 }),
    admin.rpc("stale_agreement_boletos", { p_environment: config.environment, p_limit: 20 }),
  ]);
  if (staleInstallmentsResult.error) { failed++; logger.warn({ code: "stale_installment_selection" }, "Stale installment boleto selection failed"); }
  if (staleAgreementsResult.error) { failed++; logger.warn({ code: "stale_agreement_selection" }, "Stale agreement boleto selection failed"); }
  const staleInstallments = staleInstallmentsResult.data;
  const staleAgreements = staleAgreementsResult.data;
  for (const op of [...(staleInstallments ?? []), ...(staleAgreements ?? [])] as { operation_id: string; remote_id: string; result: Record<string, unknown> | null }[]) {
    try {
      const wasOpen = await cancelOpenCharge(config, internalChargeId(op.remote_id, config.environment));
      const { error: updateError } = await admin.from("asaas_operations").update({ result: { ...op.result, carnet_check: wasOpen ? "cancelled" : "settled" }, updated_at: new Date().toISOString() }).eq("id", op.operation_id);
      if (updateError) throw new Error("operation update failed");
      if (wasOpen) cancelled++;
    } catch (caught) {
      failed++;
      logger.warn({ operation: op.operation_id, code: caught instanceof Error ? caught.message : "unknown" }, "Stale installment boleto cancellation failed");
    }
  }
  const [dueInstallmentsResult, dueAgreementsResult] = await Promise.all([
    admin.rpc("carnet_installments_to_issue", { p_today: today, p_limit: 24 }),
    admin.rpc("agreement_installments_to_issue", { p_today: today, p_limit: 24 }),
  ]);
  if (dueInstallmentsResult.error) { failed++; logger.warn({ code: "due_installment_selection" }, "Due installment boleto selection failed"); }
  if (dueAgreementsResult.error) { failed++; logger.warn({ code: "due_agreement_selection" }, "Due agreement boleto selection failed"); }
  const dueInstallments = dueInstallmentsResult.data;
  const dueAgreements = dueAgreementsResult.data;
  const due = [
    ...((dueInstallments ?? []) as { installment_id: string }[]).map((row) => ({ kind: "installment" as const, id: row.installment_id })),
    ...((dueAgreements ?? []) as { agreement_installment_id: string }[]).map((row) => ({ kind: "agreement_installment" as const, id: row.agreement_installment_id })),
  ];
  for (const row of due) {
    const result = await issueBoleto(admin, row.kind, row.id, today);
    if ("success" in result) issued++;
    else { failed++; logger.warn({ kind: row.kind, id: row.id, reason: result.error }, "Carnet boleto issuance failed"); }
  }
  return { issued, cancelled, failed };
}
