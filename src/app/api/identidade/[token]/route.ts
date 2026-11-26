import { NextResponse } from "next/server";
import { BodyTooLargeError, readBoundedFormData } from "@/lib/http/bounded-body";
import { logger } from "@/lib/logger";
import { CAPTURE_LIMITS, CAPTURE_TOKEN_PATTERN, hashCaptureToken, isCaptureImage } from "@/lib/identity/capture";
import { identityContractHref } from "@/lib/identity/continuation";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { checkCustomerRequestOrigin } from "@/lib/customer/request-origin";
import { VISION_COMPARE_TIMEOUT_MS, visionCompare } from "@/lib/vision/client";

const BUCKET = "application-documents";
const CAPTURE_LEASE_MS = VISION_COMPARE_TIMEOUT_MS + 30_000;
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

  const originLimit = await checkCustomerRequestOrigin(admin, request, "identity_capture");
  if (originLimit !== "ok") return reply(originLimit === "too_many" ? 429 : 503, originLimit);
  const tokenHash = hashCaptureToken(token);
  const readState = async () => {
    const { data, error } = await admin.rpc("identity_capture_info", { p_token_hash: tokenHash });
    return error ? "unavailable" : (data as { state?: "open" | "processing" | "closed" } | null)?.state;
  };
  const state = await readState();
  if (state === "unavailable") return reply(503, "unavailable");
  if (state === "processing") return reply(409, "busy");
  if (state !== "open") return reply(410, "closed");

  let form: FormData;
  try { form = await readBoundedFormData(request, CAPTURE_LIMITS.maxRequestBytes); }
  catch (error) { return error instanceof BodyTooLargeError ? reply(413, "bad_images") : reply(400, "bad_images"); }
  const frames = form.getAll("frame");
  const consent = form.get("consent") === "yes";
  const source = form.get("capture_source");
  const captureSource = source === "camera" || source === "upload" ? source : "unknown";

  // Claim first: the token is single use and bound to the proposal; a refused claim costs nothing.
  let claimResult;
  try {
    claimResult = await admin.rpc("claim_identity_capture", { p_token_hash: tokenHash, p_consent: consent, p_lease_ms: CAPTURE_LEASE_MS });
  } catch (error) {
    logger.warn({ code: typeof error === "object" && error && "code" in error ? String(error.code) : "unknown" }, "identity capture claim failed");
    return reply(503, "unavailable");
  }
  const { data: claim, error: claimError } = claimResult;
  if (claimError) {
    logger.warn({ code: claimError.code }, "identity capture claim failed");
    return reply(503, "unavailable");
  }
  const claimed = claim as { error?: string; id?: string; attempts?: number; application_id?: string; store_id?: string; document_id?: string; document_path?: string } | null;
  if (!claimed?.id || !Number.isInteger(claimed.attempts) || !claimed.document_path || !claimed.application_id || !claimed.store_id) {
    if (claimed?.error === "closed") {
      // Another request can claim the link between the preflight and this claim.
      const latest = await readState();
      if (latest === "unavailable") return reply(503, "unavailable");
      if (latest === "processing" || latest === "open") return reply(409, "busy");
    }
    const code = claimed?.error ?? "closed";
    return reply(code === "consent_required" ? 400 : code === "no_document" ? 409 : 410, code);
  }
  const id = claimed.id;
  const attempt = claimed.attempts;
  const release = async (status: number, code: string) => {
    try {
      const { error } = await admin.rpc("release_identity_capture", { p_id: id, p_attempt: attempt });
      if (error) logger.warn({ code: error.code }, "identity capture release failed");
    } catch (error) {
      logger.warn({ code: typeof error === "object" && error && "code" in error ? String(error.code) : "unknown" }, "identity capture release failed");
    }
    return reply(status, code);
  };
  const finish = async (status: string, result: Record<string, unknown>, providerRef: string) => {
    try {
      const { error } = await admin.rpc("finish_identity_capture", { p_id: id, p_attempt: attempt, p_status: status, p_result: { ...result, capture_source: captureSource }, p_provider_ref: providerRef });
      return error;
    } catch (error) {
      return { code: typeof error === "object" && error && "code" in error ? String(error.code) : "unknown" };
    }
  };
  const fail = async (reason: string, status: number, code: string) => {
    const error = await finish("inconclusive", { reason }, "vision-local");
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

  let leaseResult;
  try {
    leaseResult = await admin.rpc("renew_identity_capture_lease", { p_id: id, p_attempt: attempt, p_lease_ms: CAPTURE_LEASE_MS });
  } catch (error) {
    logger.warn({ code: typeof error === "object" && error && "code" in error ? String(error.code) : "unknown" }, "identity capture lease renewal failed");
    return release(503, "unavailable");
  }
  const { data: renewed, error: leaseError } = leaseResult;
  if (leaseError) {
    logger.warn({ code: leaseError.code }, "identity capture lease renewal failed");
    return release(503, "unavailable");
  }
  if (renewed !== true) return release(503, "unavailable");

  const result = await visionCompare(new Uint8Array(await blob.arrayBuffer()), blobs);
  if (!result.ok) {
    logger.warn({ check: id, reason: result.reason }, "identity comparison failed");
    if (result.reason === "ocupado") return release(503, "busy");
    if (result.reason === "recusado" || result.reason === "resposta_invalida") return fail(result.reason, 422, "inconclusive");
    return release(503, "unavailable");
  }
  const { overall, match, quality, antispoof, engine, ms } = result.value;
  const error = await finish(overall, { match, quality, antispoof, engine, ms, frames: blobs.length }, engine);
  if (error) {
    logger.warn({ code: error.code }, "identity capture finalization failed");
    return release(503, "unavailable");
  }
  const continueTo = await identityContractHref(admin, claimed.application_id).catch(() => null);
  return NextResponse.json(continueTo ? { ok: true, continueTo } : { ok: true }, { headers: noStore });
}
