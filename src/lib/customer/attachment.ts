import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const MAX = 10 * 1024 * 1024;
function sniff(bytes: Uint8Array) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return { mime: "image/png", ext: "png" };
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) return { mime: "application/pdf", ext: "pdf" };
  return null;
}

/**
 * Customer attaches a file (payment proof, document) to one of their requests. The database checks the
 * session and that the request is theirs; the file goes to the private bucket with the admin key
 * (AGENTS.md exception: customer app attachments). Returns the flag shown on the Atendimento page.
 */
export async function attachCustomerFile(token: string, requestId: string, file: unknown): Promise<"1" | "tipo" | "limite" | "erro"> {
  if (!/^[0-9a-f-]{36}$/i.test(requestId) || !(file instanceof File) || file.size < 1 || file.size > MAX) return "erro";
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniff(bytes);
  if (!kind) return "tipo";
  const admin = createSupabaseAdminClient();
  if (!admin) return "erro";
  // The object path starts with the customer's CPF, which the database confirms when registering.
  const { data: overview } = await admin.rpc("customer_overview", { p_token: token });
  const ownerCpf = (overview as { cpf?: string } | null)?.cpf;
  if (!ownerCpf) return "erro";
  const path = `${ownerCpf}/${crypto.randomUUID()}.${kind.ext}`;
  const { error: uploadError } = await admin.storage.from("customer-attachments").upload(path, bytes, { contentType: kind.mime, upsert: false });
  if (uploadError) return "erro";
  const { data: result } = await admin.rpc("register_customer_attachment", { p_token: token, p_request_id: requestId, p_object_path: path, p_mime: kind.mime, p_size: bytes.length });
  if (result !== "ok") { await admin.storage.from("customer-attachments").remove([path]); return result === "too_many" ? "limite" : "erro"; }
  return "1";
}
