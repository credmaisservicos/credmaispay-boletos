"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { performanceHref, readPerformanceFilters } from "@/lib/store/performance-filters";
import { storeFormReturnHref, storeFormValues, type StoreFormState } from "@/lib/store/form-state";
import { MAX_STORE_LOGO_BYTES, sniffStoreLogo } from "@/lib/store/store-logo";
import { noteUndoRemaining } from "@/lib/store/note-undo";

const field = (formData: FormData, key: string) => { const value = formData.get(key); return typeof value === "string" ? value.trim() : ""; };
const flag = (path: string, param: string) => `${path}${path.includes("?") ? "&" : "?"}${param}`;
/** Only relative paths of the store panel (never an external URL). */
const safeBack = (value: string, fallback: string) => /^\/loja(\/[A-Za-z0-9_/?=&%.-]*)?$/.test(value) ? value : fallback;
const NOTE_KINDS = ["nota", "ligacao", "whatsapp", "visita", "retorno"];

async function store(adminOnly = false) {
  const context = await getAccessContext();
  const role = context?.membership?.role;
  if (!context?.membership?.active || !context.membership.store_id || !(role === "store_admin" || role === "store_staff")) redirect("/entrar");
  if (adminOnly && role !== "store_admin") redirect("/acesso-negado");
  return context;
}

// ---- Customer notes (RLS: author or store admin may change or delete) -------------------------
function noteTarget(formData: FormData) {
  const id = z.uuid().safeParse(field(formData, "id"));
  const customerId = z.uuid().safeParse(field(formData, "customer_id"));
  const back = customerId.success ? `/loja/clientes/${customerId.data}` : "/loja/clientes";
  if (!id.success || !customerId.success) redirect(flag(back, "erro=nota"));
  return { id: id.data, customerId: customerId.data, back };
}

export async function updateStoreCustomerNote(formData: FormData) {
  const context = await store();
  const { id, customerId, back } = noteTarget(formData);
  const kind = field(formData, "kind");
  const body = field(formData, "body").slice(0, 1000);
  const remind = /^\d{4}-\d{2}-\d{2}$/.test(field(formData, "remind_on")) ? field(formData, "remind_on") : null;
  if (!body || !NOTE_KINDS.includes(kind)) redirect(flag(back, "erro=nota"));
  const { data, error } = await context.client.from("store_customer_notes").update({ kind, body, remind_on: remind }).eq("id", id).eq("customer_id", customerId).select("id");
  if (error || !data?.length) redirect(flag(back, "erro=nota-permissao"));
  revalidatePath(back);
  redirect(flag(back, "nota=1"));
}

export async function setStoreCustomerNoteDone(formData: FormData) {
  const context = await store();
  const { id, customerId, back } = noteTarget(formData);
  const done = field(formData, "done") !== "no";
  const { data, error } = await context.client.from("store_customer_notes").update({ done }).eq("store_id", context.membership!.store_id!)
    .eq("id", id).eq("customer_id", customerId).eq("done", !done).select("done_changed_at").maybeSingle();
  if (error || !data) redirect(flag(back, "aba=contatos&erro=nota-permissao"));
  revalidatePath(back);
  revalidatePath("/loja");
  const params = new URLSearchParams({ aba: "contatos", nota: done ? "feito" : "reaberto" });
  if (done && data.done_changed_at) { params.set("desfazer", id); params.set("versao", data.done_changed_at); }
  redirect(flag(back, params.toString()));
}

export async function undoStoreCustomerNoteDone(formData: FormData) {
  const context = await store();
  const { id, customerId, back } = noteTarget(formData);
  const version = field(formData, "versao");
  const errorHref = flag(back, "aba=contatos&erro=nota-desfazer");
  if (!noteUndoRemaining(version)) redirect(errorHref);
  const { data, error } = await context.client.from("store_customer_notes").update({ done: false }).eq("store_id", context.membership!.store_id!)
    .eq("id", id).eq("customer_id", customerId).eq("done", true).eq("done_changed_at", version).select("id");
  if (error || !data?.length) redirect(errorHref);
  revalidatePath(back);
  revalidatePath("/loja");
  redirect(flag(back, "aba=contatos&nota=desfeito"));
}

