"use server";

import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { findOrInviteUser, sendUserInvite } from "@/lib/auth/invite";
import { requireFreshMfa } from "@/lib/auth/step-up";
import { verifyExternalSignupPixOwner } from "@/lib/bank/store-signup-pix";
import { logger } from "@/lib/logger";
import { storeDirectoryQuery } from "@/lib/operator/store-directory.mjs";
import { sendCustomerMessage } from "@/lib/messages/welcome";
import { operatorCan } from "@/lib/operator/permissions";
import { REGISTRATION_KEYS, STORE_SEGMENTS, STORE_SIGNUP_TARGETED_SEGMENTS, signupPayoutMatchesDocument, signupPayoutOwnerDocuments, validatePayoutPix, validateRegistration, type RegistrationState, type RegistrationValues } from "@/lib/store/registration";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getServerSupabaseConfig } from "@/lib/supabase/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { deleteStoreSignupDocument } from "@/lib/store/signup-document";

const TOKEN = /^[A-Za-z0-9_-]{32}$/;
const SLUG = /^[a-z0-9-]{2,120}$/;
type StoreSignupClient = NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>;

async function requireAdmin() {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator" || !operatorCan(context.membership.operator_role, "admin")) redirect("/acesso-negado");
  return context;
}

const SIGNUP_DOCUMENTS = "store-registration-documents";
const MAX_CNPJ_CARD_BYTES = 5 * 1024 * 1024;
type SignupAdminClient = NonNullable<ReturnType<typeof createSupabaseAdminClient>>;
type PreparedCnpjCard = { path: string; bytes: Uint8Array; mime: string };

async function prepareCnpjCard(formData: FormData, personType: string): Promise<{ card: PreparedCnpjCard | null; error: string | null }> {
  if (personType !== "pj") return { card: null, error: null };
  const file = formData.get("cnpj_card");
  if (!(file instanceof File) || file.size < 1) return { card: null, error: "Anexe o cartão CNPJ da empresa." };
  if (file.size > MAX_CNPJ_CARD_BYTES) return { card: null, error: "O arquivo deve ter até 5 MB." };

  let bytes: Uint8Array;
  try { bytes = new Uint8Array(await file.arrayBuffer()); }
  catch { return { card: null, error: "Não foi possível ler o arquivo. Selecione-o novamente." }; }
  const kind = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? { mime: "image/jpeg", ext: "jpg" }
    : bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 ? { mime: "image/png", ext: "png" }
    : bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 ? { mime: "application/pdf", ext: "pdf" }
    : null;
  if (!kind) return { card: null, error: "Envie uma imagem JPG/PNG ou um PDF válido." };
  const path = `signup/${randomUUID()}.${kind.ext}`;
  return { card: { path, bytes, mime: kind.mime }, error: null };
}

async function uploadPreparedCnpjCard(admin: SignupAdminClient, card: PreparedCnpjCard) {
  try {
    const { error } = await admin.storage.from(SIGNUP_DOCUMENTS).upload(card.path, card.bytes, {
      contentType: card.mime, upsert: false, cacheControl: "0",
    });
    return !error;
  } catch {
    return false;
  }
}

async function removeCnpjCard(path: string | null) {
  return path ? deleteStoreSignupDocument(path) : true;
}

async function releaseDocumentReservation(admin: SignupAdminClient, reservationId: string | null) {
  if (!reservationId) return;
  try { await admin.rpc("release_store_signup_document_upload", { p_upload_id: reservationId }); }
  catch { /* The health cron retries expired reservations. */ }
}

