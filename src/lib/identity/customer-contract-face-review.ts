import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { logger } from "@/lib/logger";
import { CONTRACT_IDENTITY_BUCKET } from "@/lib/identity/contract-capture";
import { visionCompare } from "@/lib/vision/client";

/** Compare the already stored application document with the live face capture after the upload response. */
export async function reviewCustomerContractFace(admin: SupabaseClient, id: string) {
  const bucket = admin.storage.from(CONTRACT_IDENTITY_BUCKET);
  const get = async (name: string) => {
    const { data, error } = await bucket.download(`${id}/${name}`);
    return error || !data ? null : new Uint8Array(await data.arrayBuffer());
  };
  const [document, ...frames] = await Promise.all([get("document"), get("frame-0"), get("frame-1"), get("frame-2")]);
  const compare = document && frames.every((frame) => frame) ? await visionCompare(document, frames as Uint8Array[]) : null;
  const evidence = compare?.ok
    ? { match: compare.value.match.state, cosine: compare.value.match.cosine, quality: compare.value.quality.state,
      thresholds: compare.value.thresholds_version ?? null, engine: compare.value.engine }
    : { vision: compare && !compare.ok ? compare.reason : "evidence_unavailable" };
  const { error } = await admin.rpc("record_customer_contract_face_result", {
    p_id: id,
    p_face: compare?.ok ? compare.value.overall : "unavailable",
    p_spoof: compare?.ok ? compare.value.antispoof.state : "unavailable",
    p_evidence: evidence,
  });
  if (error) logger.warn({ capture: id, code: error.code }, "customer contract face review failed");
}
