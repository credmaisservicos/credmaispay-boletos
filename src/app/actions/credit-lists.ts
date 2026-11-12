"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { operatorCan } from "@/lib/operator/permissions";
import { parseRestrictionCsv, restrictionDay, RESTRICTION_CATEGORIES } from "@/lib/operator/restriction-csv.mjs";
import { formatCents, formatDay, todayInBrazil } from "@/lib/ui/labels";
import { parseMoneyCents } from "@/lib/ui/money";

const field = (formData: FormData, key: string) => { const value = formData.get(key); return typeof value === "string" ? value.trim() : ""; };
const withParam = (path: string, param: string) => `${path}${path.includes("?") ? "&" : "?"}${param}`;
const back = (formData: FormData, fallback: string) => { const value = field(formData, "return_to"); return /^\/operador\/[A-Za-z0-9_/?=&%.-]*$/.test(value) ? value : fallback; };
const ids = (formData: FormData, key = "id") => z.array(z.uuid()).max(100).safeParse([...new Set(formData.getAll(key).filter((value): value is string => typeof value === "string"))]);

/** Credit operator only; every database function re-checks the same rule. */
async function creditOperator() {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  if (!operatorCan(context.membership.operator_role ?? "admin", "credit")) redirect("/acesso-negado");
  return context;
}
type Client = Awaited<ReturnType<typeof creditOperator>>["client"];

const addDays = (day: string, days: number) => new Date(Date.parse(`${day}T12:00:00-03:00`) + days * 86_400_000).toISOString().slice(0, 10);

// CPF restrictions -------------------------------------------------------------------------------

type NewRestriction = { cpf: string; category: string; reason: string; expiresOn: string | null };

/** Adds through the existing function, then sets category and end date. Returns an error text, or null when saved. */
async function includeRestriction(client: Client, row: NewRestriction) {
  const { data, error } = await client.rpc("add_cpf_restriction", { p_cpf: row.cpf, p_reason: row.reason });
  if (error || typeof data !== "string") return error?.code === "23505" ? "CPF já está na lista." : "Não foi possível incluir.";
  if (row.category === "outro" && !row.expiresOn) return null;
  const { error: detailError } = await client.rpc("update_cpf_restriction", { p_id: data, p_category: row.category, p_reason: row.reason, p_expires_on: row.expiresOn });
  return detailError ? "Incluído, mas a categoria e a validade não foram gravadas. Edite na lista." : null;
}

/** Same as addCpfRestriction (operations.ts) plus category and optional end date. An optional `back` (only /operador/analise...) keeps the analyst in the sequence. */
export async function addCpfRestrictionDetailed(formData: FormData) {
  const context = await creditOperator();
  const sequence = /^\/operador\/analise[A-Za-z0-9_/?=&%.-]*$/.test(field(formData, "back")) ? field(formData, "back") : null;
  const cpf = field(formData, "cpf").replace(/\D/g, "");
  const reason = field(formData, "reason");
  const category = field(formData, "category") || "outro";
  const expiresOn = restrictionDay(field(formData, "expires_on"));
  if (!/^\d{11}$/.test(cpf) || reason.length < 5 || reason.length > 500 || !Object.hasOwn(RESTRICTION_CATEGORIES, category) || expiresOn === undefined || (expiresOn && expiresOn <= todayInBrazil())) redirect(sequence ? withParam(sequence, "restricao=dados") : "/operador/restricoes?erro=dados");
  const failure = await includeRestriction(context.client, { cpf, category, reason, expiresOn });
  if (failure) redirect(sequence ? withParam(sequence, `restricao=${failure.startsWith("CPF já") ? "duplicado" : "salvar"}`) : `/operador/restricoes?erro=${failure.startsWith("CPF já") ? "duplicado" : "salvar"}`);
  revalidatePath("/operador/restricoes");
  redirect(sequence ? withParam(sequence, "restricao=ok") : "/operador/restricoes?salvo=1");
}

export type ImportReport = { message: string; ok: number; errors: { line: number; cpf: string; message: string }[] } | null;

