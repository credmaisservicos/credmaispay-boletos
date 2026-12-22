"use server";

import { createHash, randomBytes, randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { sendCustomerMessage } from "@/lib/messages/welcome";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { requireFreshMfa } from "@/lib/auth/step-up";
import { operatorCan } from "@/lib/operator/permissions";
import { storeAnnouncementReturn } from "@/lib/operator/announcement-return";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { validCpf } from "@/lib/validation/cpf";
import { isPreviewMode } from "@/lib/preview/client";

const field = (data: FormData, key: string) => String(data.get(key) ?? "").trim();
const uuid = (data: FormData) => z.uuid().safeParse(field(data, "id"));
const reason = (data: FormData) => z.string().min(3).max(300).safeParse(field(data, "reason"));
const date = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) ? value : null;
const instant = (value: string) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}:00-03:00`)) ? new Date(`${value}:00-03:00`).toISOString() : null;
async function operator(admin = false) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator" || (admin && !operatorCan(context.membership.operator_role, "admin"))) redirect("/acesso-negado");
  return context;
}
function done(back: string, ok: boolean, key = "editado"): never {
  revalidatePath(back);
  redirect(`${back}?${ok ? `${key}=1` : "erro=gestao"}`);
}

export async function returnStoreSignupForCorrection(_previous: { link?: string; error?: string; emailedTo?: string }, data: FormData): Promise<{ link?: string; error?: string; emailedTo?: string }> {
  const context = await operator(true);
  const id = uuid(data), why = z.string().min(3).max(500).safeParse(field(data, "reason"));
  if (!id.success || !why.success) return { error: "Informe o motivo da correção (3 a 500 caracteres)." };
  const { data: request, error: requestError } = await context.client.from("store_signup_requests").select("data").eq("id", id.data).maybeSingle();
  if (requestError) return { error: "Não foi possível conferir o cadastro. Tente novamente." };
  const token = randomBytes(24).toString("base64url");
  const { error } = await context.client.rpc("return_store_signup_for_correction", { p_id: id.data, p_reason: why.data, p_token_hash: createHash("sha256").update(token).digest("hex") });
  if (error) return { error: "Não foi possível devolver. Confira se já existe uma revisão em análise." };
  // Keep this form mounted until the operator has copied the single-use correction link.
  const host = process.env.STORE_HOST ? `https://${process.env.STORE_HOST}` : process.env.APP_URL?.replace(/\/+$/, "") || "https://crediario.sejacredmais.com";
  const link = `${host}/cadastro-loja/${token}`;
  // The store gets the link and the reason by e-mail; the operator still sees the link to send another way if needed.
  // The operator unticks the e-mail when the address itself is wrong; the link is then sent another way.
  if (field(data, "send_email") !== "yes") return { link };
  const signup = request?.data as { responsible_email?: unknown; name?: unknown; person_type?: unknown } | null;
  const to = z.email().safeParse(String(signup?.responsible_email ?? "").trim().toLowerCase());
  if (!to.success) return { link };
  const storeName = String(signup?.name ?? "sua loja").slice(0, 120);
  const card = signup?.person_type === "pf" ? "" : " O cartão CNPJ precisa ser anexado outra vez.";
  after(() => sendCustomerMessage({
    email: to.data, whatsappText: "", idempotencyKey: `credmaispay-signup-correction-${randomUUID()}`,
    emailSubject: "Ajuste no cadastro da sua loja", emailTone: "warn",
    emailText: `A CredCompras conferiu o cadastro da loja ${storeName} e precisa de um ajuste.\n\nO que corrigir: ${why.data}\n\nAbra o link abaixo: o formulário já vem com os dados da loja e do endereço. Por segurança, CPF, e-mails e chave Pix precisam ser digitados de novo.${card}\n\n${link}\n\nO link vale por 7 dias e serve para um único envio.`,
  }));
  return { link, emailedTo: to.data };
}

