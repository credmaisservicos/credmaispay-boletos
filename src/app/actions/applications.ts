"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { operatorCan } from "@/lib/operator/permissions";
import { storeCan } from "@/lib/store/permissions";
import { getAccessContext } from "@/lib/auth/access";
import { requireFreshMfa } from "@/lib/auth/step-up";
import { findOrInviteUser } from "@/lib/auth/invite";
import { deleteStoreSignupDocument } from "@/lib/store/signup-document";
import { pushDecision, pushNewApplication } from "@/lib/push/send";
import { calculateInstallmentTerms, PAYMENT_FREQUENCIES } from "@/lib/billing/payment-terms";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { addDays } from "@/lib/ui/dates";
import { todayInBrazil } from "@/lib/ui/labels";
import { parseMoneyCents as moneyToCents } from "@/lib/ui/money";
import { operatorReturnTo } from "@/lib/ui/return-path";
import { queueReturnHref } from "@/app/operador/queue-context";
import { applicationListQuery, applicationReturnParam } from "@/lib/store/application-list-return";
import { validCpf } from "@/lib/validation/cpf";
import { parseBuyerCompany } from "@/lib/billing/buyer-company";
import { calculateCommissionChoice } from "@/app/loja/simulador/sale-comparison.mjs";
import { shareSaleLinks } from "./ux-wave";

const percentToBps = (value: string) => {
  const match = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(value.trim());
  if (!match) return Number.NaN;
  const whole = Number(match[1]);
  const fraction = Number((match[2] ?? "").padEnd(2, "0"));
  return whole < 100 || (whole === 100 && fraction === 0) ? whole * 100 + fraction : Number.NaN;
};

const draftSchema = z.object({
  request_key: z.uuid(),
  full_name: z.string().trim().min(2).max(180),
  cpf: z.string().transform((value) => value.replace(/\D/g, "")).refine(validCpf, "Informe um CPF válido."),
  birth_date: z.iso.date("Informe a data de nascimento.").refine((value) => value >= "1900-01-01" && value < todayInBrazil(), "Informe uma data de nascimento válida."),
  phone: z.string().transform((value) => value.replace(/\D/g, "")).refine((value) => value.length === 10 || value.length === 11, "Informe um telefone com DDD."),
  email: z.email(),
  postal_code: z.string().transform((value) => value.replace(/\D/g, "")).refine((value) => value.length === 8, "Informe o CEP com 8 dígitos."),
  address_line: z.string().trim().min(2).max(180),
  address_number: z.string().trim().min(1).max(30),
  address_complement: z.string().trim().max(100),
  neighborhood: z.string().trim().min(2).max(100),
  city: z.string().trim().min(2).max(100),
  state: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, "Informe uma UF válida."),
  occupation: z.string().trim().max(120),
  monthly_income: z.string().transform((value) => value ? moneyToCents(value) : null)
    .refine((value) => value === null || (Number.isFinite(value) && value >= 0), "Confira a renda mensal."),
  proposed_sale_amount: z.string().transform(moneyToCents).refine((value) => Number.isFinite(value) && value > 0, "Informe o valor da venda."),
  proposed_entry: z.string().transform((value) => value ? moneyToCents(value) : 0).refine((value) => Number.isFinite(value) && value >= 0, "Confira o valor da entrada."),
  proposed_installment_count: z.string().transform(Number).refine((value) => Number.isInteger(value) && value >= 1 && value <= 48, "Escolha de 1 a 48 parcelas."),
  proposed_payment_frequency: z.enum(PAYMENT_FREQUENCIES),
  proposed_first_due_on: z.iso.date("Informe o vencimento da primeira parcela.").refine((value) => value >= todayInBrazil(), "O primeiro vencimento precisa ser hoje ou depois."),
  sale_description: z.string().trim().max(240),
  customer_waiting: z.string().transform((input) => input === "yes"),
  consent: z.string().refine((input) => input === "yes", "Confirme que o cliente autorizou o uso dos dados para análise."),
});

function value(formData: FormData, key: string) {
  const item = formData.get(key);
  return typeof item === "string" ? item : "";
}

const EXPENSE_FIELDS = ["moradia", "alimentacao", "servicos", "transporte", "saude", "educacao", "pensao", "cartoes", "emprestimos", "outros"] as const;

/** Monthly expenses declared by the store (optional, blank = none). Saved apart from the proposal; the database replaces them as a whole. */
async function saveDeclaredExpenses(client: NonNullable<Awaited<ReturnType<typeof getAccessContext>>>["client"], applicationId: string, formData: FormData | null) {
  const items: { category: string; monthly_cents: number }[] = [];
  for (const category of EXPENSE_FIELDS) {
    const raw = formData ? value(formData, `exp_${category}`).trim() : "";
    if (!raw) continue;
    const cents = moneyToCents(raw);
    if (!Number.isFinite(cents) || cents < 0 || cents > 100_000_000) return "Confira os valores das despesas mensais.";
    if (cents > 0) items.push({ category, monthly_cents: cents });
  }
  const { error } = await client.rpc("save_declared_expenses", { p_application_id: applicationId, p_items: items });
  return error ? "Não foi possível salvar as despesas mensais. Tente novamente." : null;
}