export async function deleteStoreCustomerNote(formData: FormData) {
  const context = await store();
  const { id, customerId, back } = noteTarget(formData);
  const { data, error } = await context.client.from("store_customer_notes").delete().eq("id", id).eq("customer_id", customerId).select("id");
  if (error || !data?.length) redirect(flag(back, "erro=nota-permissao"));
  revalidatePath(back);
  revalidatePath("/loja");
  redirect(flag(back, "nota=1"));
}

// ---- Team board (RLS: author or store admin; pinning is for the store admin) -------------------
export async function updateBoardPost(_previous: StoreFormState, formData: FormData): Promise<StoreFormState> {
  const context = await store();
  const id = z.uuid().safeParse(field(formData, "id"));
  const values = storeFormValues(formData, ["id", "body"]), body = field(formData, "body");
  if (!id.success || !body || body.length > 1000) return { values, message: "Confira o recado e escreva até 1.000 caracteres." };
  try {
    const { data, error } = await context.client.from("store_board_posts").update({ body }).eq("id", id.data).eq("store_id", context.membership!.store_id).select("id");
    if (error || !data?.length) return { values, message: "Não foi possível alterar. Confira se o recado existe e se você ainda tem permissão." };
  } catch {
    return { values, message: "A conexão falhou. Seu recado foi preservado; tente novamente." };
  }
  revalidatePath("/loja/mural");
  revalidatePath("/loja");
  redirect(storeFormReturnHref("/loja/mural", formData));
}

export async function setBoardPostPinned(formData: FormData) {
  const context = await store(true);
  const id = z.uuid().safeParse(field(formData, "id"));
  if (!id.success) redirect("/loja/mural?erro=permissao");
  const { data, error } = await context.client.from("store_board_posts").update({ pinned: field(formData, "pinned") === "yes" }).eq("id", id.data).select("id");
  if (error || !data?.length) redirect("/loja/mural?erro=permissao");
  revalidatePath("/loja/mural");
  revalidatePath("/loja");
  redirect("/loja/mural?salvo=1");
}

export async function deleteBoardPost(formData: FormData) {
  const context = await store();
  const id = z.uuid().safeParse(field(formData, "id"));
  if (!id.success) redirect("/loja/mural?erro=permissao");
  const { data, error } = await context.client.from("store_board_posts").delete().eq("id", id.data).select("id");
  if (error || !data?.length) redirect("/loja/mural?erro=permissao");
  revalidatePath("/loja/mural");
  revalidatePath("/loja");
  redirect("/loja/mural?salvo=1");
}

// ---- Store goals (store admin only, like saveGoal) --------------------------------------------
export async function deleteGoal(formData: FormData) {
  const context = await store(true);
  const path = performanceHref(readPerformanceFilters({ periodo: field(formData, "periodo"), q: field(formData, "q"), ordem: field(formData, "ordem"), pagina: field(formData, "pagina") }));
  const userId = z.uuid().safeParse(field(formData, "user_id"));
  if (formData.has("user_id") && !userId.success) redirect(flag(path, "erro=pessoa"));
  if (userId.success) {
    const { data: member, error } = await context.client.from("user_memberships").select("user_id, role").eq("store_id", context.membership!.store_id).eq("user_id", userId.data).maybeSingle();
    if (error || !member || !["store_admin", "store_staff"].includes(member.role)) redirect(flag(path, "erro=pessoa"));
  }
  // Same month and person lookup as saveGoal (RLS limits it to this store).
  const month = `${new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date()).slice(0, 7)}-01`;
  let query = context.client.from("store_goals").delete().eq("store_id", context.membership!.store_id).eq("month", month);
  query = userId.success ? query.eq("user_id", userId.data) : query.is("user_id", null);
  const { data, error } = await query.select("id");
  if (error || !data?.length) redirect(flag(path, "erro=remover"));
  revalidatePath("/loja/desempenho");
  revalidatePath("/loja");
  redirect(flag(path, "meta=removida"));
}

