import "server-only";
import { createHash } from "node:crypto";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { normalizeCnpj } from "@/lib/validation/cnpj";
import { asaasRequest, getPayment, getTransfer, paymentData, amountToCents, centsToAmount, BankError, type BankConfig, type AsaasPayment } from "./asaas-api";
export { getBankConfig, verifyAsaasWebhook, BANK_PROVIDER, amountToCents, centsToAmount, BankError } from "./asaas-api";
export type { BankConfig } from "./asaas-api";

type Admin = NonNullable<ReturnType<typeof createSupabaseAdminClient>>;
type Operation = { id: string; store_id: string; creator: string; owner: boolean; amount_cents: number; external_reference: string; target_reference: string; remote_id: string | null; customer_id: string | null; state: string; created_at?: string; result?: Record<string, unknown>; billing_type: string | null };
type Payer = { name: string; email?: string; document?: string };
type ChargeInput = { amountCents: number; description: string; externalReference: string; expiresInSeconds: number; payer?: Payer; idempotencyKey: string; previousChargeId?: string; dueDate?: string; fineBps?: number; interestBps?: number; pixAutomaticAuthorizationId?: string; initialEntryOnly?: boolean; storePaysEntry?: boolean };
export type PixCharge = { id: string; status: "open" | "paid" | "expired" | "cancelled" | "refunded"; amount: string; copyPaste: string; expiresAt: string; externalReference?: string; boletoUrl?: string; digitableLine?: string; invoiceUrl?: string };
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
export const internalChargeId = (id: string, environment: BankConfig["environment"]) => `asaas:${environment}:${id}`;
export function remoteChargeId(id: string, environment: BankConfig["environment"]) {
  const prefix = `asaas:${environment}:`;
  if (!id.startsWith(prefix) || !/^pay_[A-Za-z0-9_-]{1,80}$/.test(id.slice(prefix.length))) throw new BankError("unsupported_payment_provider_or_environment", 0, false);
  return id.slice(prefix.length);
}
function adminClient() { const client = createSupabaseAdminClient(); if (!client) throw new BankError("not_configured", 0, false); return client; }
export async function resolveChargePayer(admin: Admin, reference: string, fallback?: Payer, storePaysEntry = false) {
  const { data, error } = await admin.rpc("charge_payer_context", {
    p_reference: reference, p_store_pays_entry: storePaysEntry,
  });
  if (error || typeof data?.store_id !== "string" || !Object.hasOwn(data, "company_payer")) {
    throw new BankError("payment_target_unavailable", 0, false);
  }
  const payer = data.company_payer === null ? fallback : data.company_payer as Payer;
  const document = typeof payer?.document === "string" ? normalizeCnpj(payer.document) : "";
  if (!/^(?:\d{11}|[A-Z0-9]{12}\d{2})$/.test(document) || typeof payer?.name !== "string" || !payer.name) {
    throw new BankError("payer_document_required", 0, false);
  }
  return { store: String(data.store_id), payer: { ...payer, document } };
}
async function claim(admin: Admin, config: BankConfig, kind: "charge" | "transfer", key: string, reference: string, amount: number, store: string, billing: string | null, request: unknown, initialEntryOnly = false) {
  centsToAmount(amount);
  const args = { p_store: store, p_environment: config.environment, p_key: key,
    p_reference: reference, p_hash: hash(JSON.stringify(request)), p_amount: amount,
    p_external: `cmp_${hash(`${config.environment}:${kind}:${key}`).slice(0, 40)}` };
  const { data, error } = initialEntryOnly
    ? await admin.rpc("claim_initial_asaas_entry", args)
    : await admin.rpc("claim_asaas_operation", { ...args, p_kind: kind, p_billing: billing });
  if (error || !data?.id) throw new BankError("asaas_operation_pending_or_changed", 0, true);
  return data as Operation;
}
async function update(admin: Admin, op: Operation, values: Record<string, unknown>) {
  const { data, error } = await admin.from("asaas_operations").update({ ...values, updated_at: new Date().toISOString() }).eq("id", op.id).eq("creator", op.creator).select("id").maybeSingle();
  if (error || !data) throw new BankError("asaas_operation_save_failed", 0, true);
}
async function remember(admin: Admin, op: Operation) {
  const { error } = await admin.rpc("remember_asaas_charge", { p_operation: op.id });
  if (error) throw new BankError("asaas_charge_history_pending", 0, true);
}
/** The Asaas customer of one payer in one store (found by its reference, created once). */
export async function asaasCustomerFor(config: BankConfig, storeId: string, payer: { name: string; document: string }) {
  const document = normalizeCnpj(payer.document);
  const externalReference = `cmp_customer_${hash(`${storeId}:${document}`).slice(0, 40)}`;
  const existing = await asaasRequest(config, `/customers?externalReference=${externalReference}&limit=100`);
  if (!Array.isArray(existing.data)) throw new BankError("asaas_invalid_customer_list", 0, true);
  const found = existing.data.find((row: Record<string, unknown>) => row.externalReference === externalReference && normalizeCnpj(String(row.cpfCnpj ?? "")) === document);
  const row = found ?? await asaasRequest(config, "/customers", "POST", { name: payer.name, cpfCnpj: document, notificationDisabled: true, externalReference });
  if (typeof row.id !== "string" || !/^cus_[A-Za-z0-9_-]+$/.test(row.id)) throw new BankError("asaas_invalid_customer", 0, true);
  return row.id;
}
async function customer(admin: Admin, config: BankConfig, op: Operation, payer: NonNullable<ChargeInput["payer"]>) {
  if (op.customer_id) return op.customer_id;
  const id = await asaasCustomerFor(config, op.store_id, { name: payer.name, document: payer.document ?? "" });
  await update(admin, op, { customer_id: id });
  op.customer_id = id;
  return id;
}
export function isUnpaidCancellation(payment: AsaasPayment) {
  return ["DELETED", "CANCELLED"].includes(payment.status) || ((payment as AsaasPayment & { deleted?: boolean }).deleted === true && ["PENDING", "OVERDUE"].includes(payment.status));
}
function pixExpiresAt(pix: Record<string, unknown>) {
  if (typeof pix.expirationDate !== "string") return Number.NaN;
  const rawDate = pix.expirationDate.replace(" ", "T");
  return Date.parse(/(?:Z|[+-]\d{2}:?\d{2})$/.test(rawDate) ? rawDate : `${rawDate}-03:00`);
}
function checkPayment(payment: AsaasPayment, op: Operation) {
  if (payment.customer !== op.customer_id || payment.externalReference !== op.external_reference || payment.billingType !== op.billing_type || amountToCents(payment.value, "reais") < Number(op.amount_cents)) throw new BankError("asaas_payment_mismatch", 0, true);
}
async function createCharge(config: BankConfig, input: ChargeInput, billing: "PIX" | "BOLETO" | "CREDIT_CARD"): Promise<PixCharge> {
  if (input.previousChargeId) remoteChargeId(input.previousChargeId, config.environment);
  if (!/^(installment|agreement_installment|entry|fee|fee_batch|topup|payoff|bundle):[0-9a-f-]{36}$/i.test(input.externalReference)) {
    throw new BankError("invalid_payment_reference", 0, false);
  }
  if (input.dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate)) throw new BankError("invalid_due_date", 0, false);
  const admin = adminClient();
  const { store, payer } = await resolveChargePayer(admin, input.externalReference, input.payer, input.storePaysEntry);
  const { document } = payer;
  const dueDate = input.dueDate ?? new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  // A replacement is only allowed after the provider proves the previous charge was cancelled unpaid.
  const { data: active, error: activeError } = await admin.from("asaas_operations").select("*").eq("environment", config.environment).eq("kind", "charge").eq("target_reference", input.externalReference).in("state", ["created", "creating", "uncertain"]).maybeSingle();
  if (activeError) throw new BankError("asaas_operation_unavailable", 0, true);
  if (active?.remote_id && !input.initialEntryOnly && !input.externalReference.startsWith("fee_batch:")) {
    let previous = await getPayment(config, active.remote_id);
    checkPayment(previous, active as Operation);
    // An expired Pix QR code stays PENDING/OVERDUE remotely and would fail forever: cancel it (paid or uncertain states never reach here as cancelled) and re-read.
    if (billing === "PIX" && active.billing_type === "PIX" && !isUnpaidCancellation(previous) && ["PENDING", "OVERDUE"].includes(previous.status)) {
      const expiresAt = pixExpiresAt(await asaasRequest(config, `/payments/${previous.id}/pixQrCode`));
      if (Number.isFinite(expiresAt) && expiresAt <= Date.now()) {
        await cancelOpenCharge(config, internalChargeId(previous.id, config.environment));
        previous = await getPayment(config, previous.id);
        checkPayment(previous, active as Operation);
      }
    }
    if (isUnpaidCancellation(previous)) {
      const { error } = await admin.from("asaas_operations").update({ state: "closed", updated_at: new Date().toISOString() }).eq("id", active.id).eq("remote_id", active.remote_id);
      if (error) throw new BankError("asaas_cancel_confirmation_pending", 0, true);
    }
  }
  const op = await claim(admin, config, "charge", input.idempotencyKey, input.externalReference, input.amountCents, store, billing,
    { amount: input.amountCents, document, billing, dueDate: input.dueDate ?? null, fine: input.fineBps ?? 0, interest: input.interestBps ?? 0 }, input.initialEntryOnly);
  let payment: AsaasPayment;
  try {
    if (op.remote_id) payment = await getPayment(config, op.remote_id);
    else if (!op.owner) {
      const list = await asaasRequest(config, `/payments?externalReference=${encodeURIComponent(op.external_reference)}&limit=100`);
      if (!Array.isArray(list.data) || list.data.length !== 1 || !op.customer_id) throw new BankError("asaas_creation_pending_reconciliation", 0, true);
      payment = paymentData(list.data[0]); checkPayment(payment, op);
    } else {
      const customerId = await customer(admin, config, op, payer);
      payment = paymentData(await asaasRequest(config, "/payments", "POST", { customer: customerId, billingType: billing, value: Number(centsToAmount(input.amountCents)), dueDate,
        description: input.description.slice(0, 500), externalReference: op.external_reference,
        fine: { value: (input.fineBps ?? 0) / 100, type: "PERCENTAGE" }, interest: { value: (input.interestBps ?? 0) / 100 },
        ...(input.pixAutomaticAuthorizationId ? { pixAutomaticAuthorizationId: input.pixAutomaticAuthorizationId } : {}) }));
    }
    checkPayment(payment, op);
    await update(admin, op, { remote_id: payment.id, state: "created" });
    op.remote_id = payment.id;
    await remember(admin, op);
  } catch (error) {
    if (op.owner && !op.remote_id) await update(admin, op, { state: error instanceof BankError && !error.ambiguous ? "rejected" : "uncertain" }).catch(() => undefined);
    throw error;
  }
  if (!["PENDING", "OVERDUE"].includes(payment.status)) throw new BankError("asaas_charge_not_open", 0, false);
  let copyPaste = "", expiry = new Date(Date.now() + Math.min(input.expiresInSeconds, 3 * 86400) * 1000).toISOString();
  // A Pix Automático instruction is debited by the customer's bank on the due date: there is no code to show.
  if (input.pixAutomaticAuthorizationId) {
    return { id: internalChargeId(payment.id, config.environment), status: "open", amount: centsToAmount(input.amountCents), copyPaste: "", expiresAt: expiry, externalReference: op.target_reference };
  }
  // A card charge is paid on the Asaas payment page: no Pix code, no boleto.
  if (billing === "CREDIT_CARD") {
    if (!payment.invoiceUrl || !payment.invoiceUrl.startsWith("https://")) throw new BankError("asaas_invoice_unavailable", 0, true);
    return { id: internalChargeId(payment.id, config.environment), status: "open", amount: centsToAmount(input.amountCents), copyPaste: "", expiresAt: expiry,
      externalReference: op.target_reference, invoiceUrl: payment.invoiceUrl };
  }
  try {
    const pix = await asaasRequest(config, `/payments/${payment.id}/pixQrCode`);
    if (typeof pix.payload !== "string" || !pix.payload || pix.payload.length > 1000 || typeof pix.expirationDate !== "string") throw new BankError("asaas_invalid_pix", 0, true);
    const remoteExpiry = pixExpiresAt(pix);
    if (!Number.isFinite(remoteExpiry) || remoteExpiry <= Date.now()) throw new BankError("asaas_pix_expired", 0, false);
    expiry = new Date(Math.min(remoteExpiry, Date.parse(expiry))).toISOString(); copyPaste = pix.payload;
  } catch (error) { if (billing === "PIX") throw error; }
  let line: string | undefined;
  if (billing === "BOLETO") {
    if (!payment.bankSlipUrl || !payment.bankSlipUrl.startsWith("https://")) throw new BankError("asaas_boleto_unavailable", 0, true);
    const data = await asaasRequest(config, `/payments/${payment.id}/identificationField`);
    if (typeof data.identificationField !== "string" || !/^\d{40,60}$/.test(data.identificationField.replace(/\D/g, ""))) throw new BankError("asaas_invalid_boleto", 0, true);
    line = data.identificationField;
  }
  return { id: internalChargeId(payment.id, config.environment), status: "open", amount: centsToAmount(input.amountCents), copyPaste, expiresAt: expiry,
    externalReference: op.target_reference, boletoUrl: payment.bankSlipUrl, digitableLine: line };
}
export const createPixCharge = (config: BankConfig, input: ChargeInput) => createCharge(config, input, "PIX");
export const createBoletoCharge = (config: BankConfig, input: ChargeInput) => createCharge(config, input, "BOLETO");
export const createCardCharge = (config: BankConfig, input: ChargeInput) => createCharge(config, input, "CREDIT_CARD");

