import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { CONTRACT_IDENTITY_ARTIFACTS, CONTRACT_IDENTITY_BUCKET } from "@/lib/identity/contract-capture";
import { readDocumentCpf } from "@/lib/identity/contract-document-ocr";
import { visionCompare } from "@/lib/vision/client";

type AutoInput = { cpf: string; front_sha256: string; back_sha256: string | null; has_back: boolean };

/**
 * Automatic check of a contract identity capture the client sent under consent 4: face against the document photo
 * (vision worker) and the CPF printed on the document (assisted reading). The database approves only a verified face
 * without spoof signal and the signer's own CPF; any other result stays in the analyst queue.
 */
export async function autoReviewContractIdentity(admin: SupabaseClient, id: string): Promise<"approved" | "pending" | "closed" | "skipped"> {
  const { data, error } = await admin.rpc("contract_identity_auto_input", { p_id: id });
  if (error || !data) return "skipped";
  const input = data as AutoInput;
  const bucket = admin.storage.from(CONTRACT_IDENTITY_BUCKET);
  const download = async (name: string) => {
    const { data: file, error: downloadError } = await bucket.download(`${id}/${name}`);
    return downloadError || !file ? null : file;
  };
  const [front, back, ...frames] = await Promise.all([download("document"), input.has_back ? download("document-back") : null,
    download("frame-0"), download("frame-1"), download("frame-2")]);
  if (!front || (input.has_back && !back) || frames.some((frame) => !frame)) return "skipped";

  const bytes = async (file: Blob) => new Uint8Array(await file.arrayBuffer());
  const pages = [{ data: front, sha256: input.front_sha256 }, ...(back && input.back_sha256 ? [{ data: back, sha256: input.back_sha256 }] : [])];
  const [compare, cpf] = await Promise.all([
    visionCompare(await bytes(front), await Promise.all(frames.map((frame) => bytes(frame!)))),
    readDocumentCpf(pages, input.cpf),
  ]);
  const evidence = compare.ok
    ? { match: compare.value.match.state, cosine: compare.value.match.cosine, quality: compare.value.quality.state,
      thresholds: compare.value.thresholds_version ?? null, engine: compare.value.engine }
    : { vision: compare.reason };
  const { data: result, error: recordError } = await admin.rpc("record_contract_identity_auto_review", {
    p_id: id, p_face: compare.ok ? compare.value.overall : "unavailable", p_spoof: compare.ok ? compare.value.antispoof.state : "unavailable",
    p_cpf: cpf.status, p_evidence: evidence,
  });
  if (recordError) return "skipped";
  // Same retention as a manual approval: the images are removed once the decision is recorded.
  if (result === "approved") await bucket.remove(CONTRACT_IDENTITY_ARTIFACTS.map((file) => `${id}/${file}`)).catch(() => null);
  return result === "approved" || result === "pending" || result === "closed" ? result : "skipped";
}
