"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireOperator } from "@/lib/operator/context";
import { quickTime } from "@/lib/operator/quick-times";
import { parseTaskDateTime } from "@/lib/operator/task-date";
import { queueFilters, queueHref } from "@/lib/operator/task-queue.mjs";
import { searchTerm } from "@/lib/security/document-ref.mjs";

const field = (form: FormData, name: string) => { const value = form.get(name); return typeof value === "string" ? value.trim() : ""; };
const backTo = (form: FormData) => {
  const params = Object.fromEntries(["filtro", "escopo", "prioridade", "q", "ref", "pagina", "protocolo_tipo", "protocolo"].map(key => [key, field(form, key)]));
  const { term, ref } = searchTerm(params);
  return queueHref({ ...queueFilters({ ...params, q: term }), ref }, queueFilters({ pagina: field(form, "pagina") }).page);
};
const versionOf = (form: FormData) => {
  const value = field(form, "version");
  return /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value)) ? value : null;
};

function refreshQueue() {
  for (const path of ["/operador/pendencias", "/operador/tarefas", "/operador/caixa"]) revalidatePath(path);
  revalidatePath("/operador", "layout");
}

export async function saveQueueTask(form: FormData) {
  const { client } = await requireOperator();
  const back = backTo(form), id = field(form, "id"), assignee = field(form, "assignee_id");
  const title = field(form, "title"), priority = field(form, "priority"), due = parseTaskDateTime(field(form, "due_at"));
  const protocolType=field(form,"protocol_type"),protocolId=field(form,"protocol_id"),linked=form.has("protocol_type");
  if(linked&&((!protocolType&&protocolId)||(protocolType&&(!["atendimento","pos-venda"].includes(protocolType)||!z.uuid().safeParse(protocolId).success))))redirect(`${back}&erro=campos`);
  if ((id && !z.uuid().safeParse(id).success) || (assignee && !z.uuid().safeParse(assignee).success) || title.length < 2 || title.length > 200 || !due || !["high", "normal", "low"].includes(priority) || (id && !versionOf(form))) redirect(`${back}&erro=campos`);
  const args={ p_id: id || null, p_title: title, p_due_at: due.toISOString(), p_priority: priority, p_assignee_id: assignee || null, p_expected_updated_at: id ? versionOf(form) : null };
  const { error } = linked ? await client.rpc("operator_task_queue_save_linked",{...args,p_protocol_type:protocolType,p_protocol_id:protocolId||null}) : await client.rpc("operator_task_queue_save",args);
  if (error) redirect(`${back}&erro=${error.code === "40001" ? "versao" : "salvar"}`);
  refreshQueue();
  redirect(`${back}&salvo=1`);
}

export async function completeQueueTask(form: FormData) {
  const { client } = await requireOperator();
  const back = backTo(form), id = field(form, "id"), done = field(form, "done");
  if (!z.uuid().safeParse(id).success || !["true", "false"].includes(done) || !versionOf(form)) redirect(`${back}&erro=campos`);
  const { error } = await client.rpc("operator_task_queue_complete", { p_id: id, p_done: done === "true", p_expected_updated_at: versionOf(form) });
  if (error) redirect(`${back}&erro=${error.code === "40001" ? "versao" : "salvar"}`);
  refreshQueue();
  redirect(`${back}&salvo=1`);
}

type QueueRow = { title: string; due_at: string; priority: string; assignee_id: string | null; created_by: string; done_at: string | null; customer_request_id: string | null; aftersale_event_id: string | null };
const DAY_MS = 86_400_000;
const MOVES = ["1d", "segunda", "hoje", "amanha", "mais"] as const;
/** New due date for a card move: a quick option, "+1 day" from the later of due and now, or "more than a week" (+8 days, 9h). */
const movedDue = (move: (typeof MOVES)[number], due: Date, now: Date) =>
  move === "1d" ? new Date(Math.max(due.getTime(), now.getTime()) + DAY_MS)
    : move === "mais" ? new Date(quickTime("amanha", now).getTime() + 7 * DAY_MS)
      : quickTime(move === "hoje" ? "tarde" : move, now);