/** Cancels an unpaid charge at Asaas before a different payment method replaces it. False when already paid. */
export async function cancelOpenCharge(config: BankConfig, chargeId: string) {
  const raw = remoteChargeId(chargeId, config.environment);
  const payment = await getPayment(config, raw);
  if (isUnpaidCancellation(payment)) return true;
  if (!["PENDING", "OVERDUE"].includes(payment.status)) return false;
  await asaasRequest(config, `/payments/${raw}`, "DELETE");
  return isUnpaidCancellation(await getPayment(config, raw));
}
export async function getPixCharge(config: BankConfig, chargeId: string): Promise<PixCharge> {
  const raw = remoteChargeId(chargeId, config.environment), admin = adminClient();
  const { data, error } = await admin.from("asaas_operations").select("*").eq("environment", config.environment).eq("kind", "charge").eq("remote_id", raw).maybeSingle();
  if (error || !data) throw new BankError("asaas_untracked_charge", 0, false);
  const op = data as Operation, payment = await getPayment(config, raw); checkPayment(payment, op);
  const status = payment.status === "RECEIVED" ? "paid" : payment.status === "REFUNDED" ? "refunded" : payment.status === "DELETED" ? "cancelled" : "open";
  return { id: chargeId, status, amount: centsToAmount(amountToCents(payment.value, "reais")), externalReference: op.target_reference, copyPaste: "", expiresAt: new Date().toISOString() };
}
export type BankTransfer = { id: string; status: string };
export function confirmedTransferEndToEnd(transfer: Record<string, unknown>) {
  const value = transfer.endToEndIdentifier;
  return transfer.status === "DONE" && typeof value === "string" && /^E[0-9A-Za-z]{31}$/.test(value) ? value : null;
}
type TransferInput = { amountCents: number; description: string; idempotencyKey: string; storeId: string };
function validateTransferDestination(remote: Record<string, unknown>, op: Pick<Operation, "result" | "amount_cents">) {
  const expected = op.result;
  if (!expected?.destinationHash || !expected.destinationType) throw new BankError("asaas_transfer_destination_unverified", 0, true);
  const bank = remote.bankAccount as Record<string, unknown> | undefined;
  const raw = expected.destinationType === "walletId" ? remote.walletId : bank?.pixAddressKey ?? remote.pixAddressKey;
  if (typeof raw !== "string") throw new BankError("asaas_transfer_destination_unverified", 0, true);
  const normalized = expected.destinationType === "CNPJ" ? normalizeCnpj(raw)
    : ["CPF", "PHONE"].includes(String(expected.destinationType)) ? raw.replace(/\D/g, "") : raw.trim();
  if (hash(normalized) !== expected.destinationHash || amountToCents(remote.value, "reais") !== Number(op.amount_cents)) throw new BankError("asaas_transfer_destination_mismatch", 0, true);
}
export async function recoverTransfer(config: BankConfig, remote: Record<string, unknown>) {
  const admin = adminClient();
  if (typeof remote.id !== "string" || typeof remote.externalReference !== "string") return null;
  const { data, error } = await admin.from("asaas_operations").select("*").eq("environment", config.environment).eq("kind", "transfer").eq("external_reference", remote.externalReference).maybeSingle();
  if (error) throw new BankError("asaas_transfer_lookup_failed", 0, true);
  if (!data) return null;
  const op = data as Operation;
  if (op.remote_id && op.remote_id !== remote.id) throw new BankError("asaas_transfer_id_mismatch", 0, true);
  validateTransferDestination(remote, op);
  await update(admin, op, { remote_id: remote.id, state: "created" });
  return { ...op, remote_id: remote.id };
}
type TransferLookup = Pick<Operation, "created_at" | "external_reference" | "remote_id" | "result" | "amount_cents">;

