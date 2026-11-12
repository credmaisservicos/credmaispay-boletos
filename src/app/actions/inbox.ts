"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { operatorCan } from "@/lib/operator/permissions";
import { isQuickTime, quickTime } from "@/lib/operator/quick-times";

const field = (formData: FormData, key: string) => { const value = formData.get(key); return typeof value === "string" ? value.trim() : ""; };
const ITEM_KEY = /^[a-z]+-[0-9a-z_-]{1,120}$/;
const ROUTINE = ["fila", "antecipacoes", "conciliacao", "cobranca"] as const;

async function operatorContext() {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  return context;
}

/** Back to the inbox with the same filters; anything else falls back to the plain inbox. */
function back(formData: FormData, flag: string) {
  const raw = field(formData, "back");
  const path = /^\/operador\/caixa(\?[A-Za-z0-9_=&%.-]*)?$/.test(raw) ? raw : "/operador/caixa";
  revalidatePath("/operador/caixa");
  redirect(`${path}${path.includes("?") ? "&" : "?"}${flag}`);
}

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

/** Hides an inbox item for this operator until a quick moment. */
export async function snoozeInboxItem(formData: FormData) {
  const context = await operatorContext();
  const key = field(formData, "item_key");
  const option = field(formData, "until");
  if (!ITEM_KEY.test(key) || !isQuickTime(option)) back(formData, "erro=adiar");
  const { error } = await context.client.from("operator_inbox_snoozes").upsert({ user_id: context.user.id, item_key: key, until: quickTime(option as Parameters<typeof quickTime>[0]).toISOString() });
  if (error) back(formData, "erro=adiar");
  back(formData, "adiado=1");
}

/** Brings a snoozed item back now. */
export async function wakeInboxItem(formData: FormData) {
  const context = await operatorContext();
  const key = field(formData, "item_key");
  if (!ITEM_KEY.test(key)) back(formData, "erro=adiar");
  const { error } = await context.client.from("operator_inbox_snoozes").delete().eq("user_id", context.user.id).eq("item_key", key);
  if (error) back(formData, "erro=adiar");
  back(formData, "voltou=1");
}

/** Ticks or unticks one step of today's routine. */
export async function toggleRoutine(formData: FormData) {
  const context = await operatorContext();
  const item = field(formData, "item");
  if (!(ROUTINE as readonly string[]).includes(item)) back(formData, "erro=rotina");
  const day = today();
  const { data: existing } = await context.client.from("operator_routine_checks").select("item").eq("user_id", context.user.id).eq("day", day).eq("item", item).maybeSingle();
  const { error } = existing
    ? await context.client.from("operator_routine_checks").delete().eq("user_id", context.user.id).eq("day", day).eq("item", item)
    : await context.client.from("operator_routine_checks").insert({ user_id: context.user.id, day, item });
  if (error) back(formData, "erro=rotina");
  back(formData, "rotina=1");
}

/** Creates a reminder to come back to an item (linked to its request when it has one). */
export async function remindInboxItem(formData: FormData) {
  const context = await operatorContext();
  const title = field(formData, "title").slice(0, 180);
  const option = field(formData, "until");
  const applicationId = z.uuid().safeParse(field(formData, "application_id"));
  if (title.length < 2 || !isQuickTime(option)) back(formData, "erro=lembrete");
  const { error } = await context.client.from("operator_tasks").insert({
    title: `Retomar: ${title}`, due_at: quickTime(option as Parameters<typeof quickTime>[0]).toISOString(), created_by: context.user.id,
    application_id: applicationId.success ? applicationId.data : null,
  });
  if (error) back(formData, "erro=lembrete");
  revalidatePath("/operador/tarefas");
  back(formData, "lembrete=1");
}

/** "Pegar para mim": assigns the source record to the operator, where the source supports assignment. */
export async function takeInboxItem(formData: FormData) {
  const context = await operatorContext();
  const key = field(formData, "item_key");
  const match = /^(a|r|t)-([0-9a-f-]{36})$/.exec(key);
  if (!match) back(formData, "erro=pegar");
  const [, kind, id] = match!;
  const role = context.membership!.operator_role ?? "admin";
  let error: unknown = null;
  if (kind === "a") {
    if (!operatorCan(role, "credit")) back(formData, "erro=pegar");
    ({ error } = await context.client.rpc("assign_application", { p_application_id: id, p_user_id: context.user.id }));
  } else if (kind === "r") {
    ({ error } = await context.client.rpc("operator_update_customer_request", { p_id: id, p_assignee: context.user.id, p_kind: null }));
  } else {
    const { data: ticket } = await context.client.from("support_tickets").select("category, priority").eq("id", id).maybeSingle();
    if (!ticket) back(formData, "erro=pegar");
    ({ error } = await context.client.rpc("operator_update_support_ticket", { p_id: id, p_assignee: context.user.id, p_category: ticket!.category, p_priority: ticket!.priority }));
  }
  if (error) back(formData, "erro=pegar");
  back(formData, "pego=1");
}
