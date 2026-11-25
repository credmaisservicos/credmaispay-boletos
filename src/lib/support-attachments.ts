import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { removeUpload, uploadAttachment } from "@/lib/attachment-upload";

export const MAX_OPENING_ATTACHMENT_BYTES = 5 * 1024 * 1024;
const bucket = "support-attachments";

export async function addSupportAttachment(client: SupabaseClient, id: string, file: unknown) {
  const { data: ticket } = await client.from("support_tickets").select("store_id, status").eq("id", id).maybeSingle();
  if (!ticket?.store_id) return "not-found";
  if (ticket.status === "closed") return "erro";
  const admin = createSupabaseAdminClient();
  if (!admin) return "erro";
  const uploaded = await uploadAttachment(admin, bucket, ticket.store_id, file);
  if ("error" in uploaded) return uploaded.error;
  try {
    const { error } = await client.rpc("register_support_attachment", {
      p_ticket_id: id, p_object_path: uploaded.path, p_file_name: uploaded.name, p_mime: uploaded.mime, p_size: uploaded.size,
    });
    if (error) {
      await removeUpload(admin, bucket, uploaded.path);
      return "erro";
    }
    return "1";
  } catch {
    // The write may have succeeded. Leave reconciliation of a possible orphan to the storage job.
    return "erro";
  }
}