/** E-mail to the store's responsible person after the response is sent; a failure never affects the signup or the review. */
function emailResponsible(email: string, storeName: string, outcome: { received: true; trackingLink: string | null } | { rejectedReason: string; requestId: string }) {
  const received = "received" in outcome;
  after(async () => {
    const result = await sendCustomerMessage({
      email, whatsappText: "", idempotencyKey: received ? `credmaispay-signup-received-${randomUUID()}` : `credmaispay-signup-rejected-${outcome.requestId}`,
      emailSubject: received ? "Recebemos o cadastro da sua loja" : "Cadastro da loja não aprovado",
      emailTone: received ? "good" : "warn",
      emailText: received
        ? `Recebemos o cadastro da loja ${storeName}.\n\nA equipe da CredMaisPay vai conferir os dados. Se estiver tudo certo, você recebe neste e-mail o convite para criar a sua senha e acessar o painel.${outcome.trackingLink ? `\n\nAcompanhe a análise por este link: ${outcome.trackingLink}` : ""}\n\nNão precisa enviar o cadastro de novo.`
        : `O cadastro da loja ${storeName} não foi aprovado.\n\nMotivo informado pela equipe: ${outcome.rejectedReason}\n\nSe quiser corrigir e tentar de novo, faça um novo cadastro ou fale com a CredMaisPay.`,
    });
    if (!received && !result.email) logger.warn({ requestId: outcome.requestId }, "Store signup rejection email was not confirmed");
  });
}

/** Host of the public signup pages (store panel host). */
function storeHost() {
  return process.env.STORE_HOST ? `https://${process.env.STORE_HOST}` : process.env.APP_URL?.replace(/\/+$/, "") || "https://crediario.sejacredmais.com";
}

function emailApprovedStore(requestId: string, email: string, storeName: string) {
  after(async () => {
    const result = await sendCustomerMessage({
      email, whatsappText: "", idempotencyKey: `credmaispay-signup-approved-${requestId}`,
      emailSubject: "Loja aprovada na CredMaisPay", emailTone: "good",
      emailText: `A loja ${storeName} foi aprovada.\n\n1. Entre com este e-mail em ${storeHost()}/entrar. Se for seu primeiro acesso, use o convite para criar a senha.\n2. Ative a verificação em duas etapas e confira os dados da unidade e a conta de recebimento.\n3. Siga o roteiro em ${storeHost()}/loja/tutorial/primeiro-dia. Faça a primeira solicitação com o acompanhamento da equipe CredMaisPay.`,
    }).catch(() => null);
    if (!result?.email) logger.warn({ requestId }, "Store approval email was not confirmed");
  });
}
function signupUrl(token: string) { return `${storeHost()}/cadastro-loja/${token}`; }

/** Attaches a tracking token to the submission just made; the owner follows the review with it. Null when unavailable. */
async function attachTrackingToken(requestId: unknown) {
  if (typeof requestId !== "string") return null;
  const admin = createSupabaseAdminClient();
  if (!admin) return null;
  const token = randomBytes(24).toString("base64url");
  try {
    const { error } = await admin.rpc("attach_store_signup_status_token", { p_request_id: requestId, p_token_hash: createHash("sha256").update(token, "utf8").digest("hex") });
    return error ? null : token;
  } catch { return null; }
}

/** Optional payout Pix key; returns the field errors or the values to keep with the signup. */
function readPayoutPix(formData: FormData) {
  const read = (key: string) => { const item = formData.get(key); return typeof item === "string" ? item.trim().slice(0, 140) : ""; };
  const raw = { payout_pix_key: read("payout_pix_key"), payout_pix_key_type: read("payout_pix_key_type") };
  return { raw, ...validatePayoutPix(raw) };
}

export type InviteState = { link?: string; label?: string; targetEmail?: string; emailAccepted?: boolean; error?: string };