export async function reanalyzeStoreSignup(data: FormData) {
  const context = await operator(true), id = uuid(data), why = reason(data);
  const back = "/operador/lojas/cadastros";
  if (!id.success || !why.success) done(back, false);
  const { data: original, error: originalError } = await context.client.from("store_signup_requests").select("data, status").eq("id", id.data).eq("status", "rejected").maybeSingle();
  if (originalError || !original) done(back, false);
  const signup = original.data as { person_type?: string; cnpj_card_object_path?: string };
  let documentPath: string | null = null;
  if ((signup.person_type ?? "pj") === "pj") {
    const oldPath = signup.cnpj_card_object_path ?? "";
    if (!/^signup\/[0-9a-f-]{36}\.(jpg|png|pdf)$/.test(oldPath)) redirect(`${back}?erro=novo-documento`);
    const admin = createSupabaseAdminClient();
    if (!admin) done(back, false);
    documentPath = `signup/${randomUUID()}.${oldPath.split(".").pop()}`;
    const reserved = await admin.rpc("reserve_store_signup_document_upload", { p_object_path: documentPath, p_ip_hash: null, p_data: null });
    if (reserved.error) done(back, false);
    const copied = await admin.storage.from("store-registration-documents").copy(oldPath, documentPath);
    if (copied.error) redirect(`${back}?erro=novo-documento`);
  }
  const { error } = await context.client.rpc("reanalyze_store_signup", { p_id: id.data, p_reason: why.data, p_document_path: documentPath });
  // Failed/ambiguous copies remain reserved for the existing private-document cleanup cron.
  done(back, !error, "reanalisado");
}

async function cleanupMaterial(client: Awaited<ReturnType<typeof operator>>["client"], id: string) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const claimed = await client.rpc("claim_marketing_material_cleanup", { p_id: id });
    if (claimed.error) return false;
    if (typeof claimed.data !== "string") return true;
    const path = claimed.data;
    try {
      const removed = await client.storage.from("marketing-materials").remove([path]);
      if (removed.error) {
        await client.rpc("finish_marketing_material_cleanup", { p_id: id, p_path: path, p_success: false });
        return false;
      }
      const result = await client.rpc("finish_marketing_material_cleanup", { p_id: id, p_path: path, p_success: true });
      if (result.error) return false;
      // Finalizing deletion removes the material, so there is nothing left to claim.
      const { data: remaining, error } = await client.from("marketing_materials").select("id").eq("id", id).maybeSingle();
      if (error) return false;
      if (!remaining) return true;
    } catch { return false; }
  }
  return false;
}

export async function reserveMaterialReplacement(data: FormData): Promise<boolean> {
  const context = await operator(), id = uuid(data), path = field(data, "object_path");
  if (!id.success || !/^materiais\/[0-9a-f-]{36}\.(png|jpg|webp|pdf|mp4)$/.test(path)) return false;
  const { error } = await context.client.rpc("reserve_marketing_material_replacement", { p_id: id.data, p_path: path });
  return !error;
}

export async function editMaterial(data: FormData): Promise<{ ok: boolean; message: string }> {
  const context = await operator(), id = uuid(data);
  const parsed = z.object({ title: z.string().min(3).max(120), kind: z.enum(["banner", "cartaz", "post", "story", "video", "promocao", "outro"]), audience: z.enum(["all", "segment", "store"]), description: z.string().max(1000), caption: z.string().max(2000) }).safeParse(Object.fromEntries(["title", "kind", "audience", "description", "caption"].map(key => [key, field(data, key)])));
  const starts = field(data, "starts_on"), ends = field(data, "ends_on"), storeId = field(data, "store_id"), segment = field(data, "segment");
  const objectPath = field(data, "object_path");
  if (!id.success || !parsed.success || (starts && !date(starts)) || (ends && !date(ends)) || (starts && ends && ends < starts)
    || (parsed.data.audience === "segment" && !segment) || (parsed.data.audience === "store" && !z.uuid().safeParse(storeId).success)
    || (objectPath && (!/^materiais\/[0-9a-f-]{36}\.(png|jpg|webp|pdf|mp4)$/.test(objectPath) || !z.enum(["image/png", "image/jpeg", "image/webp", "application/pdf", "video/mp4"]).safeParse(field(data, "mime_type")).success || !z.coerce.number().int().min(1).max(26214400).safeParse(field(data, "size")).success))) return { ok: false, message: "Confira os campos, as datas e o público." };
  const { error } = await context.client.rpc("edit_marketing_material", { p_id: id.data, p_data: { ...parsed.data, starts_on: starts, ends_on: ends, segment, store_id: storeId, object_path: objectPath, mime_type: field(data, "mime_type"), size: field(data, "size") } });
  if (error) return { ok: false, message: "Não foi possível confirmar a alteração. Atualize a página antes de reenviar o arquivo." };
  const cleaned = await cleanupMaterial(context.client, id.data);
  revalidatePath("/operador/materiais"); revalidatePath("/loja/materiais");
  return { ok: true, message: cleaned ? "Material atualizado." : "Material atualizado; o arquivo anterior ainda aguarda exclusão. Use Tentar limpeza de arquivos." };
}

