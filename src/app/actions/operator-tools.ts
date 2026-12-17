"use server";

import { fetchProvider } from "@/lib/provider-observability";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getAccessContext } from "@/lib/auth/access";
import { requireFreshMfa } from "@/lib/auth/step-up";
import { emailLayout } from "@/lib/email/layout";
import { parseTaskDateTime } from "@/lib/operator/task-date";
import { taskLinks } from "@/lib/operator/task-links";
import { isRepeatRule, nextRepeatDue } from "@/lib/operator/task-repeat";
import { isPreviewMode } from "@/lib/preview/client";
import { sealDocument } from "@/lib/security/document-ref.mjs";
import { operatorCan } from "@/lib/operator/permissions";
import { prepareManualWriteoff, releaseManualWriteoff } from "@/lib/bank/manual-writeoff";

const field = (formData: FormData, key: string) => { const value = formData.get(key); return typeof value === "string" ? value.trim() : ""; };

async function operatorContext() {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  return context;
}

async function financeContext() {
  const context = await operatorContext();
  if (!operatorCan(context.membership?.operator_role, "finance")) redirect("/acesso-negado");
  return context;
}

// ---- 4. Response target -----------------------------------------------------------------------
export async function saveResponseTarget(formData: FormData) {
  const context = await operatorContext();
  const minutes = Number(field(formData, "minutes"));
  if (!Number.isInteger(minutes) || minutes < 5 || minutes > 1440) redirect("/operador/fila?erro=meta");
  const { error } = await context.client.rpc("set_response_target", { p_minutes: minutes });
  if (error) redirect("/operador/fila?erro=meta");
  revalidatePath("/operador/fila");
  redirect("/operador/fila?meta=1");
}

// ---- 5 / 6. Batch boletos and payments --------------------------------------------------------
export type BatchRow = { line: number; installment_id?: string; protocol?: string; number?: number; boleto_url?: string; digitable_line?: string; paid_on?: string; received?: string };
export type BatchResult = { line: number; ok: boolean; message: string };

/** Finds the installment by id or by protocol + installment number (operator session, RLS). */
async function resolveInstallments(client: NonNullable<Awaited<ReturnType<typeof getAccessContext>>>["client"], rows: BatchRow[]) {
  const protocols = [...new Set(rows.flatMap((row) => !row.installment_id && row.protocol ? [row.protocol.toUpperCase()] : []))];
  const byKey = new Map<string, string>();
  if (protocols.length) {
    const { data: apps } = await client.from("applications").select("id, protocol").in("protocol", protocols.slice(0, 500));
    const { data: sales } = apps?.length ? await client.from("sales").select("id, application_id").in("application_id", apps.map((app) => app.id)) : { data: [] };
    const { data: items } = sales?.length ? await client.from("installments").select("id, sale_id, installment_number").in("sale_id", sales.map((sale) => sale.id)) : { data: [] };
    const protocolOfApp = new Map((apps ?? []).map((app) => [app.id, app.protocol as string]));
    const protocolOfSale = new Map((sales ?? []).map((sale) => [sale.id, protocolOfApp.get(sale.application_id)]));
    for (const item of items ?? []) byKey.set(`${protocolOfSale.get(item.sale_id)}#${item.installment_number}`, item.id);
  }
  return (row: BatchRow) => row.installment_id && /^[0-9a-f-]{36}$/i.test(row.installment_id) ? row.installment_id : byKey.get(`${(row.protocol ?? "").toUpperCase()}#${row.number}`);
}