/** CSV "cpf;categoria;motivo;validade" (file or pasted text, at most 200 lines), one inclusion per line through the existing function. */
export async function importCpfRestrictions(_previous: ImportReport, formData: FormData): Promise<ImportReport> {
  const context = await creditOperator();
  const file = formData.get("file");
  const text = file instanceof File && file.size > 0 ? (file.size > 200_000 ? null : await file.text()) : field(formData, "csv").slice(0, 200_000);
  if (text === null) return { message: "Arquivo grande demais (máximo 200 KB).", ok: 0, errors: [] };
  if (!text.trim()) return { message: "Cole as linhas ou escolha um arquivo CSV.", ok: 0, errors: [] };
  const parsed = parseRestrictionCsv(text, todayInBrazil());
  const errors = [...parsed.errors];
  let ok = 0;
  for (const row of parsed.rows) {
    const failure = await includeRestriction(context.client, row);
    if (failure) errors.push({ line: row.line, cpf: row.cpf, message: failure }); else ok += 1;
  }
  revalidatePath("/operador/restricoes");
  errors.sort((a, b) => a.line - b.line);
  return { message: `${ok} incluído(s), ${errors.length} com erro.${parsed.truncated ? " Só as 200 primeiras linhas foram lidas." : ""}`, ok, errors };
}

/** Changes category, reason and end date of an active restriction. */
export async function editCpfRestriction(formData: FormData) {
  const context = await creditOperator();
  const id = z.uuid().safeParse(field(formData, "id"));
  const reason = field(formData, "reason");
  const category = field(formData, "category");
  const expiresOn = restrictionDay(field(formData, "expires_on"));
  if (!id.success || reason.length < 5 || reason.length > 500 || !Object.hasOwn(RESTRICTION_CATEGORIES, category) || expiresOn === undefined || (expiresOn && expiresOn <= todayInBrazil())) redirect("/operador/restricoes?erro=dados");
  const { error } = await context.client.rpc("update_cpf_restriction", { p_id: id.data, p_category: category, p_reason: reason, p_expires_on: expiresOn });
  if (error) redirect("/operador/restricoes?erro=salvar");
  revalidatePath("/operador/restricoes");
  redirect("/operador/restricoes?editado=1");
}

// Applications -----------------------------------------------------------------------------------

/** Takes the selected requests for the signed-in analyst (assign_application checks that the user is an active credit operator). */
export async function assignApplications(formData: FormData) {
  const context = await creditOperator();
  const to = back(formData, "/operador/solicitacoes");
  const selected = ids(formData, "application_id");
  if (!selected.success || !selected.data.length) redirect(withParam(to, "erro=selecao"));
  let done = 0;
  for (const id of selected.data) {
    const { error } = await context.client.rpc("assign_application", { p_application_id: id, p_user_id: context.user.id });
    if (!error) done += 1;
  }
  revalidatePath("/operador/solicitacoes");
  redirect(withParam(to, done ? `atribuidas=${done}` : "erro=atribuir"));
}

// Pre-approvals ----------------------------------------------------------------------------------

type OfferRow = { id: string; amount_cents: number; max_installments: number | null; valid_until: string };
async function activeOffers(client: Client, selected: string[]) {
  const { data } = await client.from("cpf_preapprovals").select("id, amount_cents, max_installments, valid_until").in("id", selected).is("revoked_at", null);
  return (data ?? []) as OfferRow[];
}

/** Adds 30 days (counted from today when already past) to the selected active offers. */
export async function extendPreapprovals(formData: FormData) {
  const context = await creditOperator();
  const to = back(formData, "/operador/pre-aprovados");
  const selected = ids(formData);
  if (!selected.success || !selected.data.length) redirect(withParam(to, "erro=selecao"));
  const today = todayInBrazil();
  let done = 0;
  for (const offer of await activeOffers(context.client, selected.data)) {
    const { error } = await context.client.rpc("update_preapproval", { p_id: offer.id, p_amount_cents: offer.amount_cents, p_max_installments: offer.max_installments, p_valid_until: addDays(offer.valid_until > today ? offer.valid_until : today, 30) });
    if (!error) done += 1;
  }
  revalidatePath("/operador/pre-aprovados");
  redirect(withParam(to, done ? `preaprovado=prorrogado&n=${done}` : "erro=preaprovado"));
}

