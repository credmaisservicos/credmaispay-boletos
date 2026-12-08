"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { randomUUID } from "node:crypto";
import { redirect, unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { parseMoneyCents } from "@/lib/ui/money";
import { operatorCan } from "@/lib/operator/permissions";
import type { Preapproval } from "@/components/store/preapproval-badge";
import { performanceHref, readPerformanceFilters } from "@/lib/store/performance-filters";
import { storeCan } from "@/lib/store/permissions";
import { storeFormValues, type StoreFormState } from "@/lib/store/form-state";
import { sealDocument, sealQuery } from "@/lib/security/document-ref.mjs";
import { bureauHistoryHref, readBureauHistoryFilters } from "@/lib/bureau/store-filters";
import { contractPdfResponse, contractRejected, reconcileContractPdfAcceptance, reserveContractPdf } from "@/lib/contracts/pdf";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { cancelSaleCharges, releaseSaleCancellation } from "@/lib/bank/sale-cancellation";
import { issueEntryCharge, type EntryChargeResult } from "@/lib/bank/entry-charge";
import type { AuditedSaleContract } from "@/lib/contracts/template";

const field = (formData: FormData, key: string) => { const value = formData.get(key); return typeof value === "string" ? value.trim() : ""; };
const cents = parseMoneyCents;
/** Only relative paths of the user's own panel (never an external URL). */
const back = (formData: FormData, fallback: string) => { const value = field(formData, "back"); return /^\/(loja|operador)(\/[A-Za-z0-9_/?=&%.-]*)?$/.test(value) ? value : fallback; };

async function storeContext(adminOnly = false) {
  const context = await getAccessContext();
  const role = context?.membership?.role;
  if (!context?.membership?.active || !context.membership.store_id || !(role === "store_admin" || role === "store_staff")) redirect("/entrar");
  if (adminOnly && role !== "store_admin") redirect("/acesso-negado");
  return context;
}

// ---- 1. CPF lookup ---------------------------------------------------------------------------
export type CpfLookup = {
  cpf: string; known: boolean; customer_id: string | null; name: string | null; active_purchases: number; finished_purchases: number;
  open_cents: number; late_installments: number; max_days_late: number; paid_installments: number; pending_applications: number;
  restricted: boolean; limit_cents: number | null; preapproval?: Preapproval | null;
  /** Opaque, expiring reference to the CPF for links (the CPF itself never goes into a URL). */
  ref?: string | null;
};
export type CpfLookupState = { result?: CpfLookup; error?: string; cpf?: string };

export async function lookupCpf(_previous: CpfLookupState, formData: FormData): Promise<CpfLookupState> {
  const context = await storeContext();
  const cpf = field(formData, "cpf").replace(/\D/g, "");
  if (!storeCan(context.membership!, "clientes_ler") || !storeCan(context.membership!, "propostas_criar")) return { cpf, error: "Seu perfil não pode consultar clientes para uma nova proposta." };
  if (cpf.length !== 11) return { cpf, error: "Digite os 11 números do CPF." };
  const { data, error } = await context.client.rpc("store_cpf_lookup", { p_cpf: cpf });
  if (error || !data) return { cpf, error: "Não foi possível consultar agora. Tente de novo." };
  const result = data as CpfLookup & { error?: string };
  if (result.error === "invalid_cpf") return { cpf, error: "CPF inválido. Confira os números." };
  if (result.error === "too_many") return { cpf, error: "Muitas consultas em pouco tempo. Aguarde alguns minutos." };
  if (result.error || result.cpf !== cpf || typeof result.known !== "boolean") return { cpf, error: "A resposta não pôde ser conferida. Tente novamente." };
  // Offer only (shown as a badge); a failure here never hides the lookup result.
  const { data: preapproval } = await context.client.rpc("store_cpf_preapproval", { p_cpf: cpf });
  return { result: { ...result, preapproval: (preapproval as Preapproval | null) ?? null, ref: sealDocument(cpf) } };
}

/** History filters go by POST, so a searched CPF/CNPJ never lands in the URL (the page gets an opaque reference). */
export async function filterBureauHistory(formData: FormData) {
  const { membership } = await storeContext();
  if (!storeCan(membership!, "consultas_ler")) redirect("/loja?permissao=1");
  redirect(bureauHistoryHref(readBureauHistoryFilters(Object.fromEntries(["filtro", "documento", "tipo", "de", "ate", "cpf"].map((key) => [key, field(formData, key)])))));
}

// ---- 3. Saved products -------------------------------------------------------------------------
export async function toggleProduct(formData: FormData) {
  const context = await storeContext();
  if (!storeCan(context.membership!, "produtos_editar")) redirect("/acesso-negado");
  const id = z.uuid().safeParse(field(formData, "id"));
  if (!id.success) redirect("/loja/produtos?erro=1");
  const active = field(formData, "active") === "true";
  // One cent marks an item loaded without a price: it cannot go on sale before the store sets one.
  const { data, error } = await context.client.from("store_products").update({ active, updated_at: new Date().toISOString() }).eq("id", id.data)
    .gt("price_cents", active ? 1 : 0).select("id").maybeSingle();
  if (error) redirect("/loja/produtos?erro=1");
  if (!data) redirect(`/loja/produtos?erro=${active ? "sem-preco" : "1"}`);
  revalidatePath("/loja/produtos");
  redirect("/loja/produtos");
}

// ---- 6. Staff visibility ----------------------------------------------------------------------
export async function setStaffVisibility(formData: FormData) {
  const context = await storeContext(true);
  const { error } = await context.client.rpc("set_staff_visibility", { p_own_only: field(formData, "own_only") === "true" });
  if (error) redirect("/loja/equipe?erro=visibilidade");
  revalidatePath("/loja/equipe");
  redirect("/loja/equipe?visibilidade=1");
}

// ---- 2. Self-service forms received ------------------------------------------------------------
export async function setPreApplicationStatus(formData: FormData) {
  const context = await storeContext();
  const id = z.uuid().safeParse(field(formData, "id"));
  const status = field(formData, "status");
  const { fichasListHref, fichasListQuery, fichasReturnParam } = await import("@/lib/store/application-list-return");
  const filters = fichasListQuery(formData.get("voltarFichas"), sealQuery);
  if (!id.success || !["opened", "converted", "discarded"].includes(status)) redirect(fichasListHref(filters, "erro"));
  if (!storeCan(context.membership!, "propostas_complementar")
    && !(status !== "discarded" && storeCan(context.membership!, "propostas_criar"))) redirect("/acesso-negado");
  const { error } = await context.client.rpc("set_pre_application_status", { p_id: id.data, p_status: status });
  if (error) redirect(fichasListHref(filters, "erro"));
  revalidatePath("/loja/fichas");
  if (status === "opened") {
    const returnParam = fichasReturnParam(filters);
    redirect(`/loja/solicitacoes/nova?ficha=${id.data}${returnParam ? `&${returnParam}` : ""}`);
  }
  redirect(fichasListHref(filters));
}

export async function assignStorePreApplication(formData: FormData) {
  const context = await storeContext();
  const id = z.uuid().safeParse(field(formData, "id"));
  const assignee = z.uuid().safeParse(field(formData, "user_id"));
  const { fichasListHref, fichasListQuery } = await import("@/lib/store/application-list-return");
  const back = fichasListQuery(formData.get("voltarFichas"), sealQuery);
  if (!storeCan(context.membership!, "propostas_atribuir")) redirect("/acesso-negado");
  if (!id.success || !assignee.success) redirect(fichasListHref(back, "erro"));
  const { error } = await context.client.rpc("assign_store_pre_application", { p_id: id.data, p_user_id: assignee.data });
  if (error) redirect(fichasListHref(back, "erro"));
  revalidatePath("/loja/fichas");
  redirect(fichasListHref(back));
}

export async function bulkStorePreApplications(formData: FormData) {
  const context = await storeContext();
  const { fichasListHref, fichasListQuery } = await import("@/lib/store/application-list-return");
  const back = fichasListQuery(formData.get("voltarFichas"), sealQuery);
  const ids = z.array(z.uuid()).min(1).max(50).safeParse(formData.getAll("ids"));
  const action = field(formData, "operation");
  const assignee = z.uuid().safeParse(field(formData, "user_id"));
  if (!ids.success || new Set(ids.data).size !== ids.data.length || !["assign", "discard"].includes(action)) redirect(fichasListHref(back, "erro"));
  if (action === "assign") {
    if (!storeCan(context.membership!, "propostas_atribuir")) redirect("/acesso-negado");
    if (!assignee.success) redirect(fichasListHref(back, "erro"));
  } else {
    if (!storeCan(context.membership!, "propostas_complementar")) redirect("/acesso-negado");
    if (field(formData, "confirm") !== "yes") redirect(fichasListHref(back, "erro"));
  }
  const { data, error } = await context.client.rpc("bulk_store_pre_applications", { p_ids: ids.data, p_action: action, ...(action === "assign" && assignee.success ? { p_user_id: assignee.data } : {}) });
  if (error || data !== ids.data.length) redirect(fichasListHref(back, "erro"));
  revalidatePath("/loja/fichas");
  redirect(fichasListHref(back, action === "assign" ? "lote_atribuido" : "lote_descartado"));
}

// ---- 11. Cancellation / return request --------------------------------------------------------
export async function requestSaleCancellation(formData: FormData) {
  const context = await storeContext();
  if (!storeCan(context.membership!, "vendas_cancelar")) redirect("/acesso-negado");
  const saleId = z.uuid().safeParse(field(formData, "sale_id"));
  const path = back(formData, "/loja/solicitacoes");
  const kind = field(formData, "kind");
  // Standard reason (select) plus optional details; the free-text field of older pages still works.
  const choice = field(formData, "reason_choice"), note = field(formData, "reason_note").slice(0, 200);
  const reason = choice ? (note ? `${choice}: ${note}` : choice) : field(formData, "reason");
  if (!saleId.success || !["cancelamento", "devolucao"].includes(kind) || reason.length < 5 || reason.length > 280) redirect(`${path}${path.includes("?") ? "&" : "?"}erro=pedido-cancelamento`);
  const { error } = await context.client.rpc("request_sale_cancellation", { p_sale_id: saleId.data, p_kind: kind, p_reason: reason });
  if (error) redirect(`${path}${path.includes("?") ? "&" : "?"}erro=pedido-cancelamento`);
  revalidatePath(path.split("?")[0]);
  redirect(`${path}${path.includes("?") ? "&" : "?"}pedido=1`);
}

export async function decideSaleCancellation(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  if (!operatorCan(context.membership.operator_role, "finance")) redirect("/operador/cancelamentos?erro=permissao");
  const id = z.uuid().safeParse(field(formData, "id"));
  if (!id.success) redirect("/operador/cancelamentos?erro=1");
  const approve = field(formData, "approve") === "true";
  if (approve) {
    const { data: request, error: requestError } = await context.client.from("sale_cancellation_requests").select("sale_id,status").eq("id", id.data).maybeSingle();
    if (requestError || request?.status !== "pending" || !request.sale_id) redirect("/operador/cancelamentos?erro=1");
    const { data: blocker, error: blockerError } = await context.client.rpc("sale_cancel_blocker", { p_sale_id: request.sale_id });
    if (blockerError || blocker) redirect("/operador/cancelamentos?erro=nao-cancelavel");
    try { await cancelSaleCharges(request.sale_id, id.data); }
    catch { redirect("/operador/cancelamentos?erro=cobranca"); }
  }
  let error: { code: string; message: string } | null = null;
  try { ({ error } = await context.client.rpc("decide_sale_cancellation", { p_id: id.data, p_approve: approve, p_note: field(formData, "note").slice(0, 500) })); }
  catch { error = { code: "request_failed", message: "" }; }
  if (error && approve) {
    const { data: request } = await context.client.from("sale_cancellation_requests").select("sale_id").eq("id", id.data).maybeSingle();
    if (request?.sale_id) try { await releaseSaleCancellation(request.sale_id); } catch { /* reservation expires automatically */ }
  }
  if (error) redirect(`/operador/cancelamentos?erro=${error.code === "42501" ? "permissao" : error.code === "22023" && error.message.includes("sale_not_cancellable") ? "nao-cancelavel" : "1"}`);
  revalidatePath("/operador/cancelamentos");
  redirect("/operador/cancelamentos?decidido=1");
}

// ---- 12. Messages inside the application ------------------------------------------------------
export async function postApplicationMessage(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active) redirect("/entrar");
  const applicationId = z.uuid().safeParse(field(formData, "application_id"));
  const body = field(formData, "body");
  const operator = context.membership.role === "operator";
  const fallback = operator ? "/operador/fila" : "/loja/solicitacoes";
  const target = new URL(back(formData, fallback), "http://localhost");
  const detail = applicationId.success ? `/${operator ? "operador" : "loja"}/solicitacoes/${applicationId.data}` : null;
  if (target.pathname !== detail) redirect(`${fallback}?erro=mensagem`);
  const fail = () => {
    target.searchParams.set("erro", "mensagem");
    redirect(`${target.pathname}${target.search}#conversa`);
  };
  if (!applicationId.success || body.length < 1 || body.length > 2000) return fail();
  const { error } = await context.client.rpc("post_application_message", { p_application_id: applicationId.data, p_body: body });
  if (error) return fail();
  revalidatePath(target.pathname);
  target.searchParams.delete("erro");
  target.searchParams.set("mensagem", "1");
  redirect(`${target.pathname}${target.search}#conversa`);
}