/** Admin creates a single-use signup link; the token is shown once and only its hash is stored. */
export async function createStoreSignupInvite(_previous: InviteState, formData: FormData): Promise<InviteState> {
  const context = await requireAdmin();
  const kind = z.enum(["standard", "branch", "commerce", ...STORE_SIGNUP_TARGETED_SEGMENTS] as [string, ...string[]]).safeParse(formData.get("kind"));
  const label = String(formData.get("label") ?? "").trim().slice(0, 120);
  const rawEmail = String(formData.get("target_email") ?? "").trim().toLowerCase();
  const email = rawEmail ? z.email().safeParse(rawEmail) : null;
  const parentStoreId = z.uuid().safeParse(formData.get("parent_store_id"));
  const days = z.coerce.number().int().min(1).max(30).safeParse(formData.get("days"));
  if (!kind.success || !days.success) return { error: "Confira o tipo do convite e a validade (1 a 30 dias)." };
  if (rawEmail && !email?.success) return { error: "Informe um e-mail válido para receber o convite." };
  if (kind.data === "branch" && (!email?.success || !parentStoreId.success)) return { error: "Informe o e-mail da filial e selecione a ótica principal." };
  if (kind.data !== "branch" && parentStoreId.success) return { error: "O vínculo com a ótica principal só pode ser usado em convite de filial." };
  const token = randomBytes(24).toString("base64url");
  const hash = createHash("sha256").update(token, "utf8").digest("hex");
  const segment = kind.data === "standard" ? null : kind.data === "branch" ? "otica" : kind.data === "commerce" ? "outro" : kind.data;
  const { data: inviteId, error } = await context.client.rpc("create_targeted_store_signup_invite", {
    p_token_hash: hash, p_label: label, p_days: days.data, p_target_email: email?.success ? email.data : null,
    p_segment: segment, p_segment_other: kind.data === "commerce" ? "Comércio variado" : null,
    p_parent_store_id: kind.data === "branch" && parentStoreId.success ? parentStoreId.data : null,
    p_commission_rate_bps: kind.data === "commerce" ? 0 : null,
    p_monthly_fee_cents: kind.data === "commerce" ? 0 : null,
    p_setup_fee_cents: kind.data === "commerce" ? 0 : null,
  });
  if (error || typeof inviteId !== "string") {
    return { error: error?.message.includes("parent store payout unavailable") ? "A ótica principal precisa estar ativa e com a chave Pix de repasse configurada." : "Não foi possível gerar o convite." };
  }
  const link = signupUrl(token);
  const targetEmail = email?.success ? email.data : undefined;
  const delivery = targetEmail ? await sendCustomerMessage({
    email: targetEmail, idempotencyKey: `credmaispay-store-signup-invite-${inviteId}`, whatsappText: "",
    emailSubject: kind.data === "branch" ? "Cadastro da sua filial · CredMaisPay" : "Cadastro da sua loja · CredMaisPay",
    emailTitle: "Convite para cadastrar sua loja", emailButton: "Abrir cadastro", emailTone: "good",
    emailText: `Olá! A equipe da CredMaisPay convidou ${label ? `a loja ${label}` : "sua loja"} para preencher o cadastro e os dados do responsável.\n\nAcesse: ${link}\n\nNo cadastro, informe ${targetEmail} como e-mail do responsável: ele será o login desta loja.\n\nA CredMaisPay confere as informações antes de liberar o painel. Este link vale para um cadastro e expira em ${days.data} ${days.data === 1 ? "dia" : "dias"}. Se você não esperava este convite, ignore esta mensagem.`,
  }) : null;
  revalidatePath("/operador/lojas/cadastros");
  return { link, label, targetEmail, emailAccepted: delivery?.email === true };
}

export async function revokeStoreSignupInvite(formData: FormData) {
  const context = await requireAdmin();
  const matrix = z.uuid().safeParse(formData.get("matriz"));
  const resultHref = (key: "erro" | "link", value: string) => {
    const params = new URLSearchParams({ [key]: value });
    if (matrix.success) {
      params.set("ver", "links");
      params.set("matriz", matrix.data);
      const voltar = storeDirectoryQuery(formData.get("voltar"));
      if (voltar !== undefined) params.set("voltar", voltar);
    }
    return `/operador/lojas/cadastros?${params}`;
  };
  const id = z.uuid().safeParse(formData.get("invite_id"));
  if (!id.success) redirect(resultHref("erro", "link"));
  const { error } = await context.client.rpc("revoke_store_signup_invite", { p_invite_id: id.data });
  if (error) redirect(resultHref("erro", "link"));
  revalidatePath("/operador/lojas/cadastros");
  redirect(resultHref("link", "cancelado"));
}

