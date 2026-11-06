import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const MAX = 10 * 1024 * 1024;
function sniff(bytes: Uint8Array) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return { mime: "image/png", ext: "png" };
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) return { mime: "application/pdf", ext: "pdf" };
  return null;
}

async function removeAttachmentObject(admin: NonNullable<ReturnType<typeof createSupabaseAdminClient>>, path: string) {
  try {
    await admin.storage.from("customer-attachments").remove([path]);
  } catch { /* The notification cron retries unregistered object cleanup. */ }
}

/**
 * Customer attaches a file (payment proof, document) to one of their requests. The database checks the
 * session and that the request is theirs; the file goes to the private bucket with the admin key
 * (AGENTS.md exception: customer app attachments). Returns the flag shown on the Atendimento page.
 */
export async function attachCustomerFile(token: string, requestId: string, file: unknown, previousId?: string): Promise<"1" | "tipo" | "limite" | "erro"> {
  if (!/^[0-9a-f-]{36}$/i.test(requestId) || !(file instanceof File) || file.size < 1 || file.size > MAX) return "erro";
  if (previousId && !/^[0-9a-f-]{36}$/i.test(previousId)) return "erro";
  let bytes: Uint8Array;
  try { bytes = new Uint8Array(await file.arrayBuffer()); }
  catch { return "erro"; }
  const kind = sniff(bytes);
  if (!kind) return "tipo";
  const admin = createSupabaseAdminClient();
  if (!admin) return "erro";
  // The session check confirms the customer before upload; the object key contains no personal data.
  const { data: overview } = await admin.rpc("customer_overview", { p_token: token });
  const ownerCpf = (overview as { cpf?: string } | null)?.cpf;
  if (!ownerCpf) return "erro";
  const path = `requests/${requestId}/${crypto.randomUUID()}.${kind.ext}`;
  try {
    const { error: uploadError } = await admin.storage.from("customer-attachments").upload(path, bytes, { contentType: kind.mime, upsert: false });
    if (uploadError) { await removeAttachmentObject(admin, path); return "erro"; }
  } catch {
    await removeAttachmentObject(admin, path);
    return "erro";
  }

  try {
    const { data: result, error } = await admin.rpc("register_customer_attachment_version", {
      p_token: token, p_request_id: requestId, p_object_path: path, p_mime: kind.mime, p_size: bytes.length,
      p_previous_id: previousId || null,
    });
    if (!error && result === "ok") return "1";
    if (!error) {
      await removeAttachmentObject(admin, path);
      return result === "too_many" ? "limite" : "erro";
    }
  } catch { /* Resolve an ambiguous RPC response before deleting a possibly registered file. */ }

  try {
    const { data: registered, error: lookupError } = await admin.from("customer_request_attachments")
      .select("id").eq("object_path", path).maybeSingle();
    if (registered) return "1";
    if (!lookupError) await removeAttachmentObject(admin, path);
  } catch { /* Keep the file if its registration state cannot be confirmed; cron removes true orphans. */ }
  return "erro";
}
