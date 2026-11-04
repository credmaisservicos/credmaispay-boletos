"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { parseMoneyCents } from "@/lib/ui/money";
import { getAccessContext } from "@/lib/auth/access";
import { validCpf } from "@/lib/validation/cpf";
import { operatorCan } from "@/lib/operator/permissions";

const field = (formData: FormData, key: string) => { const value = formData.get(key); return typeof value === "string" ? value.trim() : ""; };

async function store() {
  const context = await getAccessContext();
  const role = context?.membership?.role;
  if (!context?.membership?.active || !context.membership.store_id || !(role === "store_admin" || role === "store_staff")) redirect("/entrar");
  return context;
}
async function operator() {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  return context;
}

export async function completeTraining(module: string, score: number) {
  const context = await store();
  if (!/^[a-z0-9-]{2,40}$/.test(module) || !Number.isInteger(score) || score < 0 || score > 100) return;
  await context.client.from("store_training").upsert({ user_id: context.user.id, store_id: context.membership!.store_id, module, score, completed_at: new Date().toISOString() });
  revalidatePath("/loja/treinamento");
}

export async function acceptStaffTerms() {
  const context = await store();
  await context.client.from("staff_terms").insert({ user_id: context.user.id, store_id: context.membership!.store_id, version: 1 });
  revalidatePath("/loja");
  redirect("/loja");
}

export async function sendStoreNps(formData: FormData) {
  const context = await store();
  const score = Number(field(formData, "score"));
  if (!Number.isInteger(score) || score < 0 || score > 10) redirect("/loja?nps=erro");
  await context.client.from("store_nps").insert({ store_id: context.membership!.store_id, user_id: context.user.id, score, comment: field(formData, "comment").slice(0, 1000) || null });
  revalidatePath("/loja");
  redirect("/loja?nps=1");
}

export type ImportResult = { created: number; skipped: number; errors: string[] };
/** Imports customers from a spreadsheet (name, CPF, phone, e-mail, birth date); skips existing CPFs. */
export async function importCustomers(rows: { line: number; full_name: string; cpf: string; phone: string; email?: string; birth_date?: string }[]): Promise<ImportResult> {
  const context = await store();
  const list = z.array(z.object({ line: z.number() }).passthrough()).max(500).safeParse(rows);
  if (!list.success) return { created: 0, skipped: 0, errors: ["Máximo de 500 linhas."] };
  const { data: existing } = await context.client.from("customers").select("cpf").limit(5000);
  const known = new Set((existing ?? []).map((row) => row.cpf));
  const result: ImportResult = { created: 0, skipped: 0, errors: [] };
  for (const row of rows) {
    const cpf = (row.cpf ?? "").replace(/\D/g, "");
    const phone = (row.phone ?? "").replace(/\D/g, "");
    const name = (row.full_name ?? "").trim();
    const birth = /^\d{2}\/\d{2}\/\d{4}$/.test(row.birth_date ?? "") ? row.birth_date!.split("/").reverse().join("-") : /^\d{4}-\d{2}-\d{2}$/.test(row.birth_date ?? "") ? row.birth_date! : null;
    if (name.length < 5 || !validCpf(cpf) || phone.length < 10) { result.errors.push(`Linha ${row.line}: confira nome, CPF e telefone.`); continue; }
    if (known.has(cpf)) { result.skipped++; continue; }
    const { error } = await context.client.from("customers").insert({ store_id: context.membership!.store_id, created_by: context.user.id, full_name: name, cpf, phone, email: (row.email ?? "").trim() || `sem-email+${cpf}@cliente.invalid`, birth_date: birth });
    if (error) result.errors.push(`Linha ${row.line}: não foi possível cadastrar.`); else { result.created++; known.add(cpf); }
  }
  revalidatePath("/loja/clientes");
  return result;
}

export async function saveOnboarding(formData: FormData) {
  const context = await operator();
  const storeId = z.uuid().safeParse(field(formData, "store_id"));
  if (!storeId.success) redirect("/operador/lojas");
  const items = Object.fromEntries(["contrato", "documentos", "dados_bancarios", "treinamento", "material", "visita"].map((key) => [key, formData.get(`item_${key}`) === "yes"]));
  const { error } = await context.client.from("store_onboarding").upsert({ store_id: storeId.data, items, notes: field(formData, "notes").slice(0, 2000) || null, updated_by: context.user.id, updated_at: new Date().toISOString() });
  if (error) redirect(`/operador/lojas/${storeId.data}?erro=credenciamento`);
  revalidatePath(`/operador/lojas/${storeId.data}`);
  redirect(`/operador/lojas/${storeId.data}?credenciamento=1`);
}

export async function setOperationGoal(formData: FormData) {
  const context = await operator();
  if (!operatorCan(context.membership!.operator_role ?? "admin", "admin")) redirect("/operador/fechamento?erro=permissao");
  const raw = field(formData, "goal");
  const cents = raw ? parseMoneyCents(raw) : 0;
  if (!Number.isSafeInteger(cents)) redirect("/operador/fechamento?erro=meta");
  const { error } = await context.client.rpc("set_operation_goal", { p_cents: cents });
  if (error) redirect("/operador/fechamento?erro=meta");
  revalidatePath("/operador/fechamento");
  revalidatePath("/operador/indicadores");
  redirect("/operador/fechamento?meta=1");
}

/** Sends a contract acceptance reminder to one customer (manual, from the pending contracts list). */
export async function remindContract(formData: FormData) {
  const context = await operator();
  const saleId = z.uuid().safeParse(field(formData, "sale_id"));
  if (!saleId.success) redirect("/operador/contratos");
  const { data: sale } = await context.client.from("sales").select("application_id, store_id").eq("id", saleId.data).maybeSingle();
  const { data: app } = sale ? await context.client.from("applications").select("customer_id, protocol").eq("id", sale.application_id).maybeSingle() : { data: null };
  const [{ data: person }, { data: store }] = await Promise.all([
    app ? context.client.from("customers").select("full_name, phone, email, cpf").eq("id", app.customer_id).maybeSingle() : Promise.resolve({ data: null }),
    sale ? context.client.from("stores").select("name").eq("id", sale.store_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  if (!person || !app) redirect("/operador/contratos?erro=1");
  const { data: optouts } = await context.client.from("contact_optouts").select("channel").eq("cpf", person.cpf);
  const blocked = new Set((optouts ?? []).map((row) => row.channel));
  const base = process.env.STORE_HOST ? `https://${process.env.STORE_HOST}` : "";
  const text = `Olá, ${person.full_name.split(" ")[0]}! O contrato da sua compra na ${store?.name ?? "loja"} (protocolo ${app.protocol}) está esperando o seu aceite:\n\n${base}/cliente\n\nEntre com o seu CPF e um código. Leva menos de um minuto.`;
  const { sendCustomerMessage } = await import("@/lib/messages/welcome");
  const sent = blocked.has("all") ? { whatsapp: false, email: false } : await sendCustomerMessage({ phone: blocked.has("whatsapp") ? null : person.phone, email: blocked.has("email") ? null : person.email, whatsappText: text, emailSubject: "Seu contrato está esperando o aceite", emailText: text, emailTitle: "Aceite o seu contrato", emailButton: "Abrir o app", idempotencyKey: `credmaispay-contrato-manual-${saleId.data}-${Date.now()}` });
  redirect(`/operador/contratos?${sent.whatsapp || sent.email ? "enviado=1" : "erro=canal"}`);
}