/** Changes limit, installment cap and validity of one active offer. */
export async function editPreapproval(formData: FormData) {
  const context = await creditOperator();
  const to = back(formData, "/operador/pre-aprovados");
  const id = z.uuid().safeParse(field(formData, "id"));
  const cents = parseMoneyCents(field(formData, "amount"));
  const installments = field(formData, "max_installments");
  const until = field(formData, "valid_until");
  if (!id.success || !Number.isSafeInteger(cents) || !/^\d{4}-\d{2}-\d{2}$/.test(until) || (installments && !/^\d{1,2}$/.test(installments))) redirect(withParam(to, "erro=preaprovado"));
  const { error } = await context.client.rpc("update_preapproval", { p_id: id.data, p_amount_cents: cents, p_max_installments: installments ? Number(installments) : null, p_valid_until: until });
  if (error) redirect(withParam(to, "erro=preaprovado"));
  revalidatePath("/operador/pre-aprovados");
  redirect(withParam(to, "preaprovado=editado"));
}

/** Revokes the selected offers through the existing function. */
export async function revokePreapprovals(formData: FormData) {
  const context = await creditOperator();
  const to = back(formData, "/operador/pre-aprovados");
  const selected = ids(formData);
  if (!selected.success || !selected.data.length) redirect(withParam(to, "erro=selecao"));
  let done = 0;
  for (const id of selected.data) {
    const { error } = await context.client.rpc("revoke_cpf_preapproval", { p_id: id });
    if (!error) done += 1;
  }
  revalidatePath("/operador/pre-aprovados");
  redirect(withParam(to, done ? `preaprovado=revogado&n=${done}` : "erro=preaprovado"));
}

// Reminders to a store (support ticket) ---------------------------------------------------------

/** Opens a support ticket for a store listing the active offers of its customers (ready text). */
export async function remindStoreAboutOffers(formData: FormData) {
  const context = await creditOperator();
  const to = back(formData, "/operador/pre-aprovados");
  const store = z.uuid().safeParse(field(formData, "store_id"));
  if (!store.success) redirect(withParam(to, "erro=aviso"));
  // Offers are per CPF, not per store: start from the store's customers, then their active offers.
  // shortcut: reads up to 2000 customers of the store; move to an RPC if stores grow past that.
  const { data: customers } = await context.client.from("customers").select("cpf, full_name").eq("store_id", store.data).limit(2000);
  const names = new Map((customers ?? []).map((row) => [row.cpf as string, row.full_name as string]));
  const cpfs = [...names.keys()];
  const mine: { amount_cents: number; valid_until: string; cpf: string }[] = [];
  // Chunks keep the PostgREST URL short.
  for (let start = 0; start < cpfs.length; start += 150) {
    const { data: rows } = await context.client.from("cpf_preapprovals").select("amount_cents, valid_until, cpf").is("revoked_at", null).gte("valid_until", todayInBrazil()).in("cpf", cpfs.slice(start, start + 150)).limit(200);
    mine.push(...(rows ?? []));
  }
  mine.sort((a, b) => a.valid_until.localeCompare(b.valid_until));
  if (!mine.length) redirect(withParam(to, "erro=aviso"));
  const lines = mine.slice(0, 20).map((row) => `- ${names.get(row.cpf)}: ${formatCents(Number(row.amount_cents))} até ${formatDay(row.valid_until)}`);
  const body = `Olá! Estes clientes da sua loja têm crédito pré-aprovado em vigor na CredMaisPay:\n${lines.join("\n")}\n\nVale chamar para a próxima compra antes do vencimento. Cada compra continua passando pela análise normal.`;
  const { data: ticket, error } = await context.client.rpc("open_support_ticket", { p_subject: "Clientes com crédito pré-aprovado para recompra", p_body: body, p_application_id: null, p_store_id: store.data });
  if (error || typeof ticket !== "string") redirect(withParam(to, "erro=aviso"));
  revalidatePath("/operador/suporte");
  redirect(`/operador/suporte/${ticket}?aberto=1`);
}