export type DraftActionResult = {
  ok: boolean;
  message?: string;
  applicationId?: string;
  storeId?: string;
  alreadySubmitted?: boolean;
};

export async function createDraftApplication(formData: FormData): Promise<DraftActionResult> {
  const context = await getAccessContext();
  if (!context?.membership?.active || !["store_admin", "store_staff"].includes(context.membership.role) || !context.membership.store_id) {
    return { ok: false, message: "Entre com uma conta ativa da loja para continuar." };
  }
  if (!storeCan(context.membership, "propostas_ler") || !storeCan(context.membership, "clientes_ler")) {
    return { ok: false, message: "Para preencher uma solicitação, peça acesso à leitura de fichas e de clientes." };
  }

  const parsed = draftSchema.safeParse(Object.fromEntries([
    "request_key", "full_name", "cpf", "birth_date", "phone", "email", "postal_code",
    "address_line", "address_number", "address_complement", "neighborhood", "city", "state",
    "occupation", "monthly_income", "proposed_sale_amount", "proposed_entry",
    "proposed_installment_count", "proposed_payment_frequency", "proposed_first_due_on",
    "sale_description", "customer_waiting", "consent",
  ].map((key) => [key, value(formData, key)])));
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Confira os dados informados." };

  const client = context.client;
  const storeId = context.membership.store_id;
  const fields = parsed.data;
  const company = parseBuyerCompany({
    buyer_type: value(formData, "buyer_type"),
    buyer_cnpj: value(formData, "buyer_cnpj"),
    buyer_legal_name: value(formData, "buyer_legal_name"),
    buyer_address: value(formData, "buyer_address"),
  });
  if (!company.ok) return { ok: false, message: company.message };
  const { data: previous, error: previousError } = await client.from("applications")
    .select("id, status, buyer_company, proposed_cash_price_cents, proposed_commission_rate_bps")
    .eq("store_id", storeId)
    .eq("request_key", fields.request_key)
    .maybeSingle();
  if (previousError) return { ok: false, message: "Não foi possível abrir a solicitação. Tente novamente." };
  if (previous?.status === "submitted") {
    return { ok: true, applicationId: previous.id, storeId, alreadySubmitted: true };
  }
  if (previous && !["draft", "needs_information"].includes(previous.status)) {
    return { ok: false, message: "Esta solicitação já foi analisada. Atualize a página para iniciar outra." };
  }
  if (!storeCan(context.membership, previous?.status === "needs_information" ? "propostas_complementar" : "propostas_criar")
    && !(previous?.status === "draft" && storeCan(context.membership, "propostas_complementar"))) {
    return { ok: false, message: "Seu perfil não pode salvar esta solicitação." };
  }
  const price = fields.proposed_sale_amount;
  const passCommission = value(formData, "include_commission") === "yes";
  const savedCommission = previous?.proposed_cash_price_cents != null;
  if (previous?.status === "needs_information" && (savedCommission !== passCommission || (savedCommission && previous.proposed_cash_price_cents !== price))) {
    return { ok: false, message: "O preço e a comissão de uma solicitação já enviada precisam ser preservados. Para mudar, envie uma nova solicitação." };
  }
  if (fields.proposed_entry >= price) return { ok: false, message: "A entrada precisa ser menor que o preço do produto." };
  let pricedAmount = price;
  if (passCommission) {
    const rateInput = value(formData, "quoted_commission_bps");
    if (!/^\d{1,5}$/.test(rateInput)) return { ok: false, message: "Confira a comissão desta venda e tente novamente." };
    const requestedBps = Number(rateInput);
    let commissionBps = previous?.proposed_cash_price_cents === price ? previous.proposed_commission_rate_bps : null;
    if (commissionBps == null) {
      const [availability, fees] = await Promise.all([
        client.rpc("store_commission_in_price_available"),
        client.rpc("store_effective_fees").maybeSingle<{ commission_rate_bps: number | null }>(),
      ]);
      if (availability.error || availability.data !== true || fees.error || !fees.data) {
        return { ok: false, message: "Incluir a comissão no preço está indisponível para esta unidade." };
      }
      commissionBps = fees.data.commission_rate_bps;
    }
    const pricing = commissionBps != null && requestedBps === commissionBps ? calculateCommissionChoice(price, commissionBps, true) : null;
    if (!pricing || pricing.commissionCents <= 0) return { ok: false, message: "A comissão ou o preço mudou. Atualize a página e confira a oferta antes de enviar." };
    pricedAmount = pricing.customerPriceCents;
  }
  const { data: rates, error: ratesError } = await client.from("platform_settings")
    .select("default_addon_rate_bps, default_weekly_rate_bps, default_fortnightly_rate_bps")
    .eq("singleton", true).maybeSingle();
  if (ratesError || !rates) return { ok: false, message: "Não foi possível carregar as taxas. Atualize a página e tente novamente." };
  const rateByFrequency = { monthly: rates.default_addon_rate_bps, weekly: rates.default_weekly_rate_bps, fortnightly: rates.default_fortnightly_rate_bps };
  const proposedTerms = calculateInstallmentTerms({ saleAmountCents: pricedAmount, entryCents: fields.proposed_entry,
    count: fields.proposed_installment_count, rateBps: rateByFrequency[fields.proposed_payment_frequency] });
  const previousCompany = previous?.buyer_company ?? null;
  const companyChanged = previousCompany?.cnpj !== company.value?.cnpj
    || previousCompany?.legal_name !== company.value?.legal_name
    || previousCompany?.address !== company.value?.address;
  if (previous?.status === "needs_information" && companyChanged) {
    return { ok: false, message: "A empresa compradora de uma solicitação já enviada não pode ser trocada. Cancele esta e envie uma nova solicitação." };
  }
  if (company.value && companyChanged) {
    const { data: store, error } = await client.from("stores").select("segment").eq("id", storeId).maybeSingle();
    if (error || !store) return { ok: false, message: "Não foi possível conferir o segmento da loja. Tente novamente." };
    if (store.segment !== "pneus") return { ok: false, message: "A ficha para empresa compradora está disponível para lojas de pneus." };
  }

  const customerValues = {
    full_name: fields.full_name,
    cpf: fields.cpf,
    birth_date: fields.birth_date,
    phone: fields.phone,
    email: fields.email,
    postal_code: fields.postal_code,
    address_line: fields.address_line,
    address_number: fields.address_number,
    address_complement: fields.address_complement || null,
    neighborhood: fields.neighborhood,
    city: fields.city,
    state: fields.state,
    ...(!company.value ? { occupation: fields.occupation || null, monthly_income_cents: fields.monthly_income } : {}),
    updated_at: new Date().toISOString(),
  };

  let customerId: string;
  const { data: existingCustomer, error: lookupError } = await client.from("customers")
    .select("id").eq("store_id", storeId).eq("cpf", fields.cpf).maybeSingle();
  if (lookupError) return { ok: false, message: "Não foi possível conferir o cadastro do cliente." };

  if (existingCustomer) {
    customerId = existingCustomer.id;
    // The CPF identifies the customer and is not updatable (column privilege): never send it here.
    const { cpf: _cpf, ...updatable } = customerValues;
    void _cpf;
    const { error } = await client.from("customers").update(updatable).eq("id", customerId);
    if (error) return { ok: false, message: error.code === "55001" ? "Este contato já foi verificado. O cliente deve alterá-lo em Segurança no aplicativo ou solicitar recuperação ao administrador." : error.code === "55000" ? "Este cliente tem uma solicitação em análise ou aprovada. Os dados dele não podem ser alterados até a decisão ou a venda." : "Não foi possível atualizar os dados deste cliente." };
  } else {
    const { data: createdCustomer, error } = await client.from("customers")
      .insert({ ...customerValues, store_id: storeId, created_by: context.user.id })
      .select("id").single();
    if (error || !createdCustomer) {
      return { ok: false, message: error?.code === "55001" ? "Use o contato já verificado deste cliente. Para alterá-lo, o cliente deve acessar Segurança no aplicativo ou solicitar recuperação ao administrador." : error?.code === "23505" ? "Este CPF já está cadastrado nesta loja. Atualize a página e tente novamente." : "Não foi possível cadastrar o cliente." };
    }
    customerId = createdCustomer.id;
  }

  // Product sold (optional). Composite foreign keys in the database refuse a product of another store
  // or a variant of another product.
  const productId = z.uuid().safeParse(value(formData, "product_id"));
  const variantId = z.uuid().safeParse(value(formData, "variant_id"));
  const applicationValues = {
    customer_id: customerId,
    buyer_company: company.value,
    product_id: productId.success ? productId.data : null,
    variant_id: productId.success && variantId.success ? variantId.data : null,
    proposed_sale_amount_cents: pricedAmount,
    proposed_cash_price_cents: passCommission ? price : null,
    proposed_entry_cents: fields.proposed_entry,
    proposed_installment_count: fields.proposed_installment_count,
    proposed_installment_cents: proposedTerms.installmentCents,
    proposed_payment_frequency: fields.proposed_payment_frequency,
    proposed_first_due_on: fields.proposed_first_due_on,
    sale_description: fields.sale_description || null,
    customer_waiting: fields.customer_waiting,
    consent_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  if (previous) {
    const { error } = await client.from("applications").update(applicationValues).eq("id", previous.id);
    if (error) return { ok: false, message: error.code === "P0C01" ? "O preço ou a comissão mudou. Atualize a página e confira os valores."
      : error.code === "55000" ? "O CPF de uma solicitação já enviada não pode ser trocado. Cancele esta e envie uma nova solicitação." : "Não foi possível atualizar a proposta. Tente novamente." };
    const expensesError = await saveDeclaredExpenses(client, previous.id, company.value ? null : formData);
    return expensesError ? { ok: false, message: expensesError } : { ok: true, applicationId: previous.id, storeId };
  }

  const { data: application, error } = await client.from("applications")
    .insert({ ...applicationValues, store_id: storeId, request_key: fields.request_key, created_by: context.user.id }).select("id").single();
  if (error || !application) {
    return { ok: false, message: error?.code === "P0C01" ? "O preço ou a comissão mudou. Atualize a página e confira os valores."
      : error?.code === "23505" ? "Esta solicitação já foi iniciada. Atualize a página e continue." : "Não foi possível iniciar a solicitação." };
  }
  const expensesError = await saveDeclaredExpenses(client, application.id, company.value ? null : formData);
  return expensesError ? { ok: false, message: expensesError } : { ok: true, applicationId: application.id, storeId };
}

const documentSchema = z.object({
  document_type: z.enum(["identity", "address", "bank_statement", "payslip", "other_income"]),
  file_name: z.string().min(1).max(180),
  mime_type: z.enum(["application/pdf", "image/jpeg", "image/png"]),
  file_size_bytes: z.number().int().min(1).max(20 * 1024 * 1024),
  object_path: z.string().min(1).max(500),
  statement_month: z.string().nullable(),
  additional_statement_months: z.array(z.iso.date()).max(2).optional(),
});
const MAX_IDENTITY_BYTES = 15 * 1024 * 1024;

export async function submitDraftApplication(applicationId: string, documents: unknown): Promise<{ ok: boolean; message?: string }> {
  const context = await getAccessContext();
  if (!context?.membership?.active || !["store_admin", "store_staff"].includes(context.membership.role) || !context.membership.store_id) {
    return { ok: false, message: "Sua sessão expirou. Entre novamente para enviar." };
  }
  const idResult = z.uuid().safeParse(applicationId);
  const documentsResult = z.array(documentSchema).max(7).safeParse(documents);
  if (!idResult.success || !documentsResult.success) return { ok: false, message: "Os documentos enviados não passaram na validação. Revise os arquivos e tente novamente." };

  const prefix = `${context.membership.store_id}/${applicationId}/`;
  const sessionPrefix = `${context.membership.store_id}/sessions/`;
  if (documentsResult.data.some((document) => !document.object_path.startsWith(prefix) && !document.object_path.startsWith(sessionPrefix))) {
    return { ok: false, message: "Um documento não pertence a esta solicitação." };
  }

  const { data: application, error: applicationError } = await context.client.from("applications")
    .select("id, status, buyer_company").eq("id", applicationId).eq("store_id", context.membership.store_id).maybeSingle();
  if (applicationError) return { ok: false, message: "Não foi possível conferir a solicitação. Tente novamente." };
  if (application?.status === "submitted") return { ok: true };
  if (!application || !["draft", "needs_information"].includes(application.status)) {
    return { ok: false, message: "A solicitação não está disponível para envio." };
  }
  if (!storeCan(context.membership, "propostas_complementar")
    && !(application.status === "draft" && storeCan(context.membership, "propostas_criar"))) {
    return { ok: false, message: "Seu perfil não pode enviar esta solicitação." };
  }
  if (documentsResult.data.some((document) => document.document_type === "identity" && document.file_size_bytes > MAX_IDENTITY_BYTES)) {
    return { ok: false, message: "O documento de identidade deve ter no máximo 15 MiB para a validação facial. Reduza o arquivo e tente novamente." };
  }

  // First submission: the full set. Resubmission: only the replaced groups, each one complete;
  // the database keeps the other active documents and checks the final set.
  const list = documentsResult.data;
  const count = (types: string[]) => list.filter((document) => types.includes(document.document_type)).length;
  const statements = list.filter((document) => document.document_type === "bank_statement");
  const months = statements.flatMap((document) => [document.statement_month, ...(document.additional_statement_months ?? [])]);
  const statementsOk = months.length === 3 && new Set(months).size === 3
    && months.every((month) => /^\d{4}-(0[1-9]|1[0-2])-01$/.test(month ?? ""));
  if (list.some((document) => document.additional_statement_months?.length
    && (document.document_type !== "bank_statement" || document.mime_type !== "application/pdf"))) {
    return { ok: false, message: "Use um PDF para anexar mais de um mês no mesmo arquivo." };
  }
  if (application.buyer_company && application.status === "draft" && count(["other_income"]) !== 1) {
    return { ok: false, message: "Anexe o documento que comprova os poderes do representante da empresa." };
  }
  const valid = application.status === "draft"
    ? count(["identity"]) === 1 && count(["address"]) === 1 && statementsOk && count(["payslip", "other_income"]) >= 1
    : count(["identity"]) <= 1 && count(["address"]) <= 1 && (statements.length === 0 || statementsOk) && count(["payslip", "other_income"]) <= 2;
  if (!valid) {
    return { ok: false, message: application.status === "draft"
      ? application.buyer_company
        ? "Envie a identificação do representante, o comprovante de endereço e os extratos da empresa de três meses diferentes."
        : "Envie uma identificação, comprovante de endereço, extratos de três meses diferentes e um comprovante de renda."
      : "Revise os documentos: para trocar os extratos, envie os três meses diferentes." };
  }

  // Photos taken on the phone (QR code) are copied into the application folder. The session file is
  // read with the store session first (RLS proves it belongs to this store); only then the server copies.
  const fromPhone = documentsResult.data.filter((document) => document.object_path.startsWith(sessionPrefix));
  if (fromPhone.length) {
    const { data: known, error: knownError } = await context.client.from("upload_session_files").select("object_path").in("object_path", fromPhone.map((document) => document.object_path));
    if (knownError) return { ok: false, message: "Não foi possível conferir as fotos do celular. Tente novamente." };
    if ((known ?? []).length !== new Set(fromPhone.map((document) => document.object_path)).size) return { ok: false, message: "Uma foto do celular não foi encontrada. Tire de novo." };
    const admin = createSupabaseAdminClient();
    if (!admin) return { ok: false, message: "O envio pelo celular não está disponível agora." };
    for (const document of fromPhone) {
      const target = `${prefix}${crypto.randomUUID()}.${document.mime_type === "application/pdf" ? "pdf" : document.mime_type === "image/png" ? "png" : "jpg"}`;
      const { error: copyError } = await admin.storage.from("application-documents").copy(document.object_path, target);
      if (copyError) return { ok: false, message: "Não foi possível usar uma foto do celular. Tente de novo." };
      document.object_path = target;
    }
  }


  const { error } = await context.client.rpc("submit_application", {
    p_application_id: applicationId,
    p_documents: documentsResult.data,
  });
  if (error) {
    if (error.code === "55000" && error.message === "store terms acceptance required") {
      return { ok: false, message: "O responsável da unidade precisa aceitar o contrato vigente em Minha conta › Contratos da loja." };
    }
    const { data: refreshed } = await context.client.from("applications")
      .select("status").eq("id", applicationId).maybeSingle();
    if (refreshed?.status === "submitted") return { ok: true };
    return { ok: false, message: "Não foi possível concluir o envio. Confira os extratos e tente novamente." };
  }
  // Web Push to the credit operators after the response (never blocks or fails the submission).
  after(() => pushNewApplication(applicationId).catch(() => undefined));
  revalidatePath("/loja");
  revalidatePath("/operador/fila");
  return { ok: true };
}

export async function startApplicationReview(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  const id = z.uuid().safeParse(value(formData, "application_id"));
  if (!id.success) redirect("/operador/fila");
  const { error } = await context.client.rpc("start_application_review", { p_application_id: id.data });
  if (error && error.code !== "22023") redirect(`/operador/solicitacoes/${id.data}?erro=analise`);
  revalidatePath("/operador/fila");
  redirect(value(formData, "mode") === "analise" ? `/operador/analise?id=${id.data}` : `/operador/solicitacoes/${id.data}`);
}

export type DecisionResult = { message?: string };

export async function reviewApplication(_previous: DecisionResult, formData: FormData): Promise<DecisionResult> {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") return { message: "Acesso de operador necessário." };

  const id = z.uuid().safeParse(value(formData, "application_id"));
  const action = z.enum(["approved", "rejected", "needs_information"]).safeParse(value(formData, "action"));
  const reason = value(formData, "reason").trim();
  if (!id.success || !action.success) return { message: "Solicitação ou decisão inválida." };
  if (action.data !== "approved" && reason.length < 3) return { message: "Explique o motivo em pelo menos 3 caracteres." };
  if (reason.length > 500) return { message: "O motivo deve ter no máximo 500 caracteres." };

  let saleAmount: number | null = null;
  let entry: number | null = null;
  let installmentCount: number | null = null;
  let addonRateBps: number | null = null;
  let validUntil: string | null = null;
  if (action.data === "approved") {
    const saleParsed = z.string().transform(moneyToCents).refine((amount) => Number.isFinite(amount) && amount > 0).safeParse(value(formData, "approved_sale_amount"));
    const entryParsed = z.string().transform((amount) => amount ? moneyToCents(amount) : 0).refine((amount) => Number.isFinite(amount) && amount >= 0).safeParse(value(formData, "approved_entry"));
    const countParsed = z.string().transform(Number).refine((count) => Number.isInteger(count) && count >= 1 && count <= 48).safeParse(value(formData, "approved_installment_count"));
    const rateParsed = z.string().transform(percentToBps).refine((rate) => Number.isInteger(rate) && rate >= 0 && rate <= 10000).safeParse(value(formData, "approved_addon_percent"));
    const expiryParsed = z.iso.date().safeParse(value(formData, "valid_until"));
    if (!saleParsed.success || !entryParsed.success || !countParsed.success || !rateParsed.success || !expiryParsed.success) {
      return { message: "Informe condições aprovadas válidas e a data de validade." };
    }
    if (entryParsed.data >= saleParsed.data) return { message: "A entrada precisa ser menor que o valor aprovado." };
    saleAmount = saleParsed.data;
    entry = entryParsed.data;
    installmentCount = countParsed.data;
    addonRateBps = rateParsed.data;
    validUntil = expiryParsed.data;
  }

  const requested = action.data === "needs_information"
    ? [...new Set(formData.getAll("requested_documents").filter((item): item is string => typeof item === "string" && ["identity", "address", "bank_statement", "income", "other"].includes(item)))]
    : [];
  if (action.data === "needs_information" && requested.length === 0) {
    return { message: "Selecione pelo menos um documento que a loja precisa enviar." };
  }

  // One step: a decision on a request still in the queue takes it first (already in review: nothing changes).
  // Errors here are left to review_application, which refuses a request taken by someone else.
  await context.client.rpc("start_application_review", { p_application_id: id.data });
  const companyApproval = action.data === "approved" && value(formData, "company_representative_verified") === "yes";
  const { error } = await context.client.rpc(companyApproval ? "review_company_application" : "review_application", {
    p_application_id: id.data,
    p_action: action.data,
    p_reason: reason || null,
    p_approved_sale_amount_cents: saleAmount,
    p_approved_entry_cents: entry,
    p_approved_installment_count: installmentCount,
    p_approved_addon_rate_bps: addonRateBps,
    p_valid_until: validUntil,
    p_requested_documents: requested,
  });
  if (error) return { message: error.message.includes("company authority document required") ? "Peça à loja o documento que autoriza o representante a assinar pela empresa."
    : error.message.includes("company representative must be verified") ? "Confirme os poderes do representante antes de aprovar esta empresa."
    : error.code === "P0L01" ? "O valor ultrapassa o limite do CPF. Informe a justificativa no campo de observação e tente novamente."
    : error.code === "P0C01" ? "Confira a entrada e preserve o preço da oferta que inclui a comissão. Para mudar o preço, peça nova solicitação à loja."
    : error.code === "22023" ? "A solicitação mudou de status. Atualize a página e confira a fila."
    : error.message.includes("assigned to another operator") ? "Outra pessoa da equipe assumiu esta solicitação. Só ela (ou um administrador) pode decidir."
    : error.message.includes("parcelas_acima_do_limite") ? `Parcelas acima do limite desta loja (${/no máximo (\d+)/.exec(error.message)?.[1] ?? ""}x). Diminua a quantidade.` : "Não foi possível salvar a decisão." };
  // Web Push to the store after the response (never blocks the decision).
  const decided = id.data, decision = action.data;
  after(() => pushDecision(decided, decision).catch(() => undefined));
  revalidatePath("/operador/fila");
  revalidatePath(`/operador/solicitacoes/${id.data}`);
  revalidatePath("/loja");
  revalidatePath(`/loja/solicitacoes/${id.data}`);
  const queueReturn = value(formData, "queue_return");
  const queueContext = queueReturn ? `&queue_return=${encodeURIComponent(queueReturnHref(queueReturn))}` : "";
  redirect(value(formData, "mode") === "analise" ? `/operador/analise?feito=${id.data}${queueContext}` : `/operador/solicitacoes/${id.data}?decidida=1${queueContext}`);
}

export async function completeSale(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || !["store_admin", "store_staff"].includes(context.membership.role) || !storeCan(context.membership, "vendas_concluir")) redirect("/acesso-negado");
  const id = z.uuid().safeParse(value(formData, "application_id"));
  if (!id.success) redirect("/loja/solicitacoes");
  const returnParam = applicationReturnParam(applicationListQuery(formData.get("voltar")));
  const detailPath = `/loja/solicitacoes/${id.data}`;
  const resultHref = (query: string, sale = false) => `${detailPath}${sale ? "/venda" : ""}?${query}${returnParam ? `&${returnParam}` : ""}`;
  if (!context.membership.store_id) redirect(resultHref("erro=venda"));
  const { data: application, error: applicationError } = await context.client.from("applications")
    .select("proposed_first_due_on").eq("id", id.data).eq("store_id", context.membership.store_id).maybeSingle();
  if (applicationError || !application) redirect(resultHref("erro=venda"));
  const today = todayInBrazil();
  const lastDue = addDays(today, 90);
  const proposed = application.proposed_first_due_on;
  const firstDue = z.iso.date().safeParse(proposed >= today && proposed <= lastDue ? proposed : value(formData, "first_due_on"));
  if (!firstDue.success || firstDue.data < today || firstDue.data > lastDue) redirect(resultHref("erro=vencimento", true));
  const { data: completedSaleId, error } = await context.client.rpc("complete_sale", {
    p_application_id: id.data,
    p_first_due_on: firstDue.data,
  });
  let saleId = completedSaleId;
  if (error) {
    if (error.code === "P0D02") redirect(resultHref("erro=conta-recebimento", true));
    if (error.message.includes("sale contract required") || error.message.includes("business contract template incompatible")
      || error.message.includes("customer price contract template incomplete")) redirect(resultHref("erro=contrato"));
    // A retry after a committed sale may receive a stale-status error; confirm the result with this store session.
    const { data: existingSale, error: readError } = await context.client.from("sales").select("id, status").eq("application_id", id.data).maybeSingle();
    if (!readError && existingSale?.status === "active") {
      const { data: contract, error: contractError } = await context.client.from("sale_contracts").select("id").eq("sale_id", existingSale.id).neq("status", "cancelled").maybeSingle();
      if (!contractError && !contract) redirect(resultHref("erro=contrato"));
      if (contractError) redirect(resultHref("erro=venda"));
      saleId = existingSale.id;
    } else {
      redirect(resultHref("erro=venda"));
    }
  }
  if (saleId && storeCan(context.membership, "propostas_aceite") && storeCan(context.membership, "documentos_ler")) {
    const linkRequest = new FormData();
    linkRequest.set("sale_id", saleId);
    linkRequest.set("send", "qr");
    // A failed or concurrent link request leaves the confirmed sale available for manual sharing.
    await shareSaleLinks({}, linkRequest).catch(() => undefined);
  }
  revalidatePath("/loja");
  redirect(`${resultHref("venda=1", true)}#contrato`);
}

