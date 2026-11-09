"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireOperator } from "@/lib/operator/context";
import { parseTaskDateTime } from "@/lib/operator/task-date";
import { queueFilters, queueHref } from "@/lib/operator/task-queue.mjs";

const field = (form: FormData, name: string) => { const value = form.get(name); return typeof value === "string" ? value.trim() : ""; };
const backTo = (form: FormData) => queueHref(queueFilters(Object.fromEntries(["estado", "escopo", "prioridade", "q", "pagina", "protocolo_tipo", "protocolo"].map(key => [key, field(form, key)]))), queueFilters({ pagina: field(form, "pagina") }).page);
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