export async function importBoletos(rows: BatchRow[]): Promise<BatchResult[]> {
  const context = await financeContext();
  const list = z.array(z.object({ line: z.number() }).passthrough()).max(500).safeParse(rows);
  if (!list.success) return [{ line: 0, ok: false, message: "Arquivo inválido (máximo de 500 linhas)." }];
  const find = await resolveInstallments(context.client, rows);
  const results: BatchResult[] = [];
  for (const row of rows) {
    const id = find(row);
    if (!id) { results.push({ line: row.line, ok: false, message: "Parcela não encontrada (confira o ID ou protocolo + número)." }); continue; }
    if (!row.boleto_url || !/^https:\/\/\S+$/.test(row.boleto_url) || row.boleto_url.length > 2048) { results.push({ line: row.line, ok: false, message: "Link do boleto deve começar com https://." }); continue; }
    const { error } = await context.client.rpc("register_installment_boleto", { p_installment_id: id, p_boleto_url: row.boleto_url, p_digitable_line: (row.digitable_line ?? "").slice(0, 120) || null });
    results.push({ line: row.line, ok: !error, message: error ? (error.code === "42501" ? "Sem permissão do financeiro." : "Parcela já tem boleto ou não aceita boleto.") : "Boleto registrado." });
  }
  revalidatePath("/operador/cobrancas");
  return results;
}