/** Changes due date or responsible of an open task. Only the author edits (same rule as the save function). */
async function changeOwnTask(form: FormData, change: (row: QueueRow, userId: string) => { due: Date; assignee: string | null }) {
  const { client, user } = await requireOperator();
  const back = backTo(form), id = field(form, "id"), version = versionOf(form);
  if (!z.uuid().safeParse(id).success || !version) redirect(`${back}&erro=campos`);
  const { data: row } = await client.from("operator_tasks").select("title, due_at, priority, assignee_id, created_by, done_at, customer_request_id, aftersale_event_id").eq("id", id).maybeSingle();
  if (!row || row.created_by !== user.id || row.done_at) redirect(`${back}&erro=salvar`);
  const next = change(row, user.id);
  const args = { p_id: id, p_title: row.title, p_due_at: next.due.toISOString(), p_priority: row.priority, p_assignee_id: next.assignee, p_expected_updated_at: version };
  const protocolType = row.customer_request_id ? "atendimento" : row.aftersale_event_id ? "pos-venda" : "";
  const { error } = protocolType
    ? await client.rpc("operator_task_queue_save_linked", { ...args, p_protocol_type: protocolType, p_protocol_id: (row.customer_request_id ?? row.aftersale_event_id)! })
    : await client.rpc("operator_task_queue_save", args);
  if (error) redirect(`${back}&erro=${error.code === "40001" ? "versao" : "salvar"}`);
  refreshQueue();
  redirect(`${back}&salvo=1`);
}

/** Postpones or moves a card to another column (buttons and drag-and-drop send the same field `to`). */
export async function moveQueueTask(form: FormData) {
  const move = z.enum(MOVES).safeParse(field(form, "to"));
  if (!move.success) redirect(`${backTo(form)}&erro=campos`);
  return changeOwnTask(form, row => ({ due: movedDue(move.data, new Date(row.due_at), new Date()), assignee: row.assignee_id }));
}

/** "Take it": the author makes themself the responsible person. */
export async function claimQueueTask(form: FormData) {
  return changeOwnTask(form, (row, userId) => ({ due: new Date(row.due_at), assignee: userId }));
}

export async function deleteQueueTask(form: FormData) {
  const { client, user } = await requireOperator();
  const back = backTo(form), id = field(form, "id");
  if (!z.uuid().safeParse(id).success || !versionOf(form)) redirect(`${back}&erro=campos`);
  const { data, error } = await client.from("operator_tasks").delete().eq("id", id).eq("created_by", user.id).eq("updated_at", versionOf(form)!).select("id");
  if (error || !data?.length) redirect(`${back}&erro=salvar`);
  refreshQueue();
  redirect(`${back}&excluida=1`);
}

/** Completes the selected tasks one by one through the permitted function; reports how many worked. */
export async function completeQueueTasks(form: FormData) {
  const { client } = await requireOperator();
  const back = backTo(form);
  // Each value is "<id>|<version>".
  const picked = form.getAll("ids").filter((value): value is string => typeof value === "string").slice(0, 25).map(value => value.split("|"));
  if (!picked.length || picked.some(([id, version]) => !z.uuid().safeParse(id).success || !/^\d{4}-\d{2}-\d{2}T/.test(version ?? "") || !Number.isFinite(Date.parse(version)))) redirect(`${back}&erro=campos`);
  let done = 0;
  for (const [id, version] of picked) {
    const { error } = await client.rpc("operator_task_queue_complete", { p_id: id, p_done: true, p_expected_updated_at: version });
    if (!error) done += 1;
  }
  refreshQueue();
  redirect(`${back}&concluidas=${done}&falhas=${picked.length - done}`);
}

export async function addQueueComment(form: FormData) {
  const { client } = await requireOperator();
  const back = backTo(form), id = field(form, "id"), body = field(form, "body");
  if (!z.uuid().safeParse(id).success || body.length < 1 || body.length > 1000) redirect(`${back}&erro=comentario`);
  // The generated types do not know operator_task_comments yet; the policy checks operator, author and visibility.
  const { error } = await (client as unknown as SupabaseClient).from("operator_task_comments").insert({ task_id: id, body });
  if (error) redirect(`${back}&erro=comentario`);
  revalidatePath("/operador/pendencias");
  redirect(`${back}&comentado=1`);
}
