"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getAccessContext } from "@/lib/auth/access";
import { copyTitle } from "@/lib/operator/system-module";

async function operatorContext() {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  return context;
}

/** Copies a saved reply so the team can adapt it; the database (RLS) decides who may insert. */
export async function duplicateReplyTemplate(formData: FormData) {
  const context = await operatorContext();
  const id = z.uuid().safeParse(String(formData.get("id") ?? "").trim());
  if (!id.success) redirect("/operador/respostas?erro=duplicar");
  const { data: source } = await context.client.from("reply_templates").select("title, body").eq("id", id.data).maybeSingle();
  if (!source) redirect("/operador/respostas?erro=duplicar");
  const { error } = await context.client.from("reply_templates").insert({ title: copyTitle(source.title), body: source.body, created_by: context.user.id });
  if (error) redirect("/operador/respostas?erro=duplicar");
  revalidatePath("/operador/respostas");
  redirect("/operador/respostas?duplicada=1");
}

/** Creates a reminder task for the signed-in operator, the day before the legal deadline of a LGPD request (no personal data in the title). */
export async function remindLgpdRequest(formData: FormData) {
  const context = await operatorContext();
  const id = z.uuid().safeParse(String(formData.get("id") ?? "").trim());
  if (!id.success) redirect("/operador/lgpd?erro=lembrete");
  const { data: request } = await context.client.from("lgpd_requests").select("id, due_on, status").eq("id", id.data).maybeSingle();
  if (!request || request.status !== "open") redirect("/operador/lgpd?erro=lembrete");
  const day = new Date(`${request.due_on}T09:00:00-03:00`);
  day.setDate(day.getDate() - 1);
  const due = day.getTime() > Date.now() ? day : new Date(Date.now() + 3_600_000);
  const title = `Responder pedido LGPD (prazo ${request.due_on.split("-").reverse().join("/")})`;
  // The generated types do not know every operator_tasks column.
  const { error } = await (context.client as unknown as SupabaseClient).from("operator_tasks").insert({ title, due_at: due.toISOString(), created_by: context.user.id });
  if (error) redirect("/operador/lgpd?erro=lembrete");
  revalidatePath("/operador/tarefas");
  revalidatePath("/operador/caixa");
  redirect("/operador/lgpd?lembrete=1");
}