export async function deleteMaterial(data: FormData) {
  const context = await operator(), id = uuid(data), why = reason(data);
  const back = "/operador/materiais";
  if (!id.success || !why.success || field(data, "confirm") !== "yes") done(back, false);
  const { error } = await context.client.rpc("begin_marketing_material_deletion", { p_id: id.data, p_reason: why.data });
  if (error) done(back, false);
  revalidatePath("/loja/materiais");
  const cleaned = await cleanupMaterial(context.client, id.data);
  const { data: remaining, error: checkError } = await context.client.from("marketing_materials").select("id").eq("id", id.data).maybeSingle();
  revalidatePath(back);
  redirect(`${back}?${cleaned && !remaining && !checkError ? "excluido=1" : "erro=storage"}`);
}

export async function deleteMaterialsBatch(data: FormData) {
  const context = await operator(), back = "/operador/materiais";
  const ids = [...new Set(data.getAll("id").filter((value): value is string => typeof value === "string" && value.length > 0))];
  const parsed = z.array(z.uuid()).min(1).max(200).safeParse(ids);
  const why = reason(data);
  if (!parsed.success || !why.success || field(data, "confirm") !== "yes") done(back, false);

  let removed = 0, failed = 0;
  for (const id of parsed.data) {
    const { error } = await context.client.rpc("begin_marketing_material_deletion", { p_id: id, p_reason: why.data });
    if (error) { failed++; continue; }
    const cleaned = await cleanupMaterial(context.client, id);
    const { data: remaining, error: checkError } = await context.client.from("marketing_materials").select("id").eq("id", id).maybeSingle();
    if (cleaned && !remaining && !checkError) removed++; else failed++;
  }
  revalidatePath("/loja/materiais"); revalidatePath(back);
  if (failed) redirect(`${back}?erro=exclusao-lote&removidos=${removed}`);
  redirect(`${back}?removidos=${removed}`);
}

export async function retryMaterialCleanup(data: FormData) {
  const context = await operator(), id = uuid(data);
  if (!id.success) done("/operador/materiais", false);
  const cleaned = await cleanupMaterial(context.client, id.data);
  const { count, error } = await context.client.from("marketing_material_cleanup").select("object_path", { count: "exact", head: true }).eq("material_id", id.data);
  revalidatePath("/operador/materiais"); revalidatePath("/loja/materiais");
  redirect(`/operador/materiais?${cleaned && !error && count === 0 ? "limpo=1" : "erro=storage"}`);
}

export async function editStoreAnnouncement(data: FormData) {
  const context = await operator(true), id = uuid(data);
  const title = field(data, "title"), body = field(data, "body"), audience = field(data, "audience"), when = field(data, "visible_from") !== field(data, "original_from") ? field(data, "visible_from") : "";
  if (!id.success || title.length < 3 || title.length > 120 || body.length < 3 || body.length > 4000 || (when && !instant(when)) || (audience && !["all", "segment", "store"].includes(audience)) || (audience === "segment" && !field(data, "segment")) || (audience === "store" && !z.uuid().safeParse(field(data, "store_id")).success)) redirect(storeAnnouncementReturn("erro=editar", data.get("pagina")));
  const { error } = await context.client.rpc("edit_store_announcement", { p_id: id.data, p_title: title, p_body: body, p_visible_from: when ? instant(when) : null, p_audience: audience || null, p_segment: field(data, "segment") || null, p_store_id: audience === "store" ? field(data, "store_id") : null });
  revalidatePath("/loja/comunicados"); revalidatePath("/operador/comunicados");
  redirect(storeAnnouncementReturn(error ? "erro=editar" : "editado=1", data.get("pagina")));
}