export async function retryNotification(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  const id = z.uuid().safeParse(value(formData, "job_id"));
  if (!id.success) redirect("/operador/cobrancas/lembretes?erro=notificacao");
  const { error } = await context.client.rpc("retry_notification_job", { p_job_id: id.data });
  if (error) redirect("/operador/cobrancas/lembretes?erro=notificacao");
  revalidatePath("/operador/cobrancas/lembretes");
  redirect("/operador/cobrancas/lembretes?reagendado=1");
}

export async function registerInstallmentBoleto(formData: FormData) {
  const context = await getAccessContext();
  // Billing is done only by CredMaisPay (the operator); stores do not register boletos.
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  // Return only to a known operator page; never trust an arbitrary URL.
  const requested = value(formData, "return_to");
  const back = (flag: string) => operatorReturnTo(requested, "/operador/cobrancas", flag);
  const id = z.uuid().safeParse(value(formData, "installment_id"));
  const url = z.url().refine((input) => {
    try { return new URL(input).protocol === "https:"; } catch { return false; }
  }).safeParse(value(formData, "boleto_url"));
  const line = value(formData, "digitable_line").trim();
  if (!id.success || !url.success || line.length > 120) redirect(back("erro=boleto").href);
  const { error } = await context.client.rpc("register_installment_boleto", {
    p_installment_id: id.data,
    p_boleto_url: url.data,
    p_digitable_line: line || null,
  });
  if (error) redirect(back("erro=boleto").href);
  revalidatePath(back("boleto=1").path);
  redirect(back("boleto=1").href);
}