/** Public: the store sends its registration through the link (the database checks the link and marks it used). */
export async function submitStoreSignup(_previous: RegistrationState, formData: FormData): Promise<RegistrationState> {
  const token = String(formData.get("token") ?? "");
  if (!TOKEN.test(token)) return { message: "Link inválido. Peça um novo link à CredMaisPay." };
  const client = await createSupabaseServerClient();
  if (!client) return { message: "Cadastro indisponível no momento. Tente mais tarde." };
  const status = await client.rpc("store_signup_invite_status", { p_token: token });
  const invitation = status.data as { valid?: boolean; segment?: string; segmentOther?: string | null; sharedPayout?: boolean } | null;
  if (status.error || !invitation?.valid) return { message: "Este link já foi usado, expirou ou foi cancelado. Peça um novo link à CredMaisPay." };
  const segment = typeof invitation.segment === "string" && invitation.segment in STORE_SEGMENTS ? invitation.segment : "otica";
  const sharedPayout = invitation.sharedPayout === true;
  const pix = sharedPayout ? { raw: { payout_pix_key: "", payout_pix_key_type: "" }, errors: {}, data: null } : readPayoutPix(formData);
  const values: RegistrationValues = { ...Object.fromEntries(REGISTRATION_KEYS.map((key) => { const item = formData.get(key); return [key, typeof item === "string" ? item.slice(0, 200) : ""]; })), ...pix.raw };
  values.segment = segment;
  values.segment_other = segment === "outro" ? String(invitation.segmentOther ?? "").slice(0, 80) : "";
  if (formData.get("terms") !== "yes") return { message: "Para enviar, aceite os termos de uso e a política de privacidade.", values };
  const { ok, errors, data } = validateRegistration(values, false, segment === "otica");
  const email = z.email().safeParse((values.responsible_email ?? "").trim().toLowerCase());
  if (!email.success) (errors as Record<string, string>).responsible_email = "Informe o e-mail do responsável: ele recebe o acesso ao painel.";
  if (!ok || !email.success || !pix.data && Object.keys(pix.errors).length) return { message: "Confira os campos destacados.", fieldErrors: { ...errors, ...pix.errors }, values };
  const signupData = { ...data, responsible_email: email.data, ...(pix.data ?? {}) };
  if ((values.person_type ?? "pj") === "pj") {
    try {
      const { error } = await client.rpc("submit_store_signup", {
        p_token: token,
        p_data: { ...signupData, cnpj_card_object_path: "" },
      });
      if (error?.message !== "cnpj card required") {
        return { message: error?.message.includes("invite not available")
          ? "Este link já foi usado ou expirou. Peça um novo link à CredMaisPay."
        : error?.message.includes("invite email mismatch") ? "No campo “E-mail do responsável”, use o mesmo endereço que recebeu este convite. Ele será o login da loja."
          : "Não foi possível validar o link e os dados. Confira e tente novamente.", values };
      }
    } catch {
      return { message: "Não foi possível validar o link agora. Tente novamente.", values };
    }
  }
  const prepared = await prepareCnpjCard(formData, values.person_type ?? "pj");
  if (prepared.error) return { message: "Confira o documento anexado.", fieldErrors: { cnpj_card: prepared.error }, values };
  let admin: SignupAdminClient | null = null;
  let reservationId: string | null = null;
  if (prepared.card) {
    admin = createSupabaseAdminClient();
    if (!admin) return { message: "O envio do documento está indisponível agora.", values };
    try {
      const reservation = await admin.rpc("reserve_store_signup_document_upload", {
        p_object_path: prepared.card.path, p_ip_hash: null, p_data: null,
      });
      if (!reservation.error && typeof reservation.data === "string") reservationId = reservation.data;
    } catch { /* A reservation accepted by the database expires through the health cron. */ }
    if (!reservationId) {
      return { message: "Não foi possível reservar o envio do documento. Tente novamente.", values };
    }
    if (!(await uploadPreparedCnpjCard(admin, prepared.card))) {
      const removed = await removeCnpjCard(prepared.card.path);
      if (removed) await releaseDocumentReservation(admin, reservationId);
      return { message: "Não foi possível salvar o cartão CNPJ. Tente novamente.", values };
    }
  }
  let errorMessage = "";
  let requestId: unknown = null;
  let submissionUnconfirmed = false;
  try {
    const { data: id, error } = await client.rpc("submit_store_signup", { p_token: token, p_data: { ...signupData, cnpj_card_object_path: prepared.card?.path ?? "" } });
    errorMessage = error?.message ?? "";
    requestId = id;
  } catch { submissionUnconfirmed = true; }
  if (submissionUnconfirmed) return { message: "Não foi possível confirmar o envio. Fale com a CredMaisPay antes de tentar novamente.", values };
  if (errorMessage) {
    if (await removeCnpjCard(prepared.card?.path ?? null) && admin) await releaseDocumentReservation(admin, reservationId);
    return { message: errorMessage.includes("invite not available")
      ? "Este link já foi usado ou expirou. Peça um novo link à CredMaisPay."
      : "Não foi possível enviar o cadastro. Confira os dados e tente de novo.", values };
  }
  // The single-use link was just accepted, so the server may attach the tracking token with the admin key.
  const tracking = await attachTrackingToken(requestId);
  emailResponsible(email.data, signupData.name, { received: true, trackingLink: tracking ? `${storeHost()}/cadastro-loja/acompanhar/${tracking}` : null });
  redirect(tracking ? `/cadastro-loja/acompanhar/${tracking}?enviado=1` : `/cadastro-loja/${token}?enviado=1`);
}

