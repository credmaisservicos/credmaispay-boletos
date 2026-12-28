import { createHash, randomUUID } from "node:crypto";
import { after, NextResponse } from "next/server";
import { customerToken } from "@/lib/customer/session";
import { checkCustomerRequestOrigin } from "@/lib/customer/request-origin";
import { BodyTooLargeError, readBoundedFormData } from "@/lib/http/bounded-body";
import { CAPTURE_LIMITS, captureImageMime, isCaptureImage } from "@/lib/identity/capture";
import { contractIdentityCaptureEnabled, CONTRACT_IDENTITY_BUCKET } from "@/lib/identity/contract-capture";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { publicOrigin } from "@/lib/public-origin";
import { reviewCustomerContractFace } from "@/lib/identity/customer-contract-face-review";

const noStore = { "Cache-Control": "no-store, private" };
const reply = (status: number, error: string) => NextResponse.json({ error }, { status, headers: noStore });
const MAX_BYTES = 3 * CAPTURE_LIMITS.maxFrameBytes + 64 * 1024;

async function context(admin: NonNullable<ReturnType<typeof createSupabaseAdminClient>>, token: string, saleId: string) {
  const { data, error } = await admin.rpc("customer_contract_face_capture_info", { p_token: token, p_sale_id: saleId });
  return error ? null : data as { state: string; previous?: string | null; document_path?: string; document_mime?: string; document_id?: string; application_id?: string; store_id?: string } | null;
}

export async function GET(request: Request) {
  const token = await customerToken();
  if (!token) return reply(401, "invalid_session");
  const saleId = new URL(request.url).searchParams.get("sale_id") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(saleId)) return reply(400, "invalid");
  const backendURL = process.env.GO_BACKEND_INTERNAL_URL?.trim();
  if (backendURL) {
    try {
      const base = new URL(backendURL);
      if (!["http:", "https:"].includes(base.protocol) || base.username || base.password || base.search || base.hash) {
        throw new Error("invalid internal Go backend URL");
      }
      const target = new URL("/api/cliente/aceite/identidade", base);
      target.searchParams.set("sale_id", saleId);
      const result = await fetch(target, {
        headers: { authorization: `Bearer ${token}` }, cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(5_000),
      });
      if (result.status === 401) return reply(401, "invalid_session");
      if (result.status === 409) return reply(409, "closed");
      if (result.status >= 500) {
        await result.body?.cancel();
        throw new Error("Go identity status unavailable");
      }
      if (result.status !== 200 || !(result.headers.get("content-type") ?? "").toLowerCase().includes("application/json")) return reply(503, "unavailable");
      const info = await result.json() as { state?: unknown };
      if (typeof info.state !== "string" || !info.state) throw new Error("Go identity status invalid");
      if (!contractIdentityCaptureEnabled() && info.state !== "not_required") throw new Error("Go identity status conflicts with feature switch");
      return NextResponse.json({ state: info.state }, { headers: noStore });
    } catch { /* Status reads can safely use the existing Next implementation. */ }
  }
  const admin = createSupabaseAdminClient();
  if (!admin) return reply(503, "unavailable");
  const info = await context(admin, token, saleId);
  if (!info) return reply(503, "unavailable");
  if (info.state === "invalid_session") return reply(401, "invalid_session");
  if (info.state === "closed") return reply(409, "closed");
  // With capture switched off, a contract that needs no identity must still be accepted.
  if (!contractIdentityCaptureEnabled() && info.state !== "not_required") return reply(503, "unavailable");
  // A new capture after an expired review is still "collect" for the server; the screen says why it is asked again.
  return NextResponse.json({ state: info.state === "collect" && info.previous === "expired" ? "expired" : info.state }, { headers: noStore });
}