export type StoreContactState = { message?: string; fieldErrors?: Record<string, string>; values?: Record<string, string> };

const PROFILE_FIELD_MESSAGES: Record<string, string> = {
  phone: "Até 30 caracteres.",
  email: "Informe um e-mail válido.",
};

export async function saveStoreContacts(_previous: StoreContactState, formData: FormData): Promise<StoreContactState> {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "store_admin" || !context.membership.store_id) redirect("/acesso-negado");
  const values = { phone: value(formData, "phone"), email: value(formData, "email").trim().toLowerCase() };
  const contact = z.object({
    phone: z.string().trim().max(30),
    email: z.union([z.email().max(254), z.literal("")]),
  }).safeParse(values);
  if (!contact.success) {
    const fieldErrors = Object.fromEntries(contact.error.issues.map((issue) => [String(issue.path[0]), PROFILE_FIELD_MESSAGES[String(issue.path[0])] ?? "Confira este campo."]));
    return { message: "Confira os campos destacados.", fieldErrors, values };
  }

  const { error } = await context.client.rpc("update_store_contacts", {
    p_phone: contact.data.phone,
    p_email: contact.data.email,
  });
  if (error) return { message: "Não foi possível salvar os contatos. Tente novamente.", values };

  revalidatePath("/loja/perfil");
  revalidatePath("/crediario/carnes/[saleId]", "page");
  redirect("/loja/perfil?salvo=1");
}

