"use server";

import { revalidatePath, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { parseMoneyCents } from "@/lib/ui/money";
import { getAccessContext } from "@/lib/auth/access";
import { queueReturnHref } from "@/app/operador/queue-context";
import { requireFreshMfa } from "@/lib/auth/step-up";
import { PLATFORM_NOTICE_TAG } from "@/lib/notice";
import { operatorCan, type OperatorPermission } from "@/lib/operator/permissions";

const field = (formData: FormData, key: string) => {
  const item = formData.get(key);
  return typeof item === "string" ? item.trim() : "";
};
const uuid = (value: string) => z.uuid().safeParse(value);
const day = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
const withParam = (path: string, param: string) => `${path}${path.includes("?") ? "&" : "?"}${param}`;

/** Operator with a permission; every database function re-checks the same rule. */
async function operator(permission: OperatorPermission | null = null) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  if (permission && !operatorCan(context.membership.operator_role, permission)) redirect("/acesso-negado");
  return context;
}

async function store() {
  const context = await getAccessContext();
  if (!context?.membership?.active || !["store_admin", "store_staff"].includes(context.membership.role)) redirect("/acesso-negado");
  return context;
}

const applicationPath = (id: string) => `/operador/solicitacoes/${id}`;

export async function confirmCreditSecondReview(formData: FormData) {
  const context = await operator("credit");
  const applicationId = uuid(field(formData, "application_id"));
  const decisionId = uuid(field(formData, "decision_id"));
  if (!applicationId.success) redirect("/operador/fila");

  const path = applicationPath(applicationId.data);
  const params = new URLSearchParams({ aba: "analise" });
  const queueReturn = field(formData, "queue_return");
  if (queueReturn) params.set("queue_return", queueReturnHref(queueReturn));
  const returnWith = (key: string, value: string) => {
    params.set(key, value);
    return `${path}?${params}#revisao2`;
  };
  const note = field(formData, "note");
  if (!decisionId.success || note.length > 500) redirect(returnWith("erro", "revisao2"));

  const { error } = await context.client.rpc("record_credit_second_review", {
    p_application_id: applicationId.data, p_decision_id: decisionId.data, p_note: note,
  });
  if (error) redirect(returnWith("erro", "revisao2"));
  revalidatePath(path);
  redirect(returnWith("revisao2", "1"));
}

// Settings ------------------------------------------------------------------------------------

export async function savePlatformNotice(formData: FormData) {
  const context = await operator("admin");
  const text = field(formData, "notice_text");
  const until = field(formData, "notice_until");
  if (text.length > 300 || (until && !z.iso.date().safeParse(until).success)) redirect("/operador/configuracoes/avisos?erro=aviso");
  const { error } = await context.client.rpc("set_platform_notice", { p_text: text, p_until: until ? `${until}T23:59:59-03:00` : null });
  if (error) redirect("/operador/configuracoes/avisos?erro=aviso");
  updateTag(PLATFORM_NOTICE_TAG);
  revalidatePath("/operador/configuracoes/avisos");
  redirect("/operador/configuracoes/avisos?aviso=1");
}

export async function saveServiceHours(formData: FormData) {
  const context = await operator("admin");
  const start = Number(field(formData, "hours_start")), end = Number(field(formData, "hours_end"));
  const days = formData.getAll("hours_days").map(Number).filter((value) => Number.isInteger(value) && value >= 0 && value <= 6);
  const { error } = await context.client.rpc("set_service_hours", { p_start: start, p_end: end, p_days: days, p_require_mfa: true });
  if (error) redirect("/operador/configuracoes/atendimento?erro=horario");
  revalidatePath("/operador", "layout");
  redirect("/operador/configuracoes/atendimento?horario=1");
}

// Stores ----------------------------------------------------------------------------------------