export async function POST(request: Request) {
  const token = await customerToken();
  if (!token) return reply(401, "invalid_session");
  if (!contractIdentityCaptureEnabled()) return reply(503, "unavailable");
  if (request.headers.get("origin") !== publicOrigin(request)) return reply(403, "closed");
  const admin = createSupabaseAdminClient();
  if (!admin) return reply(503, "unavailable");
  const limit = await checkCustomerRequestOrigin(admin, request, "identity_capture");
  if (limit !== "ok") return reply(limit === "too_many" ? 429 : 503, limit);
  let form: FormData;
  try { form = await readBoundedFormData(request, MAX_BYTES); }
  catch (error) { return reply(error instanceof BodyTooLargeError ? 413 : 400, "bad_images"); }
  const saleId = form.get("sale_id");
  const frames = form.getAll("frame");
  if (typeof saleId !== "string" || !/^[0-9a-f-]{36}$/i.test(saleId)) return reply(400, "invalid");
  if (form.get("consent") !== "yes") return reply(400, "consent_required");
  if (frames.length !== 3) return reply(400, "bad_images");
  const info = await context(admin, token, saleId);
  if (!info) return reply(503, "unavailable");
  if (info.state !== "collect" || !info.document_path || !info.document_id || !info.application_id || !info.store_id) return reply(info.state === "closed" ? 409 : 400, info.state);
  const blobs: Uint8Array[] = [];
  for (const frame of frames) {
    if (!(frame instanceof File) || frame.size < 1 || frame.size > CAPTURE_LIMITS.maxFrameBytes) return reply(400, "bad_images");
    const bytes = new Uint8Array(await frame.arrayBuffer());
    if (!isCaptureImage(bytes)) return reply(400, "bad_images");
    blobs.push(bytes);
  }
  const { error: auditError } = await admin.from("audit_events").insert({
    store_id: info.store_id, application_id: info.application_id, actor_id: null, event_type: "document.identity_compare",
    details: { document_id: info.document_id, sale_id: saleId, purpose: "contract_face_compare" },
  });
  if (auditError) return reply(503, "unavailable");
  const source = admin.storage.from("application-documents");
  const { data: document, error: downloadError } = await source.download(info.document_path);
  if (downloadError || !document) return reply(503, "unavailable");
  const documentBytes = new Uint8Array(await document.arrayBuffer());
  const documentMime = captureImageMime(documentBytes);
  if (!documentMime || documentMime !== info.document_mime) return reply(409, "no_document");
  const id = randomUUID();
  const files = [{ name: "document", bytes: documentBytes, mime: documentMime }, ...blobs.map((bytes, index) => ({ name: `frame-${index}`, bytes, mime: captureImageMime(bytes)! }))];
  const paths: string[] = [];
  const bucket = admin.storage.from(CONTRACT_IDENTITY_BUCKET);
  try {
    for (const file of files) {
      const path = `${id}/${file.name}`;
      const sha256 = createHash("sha256").update(file.bytes).digest("hex");
      const { error } = await bucket.upload(path, file.bytes, { contentType: file.mime, upsert: false, metadata: { sha256 } });
      if (error) throw error;
      paths.push(path);
    }
    const documentSha = createHash("sha256").update(documentBytes).digest("hex");
    const frameHashes = blobs.map((bytes) => createHash("sha256").update(bytes).digest("hex"));
    const { data: submitted, error: submitError } = await admin.rpc("submit_customer_contract_face_capture", {
      p_token: token, p_sale_id: saleId, p_id: id, p_document_sha256: documentSha, p_frame_sha256: frameHashes, p_consent: true,
    });
    if (submitError || submitted !== "submitted") {
      await bucket.remove(paths);
      return reply(submitError ? 503 : 409, submitError ? "unavailable" : String(submitted ?? "closed"));
    }
    after(() => reviewCustomerContractFace(admin, id).catch(() => undefined));
    return NextResponse.json({ ok: true, state: "pending_review" }, { headers: noStore });
  } catch {
    if (paths.length) await bucket.remove(paths).catch(() => null);
    return reply(503, "unavailable");
  }
}
