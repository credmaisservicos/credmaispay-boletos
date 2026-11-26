import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { storeTermsEvidencePdf } from "@/lib/contracts/pdf";
import { emailFromText } from "@/lib/email/layout";
import { sendDeliveryEmail } from "@/lib/messages/delivery";
import type { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const storeTermsEvidenceSchema = z.object({
  document_version: z.string(), document_sha256: z.string(), rendered_body: z.string(), rendered_sha256: z.string(),
  commercial_annex: z.string(), commercial_annex_sha256: z.string(), accepted_at: z.string(), representative_name: z.string(),
  representative_cpf_masked: z.string(), representative_role: z.string(), authority_declaration: z.string(), ip: z.string(), aal: z.string(),
});
const copySchema = z.object({
  acceptance_id: z.uuid(), recipient: z.email(), evidence: storeTermsEvidenceSchema.nullable(),
  pdf_base64: z.string().nullable(), pdf_sha256: z.string().nullable(), may_email: z.boolean(),
});

export function readStoreTermsPdfCopy(base64: string, sha256: string) {
  const bytes = Buffer.from(base64, "base64");
  if (bytes.subarray(0, 5).toString("ascii") !== "%PDF-" || createHash("sha256").update(bytes).digest("hex") !== sha256) return null;
  return { bytes, sha256 };
}

/** Claims one job so signed copies cannot starve the notification cron. */
export async function deliverStoreTermsCopy(admin: NonNullable<ReturnType<typeof createSupabaseAdminClient>>) {
  const claim = randomUUID();
  const { data, error } = await admin.rpc("claim_store_terms_pdf_copy", { p_claim: claim });
  if (error) return "failed";
  if (data === null) return "empty";
  const parsed = copySchema.safeParse(data);
  if (!parsed.success) return "failed";
  const copy = parsed.data;
  const identity = { p_acceptance: copy.acceptance_id, p_claim: claim };
  const finish = async (outcome: "accepted" | "failed" | "unknown" | "skipped") => {
    const { data: recorded, error: finishError } = await admin.rpc("finish_store_terms_pdf_copy", { ...identity, p_outcome: outcome });
    return !finishError && recorded === true ? outcome : "failed";
  };

  let pdf;
  if (copy.pdf_base64 !== null) {
    pdf = copy.pdf_sha256 ? readStoreTermsPdfCopy(copy.pdf_base64, copy.pdf_sha256) : null;
    if (!pdf) return finish("failed");
  } else {
    pdf = copy.evidence && storeTermsEvidencePdf(copy.evidence);
    if (!pdf) return finish("failed");
    const { data: hash, error: saveError } = await admin.rpc("save_store_terms_pdf_copy", {
      ...identity, p_pdf_base64: Buffer.from(pdf.bytes).toString("base64"),
    });
    if (saveError || hash !== pdf.sha256) return finish("failed");
  }
  if (!copy.may_email) return finish("skipped");

  const subject = "Cópia do contrato de credenciamento";
  const result = await sendDeliveryEmail({
    to: [copy.recipient], subject,
    html: emailFromText("Segue em anexo a cópia do contrato aceito e das condições comerciais da sua unidade.", { title: subject }),
    idempotencyKey: `store-terms-pdf/${copy.acceptance_id}`,
    attachments: [{ filename: `contrato-loja-${copy.acceptance_id}.pdf`, content: Buffer.from(pdf.bytes).toString("base64") }],
  });
  return finish(result);
}