const dateOf = (value?: string) => {
  const text = (value ?? "").trim();
  const br = text.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  const iso = br ? `${br[3]}-${br[2]}-${br[1]}` : text;
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : null;
};
const centsOf = (value?: string) => {
  const text = (value ?? "").trim();
  if (!text) return null;
  const number = Number(text.replace(/\s|R\$/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", "."));
  return Number.isFinite(number) && number > 0 ? Math.round(number * 100) : Number.NaN;
};

export async function importPayments(rows: BatchRow[]): Promise<BatchResult[]> {
  const context = await financeContext();
  const list = z.array(z.object({ line: z.number() }).passthrough()).max(500).safeParse(rows);
  if (!list.success) return [{ line: 0, ok: false, message: "Arquivo inválido (máximo de 500 linhas)." }];
  await requireFreshMfa(context.client, "/operador/cobrancas/lote");
  const find = await resolveInstallments(context.client, rows);
  const results: BatchResult[] = [];
  for (const row of rows) {
    const id = find(row);
    const paidOn = dateOf(row.paid_on);
    const received = centsOf(row.received);
    if (!id) { results.push({ line: row.line, ok: false, message: "Parcela não encontrada." }); continue; }
    if (!paidOn) { results.push({ line: row.line, ok: false, message: "Data de pagamento inválida (use dd/mm/aaaa)." }); continue; }
    if (received !== null && !Number.isSafeInteger(received)) { results.push({ line: row.line, ok: false, message: "Valor recebido inválido." }); continue; }
    const reservationId = await prepareManualWriteoff("installment", id, paidOn, received, context.client, "Baixa em lote");
    if (typeof reservationId !== "string") {
      results.push({ line: row.line, ok: false, message: reservationId?.status === "awaiting_second"
        ? "Baixa solicitada. Aguarda segundo aval em Financeiro › Aprovações financeiras."
        : "Não foi possível reservar a baixa ou cancelar uma cobrança ativa." });
      continue;
    }
    let error: { code?: string } | null = null;
    try {
      ({ error } = await context.client.rpc("mark_installment_paid", { p_installment_id: id, p_paid_on: paidOn, p_note: "Baixa em lote", p_received_cents: received, p_reservation_id: reservationId }));
    } catch {
      await releaseManualWriteoff(reservationId);
      results.push({ line: row.line, ok: false, message: "Falha de conexão. Confira a baixa antes de repetir." });
      continue;
    }
    if (error) await releaseManualWriteoff(reservationId);
    results.push({ line: row.line, ok: !error, message: error ? (error.code === "42501" ? "Sem permissão do financeiro." : "Parcela já paga, cancelada, data no futuro ou valor acima da parcela com multa e juros.") : "Baixa registrada." });
  }
  revalidatePath("/operador/cobrancas");
  revalidatePath("/operador/repasses");
  return results;
}

// ---- 10. Announcements ------------------------------------------------------------------------
export type AnnouncementFormState = { message?: string; values?: Record<string, string> };
export async function createAnnouncement(_previous: AnnouncementFormState, formData: FormData): Promise<AnnouncementFormState> {
  const context = await operatorContext();
  if (!operatorCan(context.membership?.operator_role, "admin")) redirect("/acesso-negado");
  const values = Object.fromEntries(["title", "body", "audience", "segment", "store_id", "visible_from", "email"].map(key => [key, String(formData.get(key) ?? "")]));
  const audience = field(formData, "audience");
  const title = field(formData, "title"), body = field(formData, "body");
  const segment = field(formData, "segment") || null;
  const storeId = z.uuid().safeParse(field(formData, "store_id"));
  if (!["all", "segment", "store"].includes(audience) || title.length < 3 || title.length > 120 || body.length < 3 || body.length > 4000 || (audience === "segment" && !segment) || (audience === "store" && !storeId.success)) {
    return { values, message: "Confira o título, a mensagem e o público. Seu texto foi mantido." };
  }
  const when = field(formData, "visible_from");
  const whenDate = when ? parseTaskDateTime(when) : null;
  if (when && !whenDate) return { values, message: "Informe uma data e hora válidas para agendar a publicação." };
  const visibleFrom = whenDate?.toISOString() ?? null;
  if (await isPreviewMode()) return { values, message: "Pré-visualização: comunicados não são publicados." };
  const { error } = await context.client.rpc("create_scheduled_announcement", { p_title: title, p_body: body, p_audience: audience, p_segment: segment, p_store_id: storeId.success ? storeId.data : null, p_visible_from: visibleFrom });
  if (error) return { values, message: "Não foi possível publicar. Confira o público e, se agendado, uma data futura. Seu texto foi mantido." };
  let emailed = 0;
  const apiKey = process.env.RESEND_API_KEY, from = process.env.RESEND_FROM_EMAIL;
  if (field(formData, "email") === "yes" && apiKey && from && !visibleFrom) {
    let query = context.client.from("stores").select("id, segment").eq("active", true).not("slug", "like", "loja-teste-qa-%");
    if (audience === "segment") query = query.eq("segment", segment!);
    if (audience === "store") query = query.eq("id", storeId.data!);
    const { data: stores } = await query.limit(500);
    const base = process.env.STORE_HOST ? `https://${process.env.STORE_HOST}` : "";
    const html = emailLayout({ title, paragraphs: body.split(/\n{2,}/), button: { label: "Abrir no painel da loja", url: `${base}/loja/comunicados` }, note: "Comunicado da CredCompras para as lojas parceiras." });
    // An owner of several units appears in each of them: one e-mail per person.
    const sent = new Set<string>();
    for (const store of stores ?? []) {
      const { data: members } = await context.client.rpc("store_member_emails", { p_store_id: store.id });
      const emails = [...new Set(((members ?? []) as { email: string }[]).map((member) => member.email?.toLowerCase()).filter((email): email is string => Boolean(email) && !sent.has(email)))];
      emails.slice(0, 50).forEach((email) => sent.add(email));
      if (!emails.length) continue;
      const response = await fetchProvider("resend", "https://api.resend.com/emails", {
        method: "POST", signal: AbortSignal.timeout(15_000),
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from, to: emails.slice(0, 50), subject: `CredCompras: ${title}`.slice(0, 200), html }),
      }).catch(() => null);
      if (response?.ok) emailed++;
    }
  }
  revalidatePath("/operador/comunicados");
  redirect(`/operador/comunicados?enviado=1&emails=${emailed}`);
}

export async function markAnnouncementRead(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active) redirect("/entrar");
  const id = z.uuid().safeParse(field(formData, "id"));
  if (id.success) await context.client.rpc("mark_announcement_read", { p_id: id.data });
  revalidatePath("/loja/comunicados");
  revalidatePath("/loja");
  redirect("/loja/comunicados");
}

