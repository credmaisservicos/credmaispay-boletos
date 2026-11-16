import { NextResponse } from "next/server";
import { BodyTooLargeError, readBoundedFormData } from "@/lib/http/bounded-body";
import { logger } from "@/lib/logger";
import { CAPTURE_LIMITS, CAPTURE_TOKEN_PATTERN, hashCaptureToken, isCaptureImage } from "@/lib/identity/capture";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { visionCompare } from "@/lib/vision/client";

const BUCKET = "application-documents";
const noStore = { "Cache-Control": "no-store" };
const reply = (status: number, code: string) => NextResponse.json({ error: code }, { status, headers: noStore });

/**
 * The customer's own capture, bound to one proposal by a single-use token. The frames are compared with the identity
 * document by the local worker and discarded: only numbers are stored. The verdict is computed and written here, on the
 * server; nothing the browser sends can approve, and the customer is never told the result.
 */
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!CAPTURE_TOKEN_PATTERN.test(token)) return reply(404, "closed");
  const admin = createSupabaseAdminClient();
  if (!admin) return reply(503, "unavailable");

  let form: FormData;
  try { form = await readBoundedFormData(request, CAPTURE_LIMITS.maxRequestBytes); }
  catch (error) { return error instanceof BodyTooLargeError ? reply(413, "bad_images") : reply(400, "bad_images"); }
  const frames = form.getAll("frame");
  const consent = form.get("consent") === "yes";

  // Claim first: the token is single use and bound to the proposal; a refused claim costs nothing.
  const { data: claim } = await admin.rpc("claim_identity_capture", { p_token_hash: hashCaptureToken(token), p_consent: consent });
  const claimed = claim as { error?: string; id?: string; application_id?: string; store_id?: string; document_id?: string; document_path?: string } | null;
  if (!claimed?.id || !claimed.document_path || !claimed.application_id || !claimed.store_id) {
    const code = claimed?.error ?? "closed";
    return reply(code === "consent_required" ? 400 : code === "no_document" ? 409 : 410, code);
  }
  const id = claimed.id;
  const release = (status: number, code: string) => admin.rpc("release_identity_capture", { p_id: id }).then(() => reply(status, code));
  const fail = async (reason: string, status: number, code: string) => {
    const { error } = await admin.rpc("finish_identity_capture", { p_id: id, p_status: "inconclusive", p_result: { reason }, p_provider_ref: "vision-local" });
    if (error) return release(503, "unavailable");
    return reply(status, code);
  };

  const blobs: Uint8Array[] = [];
  for (const frame of frames) {
    if (!(frame instanceof File) || frame.size < 1 || frame.size > CAPTURE_LIMITS.maxFrameBytes) return release(400, "bad_images");
    const bytes = new Uint8Array(await frame.arrayBuffer());
    if (!isCaptureImage(bytes)) return release(400, "bad_images");
    blobs.push(bytes);
  }
  if (blobs.length < CAPTURE_LIMITS.minFrames || blobs.length > CAPTURE_LIMITS.maxFrames) return release(400, "bad_images");

  const { error: auditError } = await admin.from("audit_events").insert({
    store_id: claimed.store_id, application_id: claimed.application_id, actor_id: null, event_type: "document.identity_compare",
    details: { document_id: claimed.document_id, check_id: id, purpose: "identity_compare" },
  });
  if (auditError) return release(503, "unavailable");
  const { data: blob } = await admin.storage.from(BUCKET).download(claimed.document_path);
  if (!blob) return release(503, "unavailable");

  const result = await visionCompare(new Uint8Array(await blob.arrayBuffer()), blobs);
  if (!result.ok) {
    logger.warn({ check: id, reason: result.reason }, "identity comparison failed");
    if (result.reason === "ocupado") return release(503, "busy");
    if (result.reason === "recusado" || result.reason === "resposta_invalida") return fail(result.reason, 422, "inconclusive");
    return release(503, "unavailable");
  }
  const { overall, match, quality, antispoof, engine, ms } = result.value;
  const { error } = await admin.rpc("finish_identity_capture", {
    p_id: id, p_status: overall, p_result: { match, quality, antispoof, engine, ms, frames: blobs.length }, p_provider_ref: engine,
  });
  if (error) {
    logger.warn({ check: id, code: error.code }, "identity capture finalization failed");
    return release(503, "unavailable");
  }
  return NextResponse.json({ ok: true }, { headers: noStore });
}