export async function saveDefaultAddonRate(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  if (!operatorCan(context.membership!.operator_role, "admin")) redirect("/acesso-negado");
  const rateSchema = z.string().transform(percentToBps).refine((input) => Number.isInteger(input) && input >= 0 && input <= 10000);
  const monthly = rateSchema.safeParse(value(formData, "monthly_percent"));
  const weekly = rateSchema.safeParse(value(formData, "weekly_percent"));
  const fortnightly = rateSchema.safeParse(value(formData, "fortnightly_percent"));
  if (!monthly.success || !weekly.success || !fortnightly.success) redirect("/operador/configuracoes/taxas?erro=taxa");
  await requireFreshMfa(context.client, "/operador/configuracoes/taxas");
  const { data, error } = await context.client.rpc("set_default_payment_rates", {
    p_monthly_rate_bps: monthly.data,
    p_weekly_rate_bps: weekly.data,
    p_fortnightly_rate_bps: fortnightly.data,
  });
  if (error) redirect("/operador/configuracoes/taxas?erro=taxa");
  if (data === "awaiting_second") redirect("/operador/financeiro/aprovacoes?resultado=solicitada");
  revalidatePath("/operador/configuracoes", "layout");
  revalidatePath("/operador/fila");
  redirect("/operador/configuracoes/taxas?salvo=1");
}