// ---- 13. Saved replies ------------------------------------------------------------------------
export async function saveReplyTemplate(formData: FormData) {
  const context = await operatorContext();
  const title = field(formData, "title"), body = field(formData, "body");
  if (title.length < 2 || title.length > 80 || body.length < 2 || body.length > 2000) redirect("/operador/respostas?erro=1");
  const id = z.uuid().safeParse(field(formData, "id"));
  const { data, error } = id.success
    ? await context.client.from("reply_templates").update({ title, body }).eq("id", id.data).select("id")
    : await context.client.from("reply_templates").insert({ title, body, created_by: context.user.id }).select("id");
  if (error || !data?.length) redirect("/operador/respostas?erro=1");
  revalidatePath("/operador/respostas");
  redirect("/operador/respostas?salvo=1");
}

export async function deleteReplyTemplate(formData: FormData) {
  const context = await operatorContext();
  const id = z.uuid().safeParse(field(formData, "id"));
  if (!id.success) redirect("/operador/respostas?erro=excluir");
  const { data, error } = await context.client.from("reply_templates").delete().eq("id", id.data).select("id");
  if (error || !data?.length) redirect("/operador/respostas?erro=excluir");
  revalidatePath("/operador/respostas");
  redirect("/operador/respostas?excluido=1");
}

// ---- 14. Tasks --------------------------------------------------------------------------------
export async function createTask(formData: FormData) {
  const context = await operatorContext();
  const title = field(formData, "title");
  const due = field(formData, "due_at");
  const back = /^\/operador(\/[A-Za-z0-9_/?=&%.-]*)?$/.test(field(formData, "back")) ? field(formData, "back") : "/operador/tarefas";
  const dueAt = parseTaskDateTime(due);
  const applicationId = z.uuid().safeParse(field(formData, "application_id"));
  const saleId = z.uuid().safeParse(field(formData, "sale_id"));
  const repeat = field(formData, "repeat_rule");
  if (title.length < 2 || title.length > 200 || !dueAt || Number.isNaN(dueAt.getTime()) || (repeat && !isRepeatRule(repeat))) redirect(`${back}${back.includes("?") ? "&" : "?"}erro=tarefa`);
  const links = await taskLinks(context.client, formData);
  if ("error" in links) redirect(`${back}${back.includes("?") ? "&" : "?"}erro=${links.error === "cpf" ? "cpf" : "tarefa"}`);
  // The generated types do not know repeat_rule, store_id and customer_id yet.
  const { error } = await (context.client as unknown as SupabaseClient).from("operator_tasks").insert({
    title, due_at: dueAt.toISOString(), created_by: context.user.id, repeat_rule: repeat || null, ...links.values,
    application_id: applicationId.success ? applicationId.data : null, sale_id: saleId.success ? saleId.data : null,
  });
  if (error) redirect(`${back}${back.includes("?") ? "&" : "?"}erro=tarefa`);
  revalidatePath("/operador/tarefas");
  revalidatePath("/operador/pendencias");
  revalidatePath("/operador", "layout");
  revalidatePath("/operador/caixa");
  revalidatePath(back.split("?")[0]);
  redirect(`${back}${back.includes("?") ? "&" : "?"}tarefa=1`);
}

