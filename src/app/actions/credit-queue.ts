"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getAccessContext } from "@/lib/auth/access";
import { operatorCan, type OperatorPermission } from "@/lib/operator/permissions";
import { queueReturnHref } from "@/app/operador/queue-context";
import { selectByIds } from "@/lib/queries/batch";

const field = (formData: FormData, key: string) => {
  const item = formData.get(key);
  return typeof item === "string" ? item.trim() : "";
};
const withParam = (path: string, param: string) => `${path}${path.includes("?") ? "&" : "?"}${param}`;

/** Operator with a permission; the database functions re-check the same rule. */
async function requireOperatorAction(permission: OperatorPermission | null) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  if (permission && !operatorCan(context.membership.operator_role ?? "admin", permission)) redirect("/acesso-negado");
  // Columns and functions of the credit workflow migration are not in the generated types yet.
  return { ...context, raw: context.client as unknown as SupabaseClient };
}

/** Assigns one or many requests (checkboxes of the board) to me, to a person or to nobody. */
export async function assignFromQueue(formData: FormData) {
  const context = await requireOperatorAction("credit");
  const back = queueReturnHref(field(formData, "return_to"));
  const ids = [...new Set(formData.getAll("application_id").filter((item): item is string => typeof item === "string" && z.uuid().safeParse(item).success))].slice(0, 40);
  if (!ids.length) redirect(withParam(back, "erro=selecao"));
  const target = field(formData, "user_id");
  const userId = target === "me" ? context.user.id : target ? z.uuid().safeParse(target).data : null;
  if (userId === undefined) redirect(withParam(back, "erro=atribuir"));
  let done = 0;
  for (const id of ids) {
    const { error } = await context.client.rpc("assign_application", { p_application_id: id, p_user_id: userId });
    if (!error) done += 1;
  }
  revalidatePath("/operador/fila");
  redirect(withParam(back, done === ids.length ? `atribuida=${done}` : "erro=atribuir"));
}

/** "Pegar a próxima": the most urgent request nobody has taken goes to me and opens in the sequence. */
export async function claimNextApplication(formData: FormData) {
  const context = await requireOperatorAction("credit");
  const back = queueReturnHref(field(formData, "return_to"));
  const { data: rows } = await context.raw.from("applications").select("id, customer_waiting, operator_priority, submitted_at").eq("status", "submitted").order("submitted_at", { ascending: true }).limit(300);
  const list = (rows ?? []) as { id: string; customer_waiting: boolean; operator_priority: boolean | null; submitted_at: string | null }[];
  const { data: taken } = await selectByIds<{ application_id: string }>(context.client, "application_assignments", "application_id", list.map((row) => row.id), "application_id");
  const takenIds = new Set(taken.map((row) => row.application_id));
  const rank = (row: { customer_waiting: boolean; operator_priority: boolean | null }) => (row.operator_priority ? 0 : 2) + (row.customer_waiting ? 0 : 1);
  const next = list.filter((row) => !takenIds.has(row.id)).sort((a, b) => rank(a) - rank(b) || String(a.submitted_at).localeCompare(String(b.submitted_at)))[0];
  if (!next) redirect(withParam(back, "vazia=1"));
  const { error } = await context.client.rpc("assign_application", { p_application_id: next.id, p_user_id: context.user.id });
  if (error) redirect(withParam(back, "erro=atribuir"));
  revalidatePath("/operador/fila");
  redirect(`/operador/analise?id=${next.id}&queue_return=${encodeURIComponent(back)}`);
}

/** Manual priority of a request (on top of "customer waiting in the store"). */
export async function setApplicationPriority(formData: FormData) {
  const context = await requireOperatorAction("credit");
  const back = queueReturnHref(field(formData, "return_to"));
  const id = z.uuid().safeParse(field(formData, "application_id"));
  if (!id.success) redirect(back);
  const { error } = await context.raw.rpc("set_application_priority", { p_id: id.data, p_priority: field(formData, "priority") === "1" });
  if (error) redirect(withParam(back, "erro=prioridade"));
  revalidatePath("/operador/fila");
  redirect(back);
}

/** Automatic distribution of new requests among credit analysts (administrator). */
export async function setAutoAssign(formData: FormData) {
  const context = await requireOperatorAction("admin");
  const back = queueReturnHref(field(formData, "return_to"));
  const { error } = await context.raw.rpc("set_auto_assign", { p_enabled: field(formData, "enabled") === "1" });
  if (error) redirect(withParam(back, "erro=distribuicao"));
  revalidatePath("/operador/fila");
  redirect(back);
}

/** Heartbeat of the sequence screen: tells the team who has the request open (the database ignores anything but operators). */
export async function touchApplicationView(applicationId: string) {
  const context = await requireOperatorAction(null);
  const id = z.uuid().safeParse(applicationId);
  if (!id.success) return;
  await context.raw.rpc("touch_application_view", { p_id: id.data });
}

/** Internal note on a request: only operators write or read it. The page stays open (no redirect) so the draft decision is kept. */
export async function addApplicationInternalNote(formData: FormData) {
  const context = await requireOperatorAction(null);
  const id = z.uuid().safeParse(field(formData, "application_id"));
  const body = field(formData, "body");
  if (!id.success || !body || body.length > 2000) return;
  // The note must point at something the operator can read.
  const { data: found } = await context.client.from("applications").select("id").eq("id", id.data).maybeSingle();
  if (!found) return;
  const { error } = await context.raw.from("operator_internal_notes").insert({ entity: "application", entity_id: id.data, body });
  if (!error) revalidatePath("/operador/analise");
}

/** Saves the analysis checklist from the sequence screen without leaving it. */
export async function saveChecklistInSequence(formData: FormData) {
  const context = await requireOperatorAction("credit");
  const id = z.uuid().safeParse(field(formData, "application_id"));
  if (!id.success) return;
  const items = formData.getAll("items").filter((item): item is string => typeof item === "string" && /^[a-z_]{2,40}$/.test(item)).slice(0, 30);
  const { error } = await context.client.rpc("save_application_checklist", { p_application_id: id.data, p_items: items });
  if (!error) revalidatePath("/operador/analise");
}

/** Marks (or, with an empty text, clears) a problem on a document without leaving the sequence screen. */
export async function setDocumentProblem(formData: FormData) {
  const context = await requireOperatorAction("credit");
  const documentId = z.uuid().safeParse(field(formData, "document_id"));
  if (!documentId.success) return;
  const { error } = await context.client.rpc("flag_document", { p_document_id: documentId.data, p_issue: field(formData, "issue").slice(0, 300) || null });
  if (!error) revalidatePath("/operador/analise");
}
