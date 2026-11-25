"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireStoreCan } from "@/lib/store/context";
import { customerRpc, customerToken, requireCustomerOverview } from "@/lib/customer/session";
import { AFTERSALE_KINDS, validModuleDate, validateStoreTerms, validateInterestContact } from "@/lib/store-modules";
import { parseMoneyCents } from "@/lib/ui/money";
import { todayInBrazil } from "@/lib/ui/labels";
import { storeFormReturnHref, storeFormValues, type StoreFormState } from "@/lib/store/form-state";

const text = (data: FormData, key: string) => String(data.get(key) ?? "").trim();
const uuid = (value: string) => z.uuid().safeParse(value).success;
function terms(data: FormData) {
  return { amountCents: parseMoneyCents(text(data, "amount")), entryCents: parseMoneyCents(text(data, "entry")), count: Number(text(data, "count")), frequency: text(data, "frequency"), today: todayInBrazil() };
}
function refreshModules() {
  revalidatePath("/loja/orcamentos");
  revalidatePath("/loja/pos-venda");
  revalidatePath("/cliente/oportunidades");
}

export async function saveStoreQuotation(_previous: StoreFormState, data: FormData): Promise<StoreFormState> {
  const { client } = await requireStoreCan("agenda_editar");
  const values = storeFormValues(data, ["id", "request_key", "customer_id", "interest_id", "description", "amount", "entry", "count", "frequency", "valid_until", "next_contact_on", "stage"]);
  const id = text(data, "id"), requestKey = text(data, "request_key"), customerId = text(data, "customer_id"), interestId = text(data, "interest_id"), description = text(data, "description"), stage = text(data, "stage");
  const value = { ...terms(data), validUntil: text(data, "valid_until"), nextContact: text(data, "next_contact_on") };
  if ((id && !uuid(id)) || !uuid(requestKey) || !uuid(customerId) || (interestId && !uuid(interestId)) || description.length < 3 || description.length > 300 || !["open", "sent", "closed"].includes(stage) || validateStoreTerms(value)) return { values, message: "Confira cliente, produto, valores, parcelas e datas antes de salvar." };
  try {
    const { error } = await client.rpc("store_save_quotation", {
    p_id: id || null, p_request_key: requestKey, p_customer_id: customerId, p_interest_id: interestId || null,
    p_description: description, p_amount_cents: value.amountCents, p_entry_cents: value.entryCents, p_installment_count: value.count,
    p_payment_frequency: value.frequency, p_valid_until: value.validUntil, p_next_contact_on: value.nextContact || null, p_stage: stage,
  });
    if (error) return { values, message: "Não foi possível salvar. Confira seu acesso ao cliente e ao orçamento e tente novamente." };
  } catch {
    return { values, message: "A conexão falhou ao salvar. Seus campos foram preservados; tente novamente." };
  }
  refreshModules();
  redirect(storeFormReturnHref("/loja/orcamentos", data));
}

export async function convertStoreQuotation(data: FormData) {
  const { client } = await requireStoreCan("agenda_editar");
  const id = text(data, "id");
  if (!uuid(id)) redirect("/loja/orcamentos?erro=invalid");
  const { data: applicationId, error } = await client.rpc("store_convert_quotation", { p_id: id });
  if (error || !applicationId) redirect("/loja/orcamentos?erro=convert");
  refreshModules();
  revalidatePath("/loja/solicitacoes");
  redirect(`/loja/solicitacoes/nova?retomar=${encodeURIComponent(String(applicationId))}`);
}

export async function closeStoreQuotation(data: FormData) {
  const { client } = await requireStoreCan("agenda_editar");
  const id = text(data, "id");
  if (!uuid(id)) redirect("/loja/orcamentos?erro=invalid");
  const { error } = await client.rpc("store_close_quotation", { p_id: id });
  if (error) redirect("/loja/orcamentos?erro=save");
  refreshModules();
  redirect("/loja/orcamentos?salvo=1");
}

export async function updateStoreInterest(data: FormData) {
  const { client } = await requireStoreCan("agenda_editar");
  const id = text(data, "id"), stage = text(data, "stage");
  if (!uuid(id) || !["contacted", "closed"].includes(stage)) redirect("/loja/orcamentos?erro=invalid");
  const { data: saved, error } = await client.rpc("store_update_interest", { p_id: id, p_stage: stage });
  if (error || !saved) redirect("/loja/orcamentos?erro=save");
  refreshModules();
  redirect("/loja/orcamentos?salvo=1#interesses");
}

export async function addStoreAftersale(_previous: StoreFormState, data: FormData): Promise<StoreFormState> {
  const { client } = await requireStoreCan("pos_venda_editar");
  const values = storeFormValues(data, ["sale_id", "request_key", "kind", "scheduled_on", "notes"]);
  const saleId = text(data, "sale_id"), requestKey = text(data, "request_key"), kind = text(data, "kind"), scheduledOn = text(data, "scheduled_on"), notes = text(data, "notes");
  if (!uuid(saleId) || !uuid(requestKey) || !Object.hasOwn(AFTERSALE_KINDS, kind) || notes.length < 3 || notes.length > 1000 || (kind === "delivery_scheduled" && !scheduledOn) || (scheduledOn && (!validModuleDate(scheduledOn) || scheduledOn < todayInBrazil()))) return { values, message: "Confira a venda, o evento, a descrição e a data do agendamento." };
  try {
    const { error } = await client.rpc("store_add_aftersale_event", { p_sale_id: saleId, p_request_key: requestKey, p_kind: kind, p_scheduled_on: scheduledOn || null, p_notes: notes });
    if (error) return { values, message: "Não foi possível registrar. Confira seu acesso à venda e tente novamente." };
  } catch {
    return { values, message: "A conexão falhou ao registrar. Seus campos foram preservados; tente novamente." };
  }
  refreshModules();
  redirect(storeFormReturnHref("/loja/pos-venda", data, saleId));
}

export async function saveCustomerInterest(data: FormData) {
  const token = await customerToken();
  if (!token) redirect("/cliente");
  await requireCustomerOverview();
  const storeId = text(data, "store_id"), requestKey = text(data, "request_key"), description = text(data, "description"), value = terms(data);
  const contactName = text(data, "contact_name"), contactPhone = text(data, "contact_phone").replace(/\D/g, ""), consent = text(data, "contact_consent") === "yes";
  if (!uuid(storeId) || !uuid(requestKey) || description.length < 3 || description.length > 300 || validateStoreTerms(value) || !validateInterestContact(contactName, contactPhone, consent)) redirect("/cliente/oportunidades?erro=invalid");
  const result = await customerRpc<string>("customer_save_interest", { p_token: token, p_store_id: storeId, p_request_key: requestKey, p_description: description, p_amount_cents: value.amountCents, p_entry_cents: value.entryCents, p_installment_count: value.count, p_payment_frequency: value.frequency, p_contact_name: contactName, p_contact_phone: contactPhone, p_contact_consent: consent });
  if (!result) redirect("/cliente/oportunidades?erro=save");
  refreshModules();
  redirect("/cliente/oportunidades?salvo=1");
}

export async function cancelCustomerInterest(data: FormData) {
  const token = await customerToken();
  if (!token) redirect("/cliente");
  await requireCustomerOverview();
  const id = text(data, "id");
  if (!uuid(id)) redirect("/cliente/oportunidades?erro=invalid");
  const result = await customerRpc<boolean>("customer_cancel_interest", { p_token: token, p_id: id });
  if (!result) redirect("/cliente/oportunidades?erro=save");
  refreshModules();
  redirect("/cliente/oportunidades?salvo=1");
}