/** Public: "Cadastre sua loja" on the site. Same review queue, no invite; the database limits signups per IP. */
export async function submitStoreSignupPublic(_previous: RegistrationState, formData: FormData): Promise<RegistrationState> {
  const pix = readPayoutPix(formData);
  const values: RegistrationValues = { ...Object.fromEntries(REGISTRATION_KEYS.map((key) => { const item = formData.get(key); return [key, typeof item === "string" ? item.slice(0, 200) : ""]; })), ...pix.raw };
  // Honeypot: a hidden field people never see; bots that fill it get the normal success page and nothing is saved.
  if (String(formData.get("company_site") ?? "").trim()) redirect("/cadastro-loja?enviado=1");
  if (formData.get("terms") !== "yes") return { message: "Para enviar, aceite os termos de uso e a política de privacidade.", values };
  const { ok, errors, data } = validateRegistration(values, false, true);
  const email = z.email().safeParse((values.responsible_email ?? "").trim().toLowerCase());
  if (!email.success) errors.responsible_email = "Informe o e-mail do responsável: ele recebe o acesso ao painel.";
  if (!ok || !email.success || !pix.data && Object.keys(pix.errors).length) return { message: "Confira os campos destacados.", fieldErrors: { ...errors, ...pix.errors }, values };
  const config = getServerSupabaseConfig();
  const admin = createSupabaseAdminClient();
  if (!config || !admin) return { message: "Cadastro indisponível no momento. Tente mais tarde.", values };
  const requestHeaders = await headers();
  const ip = requestHeaders.get("cf-connecting-ip") ?? requestHeaders.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const ipHash = createHmac("sha256", config.secretKey).update(`store-signup:${ip}`, "utf8").digest("hex");
  const signupData = { ...data, responsible_email: email.data, ...(pix.data ?? {}) };
  const prepared = await prepareCnpjCard(formData, values.person_type ?? "pj");
  if (prepared.error) return { message: "Confira o documento anexado.", fieldErrors: { cnpj_card: prepared.error }, values };
  let reservationId: string | null = null;
  let reservationError = "";
  try {
    const reservation = await admin.rpc("reserve_store_signup_document_upload", {
      p_object_path: prepared.card?.path ?? null, p_ip_hash: ipHash, p_data: signupData,
    });
    reservationError = reservation.error?.message ?? "";
    if (!reservation.error && typeof reservation.data === "string") reservationId = reservation.data;
  } catch { /* An ambiguous reservation has no object and expires through the health cron. */ }
  const publicSignupFailure = "Não foi possível concluir o cadastro. Confira os dados ou fale com a CredMaisPay.";
  if (!reservationId) {
    const message = reservationError.includes("too many signups") ? "Muitos cadastros em pouco tempo. Tente de novo mais tarde." : publicSignupFailure;
    return { message, values };
  }
  if (prepared.card && !(await uploadPreparedCnpjCard(admin, prepared.card))) {
    const removed = await removeCnpjCard(prepared.card.path);
    if (removed) await releaseDocumentReservation(admin, reservationId);
    return { message: "Não foi possível salvar o cartão CNPJ. Tente novamente.", values };
  }
  let errorMessage = "";
  let requestId: unknown = null;
  let submissionUnconfirmed = false;
  try {
    const { data: id, error } = await admin.rpc("submit_store_signup_public", {
      p_data: { ...signupData, cnpj_card_object_path: prepared.card?.path ?? "" }, p_reservation_id: reservationId,
    });
    errorMessage = error?.message ?? "";
    requestId = id;
  } catch { submissionUnconfirmed = true; }
  if (submissionUnconfirmed) return { message: "Não foi possível confirmar o envio. Fale com a CredMaisPay antes de tentar novamente.", values };
  if (errorMessage) {
    await removeCnpjCard(prepared.card?.path ?? null);
    const message = errorMessage.includes("too many signups") ? "Muitos cadastros em pouco tempo. Tente de novo mais tarde." : publicSignupFailure;
    return { message, values };
  }
  const tracking = await attachTrackingToken(requestId);
  emailResponsible(email.data, signupData.name, { received: true, trackingLink: tracking ? `${storeHost()}/cadastro-loja/acompanhar/${tracking}` : null });
  redirect(tracking ? `/cadastro-loja/acompanhar/${tracking}?enviado=1` : "/cadastro-loja?enviado=1");
}