export async function findTransfer(config: BankConfig, op: TransferLookup) {
  if (op.remote_id) {
    const remote = await getTransfer(config, op.remote_id);
    if (remote.externalReference !== op.external_reference) throw new BankError("asaas_transfer_reference_mismatch", 0, true);
    validateTransferDestination(remote, op);
    return remote;
  }
  const created = Date.parse(op.created_at ?? "");
  if (!Number.isFinite(created)) throw new BankError("asaas_transfer_pending_reconciliation", 0, true);
  const since = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(created);
  const seen = new Set<string>();
  let match: string | null = null;
  let total: number | undefined;
  for (let offset = 0;;) {
    const list = await asaasRequest(config, `/transfers?dateCreated%5Bge%5D=${since}&limit=100&offset=${offset}`);
    const pageTotal = list.totalCount;
    if (!Array.isArray(list.data) || list.data.length > 100 || typeof list.hasMore !== "boolean" || (list.hasMore && !list.data.length)
      || (pageTotal !== undefined && (typeof pageTotal !== "number" || !Number.isSafeInteger(pageTotal) || pageTotal < 0
        || (total !== undefined && pageTotal !== total)))) throw new BankError("asaas_invalid_transfer_list", 0, true);
    total ??= pageTotal;
    for (const row of list.data) {
      if (typeof row?.id !== "string" || !row.id || seen.has(row.id)) throw new BankError("asaas_invalid_transfer_list", 0, true);
      seen.add(row.id);
      if (row.externalReference !== op.external_reference) continue;
      if (match) throw new BankError("asaas_multiple_transfers", 0, true);
      match = row.id;
    }
    offset += list.data.length;
    if (!list.hasMore) break;
  }
  if (total !== undefined && seen.size !== total) throw new BankError("asaas_invalid_transfer_list", 0, true);
  if (!match) return null;
  const remote = await getTransfer(config, match);
  if (remote.externalReference !== op.external_reference) throw new BankError("asaas_transfer_reference_mismatch", 0, true);
  validateTransferDestination(remote, op);
  return remote;
}
async function transfer(config: BankConfig, input: TransferInput, destination: Record<string, string>): Promise<BankTransfer> {
  const admin = adminClient(), op = await claim(admin, config, "transfer", input.idempotencyKey, input.idempotencyKey, input.amountCents, input.storeId, null, { amount: input.amountCents, destination });
  let result: Record<string, unknown>;
  try {
    if (op.remote_id) result = await getTransfer(config, op.remote_id);
    else if (!op.owner) {
      const found = await findTransfer(config, op);
      if (!found) throw new BankError("asaas_transfer_pending_reconciliation", 0, true);
      result = found;
    }
    else {
      const destinationType = destination.walletId ? "walletId" : destination.pixAddressKeyType;
      const destinationHash = hash(destination.walletId ?? destination.pixAddressKey);
      await update(admin, op, { result: { destinationType, destinationHash } });
      result = await asaasRequest(config, "/transfers", "POST", { value: Number(centsToAmount(input.amountCents)), ...destination, description: input.description.slice(0, 500), externalReference: op.external_reference });
    }
    if (typeof result.id !== "string" || !/^[A-Za-z0-9_-]{1,120}$/.test(result.id) || typeof result.status !== "string" || amountToCents(result.value, "reais") !== input.amountCents) throw new BankError("asaas_transfer_mismatch", 0, true);
    const pixEndToEnd = confirmedTransferEndToEnd(result);
    await update(admin, op, { remote_id: result.id, state: "created", ...(pixEndToEnd ? { pix_end_to_end_id: pixEndToEnd } : {}) });
    op.remote_id = result.id;
  } catch (error) {
    if (op.owner && !op.remote_id) await update(admin, op, { state: error instanceof BankError && !error.ambiguous ? "rejected" : "uncertain" }).catch(() => undefined);
    throw error;
  }
  return { id: `asaas:${config.environment}:${result.id}`, status: result.status === "DONE" ? "completed" : ["FAILED", "CANCELLED"].includes(result.status as string) ? "failed" : "processing" };
}
export function createTransfer(config: BankConfig, input: TransferInput & { to: string }) {
  if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(input.to)) throw new BankError("asaas_wallet_id_required", 0, false);
  return transfer(config, input, { walletId: input.to });
}
export function createPixPayout(config: BankConfig, input: TransferInput & { pixKey: string; pixKeyType: string }) {
  const type = input.pixKeyType === "RANDOM" ? "EVP" : input.pixKeyType;
  if (!["CPF", "CNPJ", "EMAIL", "PHONE", "EVP"].includes(type)) throw new BankError("invalid_pix_key_type", 0, false);
  const key = type === "CNPJ" ? normalizeCnpj(input.pixKey) : ["CPF", "PHONE"].includes(type) ? input.pixKey.replace(/\D/g, "") : input.pixKey.trim();
  if ((type === "CPF" && key.length !== 11) || (type === "CNPJ" && !/^[A-Z0-9]{12}[0-9]{2}$/.test(key)) || (type === "PHONE" && key.length !== 11) || !key) throw new BankError("invalid_pix_key", 0, false);
  return transfer(config, input, { pixAddressKey: key, pixAddressKeyType: type });
}