// ---- Online forms: restore a discarded form ---------------------------------------------------
export async function restorePreApplication(formData: FormData) {
  const context = await store();
  const id = z.uuid().safeParse(field(formData, "id"));
  const [{ fichasListHref, fichasListQuery }, { sealQuery }] = await Promise.all([
    import("@/lib/store/application-list-return"), import("@/lib/security/document-ref.mjs"),
  ]);
  const filters = fichasListQuery(formData.get("voltarFichas"), sealQuery);
  if (!id.success) redirect(fichasListHref(filters || "filtro=todas", "erro"));
  const { error } = await context.client.rpc("set_pre_application_status", { p_id: id.data, p_status: "new" });
  if (error) redirect(fichasListHref(filters || "filtro=todas", "erro"));
  revalidatePath("/loja/fichas");
  redirect(fichasListHref(filters, "restaurada"));
}

// ---- Cancellation request: the store withdraws its own pending request -------------------------
export async function withdrawSaleCancellation(formData: FormData) {
  const context = await store();
  const id = z.uuid().safeParse(field(formData, "id"));
  const back = safeBack(field(formData, "back"), "/loja/solicitacoes");
  if (!id.success) redirect(flag(back, "erro=desistir-cancelamento"));
  const { error } = await context.client.rpc("withdraw_sale_cancellation_request", { p_id: id.data });
  if (error) redirect(flag(back, "erro=desistir-cancelamento"));
  revalidatePath(back.split("?")[0]);
  redirect(flag(back, "pedido=desistiu"));
}

/** Store admin sets the WhatsApp shown on the public form page. The database re-checks the role and the number. */
export async function saveStoreWhatsapp(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "store_admin" || !context.membership.store_id) redirect("/acesso-negado");
  const value = formData.get("whatsapp");
  const { error } = await context.client.rpc("set_store_whatsapp", { p_whatsapp: typeof value === "string" ? value : "" });
  if (error) redirect("/loja/perfil?erro=whatsapp");
  revalidatePath("/loja/perfil");
  redirect("/loja/perfil?whatsapp=1");
}

/**
 * Store admin uploads the store logo (PNG, JPEG or WebP by magic bytes, up to 2 MB) with the session:
 * the store-logos policies accept only the admin, only in the folder of the current store. Each upload
 * gets a new name so caches never show the old logo; the previous file is removed after the switch.
 */
export async function saveStoreLogo(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "store_admin" || !context.membership.store_id) redirect("/acesso-negado");
  const file = formData.get("logo");
  if (!(file instanceof File) || file.size < 1) redirect("/loja/divulgacao?erro=logo#logo");
  if (file.size > MAX_STORE_LOGO_BYTES) redirect("/loja/divulgacao?erro=logo-tamanho#logo");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniffStoreLogo(bytes);
  if (!kind) redirect("/loja/divulgacao?erro=logo-tipo#logo");

  const path = `${context.membership.store_id}/logo-${Date.now()}.${kind.ext}`;
  const bucket = context.client.storage.from("store-logos");
  const { error: uploadError } = await bucket.upload(path, bytes, { contentType: kind.mime, upsert: false, cacheControl: "31536000" });
  if (uploadError) redirect("/loja/divulgacao?erro=logo#logo");
  const { data: previous, error } = await context.client.rpc("set_store_logo", { p_path: path });
  if (error) { await bucket.remove([path]); redirect("/loja/divulgacao?erro=logo#logo"); }
  if (previous && previous !== path) await bucket.remove([previous]);

  revalidatePath("/loja/perfil");
  revalidatePath("/loja/divulgacao");
  redirect("/loja/divulgacao?logo=1#logo");
}

/** Ends every other session of the signed-in store member (other phones and computers); this one stays signed in. */
export async function signOutOtherStoreDevices() {
  const context = await store();
  const { error } = await context.client.auth.signOut({ scope: "others" });
  redirect(error ? "/loja/conta?sessoes=erro" : "/loja/conta?sessoes=1");
}

export async function removeStoreLogo() {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "store_admin" || !context.membership.store_id) redirect("/acesso-negado");
  const { data: previous, error } = await context.client.rpc("set_store_logo", { p_path: null });
  if (error) redirect("/loja/divulgacao?erro=logo#logo");
  if (previous) await context.client.storage.from("store-logos").remove([previous]);

  revalidatePath("/loja/perfil");
  revalidatePath("/loja/divulgacao");
  redirect("/loja/divulgacao?logo=removido#logo");
}