export async function setStoreUnblock(formData: FormData) {
  const context = await operator("finance");
  const storeId = uuid(field(formData, "store_id"));
  if (!storeId.success) redirect("/operador/lojas");
  const back = `/operador/lojas/${storeId.data}`;
  const end = field(formData, "end") === "1";
  const until = end ? null : day(field(formData, "until"));
  if (!end && !until) redirect(`${back}?erro=desbloqueio`);
  const { error } = await context.client.rpc("set_store_unblock", { p_store_id: storeId.data, p_until: until, p_reason: field(formData, "reason") });
  if (error) redirect(`${back}?erro=desbloqueio`);
  revalidatePath(back);
  redirect(`${back}?desbloqueio=${end ? "fim" : "1"}`);
}

export async function saveStoreNotes(formData: FormData) {
  const context = await operator();
  const storeId = uuid(field(formData, "store_id"));
  if (!storeId.success) redirect("/operador/lojas");
  const back = `/operador/lojas/${storeId.data}`;
  const { error } = await context.client.rpc("set_store_notes", { p_store_id: storeId.data, p_notes: field(formData, "notes").slice(0, 4000) });
  if (error) redirect(`${back}?erro=notas`);
  revalidatePath(back);
  redirect(`${back}?notas=1#notas`);
}

// Analysis --------------------------------------------------------------------------------------

export async function assignApplication(formData: FormData) {
  const context = await operator("credit");
  const id = uuid(field(formData, "application_id"));
  if (!id.success) redirect("/operador/fila");
  const userRaw = field(formData, "user_id");
  if (!userRaw && field(formData, "assignment_action") === "remove") {
    const { error } = await context.client.rpc("remove_application_assignment", { p_application_id: id.data });
    if (error) redirect(`${applicationPath(id.data)}?erro=atribuir`);
    revalidatePath(applicationPath(id.data));
    redirect(`${applicationPath(id.data)}?atribuida=1`);
  }
  const user = uuid(userRaw);
  if (!userRaw || !user.success) redirect(`${applicationPath(id.data)}?erro=atribuir`);
  const { error } = await context.client.rpc("assign_application", { p_application_id: id.data, p_user_id: user.data });
  if (error) redirect(`${applicationPath(id.data)}?erro=atribuir`);
  revalidatePath(applicationPath(id.data));
  redirect(`${applicationPath(id.data)}?atribuida=1`);
}

export async function removeApplicationAssignment(formData: FormData) {
  const context = await operator("credit");
  const id = uuid(field(formData, "application_id"));
  if (!id.success || field(formData, "assignment_action") !== "remove") redirect("/operador/fila?erro=atribuir");
  const { error } = await context.client.rpc("remove_application_assignment", { p_application_id: id.data });
  if (error) redirect(`${applicationPath(id.data)}?erro=atribuir`);
  revalidatePath(applicationPath(id.data));
  redirect(`${applicationPath(id.data)}?atribuida=1`);
}

export async function saveChecklist(formData: FormData) {
  const context = await operator("credit");
  const id = uuid(field(formData, "application_id"));
  if (!id.success) redirect("/operador/fila");
  const items = formData.getAll("items").filter((item): item is string => typeof item === "string" && /^[a-z_]{2,40}$/.test(item)).slice(0, 30);
  const { error } = await context.client.rpc("save_application_checklist", { p_application_id: id.data, p_items: items });
  if (error) redirect(`${applicationPath(id.data)}?erro=checklist#checklist`);
  revalidatePath(applicationPath(id.data));
  redirect(`${applicationPath(id.data)}?checklist=1#checklist`);
}

export async function addApplicationNote(formData: FormData) {
  const context = await operator();
  const id = uuid(field(formData, "application_id"));
  if (!id.success) redirect("/operador/fila");
  const body = field(formData, "body");
  if (!body || body.length > 2000) redirect(`${applicationPath(id.data)}?erro=nota#notas`);
  const { error } = await context.client.rpc("add_application_note", { p_application_id: id.data, p_body: body });
  if (error) redirect(`${applicationPath(id.data)}?erro=nota#notas`);
  revalidatePath(applicationPath(id.data));
  redirect(`${applicationPath(id.data)}?nota=1#notas`);
}

export async function reopenApplication(formData: FormData) {
  const context = await operator("credit");
  const id = uuid(field(formData, "application_id"));
  if (!id.success) redirect("/operador/fila");
  const { error } = await context.client.rpc("reopen_application", { p_application_id: id.data, p_reason: field(formData, "reason") });
  if (error) redirect(`${applicationPath(id.data)}?erro=reabrir`);
  revalidatePath(applicationPath(id.data));
  redirect(`${applicationPath(id.data)}?reaberta=1`);
}

