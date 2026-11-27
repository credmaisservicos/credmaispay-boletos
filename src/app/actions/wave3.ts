"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { parseMoneyCents } from "@/lib/ui/money";
import { getAccessContext } from "@/lib/auth/access";
import { usableCustomerEmail } from "@/lib/customer/email";
import { validCpf } from "@/lib/validation/cpf";
import { operatorCan } from "@/lib/operator/permissions";
import { storeCan } from "@/lib/store/permissions";
import { trainingScore } from "@/lib/store/training";
import { isPreviewMode } from "@/lib/preview/client";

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

export async function completeTraining(module: string, answers: number[]): Promise<{ ok: true; score: number } | { ok: false; error: string }> {
  const context = await store();
  if (await isPreviewMode()) return { ok: false, error: "Demonstração: a conclusão não será gravada." };
  const score = trainingScore(module, answers);
  if (score === null || score < 50) return { ok: false, error: "Confira as respostas. É preciso acertar pelo menos metade das perguntas." };
  const { error } = await context.client.from("store_training").upsert({ user_id: context.user.id, store_id: context.membership!.store_id, module, score, completed_at: new Date().toISOString() });
  if (error) return { ok: false, error: "Não foi possível salvar sua conclusão. Tente novamente." };
  revalidatePath("/loja/treinamento");
  return { ok: true, score };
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
  if (!storeCan(context.membership!, "clientes_importar")) return { created: 0, skipped: 0, errors: ["Seu perfil não pode importar clientes."] };
  if (await isPreviewMode()) return { created: 0, skipped: 0, errors: ["Entre no painel da loja para importar clientes."] };
  const list = z.array(z.object({ line: z.number().int().positive(), full_name: z.string().optional(), cpf: z.string().optional(),
    phone: z.string().optional(), email: z.string().optional(), birth_date: z.string().optional() })).max(500).safeParse(rows);
  if (!list.success) return { created: 0, skipped: 0, errors: ["Use uma planilha válida com até 500 linhas."] };
  const storeId = context.membership!.store_id!;
  const { data: existing } = await context.client.from("customers").select("cpf").eq("store_id", storeId).limit(5000);
  const known = new Set((existing ?? []).map((row) => row.cpf));
  const result: ImportResult = { created: 0, skipped: 0, errors: [] };
  for (const row of list.data) {
    const cpf = (row.cpf ?? "").replace(/\D/g, "");
    const phone = (row.phone ?? "").replace(/\D/g, "");
    const name = (row.full_name ?? "").trim();
    const email = usableCustomerEmail(row.email);
    const birth = /^\d{2}\/\d{2}\/\d{4}$/.test(row.birth_date ?? "") ? row.birth_date!.split("/").reverse().join("-") : /^\d{4}-\d{2}-\d{2}$/.test(row.birth_date ?? "") ? row.birth_date! : null;
    if (name.length < 5 || !validCpf(cpf) || phone.length < 10) { result.errors.push(`Linha ${row.line}: confira nome, CPF e telefone.`); continue; }
    if (row.email?.trim() && (!email || !z.email().max(254).safeParse(email).success)) { result.errors.push(`Linha ${row.line}: confira o e-mail ou deixe o campo vazio.`); continue; }
    if (known.has(cpf)) { result.skipped++; continue; }
    const { error } = await context.client.from("customers").insert({ store_id: storeId, created_by: context.user.id, full_name: name, cpf, phone, email, birth_date: birth });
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
  if (!operatorCan(context.membership!.operator_role, "admin")) redirect("/operador/fechamento?erro=permissao");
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
  // The session RPC validates the operator and the contract before the service key is created.
  const { data, error } = await context.client.rpc("claim_manual_contract_delivery", { p_sale_id: saleId.data });
  if (error) redirect("/operador/contratos?erro=1");
  const [{ createSupabaseAdminClient }, { beginOperationalDelivery, finishOperationalDelivery }, { deliveryOutcome, sendCustomerMessageDelivery }] = await Promise.all([
    import("@/lib/supabase/admin"), import("@/lib/messages/operational"), import("@/lib/messages/delivery"),
  ]);
  const claim = ((data ?? []) as { delivery_id: string; delivery_token: string; payload: { name: string; phone: string | null; email: string | null; store_name: string; protocol: string } }[])[0];
  if (!claim) redirect("/operador/contratos?erro=pendente");
  const admin = createSupabaseAdminClient();
  if (!admin || !await beginOperationalDelivery(admin, claim)) redirect("/operador/contratos?erro=pendente");
  const person = claim.payload;
  const base = process.env.STORE_HOST ? `https://${process.env.STORE_HOST}` : "";
  const text = `Olá, ${person.name.split(" ")[0]}! O contrato da sua compra na ${person.store_name} (protocolo ${person.protocol}) está esperando o seu aceite:\n\n${base}/cliente\n\nEntre com o seu CPF e um código. Leva menos de um minuto.`;
  const sent = await sendCustomerMessageDelivery({ phone: person.phone, email: person.email, whatsappText: text, emailSubject: "Seu contrato está esperando o aceite", emailText: text, emailTitle: "Aceite o seu contrato", emailButton: "Abrir o app", idempotencyKey: `credmaispay-delivery-${claim.delivery_id}` });
  await finishOperationalDelivery(admin, claim, sent);
  revalidatePath("/operador/entregas");
  const outcome = deliveryOutcome(sent);
  redirect(`/operador/contratos?${outcome === "sent" ? "enviado=1" : outcome === "unknown" ? "erro=incerto" : "erro=canal"}`);
}