// ---- 4. Contract accepted at the counter ------------------------------------------------------
export type CounterAcceptState = { ok?: boolean; message?: string; entryCharge?: EntryChargeResult };
const COUNTER_ERRORS: Record<string, string> = {
  identity_required: "O cliente precisa confirmar a identidade antes de assinar o contrato.",
  processing: "Estamos registrando o aceite. Aguarde alguns instantes e tente novamente.",
  consent_required: "O cliente precisa marcar que leu e concorda.",
  not_verified: "Confirme o código do cliente (enviado ao celular ou e-mail dele) antes do aceite no balcão.",
  name_mismatch: "O nome digitado não confere com o cadastro. O cliente deve digitar o nome completo.",
  text_changed: "O contrato foi atualizado. Recarregue a página e leia de novo.",
  already_accepted: "O contrato já foi aceito.", no_contract: "Esta venda não tem contrato pendente.", not_found: "Venda não encontrada.",
};

export async function counterAcceptContract(_previous: CounterAcceptState, formData: FormData): Promise<CounterAcceptState> {
  const context = await storeContext();
  if (!storeCan(context.membership!, "propostas_aceite")) return { message: "Seu perfil não pode registrar o aceite do contrato." };
  const saleId = z.uuid().safeParse(field(formData, "sale_id"));
  if (!saleId.success || formData.get("agree") !== "yes") return { message: "O cliente precisa marcar que leu e concorda." };
  const { data: contract, error: contractError } = await context.client
    .rpc("read_audited_sale_contract", { p_sale_id: saleId.data }).maybeSingle<AuditedSaleContract>();
  if (contractError || !contract) return { message: "Não foi possível localizar o contrato desta venda." };
  const accepted = async (): Promise<CounterAcceptState> => {
    const entryCharge = await issueEntryCharge(context.client, saleId.data, "customer_pix", true);
    revalidatePath("/loja/solicitacoes/[id]", "page");
    return { ok: true, entryCharge };
  };
  if (contract.status === "accepted") return accepted();
  if (contract.status !== "pending" || field(formData, "sha256") !== contract.body_sha256) return { message: COUNTER_ERRORS.text_changed };
  const admin = createSupabaseAdminClient();
  if (!admin) return { message: "Não foi possível salvar o PDF do contrato." };
  const reservation = await reserveContractPdf(admin, saleId.data, contract.body_sha256);
  if (reservation.status === "accepted") return accepted();
  if (reservation.status !== "ready") return { message: COUNTER_ERRORS[reservation.status] ?? "Não foi possível salvar o PDF do contrato." };
  try {
    const acceptedAt = new Date().toISOString();
    const acceptedName = field(formData, "full_name").slice(0, 180);
    const pdf = contractPdfResponse({ ...contract, status: "accepted", accepted_at: acceptedAt, accepted_name: acceptedName }, "contrato.pdf");
    const pdfSha256 = pdf.headers.get("X-Contract-PDF-SHA256");
    if (!pdfSha256) return { message: "Não foi possível conferir a integridade do PDF." };
    const pdfBytes = new Uint8Array(await pdf.arrayBuffer());
    const pdfPath = `${saleId.data}/${randomUUID()}.pdf`;
    const { error: uploadError } = await admin.storage.from("sale-contracts").upload(pdfPath, pdfBytes, { contentType: "application/pdf", upsert: false, metadata: { sha256: pdfSha256 } });
    if (uploadError) return { message: "Não foi possível salvar o PDF do contrato." };
    const requestHeaders = await headers();
    const ip = requestHeaders.get("cf-connecting-ip") ?? requestHeaders.get("x-real-ip") ?? requestHeaders.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
    const accept = () => context.client.rpc("store_counter_accept_contract_with_evidence", {
      p_sale_id: saleId.data, p_full_name: acceptedName, p_sha256: contract.body_sha256, p_accepted: true,
      p_accepted_at: acceptedAt, p_pdf_sha256: pdfSha256, p_pdf_path: pdfPath, p_ip: ip.slice(0, 100), p_user_agent: (requestHeaders.get("user-agent") ?? "").slice(0, 400),
    });
    const reconcile = (rejected = false) => reconcileContractPdfAcceptance(admin, saleId.data, pdfPath, () => admin.storage.from("sale-contracts").remove([pdfPath]), rejected);
    let result: Awaited<ReturnType<typeof accept>>;
    try { result = await accept(); }
    catch {
      const committed = await reconcile();
      if (committed) return accepted();
      return { message: "Não foi possível registrar o aceite agora." };
    }
    const { data, error } = result;
    if (error) {
      const committed = await reconcile();
      if (committed) return accepted();
      if (error.code === "P0I01") return { message: COUNTER_ERRORS.identity_required };
      return { message: "Não foi possível registrar o aceite agora." };
    }
    if (data !== "accepted") {
      if (await reconcile(contractRejected(data)) || data === "already_accepted") return accepted();
      return { message: COUNTER_ERRORS[String(data)] ?? "Não foi possível registrar o aceite." };
    }
    return accepted();
  } finally {
    await reservation.release();
  }
}