export async function setCreditLimit(formData: FormData) {
  const context = await operator("credit");
  const back = field(formData, "return_to").startsWith("/operador/") ? field(formData, "return_to") : "/operador/fila";
  const remove = field(formData, "remove") === "1";
  const cents = parseMoneyCents(field(formData, "limit"));
  if (!remove && !Number.isSafeInteger(cents)) redirect(withParam(back, "erro=limite"));
  await requireFreshMfa(context.client, back);
  const { error } = await context.client.rpc("set_cpf_credit_limit", { p_cpf: field(formData, "cpf"), p_limit_cents: remove ? null : cents, p_reason: field(formData, "reason").slice(0, 300) });
  if (error) redirect(withParam(back, "erro=limite"));
  revalidatePath(back.split("?")[0]);
  redirect(withParam(back, "limite=1"));
}

export async function saveStoreCreditPortfolio(formData: FormData) {
  const { client } = await operator("admin");
  const id = uuid(field(formData, "store_id"));
  if (!id.success) redirect("/operador/lojas");
  const path = `/operador/lojas/${id.data}`;
  const back = `${path}?aba=config`;
  const value = field(formData, "limit");
  const cents = value ? parseMoneyCents(value) : null;
  if (cents !== null && (!Number.isSafeInteger(cents) || cents < 0 || cents > 999999999999)) redirect(`${back}&erro=carteira#carteira`);
  await requireFreshMfa(client, `${back}#carteira`);
  const { error } = await client.rpc("set_store_credit_portfolio", { p_store_id: id.data, p_limit_cents: cents });
  if (error) redirect(`${back}&erro=carteira#carteira`);
  revalidatePath(path);
  revalidatePath("/operador/fila");
  redirect(`${back}&carteira=1#carteira`);
}

export async function flagDocument(formData: FormData) {
  const context = await operator("credit");
  const id = uuid(field(formData, "application_id"));
  const documentId = uuid(field(formData, "document_id"));
  if (!id.success || !documentId.success) redirect("/operador/fila");
  const { error } = await context.client.rpc("flag_document", { p_document_id: documentId.data, p_issue: field(formData, "issue").slice(0, 300) || null });
  if (error) redirect(`${applicationPath(id.data)}?erro=documento#documentos`);
  revalidatePath(applicationPath(id.data));
  redirect(`${applicationPath(id.data)}?documento=1#documentos`);
}

export async function retryFailedPayouts() {
  const context = await operator("finance");
  const { data, error } = await context.client.rpc("retry_failed_payouts");
  if (error) redirect("/operador/repasses?erro=lote");
  revalidatePath("/operador/repasses");
  redirect(`/operador/repasses?reenviados=${Number(data ?? 0)}`);
}

export async function resetUserMfa(formData: FormData) {
  const context = await operator("admin");
  const userId = uuid(field(formData, "user_id"));
  const back = field(formData, "return_to").startsWith("/operador/") ? field(formData, "return_to") : "/operador/equipe";
  if (!userId.success) redirect(back);
  const { error } = await context.client.rpc("reset_user_mfa", { p_user_id: userId.data });
  if (error) redirect(withParam(back, "erro=2fa"));
  redirect(withParam(back, "2fa=1"));
}

// Store -----------------------------------------------------------------------------------------

export async function rateApplication(formData: FormData) {
  const context = await store();
  const id = uuid(field(formData, "application_id"));
  if (!id.success) redirect("/loja/solicitacoes");
  const back = `/loja/solicitacoes/${id.data}`;
  const rating = Number(field(formData, "rating"));
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) redirect(`${back}?erro=avaliacao`);
  const { error } = await context.client.rpc("rate_application", { p_application_id: id.data, p_rating: rating, p_comment: field(formData, "comment").slice(0, 500) || null });
  if (error) redirect(`${back}?erro=avaliacao`);
  revalidatePath(back);
  redirect(`${back}?avaliada=1`);
}
