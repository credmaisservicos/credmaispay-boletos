"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getAccessContext } from "@/lib/auth/access";
import { operatorCan, type OperatorPermission } from "@/lib/operator/permissions";
import { storeAnnouncementReturn } from "@/lib/operator/announcement-return";
import { isQuickTime, quickTime } from "@/lib/operator/quick-times";
import { parseTaskDateTime } from "@/lib/operator/task-date";
import { taskLinks } from "@/lib/operator/task-links";
import { isRepeatRule } from "@/lib/operator/task-repeat";
import { cpfHref } from "@/lib/security/document-ref.mjs";

const field = (formData: FormData, key: string) => { const value = formData.get(key); return typeof value === "string" ? value.trim() : ""; };
const withParam = (path: string, param: string) => `${path}${path.includes("?") ? "&" : "?"}${param}`;
/** Only operator-panel paths are accepted as a return target. */
const backTo = (formData: FormData, fallback: string) => {
  const value = field(formData, "return_to");
  return /^\/operador(\/[A-Za-z0-9_/?=&%.#-]*)?$/.test(value) ? value.split("#")[0] : fallback;
};
const reasonOf = (formData: FormData) => z.string().min(3).max(300).safeParse(field(formData, "reason"));
/** "2026-11-03T14:30" typed in Brazil time. */
const localDateTime = (value: string) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) ? new Date(`${value}:00-03:00`) : null;
const dayStart = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00-03:00`).toISOString() : null;

/** Active operator with the permission (the database re-checks the same rule). */
async function operatorAction(permission: OperatorPermission | null, back: string) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  if (permission && !operatorCan(context.membership.operator_role, permission)) redirect(withParam(back, "erro=permissao"));
  return context;
}

// ---- Reminders (own tasks; RLS limits to the author) --------------------------------------------
export async function updateTask(formData: FormData) {
  const back = "/operador/tarefas";
  const context = await operatorAction(null, back);
  const id = z.uuid().safeParse(field(formData, "id"));
  const title = field(formData, "title");
  const snooze = field(formData, "snooze");
  // "Snooze" buttons only move the time; the other fields stay as they are.
  const dueAt = snooze ? (isQuickTime(snooze) ? quickTime(snooze) : null) : parseTaskDateTime(field(formData, "due_at"));
  const repeat = field(formData, "repeat_rule");
  if (!id.success || !field(formData, "version") || (!snooze && (title.length < 2 || title.length > 200)) || !dueAt || Number.isNaN(dueAt.getTime()) || (repeat && !isRepeatRule(repeat))) redirect(withParam(back, "erro=editar"));
  // A new time makes the reminder notify again.
  const patch: Record<string, unknown> = { due_at: dueAt.toISOString(), notified_at: null };
  if (!snooze) {
    patch.title = title;
    if (formData.has("repeat_rule")) patch.repeat_rule = repeat || null;
    if (formData.has("link_fields")) {
      const links = await taskLinks(context.client, formData);
      if ("error" in links) redirect(withParam(back, links.error === "cpf" ? "erro=cpf" : "erro=editar"));
      Object.assign(patch, links.values);
    }
  }
  // The generated types do not know repeat_rule, store_id and customer_id yet.
  const { data, error } = await (context.client as unknown as SupabaseClient).from("operator_tasks").update(patch)
    .eq("id", id.data).eq("created_by", context.user.id).eq("updated_at", field(formData, "version")).is("done_at", null).select("id");
  if (error || !data?.length) redirect(withParam(back, "erro=editar"));
  revalidatePath(back);
  revalidatePath("/operador/caixa");
  revalidatePath("/operador/pendencias");
  redirect(withParam(back, "editada=1"));
}

// ---- Marketing materials --------------------------------------------------------------------------
export async function updateMaterial(formData: FormData) {
  const back = "/operador/materiais";
  const context = await operatorAction(null, back);
  const id = z.uuid().safeParse(field(formData, "id"));
  const title = field(formData, "title");
  const audience = z.enum(["all", "segment", "store"]).safeParse(field(formData, "audience"));
  const segment = field(formData, "segment") || null;
  const storeId = z.uuid().safeParse(field(formData, "store_id"));
  const date = (key: string) => { const value = field(formData, key); return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : value ? "invalid" : null; };
  const startsOn = date("starts_on"), endsOn = date("ends_on");
  if (!id.success || title.length < 3 || title.length > 120 || !audience.success || startsOn === "invalid" || endsOn === "invalid"
    || (startsOn && endsOn && endsOn < startsOn) || (audience.data === "segment" && !segment) || (audience.data === "store" && !storeId.success)) {
    redirect(withParam(back, "erro=editar"));
  }
  const { data, error } = await context.client.from("marketing_materials").update({
    title, starts_on: startsOn, ends_on: endsOn, audience: audience.data,
    segment: audience.data === "segment" ? segment : null, store_id: audience.data === "store" && storeId.success ? storeId.data : null,
  }).eq("id", id.data).select("id");
  if (error || !data?.length) redirect(withParam(back, "erro=editar"));
  revalidatePath(back);
  revalidatePath("/loja/materiais");
  redirect(withParam(back, "editado=1"));
}

// ---- Internal CPF notes (author only) -------------------------------------------------------------
function cpfBack(formData: FormData) {
  const cpf = field(formData, "cpf").replace(/\D/g, "");
  if (cpf.length !== 11) redirect("/operador/clientes");
  return cpfHref(cpf);
}

export async function updateOperatorCustomerNote(formData: FormData) {
  const back = cpfBack(formData);
  const context = await operatorAction(null, back);
  const id = z.uuid().safeParse(field(formData, "id"));
  const body = field(formData, "body");
  if (!id.success || !body || body.length > 2000) redirect(withParam(back, "erro=nota"));
  const { data, error } = await context.client.from("operator_customer_notes").update({ body })
    .eq("id", id.data).eq("created_by", context.user.id).select("id");
  if (error || !data?.length) redirect(withParam(back, "erro=nota"));
  revalidatePath(back);
  redirect(withParam(back, "nota=1"));
}

export async function deleteOperatorCustomerNote(formData: FormData) {
  const back = cpfBack(formData);
  const context = await operatorAction(null, back);
  const id = z.uuid().safeParse(field(formData, "id"));
  if (!id.success) redirect(withParam(back, "erro=nota"));
  const { data, error } = await context.client.from("operator_customer_notes").delete()
    .eq("id", id.data).eq("created_by", context.user.id).select("id");
  if (error || !data?.length) redirect(withParam(back, "erro=nota"));
  revalidatePath(back);
  redirect(withParam(back, "nota=removida"));
}

// ---- Customer app announcements (admin) -----------------------------------------------------------
export async function updateCustomerAnnouncement(formData: FormData) {
  const back = "/operador/avisos-clientes";
  const context = await operatorAction("admin", back);
  const id = z.uuid().safeParse(field(formData, "id"));
  const title = field(formData, "title"), body = field(formData, "body");
  const fromIso = dayStart(field(formData, "visible_from"));
  const until = field(formData, "visible_until");
  const untilIso = until ? dayStart(until) : null;
  if (!id.success || title.length < 3 || title.length > 120 || body.length < 3 || body.length > 1500 || !fromIso || (until && !untilIso) || (untilIso && untilIso <= fromIso)) {
    redirect(withParam(back, "erro=1"));
  }
  const { error } = await context.client.rpc("update_customer_announcement", { p_id: id.data, p_title: title, p_body: body, p_visible_from: fromIso, p_visible_until: untilIso });
  if (error) redirect(withParam(back, error.code === "42501" ? "erro=permissao" : "erro=1"));
  revalidatePath(back);
  redirect(withParam(back, "editado=1"));
}

// ---- Store announcements (any operator, same as creating) ----------------------------------------
export async function updateStoreAnnouncement(formData: FormData) {
  const back = "/operador/comunicados";
  const context = await operatorAction("admin", back);
  const id = z.uuid().safeParse(field(formData, "id"));
  const title = field(formData, "title"), body = field(formData, "body");
  // The time is sent only when changed (an unchanged schedule may already be in the past, waiting for the cron).
  const when = field(formData, "visible_from") === field(formData, "original_from") ? "" : field(formData, "visible_from");
  const visibleFrom = when ? localDateTime(when) : null;
  if (!id.success || title.length < 3 || title.length > 120 || body.length < 3 || body.length > 4000 || (when && (!visibleFrom || visibleFrom.getTime() <= Date.now()))) {
    redirect(storeAnnouncementReturn("erro=editar", formData.get("pagina")));
  }
  const { error } = await context.client.rpc("update_store_announcement", { p_id: id.data, p_title: title, p_body: body, p_visible_from: visibleFrom ? visibleFrom.toISOString() : null });
  if (error) redirect(storeAnnouncementReturn("erro=editar", formData.get("pagina")));
  revalidatePath(back);
  revalidatePath("/loja/comunicados");
  redirect(storeAnnouncementReturn("editado=1", formData.get("pagina")));
}

export async function cancelStoreAnnouncement(formData: FormData) {
  const back = "/operador/comunicados";
  const context = await operatorAction("admin", back);
  const id = z.uuid().safeParse(field(formData, "id"));
  const reason = reasonOf(formData);
  if (!id.success || !reason.success) redirect(storeAnnouncementReturn("erro=cancelar", formData.get("pagina")));
  const { error } = await context.client.rpc("cancel_store_announcement", { p_id: id.data, p_reason: reason.data });
  if (error) redirect(storeAnnouncementReturn("erro=cancelar", formData.get("pagina")));
  revalidatePath(back);
  revalidatePath("/loja/comunicados");
  revalidatePath("/loja");
  redirect(storeAnnouncementReturn("cancelado=1", formData.get("pagina")));
}

// ---- Collection promises (finance) ----------------------------------------------------------------
export async function closeCollectionPromise(formData: FormData) {
  const back = backTo(formData, "/operador/vencidas");
  const context = await operatorAction("finance", back);
  const id = z.uuid().safeParse(field(formData, "contact_id"));
  const status = z.enum(["kept", "cancelled"]).safeParse(field(formData, "status"));
  const reason = field(formData, "reason");
  if (!id.success || !status.success || reason.length > 300 || (status.data === "cancelled" && reason.length < 3)) redirect(withParam(back, "erro=promessa"));
  const { error } = await context.client.rpc("close_collection_promise", { p_contact_id: id.data, p_status: status.data, p_reason: reason || null });
  if (error) redirect(withParam(back, "erro=promessa"));
  revalidatePath(back.split("?")[0]);
  redirect(withParam(back, `promessa=${status.data}`));
}

// ---- Agreement proposals (finance) ----------------------------------------------------------------
export async function withdrawAgreementProposal(formData: FormData) {
  const back = backTo(formData, "/operador/vencidas");
  const context = await operatorAction("finance", back);
  const id = z.uuid().safeParse(field(formData, "id"));
  const reason = reasonOf(formData);
  if (!id.success || !reason.success) redirect(withParam(back, "erro=retirar"));
  const { error } = await context.client.rpc("withdraw_agreement_proposal", { p_id: id.data, p_reason: reason.data });
  if (error) redirect(withParam(back, "erro=retirar"));
  revalidatePath(back.split("?")[0]);
  redirect(withParam(back, "proposta=retirada"));
}

// ---- Undo write-off (finance) ---------------------------------------------------------------------
export async function reverseWriteOff(formData: FormData) {
  const back = backTo(formData, "/operador/vencidas");
  const context = await operatorAction("finance", back);
  const id = z.uuid().safeParse(field(formData, "installment_id"));
  const reason = reasonOf(formData);
  if (!id.success || !reason.success) redirect(withParam(back, "erro=desfazer-perda"));
  const { error } = await context.client.rpc("reverse_installment_write_off", { p_installment_id: id.data, p_reason: reason.data });
  if (error) redirect(withParam(back, "erro=desfazer-perda"));
  revalidatePath(back.split("?")[0]);
  revalidatePath("/operador/vencidas");
  redirect(withParam(back, "perda=desfeita"));
}

// ---- Reopen a store fee marked paid by mistake (finance) ------------------------------------------
export async function reopenStoreFee(formData: FormData) {
  const back = "/operador/mensalidades";
  const context = await operatorAction("finance", back);
  const id = z.uuid().safeParse(field(formData, "fee_id"));
  const reason = reasonOf(formData);
  if (!id.success || !reason.success) redirect(withParam(back, "erro=reabrir"));
  const { error } = await context.client.rpc("reopen_store_fee", { p_fee_id: id.data, p_reason: reason.data });
  if (error) redirect(withParam(back, "erro=reabrir"));
  revalidatePath(back);
  revalidatePath("/loja/mensalidade");
  redirect(withParam(back, "reaberta=1"));
}
