import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { publicOrigin } from "@/lib/public-origin";
import { sendCustomerMessage } from "@/lib/messages/welcome";
import { parseMoneyCents } from "@/lib/ui/money";
import { BodyTooLargeError, readBoundedJson } from "@/lib/http/bounded-body";
import { parseBuyerCompany } from "@/lib/billing/buyer-company";
import { checkCustomerRequestOrigin, checkFichaConfirmationPhone } from "@/lib/customer/request-origin";
import { turnstileFailure } from "@/lib/security/turnstile";
import { calendarBirthDate } from "@/lib/validation/customer-birth-date";

const MAX_BODY_BYTES = 64 * 1024;

const optional = (max: number) => z.string().trim().max(max).optional().or(z.literal(""));
const schema = z.object({
  full_name: z.string().trim().min(5).max(180).refine((value) => value.includes(" ") && !/[:/@]|www\./i.test(value)),
  cpf: z.string().regex(/^\d{3}\.?\d{3}\.?\d{3}-?\d{2}$/),
  birth_date: calendarBirthDate.or(z.literal("")).optional(),
  phone: z.string().transform((value) => value.replace(/\D/g, "")).refine((value) => value.length >= 10 && value.length <= 11),
  email: z.email().max(254).trim().toLowerCase().optional().or(z.literal("")),
  postal_code: optional(12), address_line: optional(180), address_number: optional(30), address_complement: optional(100),
  neighborhood: optional(100), city: optional(100), state: z.string().regex(/^[A-Za-z]{2}$/).optional().or(z.literal("")),
  occupation: optional(120), monthly_income: optional(20), product: optional(200), amount: optional(20), preferred_visit: optional(60), source: optional(40),
  referral: optional(20),
  buyer_type: optional(16), buyer_cnpj: optional(18), buyer_legal_name: optional(180), buyer_address: optional(300),
  submission_token: z.string().regex(/^[A-Za-z0-9_-]{43}$/).optional(),
  challenge: z.string().max(2048).optional(),
  consent: z.literal(true),
});
const toCents = (value?: string, allowZero = false) => {
  if (!value) return "";
  const cents = parseMoneyCents(value);
  return Number.isSafeInteger(cents) && cents >= (allowZero ? 0 : 1) ? String(cents) : "";
};

/**
 * Self-service form from the store's public page (no login). The database checks the store, the CPF
 * and the rate limits; the browser token makes retries recover the same upload link, and only its hash
 * is stored. Admin key: AGENTS.md exception for this route.
 */
