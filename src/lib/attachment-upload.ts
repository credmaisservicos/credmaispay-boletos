import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { inspectUpload } from "@/lib/attachment-file.mjs";

/** Validates the file and stores it as `{folder}/{uuid}.{ext}` in a private bucket (admin key; the caller proved access first). */
export async function uploadAttachment(admin: SupabaseClient, bucket: string, folder: string, file: unknown): Promise<{ path: string; mime: string; size: number; name: string } | { error: "tipo" | "tamanho" | "erro" }> {
  const checked = await inspectUpload(file);
  if ("error" in checked) return { error: checked.error as "tipo" | "tamanho" | "erro" };
  const path = `${folder}/${crypto.randomUUID()}.${checked.ext}`;
  try {
    const { error } = await admin.storage.from(bucket).upload(path, checked.bytes, { contentType: checked.mime, upsert: false });
    if (error) { await removeUpload(admin, bucket, path); return { error: "erro" }; }
  } catch { await removeUpload(admin, bucket, path); return { error: "erro" }; }
  return { path, mime: checked.mime, size: checked.bytes.length, name: (file as File).name };
}

export async function removeUpload(admin: SupabaseClient, bucket: string, path: string) {
  try { await admin.storage.from(bucket).remove([path]); } catch { /* Best effort: the notifications cron (/api/cron/notificacoes) reaps customer-attachments (orphan_customer_attachment_objects) and support-attachments (orphan_support_attachment_objects); other buckets may keep the object. */ }
}