const DB_MESSAGES: Record<string, string> = {
  "cnpj already registered": "já existe uma loja com este CNPJ",
  "cpf already registered": "já existe uma loja com este CPF",
  "invalid cnpj": "CNPJ inválido",
  "invalid cpf": "CPF inválido",
  "invalid responsible cpf": "CPF do responsável inválido",
  "matrix branch payout unavailable": "o Pix de recebimento da Matriz está indisponível",
  "matrix branch administrator required": "a autorização do responsável da Matriz mudou",
};

/** Admin approves: the store is created and the responsible person is invited as the store admin. */
export async function approveStoreSignup(formData: FormData) {
  const context = await requireAdmin();
  const id = z.uuid().safeParse(formData.get("request_id"));
  const slug = String(formData.get("slug") ?? "").trim().toLowerCase();
  if (!id.success) redirect("/operador/lojas/cadastros?erro=aprovar");
  if (!SLUG.test(slug)) redirect("/operador/lojas/cadastros?erro=identificador");
  const { data: storeId, error } = await context.client.rpc("approve_store_signup", { p_request_id: id.data, p_slug: slug });
  if (error || typeof storeId !== "string") {
    const known = Object.entries(DB_MESSAGES).find(([key]) => error?.message?.includes(key));
    const reason = known ? known[1] : error?.code === "23505" ? "identificador já usado por outra loja" : error?.message?.includes("owner not eligible") ? "o dono não é mais responsável de uma unidade ativa" : "não foi possível aprovar";
    redirect(`/operador/lojas/cadastros?erro=aprovar&motivo=${encodeURIComponent(reason)}`);
  }
  revalidatePath("/operador/lojas");
  revalidatePath("/operador/lojas/cadastros");

  const [{ data: request }, { data: store }] = await Promise.all([
    context.client.from("store_signup_requests").select("data, origin").eq("id", id.data).maybeSingle(),
    context.client.from("stores").select("parent_store_id, person_type, cnpj, owner_cpf, responsible_cpf").eq("id", storeId).maybeSingle(),
  ]);
  const signup = request?.data as (RegistrationValues & { cnpj_card_object_path?: string }) | null;
  const pix = signup && validatePayoutPix(signup).data;
  let created = `/operador/lojas/${storeId}?criada=1`;
  if (signup && pix && store && !store.parent_store_id) {
    const identity = { person_type: store.person_type ?? "", cnpj: store.cnpj ?? "",
      owner_cpf: store.owner_cpf ?? "", responsible_cpf: store.responsible_cpf ?? "" };
    const confirmedMeiOwner = formData.get("confirmed_mei_owner") === "yes" && Boolean(signup.cnpj_card_object_path);
    const accepted = signupPayoutMatchesDocument(identity, pix, confirmedMeiOwner) || await verifyExternalSignupPixOwner(
      pix.payout_pix_key, pix.payout_pix_key_type, signupPayoutOwnerDocuments(identity, confirmedMeiOwner),
    );
    if (accepted) {
      const { error: pixError } = await context.client.rpc("set_store_payout_destination", { p_store_id: storeId, p_method: "pix", p_destination: pix.payout_pix_key, p_pix_key_type: pix.payout_pix_key_type });
      created += pixError ? "&pix=erro" : "&pix=1";
    } else {
      created += "&pix=pendente";
    }
  }

  // Extra unit of an owner who already has a login: the database linked the owner in the approval; nobody is invited.
  if (request?.origin === "unit") redirect(`${created}&unidade=1`);

  // Store created; now the access for its responsible person (the admin key only invites, after the role check above).
  const email = z.email().safeParse(String(signup?.responsible_email ?? "").trim().toLowerCase());
  const admin = createSupabaseAdminClient();
  if (!email.success || !admin) redirect(`${created}&erro=convite`);
  const invited = await findOrInviteUser(admin, email.data, "store");
  if (!invited.ok) redirect(`${created}&erro=${invited.reason === "email" ? "email" : "convite"}`);
  if (invited.existing) {
    const { data: membership } = await context.client.from("user_memberships").select("store_id, role").eq("user_id", invited.userId).maybeSingle();
    if (membership && (membership.role === "operator" || membership.store_id !== storeId)) redirect(`${created}&erro=outra-loja`);
  }
  const { error: memberError } = await context.client.rpc("assign_store_membership", { p_user_id: invited.userId, p_store_id: storeId, p_role: "store_admin" });
  if (memberError) redirect(`${created}&erro=convite`);
  emailApprovedStore(id.data, email.data, signup?.name || "cadastrada");
  redirect(`${created}&convite=1`);
}

