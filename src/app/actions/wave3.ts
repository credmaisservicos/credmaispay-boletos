"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { validCpf } from "@/lib/validation/cpf";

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
  await context.client.from("store_onboarding").upsert({ store_id: storeId.data, items, notes: field(formData, "notes").slice(0, 2000) || null, updated_by: context.user.id, updated_at: new Date().toISOString() });
  revalidatePath(`/operador/lojas/${storeId.data}`);
  redirect(`/operador/lojas/${storeId.data}?credenciamento=1`);
}