// ---- Goals (store admin) ----------------------------------------------------------------------
export async function saveGoal(_previous: StoreFormState, formData: FormData): Promise<StoreFormState> {
  const context = await storeContext(true);
  const values = storeFormValues(formData, ["target", "month", "user_id", "periodo", "q", "ordem", "pagina"]);
  const path = performanceHref(readPerformanceFilters({ periodo: field(formData, "periodo"), q: field(formData, "q"), ordem: field(formData, "ordem"), pagina: field(formData, "pagina") }));
  const resultPath = `${path}${path.includes("?") ? "&" : "?"}`;
  const target = cents(field(formData, "target"));
  const userId = z.uuid().safeParse(field(formData, "user_id"));
  if (formData.has("user_id") && !userId.success) return { message: "Não foi possível confirmar a pessoa nesta loja. Atualize a página.", values };
  try {
  if (userId.success) {
    const { data: member, error } = await context.client.rpc("store_reporting_team", { p_report: "performance" }).eq("user_id", userId.data).eq("active", true).maybeSingle();
    if (error || !member) return { message: "Não foi possível confirmar a pessoa nesta loja. Atualize a página.", values };
  }
  const now = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  const month = `${now.slice(0, 7)}-01`;
  if (field(formData, "month") !== month) return { message: "A competência mudou. Seus campos foram mantidos; atualize a página antes de definir a meta do novo mês.", values };
  if (!Number.isSafeInteger(target) || target <= 0) return { message: "Informe uma meta em reais maior que zero.", values };
  let existing = context.client.from("store_goals").select("id").eq("store_id", context.membership!.store_id).eq("month", month);
  existing = userId.success ? existing.eq("user_id", userId.data) : existing.is("user_id", null);
  const { data: found, error: lookupError } = await existing.maybeSingle();
  if (lookupError) return { message: "Não foi possível consultar a meta atual. Nenhuma alteração foi feita.", values };
  const { data: saved, error } = found
    ? await context.client.from("store_goals").update({ target_cents: target }).eq("store_id", context.membership!.store_id).eq("id", found.id).select("id").maybeSingle()
    : await context.client.from("store_goals").insert({ store_id: context.membership!.store_id, month, user_id: userId.success ? userId.data : null, target_cents: target, created_by: context.user.id }).select("id").single();
  if (error || !saved) return { message: "Não foi possível confirmar o salvamento. Confira a meta antes de tentar novamente.", values };
  } catch (error) { unstable_rethrow(error); return { message: "Não conseguimos confirmar o salvamento. Confira a meta antes de tentar novamente. O valor digitado foi mantido.", values }; }
  revalidatePath("/loja/desempenho");
  revalidatePath("/loja");
  redirect(`${resultPath}meta=1`);
}