export async function resendApprovedStoreInvite(formData: FormData) {
  const { client } = await requireAdmin();
  const id = z.uuid().safeParse(formData.get("store_id"));
  if (!id.success) redirect("/operador/lojas?erro=convite");
  const path = `/operador/lojas/${id.data}?aba=config`;
  await requireFreshMfa(client, `${path}#convite-do-cadastro`);
  const finish = (status: string): never => redirect(`${path}&reenvio=${status}#convite-do-cadastro`);
  const { data, error } = await client.rpc("operator_store_signup_invitation", { p_store_id: id.data, p_claim: true });
  if (error || !data || typeof data !== "object" || Array.isArray(data)) return finish("erro");
  if (data.state === "active" || data.state === "conflict" || data.state === "cooldown") return finish(data.state);
  const target = z.object({ state: z.enum(["pending", "link"]), email: z.email(), request_id: z.uuid(),
    store_name: z.string(), user_id: z.uuid().nullable(), assigned: z.boolean() }).safeParse(data);
  if (!target.success) return finish("erro");

  let userId = target.data.user_id;
  if (target.data.state === "pending") {
    const admin = createSupabaseAdminClient();
    if (!admin) return finish("erro");
    const invite = await sendUserInvite(admin, target.data.email, "store");
    if (!invite.ok || (userId && invite.userId !== userId)) return finish("erro");
    userId = invite.userId;
  }
  if (!userId) return finish("erro");
  if (!target.data.assigned) {
    const { error: membershipError } = await client.rpc("assign_store_membership", { p_user_id: userId, p_store_id: id.data, p_role: "store_admin" });
    if (membershipError) return finish("erro");
  }
  emailApprovedStore(target.data.request_id, target.data.email, target.data.store_name);
  revalidatePath(`/operador/lojas/${id.data}`);
  return finish(target.data.state === "link" ? "vinculado" : "enviado");
}

