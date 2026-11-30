import { createHash, randomUUID } from "node:crypto";
import { after, NextResponse } from "next/server";
import { checkCustomerRequestOrigin } from "@/lib/customer/request-origin";
import { BodyTooLargeError, readBoundedFormData } from "@/lib/http/bounded-body";
import { CAPTURE_LIMITS, CAPTURE_TOKEN_PATTERN, newCaptureToken } from "@/lib/identity/capture";
import { CONTRACT_IDENTITY_BUCKET, contractIdentityCaptureEnabled, contractIdentityChallenge, contractIdentityCookie, contractIdentityCookieOptions, contractIdentityMime } from "@/lib/identity/contract-capture";
import { autoReviewContractIdentity } from "@/lib/identity/contract-auto-review";
import { contractDocumentOcrEnabled } from "@/lib/identity/contract-document-ocr";
import { publicOrigin } from "@/lib/public-origin";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const MAX_REQUEST_BYTES = 5 * CAPTURE_LIMITS.maxFrameBytes + 64 * 1024;
const SHA256_PATTERN = /^[0-9a-f]{64}$/;

async function image(file: FormDataEntryValue | null) {
  if (!(file instanceof File) || file.size < 1 || file.size > CAPTURE_LIMITS.maxFrameBytes) return null;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const contentType = contractIdentityMime(bytes);
  if (!contentType) return null;
  return { bytes, contentType, sha256: createHash("sha256").update(bytes).digest("hex") };
}

export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const headers = { "Cache-Control": "no-store, private" };
  const reply = (status: number, error: string) => NextResponse.json({ error }, { status, headers });
  if (!contractIdentityCaptureEnabled() || !CAPTURE_TOKEN_PATTERN.test(token)) return reply(404, "closed");
  if (request.headers.get("origin") !== publicOrigin(request)) return reply(403, "closed");
  const admin = createSupabaseAdminClient();
  if (!admin) return reply(503, "unavailable");
  const limit = await checkCustomerRequestOrigin(admin, request, "identity_capture");
  if (limit !== "ok") return reply(limit === "too_many" ? 429 : 503, limit);
  const challenge = contractIdentityChallenge(request, token) ?? newCaptureToken().token;
  let state;
  try {
    const { data, error } = await admin.rpc("contract_identity_portal_state", { p_token: token, p_identity_challenge: challenge });
    if (error) return reply(503, "unavailable");
    state = data;
  } catch { return reply(503, "unavailable"); }
  if (state === "closed") return reply(410, "closed");
  const success = () => {
    const response = NextResponse.json({ ok: true }, { headers });
    response.cookies.set(contractIdentityCookie(token), challenge, contractIdentityCookieOptions());
    return response;
  };
  if (state === "pending_review" || state === "ready") return success();
  if (state !== "collect" && state !== "retry") return reply(503, "unavailable");

  let form: FormData;
  try { form = await readBoundedFormData(request, MAX_REQUEST_BYTES); }
  catch (error) { return reply(error instanceof BodyTooLargeError ? 413 : 400, "bad_images"); }
  if (form.get("consent") !== "yes") return reply(400, "consent_required");
  // 3: automatic face comparison; 4: also the assisted CPF reading (only 4 can be approved without an analyst).
  const consentVersion = form.get("document_ocr_consent") === "yes" && contractDocumentOcrEnabled() ? 4 : 3;
  const type = form.get("document_type");
  const bodySha = form.get("body_sha256");
  const rawFrames = form.getAll("frame");
  if ((type !== "rg" && type !== "cnh") || typeof bodySha !== "string" || !SHA256_PATTERN.test(bodySha) || rawFrames.length !== 3) return reply(400, "bad_images");
  const rawBack = form.get("document_back");
  const [front, back, ...frames] = await Promise.all([form.get("document"), rawBack, ...rawFrames].map(image));
  if (!front || (rawBack && !back) || !frames.every((frame) => frame !== null)) return reply(400, "bad_images");

  const id = randomUUID();
  const files = [
    { path: `${id}/document`, file: front },
    ...(back ? [{ path: `${id}/document-back`, file: back }] : []),
    ...frames.map((file, index) => ({ path: `${id}/frame-${index}`, file })),
  ];
  const bucket = admin.storage.from(CONTRACT_IDENTITY_BUCKET);
  const paths = files.map((artifact) => artifact.path);
  const discard = async () => { await bucket.remove(paths).catch(() => null); };
  try {
    for (const { path, file } of files) {
      const { error } = await bucket.upload(path, file.bytes, { contentType: file.contentType, upsert: false, metadata: { sha256: file.sha256 } });
      if (error) { await discard(); return reply(503, "unavailable"); }
    }
  } catch { await discard(); return reply(503, "unavailable"); }
  try {
    const { data, error } = await admin.rpc("submit_contract_identity_capture", {
      p_token: token, p_identity_challenge: challenge, p_id: id, p_body_sha256: bodySha,
      p_document_type: type, p_document_sha256: front.sha256, p_document_back_sha256: back?.sha256 ?? null,
      p_frame_sha256: frames.map((frame) => frame.sha256), p_consent_version: consentVersion,
    });
    if (!error) {
      if (data === "submitted") {
        // The automatic check runs after the response; the contract page picks up an approval on its next refresh.
        after(() => autoReviewContractIdentity(admin, id).catch(() => undefined));
        return success();
      }
      await discard();
      if (data === "pending_review" || data === "ready") return success();
      if (data === "closed") return reply(410, "closed");
      if (data === "text_changed") return reply(409, "text_changed");
      return reply(400, "bad_images");
    }
  } catch { /* The commit may have succeeded. Preserve its images until reconciliation or expiry. */ }
  const response = reply(503, "unavailable");
  response.cookies.set(contractIdentityCookie(token), challenge, contractIdentityCookieOptions());
  return response;
}
