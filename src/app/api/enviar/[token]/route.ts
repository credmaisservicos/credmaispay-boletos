import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getPublicSupabaseConfig, serverFetch } from "@/lib/supabase/env";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { BodyTooLargeError, readBoundedFormData } from "@/lib/http/bounded-body";

const SLOTS = ["identity", "address", "bank_statement_1", "bank_statement_2", "bank_statement_3", "payslip", "other_income"];
const MAX = 20 * 1024 * 1024;
const MAX_IDENTITY = 15 * 1024 * 1024;
const MAX_REQUEST = MAX + 64 * 1024;

/** Detects the real file type from its first bytes (the browser label is not trusted). */
function sniff(bytes: Uint8Array) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return { mime: "image/png", ext: "png" };
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) return { mime: "application/pdf", ext: "pdf" };
  return null;
}

/**
 * Phone upload by QR code (no login). The token is checked by the database (anon RPC); only then the
 * server stores the file under the store's session folder with the admin key and registers it.
 */
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) return NextResponse.json({ error: "invalid_link" }, { status: 404 });
  const config = getPublicSupabaseConfig();
  const admin = createSupabaseAdminClient();
  if (!config || !admin) return NextResponse.json({ error: "unavailable" }, { status: 503 });
  const anon = createClient(config.url, config.publishableKey, { auth: { persistSession: false }, global: { fetch: serverFetch } });
  const { data: session } = await anon.rpc("upload_session_info", { p_token: token });
  if (!session?.session_id) return NextResponse.json({ error: "expired" }, { status: 410 });
  if (session.closed) return NextResponse.json({ error: "closed" }, { status: 409 });
  if (Array.isArray(session.files) && session.files.length >= 20) return NextResponse.json({ error: "too_many" }, { status: 409 });

  let form: FormData;
  try { form = await readBoundedFormData(request, MAX_REQUEST); }
  catch (error) {
    if (error instanceof BodyTooLargeError) return NextResponse.json({ error: "too_large" }, { status: 413 });
    return NextResponse.json({ error: "invalid_file" }, { status: 400 });
  }
  const slot = form?.get("slot");
  const file = form?.get("file");
  if (typeof slot !== "string" || !SLOTS.includes(slot) || !(file instanceof File)) return NextResponse.json({ error: "invalid_file" }, { status: 400 });
  if (file.size < 1 || file.size > (slot === "identity" ? MAX_IDENTITY : MAX)) {
    return NextResponse.json({ error: slot === "identity" ? "identity_too_large" : "too_large" }, { status: 413 });
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniff(bytes);
  if (!kind) return NextResponse.json({ error: "invalid_type" }, { status: 415 });

  const path = `${session.store_id}/sessions/${session.session_id}/${crypto.randomUUID()}.${kind.ext}`;
  const { error: uploadError } = await admin.storage.from("application-documents").upload(path, bytes, { contentType: kind.mime, upsert: false, cacheControl: "0" });
  if (uploadError) return NextResponse.json({ error: "upload_failed" }, { status: 502 });
  const { error } = await admin.rpc("register_upload_session_file", { p_session_id: session.session_id, p_slot: slot, p_object_path: path, p_mime: kind.mime, p_size: bytes.length });
  if (error) {
    await admin.storage.from("application-documents").remove([path]);
    const reason = error.code === "54000" ? "too_many" : error.code === "P0U01" ? "closed"
      : error.message === "session expired" ? "expired" : "registration_failed";
    return NextResponse.json({ error: reason }, { status: 409 });
  }
  // Check the final state only when this upload can complete a public intake.
  if (session.statement_reference && session.files?.length >= 5) {
    const { data: updated } = await anon.rpc("upload_session_info", { p_token: token });
    if (updated?.closed) return NextResponse.json({ ok: true, closed: true }, { headers: { "Cache-Control": "no-store" } });
  }
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