export async function editCustomerAnnouncement(data: FormData) {
  const context = await operator(true), id = uuid(data), back = "/operador/avisos-clientes";
  const title = field(data, "title"), body = field(data, "body"), tone = field(data, "tone"), start = date(field(data, "visible_from")), endText = field(data, "visible_until"), end = date(endText);
  if (!id.success || title.length < 3 || title.length > 120 || body.length < 3 || body.length > 1500 || !["info", "aviso", "promo"].includes(tone) || !start || (endText && !end) || (end && end <= start)) done(back, false);
  const { error } = await context.client.rpc("edit_customer_announcement", { p_id: id.data, p_title: title, p_body: body, p_tone: tone, p_visible_from: `${start}T00:00:00-03:00`, p_visible_until: end ? `${end}T00:00:00-03:00` : null });
  done(back, !error);
}

export async function duplicateAnnouncement(data: FormData) {
  const customer = field(data, "customer") === "yes", context = await operator(true), id = uuid(data), when = instant(field(data, "visible_from"));
  const back = customer ? "/operador/avisos-clientes" : "/operador/comunicados";
  const failed = (): never => customer ? done(back, false) : redirect(storeAnnouncementReturn("erro=gestao", data.get("pagina")));
  if (!id.success || !when || Date.parse(when) <= Date.now()) return failed();
  const { error } = await context.client.rpc("duplicate_admin_announcement", { p_id: id.data, p_customer: customer, p_visible_from: when });
  if (error) failed();
  done(back, true, "duplicado");
}

export async function editHoliday(data: FormData) {
  const context = await operator(true), original = date(field(data, "original_day")), day = date(field(data, "day")), name = field(data, "name");
  const back = "/operador/configuracoes/feriados";
  if (!original || !day || name.length < 2 || name.length > 80) done(back, false);
  const { error } = await context.client.rpc("edit_holiday", { p_original_day: original, p_day: day, p_name: name });
  done(back, !error, "salvo");
}

export async function correctLgpdRequest(data: FormData) {
  const context = await operator(), id = uuid(data), why = reason(data), reopen = field(data, "reopen") === "yes", back = "/operador/lgpd";
  const kind = field(data, "kind"), channel = field(data, "channel"), note = field(data, "note");
  const cpf = field(data, "cpf").replace(/\D/g, "");
  if (!id.success || !why.success || (!reopen && (!validCpf(cpf) || !["acesso", "correcao", "exclusao", "portabilidade", "revogacao", "outro"].includes(kind) || channel.length > 60 || note.length > 2000))) done(back, false);
  const { error } = await context.client.rpc("correct_lgpd_request", { p_id: id.data, p_kind: kind || null, p_channel: channel, p_note: note, p_reason: why.data, p_reopen: reopen, p_cpf: reopen ? null : cpf });
  done(back, !error, reopen ? "reaberto" : "corrigido");
}

/** Only the signed-in account requests its own email change; Supabase verifies the contact. */
export async function requestAccessEmailChange(_previous: { message?: string; ok?: boolean }, data: FormData): Promise<{ message: string; ok: boolean }> {
  if (await isPreviewMode()) return { ok: false, message: "A pré-visualização não altera dados de acesso." };
  const context = await getAccessContext();
  if (!context?.membership?.active) return { ok: false, message: "Entre novamente para trocar o e-mail." };
  const email = z.email().safeParse(field(data, "email").toLowerCase());
  if (!email.success || email.data === context.user.email?.toLowerCase()) return { ok: false, message: "Informe um novo e-mail válido." };
  const role = context.membership.role;
  if (!["operator", "store_admin", "store_staff"].includes(role)) return { ok: false, message: "Este acesso não permite a alteração." };
  const host = role === "operator" ? process.env.ADMIN_HOST : process.env.STORE_HOST;
  const origin = host ? `https://${host}` : process.env.APP_URL?.replace(/\/+$/, "");
  if (!origin) return { ok: false, message: "Endereço de confirmação indisponível. Procure a CredCompras." };
  if (context.mfaEnabled) await requireFreshMfa(context.client, role === "operator" ? "/operador/conta#dados-de-acesso" : "/loja/conta#dados-de-acesso");
  try {
    const { error } = await context.client.auth.updateUser({ email: email.data }, { emailRedirectTo: `${origin}/auth/confirm?email_change=1` });
    return error ? { ok: false, message: "Não foi possível solicitar a alteração. Tente novamente mais tarde." } : { ok: true, message: "Confira o novo e-mail e, se solicitado, o e-mail atual. A troca depende das confirmações enviadas pelo serviço de acesso." };
  } catch { return { ok: false, message: "Não foi possível confirmar a solicitação. Confira o seu e-mail antes de tentar novamente." }; }
}