export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!/^[a-z0-9-]{2,80}$/.test(slug)) return NextResponse.json({ error: "store_not_found" }, { status: 404 });
  let body: unknown;
  try { body = await readBoundedJson(request, MAX_BODY_BYTES); }
  catch (error) {
    if (error instanceof BodyTooLargeError) return NextResponse.json({ error: "too_large" }, { status: 413 });
    return NextResponse.json({ error: "invalid" }, { status: 400 });
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "invalid", fields: [...new Set(parsed.error.issues.map((issue) => String(issue.path[0])))] }, { status: 400 });
  const company = parseBuyerCompany(parsed.data);
  if (!company.ok) return NextResponse.json({ error: "invalid", fields: [company.field] }, { status: 400 });
  const invalidMoneyFields = [
    ...(parsed.data.monthly_income && (!Number.isSafeInteger(parseMoneyCents(parsed.data.monthly_income)) || parseMoneyCents(parsed.data.monthly_income) < 0) ? ["monthly_income"] : []),
    ...(parsed.data.amount && (!Number.isSafeInteger(parseMoneyCents(parsed.data.amount)) || parseMoneyCents(parsed.data.amount) < 1) ? ["amount"] : []),
  ];
  if (invalidMoneyFields.length) return NextResponse.json({ error: "invalid_money", fields: invalidMoneyFields }, { status: 400 });
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ error: "unavailable" }, { status: 503 });
  const limit = await checkCustomerRequestOrigin(admin, request, "ficha");
  if (limit !== "ok") return limit === "too_many"
    ? NextResponse.json({ error: "origin_too_many" }, { status: 429 })
    : NextResponse.json({ error: "unavailable" }, { status: 503 });
  const data = parsed.data;
  const challenge = await turnstileFailure(data.challenge, "ficha");
  if (challenge) return challenge;
  const token = data.submission_token ?? randomBytes(32).toString("base64url");
  const { data: result, error } = await admin.rpc("submit_pre_application", {
    p_slug: slug,
    p_token_hash: createHash("sha256").update(token).digest("hex"),
    p_data: {
      full_name: data.full_name.replace(/\s+/g, " ").trim(), cpf: data.cpf.replace(/\D/g, ""), birth_date: data.birth_date ?? "", phone: data.phone, email: data.email ?? "",
      postal_code: (data.postal_code ?? "").replace(/\D/g, ""), address_line: data.address_line ?? "", address_number: data.address_number ?? "",
      address_complement: data.address_complement ?? "", neighborhood: data.neighborhood ?? "", city: data.city ?? "",
      state: (data.state ?? "").toUpperCase(), occupation: company.value ? "" : data.occupation ?? "", monthly_income_cents: company.value ? "" : toCents(data.monthly_income, true),
      product: data.product ?? "", amount_cents: toCents(data.amount), source: (data.source ?? "").toLowerCase(),
      preferred_visit: data.preferred_visit ?? "", referral: (data.referral ?? "").toUpperCase(),
      ...(company.value ? { buyer_company: company.value } : {}),
    },
  });
  if (error) return NextResponse.json({ error: "unavailable" }, { status: 503 });
  const outcome = result as { id?: string; error?: string; store_name?: string };
  if (outcome.error === "invalid_postal_code") return NextResponse.json({ error: "invalid", fields: ["postal_code"] }, { status: 400 });
  if (outcome.error) return NextResponse.json({ error: outcome.error }, { status: outcome.error === "too_many" ? 429 : outcome.error === "submission_conflict" ? 409 : 400 });
  if (outcome.id) await admin.rpc("set_pre_application_extras", { p_id: outcome.id, p_source: data.source ?? "", p_visit: data.preferred_visit ?? "" });
  // Optional "Indique e ganhe" code: the database ignores unknown codes, self-referral and existing customers.
  if (outcome.id && /^[A-Za-z2-9]{8}$/.test(data.referral ?? "")) await admin.rpc("record_referral", { p_pre_application_id: outcome.id, p_code: data.referral! });
  // Automatic confirmation to the customer (WhatsApp when connected, e-mail when given).
  const first = data.full_name.split(" ")[0];
  const uploadUrl = `${publicOrigin(request)}/enviar/${token}${company.value ? "?empresa=1" : ""}`;
  const reply = `Olá, ${first}! Recebemos sua ficha para comprar no crediário da ${outcome.store_name ?? "loja"}. Se ainda não mandou, envie as fotos dos documentos por aqui (o link vale 3 dias): ${uploadUrl} A loja vai entrar em contato. Se não foi você, ignore e não envie documentos. CredMaisPay`;
  // Automated tests use names ending in "QA": never message them.
  if (!/\bQA$/.test(data.full_name) && await checkFichaConfirmationPhone(admin, data.phone) === "ok") {
    await sendCustomerMessage({ phone: data.phone, email: data.email || null, whatsappText: reply, emailSubject: "Recebemos sua ficha", emailText: reply, emailTitle: "Ficha recebida", emailTone: "good", idempotencyKey: `credmaispay-ficha-${outcome.id}` }).catch(() => undefined);
  }
  return NextResponse.json({ ok: true, upload_url: uploadUrl }, { headers: { "Cache-Control": "no-store" } });
}