export async function createStore(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  const name = z.string().trim().min(2).max(120).safeParse(value(formData, "name"));
  const rawSlug = value(formData, "slug").trim();
  const slug = rawSlug || (name.success ? name.data.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") : "");
  if (!name.success || !/^[a-z0-9-]{2,120}$/.test(slug)) redirect("/operador/lojas?erro=cadastro");
  const { data, error } = await context.client.rpc("create_store", { p_name: name.data, p_slug: slug });
  if (error || !data) redirect("/operador/lojas?erro=cadastro");
  revalidatePath("/operador/lojas");
  redirect(`/operador/lojas/${data}?criada=1`);
}

export async function inviteStoreMember(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  // Checked before the admin key creates or invites anyone.
  if (!operatorCan(context.membership.operator_role, "admin")) redirect("/acesso-negado");
  const storeId = z.uuid().safeParse(value(formData, "store_id"));
  const email = z.email().safeParse(value(formData, "email").trim().toLowerCase());
  const role = z.enum(["store_admin", "store_staff"]).safeParse(value(formData, "role"));
  if (!storeId.success || !email.success || !role.success) redirect("/operador/lojas?erro=convite");
  const { data: mfaRequired, error: mfaError } = await context.client.rpc("operator_mfa_required");
  if (mfaError || mfaRequired === true) redirect("/operador/conta?erro=mfa");
  const admin = createSupabaseAdminClient();
  if (!admin) redirect(`/operador/lojas/${storeId.data}?erro=configuracao`);

  const invited = await findOrInviteUser(admin, email.data);
  if (!invited.ok) redirect(`/operador/lojas/${storeId.data}?erro=${invited.reason === "email" ? "email" : "convite"}`);
  const invitedUserId = invited.userId;
  if (invited.existing) {
    const { data: membership } = await context.client.from("user_memberships").select("store_id, role").eq("user_id", invitedUserId).maybeSingle();
    if (membership && (membership.role === "operator" || membership.store_id !== storeId.data)) {
      redirect(`/operador/lojas/${storeId.data}?erro=outra-loja`);
    }
  }

  const { error } = await context.client.rpc("assign_store_membership", {
    p_user_id: invitedUserId,
    p_store_id: storeId.data,
    p_role: role.data,
  });
  if (error) redirect(`/operador/lojas/${storeId.data}?erro=${error.code === "23505" ? "outra-loja" : "convite"}`);
  revalidatePath(`/operador/lojas/${storeId.data}`);
  revalidatePath("/operador/lojas");
  redirect(`/operador/lojas/${storeId.data}?convite=1`);
}

export async function setStoreMemberActive(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  const storeId = z.uuid().safeParse(value(formData, "store_id"));
  const userId = z.uuid().safeParse(value(formData, "user_id"));
  const active = value(formData, "active") === "true";
  if (!storeId.success || !userId.success) redirect("/operador/lojas?erro=usuario");
  const { error } = await context.client.rpc("set_store_membership_active", { p_user_id: userId.data, p_active: active });
  if (error) redirect(`/operador/lojas/${storeId.data}?erro=usuario`);
  revalidatePath(`/operador/lojas/${storeId.data}`);
  revalidatePath("/loja");
  redirect(`/operador/lojas/${storeId.data}?usuario=atualizado`);
}

export async function setStoreActive(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator"
    || !operatorCan(context.membership.operator_role, "admin")) redirect("/acesso-negado");
  const storeId = z.uuid().safeParse(value(formData, "store_id"));
  const active = value(formData, "active") === "true";
  if (!storeId.success) redirect("/operador/lojas?erro=loja");
  // Suspending needs a reason (5 to 300 characters) that goes to the store history; reactivating may carry one.
  const reason = value(formData, "reason").trim();
  if (reason.length > 300 || (!active && reason.length < 5)) redirect(`/operador/lojas/${storeId.data}?erro=motivo-status`);
  let { error } = reason ? await context.client.rpc("set_store_active_reason", { p_store_id: storeId.data, p_active: active, p_reason: reason }) : { error: null };
  // Before the migration that adds set_store_active_reason, the status still changes (without the reason in the history).
  if (!reason || error?.code === "PGRST202" || error?.code === "42883") ({ error } = await context.client.rpc("set_store_active", { p_store_id: storeId.data, p_active: active }));
  if (error) redirect(`/operador/lojas/${storeId.data}?erro=loja`);
  let documentCleanupFailed = false;
  if (!active) {
    const { data: signup, error: signupError } = await context.client.from("store_signup_requests")
      .select("id, data").eq("store_id", storeId.data).eq("status", "approved")
      .order("reviewed_at", { ascending: false }).limit(1).maybeSingle();
    if (signupError) documentCleanupFailed = true;
    const objectPath = (signup?.data as { cnpj_card_object_path?: unknown } | null)?.cnpj_card_object_path;
    if (signup && typeof objectPath === "string") {
      if (!(await deleteStoreSignupDocument(objectPath))) documentCleanupFailed = true;
      else {
        const { error: clearError } = await context.client.rpc("clear_store_signup_cnpj_card", {
          p_request_id: signup.id, p_object_path: objectPath,
        });
        if (clearError) documentCleanupFailed = true;
      }
    }
  }
  revalidatePath(`/operador/lojas/${storeId.data}`);
  revalidatePath("/operador/lojas");
  redirect(`/operador/lojas/${storeId.data}?loja=atualizada${documentCleanupFailed ? "&erro=documento" : ""}`);
}