export async function rejectStoreSignup(formData: FormData) {
  const context = await requireAdmin();
  const id = z.uuid().safeParse(formData.get("request_id"));
  const reason = String(formData.get("reason") ?? "").trim();
  if (!id.success || reason.length < 3 || reason.length > 500) redirect("/operador/lojas/cadastros?erro=recusar");
  const { data: request, error: requestError } = await context.client.from("store_signup_requests").select("data").eq("id", id.data).eq("status", "pending").maybeSingle();
  const requestData = request?.data as { cnpj_card_object_path?: unknown; responsible_email?: unknown; name?: unknown } | null;
  const objectPath = requestData?.cnpj_card_object_path;
  const { error } = await context.client.rpc("reject_store_signup", { p_request_id: id.data, p_reason: reason });
  if (error) redirect("/operador/lojas/cadastros?erro=recusar");
  revalidatePath("/operador/lojas/cadastros");
  const to = z.email().safeParse(String(requestData?.responsible_email ?? "").trim().toLowerCase());
  if (to.success) emailResponsible(to.data, String(requestData?.name ?? "").slice(0, 120), { rejectedReason: reason, requestId: id.data });
  if (requestError) redirect("/operador/lojas/cadastros?erro=exclusao");
  if (typeof objectPath === "string" && !(await deleteSignupDocumentAndClearReference(context.client, id.data, objectPath))) {
    redirect("/operador/lojas/cadastros?erro=exclusao");
  }
  redirect("/operador/lojas/cadastros?recusado=1");
}

async function deleteSignupDocumentAndClearReference(client: StoreSignupClient, requestId: string, objectPath: string) {
  if (!(await deleteStoreSignupDocument(objectPath))) return false;
  const { error } = await client.rpc("clear_store_signup_cnpj_card", { p_request_id: requestId, p_object_path: objectPath });
  return !error;
}

/** Retry cleanup after rejection or after an approved store has been deactivated. */
export async function retryStoreSignupDocumentCleanup(formData: FormData) {
  const context = await requireAdmin();
  const id = z.uuid().safeParse(formData.get("request_id"));
  if (!id.success) redirect("/operador/lojas/cadastros?erro=exclusao");
  const { data: request } = await context.client.from("store_signup_requests").select("data, status, store_id").eq("id", id.data).maybeSingle();
  if (!request) redirect("/operador/lojas/cadastros?erro=exclusao");
  if (request.status === "approved") {
    if (!request.store_id) redirect("/operador/lojas/cadastros?erro=exclusao");
    const { data: store } = await context.client.from("stores").select("active").eq("id", request.store_id).maybeSingle();
    if (store?.active !== false) redirect("/operador/lojas/cadastros?erro=loja-ativa");
  } else if (request.status !== "rejected") {
    redirect("/operador/lojas/cadastros?erro=exclusao");
  }
  const objectPath = (request.data as { cnpj_card_object_path?: unknown } | null)?.cnpj_card_object_path;
  if (typeof objectPath !== "string" || !(await deleteSignupDocumentAndClearReference(context.client, id.data, objectPath))) {
    redirect("/operador/lojas/cadastros?erro=exclusao");
  }
  revalidatePath("/operador/lojas/cadastros");
  redirect("/operador/lojas/cadastros?documento=excluido");
}
