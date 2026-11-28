import "server-only";
import { createHash, randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { textPdf } from "@/lib/pdf";
import { logger } from "@/lib/logger";

type Contract = { body: string; body_sha256: string; template_version: number; status: string; accepted_at: string | null; accepted_name?: string | null; accepted_pdf_sha256?: string | null };

const when = (value: string) => new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(value));

type PdfReservation = { status: "ready"; release: () => Promise<void> } | { status: "accepted" | "processing" | "text_changed" | "unavailable" };

export async function reserveContractPdf(admin: SupabaseClient, saleId: string, sha256: string): Promise<PdfReservation> {
  const id = randomUUID();
  try {
    const { data, error } = await admin.rpc("claim_contract_pdf", { p_sale_id: saleId, p_body_sha256: sha256, p_claim_id: id });
    if (error) return { status: "unavailable" };
    if (data === "accepted" || data === "processing" || data === "text_changed") return { status: data };
    if (data !== "ready") return { status: "unavailable" };
    return { status: "ready", async release() {
      try {
        const { error: releaseError } = await admin.rpc("release_contract_pdf", { p_sale_id: saleId, p_claim_id: id });
        if (releaseError) logger.warn({}, "Could not release contract PDF claim");
      } catch {
        logger.warn({}, "Could not release contract PDF claim");
      }
    } };
  } catch { return { status: "unavailable" }; }
}

/** Best-effort removal for an uploaded PDF whose acceptance transaction did not commit. */
export async function discardContractPdf(remove: () => Promise<{ error: unknown }>) {
  try {
    const { error } = await remove();
    if (error) logger.warn({}, "Could not remove unused contract PDF");
  } catch {
    logger.warn({}, "Could not remove unused contract PDF");
  }
}

// Every result the *_accept_contract_with_* RPCs return before their update: the PDF path was never stored.
const CONTRACT_REJECTIONS = new Set(["consent_required", "invalid_evidence", "invalid_link", "invalid_session", "no_contract", "already_accepted",
  "recent_auth_required", "text_changed", "name_mismatch", "not_found", "not_verified"]);

/** True only for an explicit business rejection; errors, exceptions and unknown or missing results may still commit. */
export function contractRejected(result: unknown) {
  return typeof result === "string" && CONTRACT_REJECTIONS.has(result);
}

/**
 * Report whether the acceptance committed with this PDF. The PDF is removed only when the RPC explicitly
 * rejected (`rejected`) and the read-back confirms it unused; after an error the pending write may still commit.
 */
// shortcut: a PDF kept after an ambiguous failure stays in the private bucket; add a sweep of unreferenced sale-contracts objects if they accumulate.
export async function reconcileContractPdfAcceptance(admin: SupabaseClient | null, saleId: string, path: string, remove: () => Promise<{ error: unknown }>, rejected = false) {
  if (!admin) return null;
  try {
    const { data, error } = await admin.from("sale_contracts").select("status, accepted_pdf_path").eq("sale_id", saleId).maybeSingle();
    if (error) {
      logger.warn({ code: error.code ?? "unknown" }, "Could not reconcile contract PDF acceptance");
      return null;
    }
    if (data?.status === "accepted" && data.accepted_pdf_path === path) return true;
    if (rejected) await discardContractPdf(remove);
    return false;
  } catch {
    logger.warn({}, "Could not reconcile contract PDF acceptance");
    return null;
  }
}

function renderContractPdf(contract: Contract) {
  const acceptance = contract.status === "accepted" && contract.accepted_at
    ? `\n\nACEITE ELETRÔNICO\nAceito em ${when(contract.accepted_at)}${contract.accepted_name ? ` por ${contract.accepted_name}` : ""}.\nVersão do modelo: ${contract.template_version}. Código de integridade do texto (SHA-256): ${contract.body_sha256}.`
    : `\n\nSITUAÇÃO: aguardando aceite do cliente pelo link da compra.\nCódigo de integridade do texto (SHA-256): ${contract.body_sha256}.`;
  return textPdf({ title: "Termo de aceite do crediário", body: contract.body + acceptance, footer: `CredMaisPay · SHA-256 ${contract.body_sha256.slice(0, 16)}…`, layout: "contract" });
}

/** Load the immutable PDF from the private bucket; callers authorize the linked contract first. */
export async function loadAcceptedContractPdf(path: string, admin = createSupabaseAdminClient()) {
  if (!admin) return null;
  const { data, error } = await admin.storage.from("sale-contracts").download(path);
  return error || !data ? null : new Uint8Array(await data.arrayBuffer());
}

/** Load the private storage location by sale after the caller has authorized and audited access. */
export async function loadAcceptedContractPdfBySale(saleId: string) {
  const admin = createSupabaseAdminClient();
  if (!admin) return null;
  const { data, error } = await admin.from("sale_contracts").select("accepted_pdf_path").eq("sale_id", saleId).maybeSingle();
  return !error && data?.accepted_pdf_path ? loadAcceptedContractPdf(data.accepted_pdf_path, admin) : null;
}

/** Return the original accepted bytes only when their digest matches the immutable database record. */
export function contractPdfResponse(contract: Contract, filename: string, acceptedPdfBytes?: Uint8Array) {
  if (contract.status === "accepted" && contract.accepted_pdf_sha256 && !acceptedPdfBytes) {
    return new Response("Não foi possível localizar o PDF original do contrato.", { status: 500, headers: { "Cache-Control": "private, no-store" } });
  }
  const pdf = acceptedPdfBytes ?? renderContractPdf(contract);
  const digest = createHash("sha256").update(pdf).digest("hex");
  if (contract.status === "accepted" && contract.accepted_pdf_sha256 && digest !== contract.accepted_pdf_sha256) {
    return new Response("Não foi possível conferir a integridade do contrato.", { status: 500, headers: { "Cache-Control": "private, no-store" } });
  }
  const body = new ArrayBuffer(pdf.byteLength);
  new Uint8Array(body).set(pdf);
  return new Response(body, {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "private, no-store", "X-Contract-PDF-SHA256": digest },
  });
}

export type StoreTermsEvidence = {
  document_version: string; document_sha256: string; rendered_body: string; rendered_sha256: string;
  commercial_annex: string; commercial_annex_sha256: string; accepted_at: string; representative_name: string;
  representative_cpf_masked: string; representative_role: string; authority_declaration: string; ip: string; aal: string;
};

export function storeTermsEvidencePdf(evidence: StoreTermsEvidence) {
  const sha = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
  if (sha(evidence.rendered_body) !== evidence.rendered_sha256 || sha(evidence.commercial_annex) !== evidence.commercial_annex_sha256) return null;
  const body = [evidence.rendered_body, evidence.commercial_annex,
    `ACEITE ELETRÔNICO\nVersão ${evidence.document_version}, aceita em ${when(evidence.accepted_at)} por ${evidence.representative_name}.\n` +
    `CPF ${evidence.representative_cpf_masked} · ${evidence.representative_role}\n${evidence.authority_declaration}\n` +
    `Confirmação por WhatsApp e e-mail. IP ${evidence.ip} · Sessão ${evidence.aal}.\n` +
    `SHA-256 do documento base: ${evidence.document_sha256}\nSHA-256 do texto aceito: ${evidence.rendered_sha256}\n` +
    `SHA-256 do Anexo I: ${evidence.commercial_annex_sha256}`,
  ].join("\n\n");
  const bytes = textPdf({ title: "Contrato de credenciamento", body, footer: `CredMaisPay · SHA-256 ${evidence.rendered_sha256.slice(0, 16)}…`, layout: "contract" });
  return { bytes, sha256: sha(bytes) };
}