export async function setTaskDone(formData: FormData) {
  const context = await operatorContext();
  const id = z.uuid().safeParse(field(formData, "id"));
  const target = field(formData, "done");
  if (!id.success || !field(formData, "version") || (target !== "true" && target !== "false")) redirect("/operador/tarefas?erro=salvar");
  const done = target === "true";
  const client = context.client as unknown as SupabaseClient;
  const { data, error } = await client.from("operator_tasks").update(done ? { done_at: new Date().toISOString() } : { done_at: null, notified_at: null }).eq("id", id.data).eq("created_by", context.user.id).eq("updated_at", field(formData, "version"))
    .select("id, title, due_at, repeat_rule, application_id, sale_id, store_id, customer_id, customer_request_id, aftersale_event_id");
  if (error || !data?.length) redirect("/operador/tarefas?erro=salvar");
  // Only marking as done creates the next occurrence; the version check above makes a repeated submit a no-op.
  const row = data[0] as { title: string; due_at: string; repeat_rule: string | null } & Record<string, string | null>;
  let repeated = "";
  if (done && row.repeat_rule && isRepeatRule(row.repeat_rule)) {
    const { error: nextError } = await client.from("operator_tasks").insert({
      title: row.title, due_at: nextRepeatDue(new Date(row.due_at), row.repeat_rule).toISOString(), created_by: context.user.id, repeat_rule: row.repeat_rule,
      application_id: row.application_id, sale_id: row.sale_id, store_id: row.store_id, customer_id: row.customer_id,
      customer_request_id: row.customer_request_id, aftersale_event_id: row.aftersale_event_id,
    });
    repeated = nextError ? "&repetir=falhou" : "&repetido=1";
  }
  revalidatePath("/operador/tarefas");
  revalidatePath("/operador/pendencias");
  revalidatePath("/operador", "layout");
  revalidatePath("/operador/caixa");
  redirect(done ? `/operador/tarefas?feita=1${repeated}` : "/operador/tarefas?reaberta=1");
}

export async function deleteTask(formData: FormData) {
  const context = await operatorContext();
  const filter = field(formData, "filtro") === "feitas" ? "filtro=feitas&" : "";
  const id = z.uuid().safeParse(field(formData, "id"));
  if (!id.success || !field(formData, "version")) redirect(`/operador/tarefas?${filter}erro=excluir`);
  const { data, error } = await context.client.from("operator_tasks").delete().eq("id", id.data).eq("created_by", context.user.id).eq("updated_at", field(formData, "version")).select("id");
  if (error || !data?.length) redirect(`/operador/tarefas?${filter}erro=excluir`);
  revalidatePath("/operador/tarefas");
  revalidatePath("/operador/pendencias");
  revalidatePath("/operador", "layout");
  revalidatePath("/operador/caixa");
  redirect(`/operador/tarefas?${filter}excluida=1`);
}

// ---- 15. LGPD requests ------------------------------------------------------------------------
export async function createLgpdRequest(formData: FormData) {
  const context = await operatorContext();
  const cpf = field(formData, "cpf").replace(/\D/g, "");
  const kind = field(formData, "kind");
  if (cpf.length !== 11 || !["acesso", "correcao", "exclusao", "portabilidade", "revogacao", "outro"].includes(kind)) redirect("/operador/lgpd?erro=1");
  const { error } = await context.client.from("lgpd_requests").insert({
    cpf, kind, channel: field(formData, "channel").slice(0, 60) || null, note: field(formData, "note").slice(0, 2000) || null, created_by: context.user.id,
  });
  if (error) redirect("/operador/lgpd?erro=1");
  revalidatePath("/operador/lgpd");
  redirect(`/operador/lgpd?ref=${sealDocument(cpf) ?? ""}&registrado=1`);
}

export async function resolveLgpdRequest(formData: FormData) {
  const context = await operatorContext();
  const id = z.uuid().safeParse(field(formData, "id"));
  const status = field(formData, "status");
  if (!id.success || !["done", "denied"].includes(status)) redirect("/operador/lgpd?erro=1");
  // Denying a data-subject request needs the confirmation box and a written answer.
  if (status === "denied" && (field(formData, "confirm") !== "yes" || field(formData, "resolution").length < 10)) redirect("/operador/lgpd?erro=negar");
  const { data, error } = await context.client.from("lgpd_requests").update({ status, resolution: field(formData, "resolution").slice(0, 2000) || null, resolved_at: new Date().toISOString() }).eq("id", id.data).eq("status", "open").select("id");
  if (error || !data?.length) redirect("/operador/lgpd?erro=encerrar");
  revalidatePath("/operador/lgpd");
  redirect("/operador/lgpd?resolvido=1");
}
