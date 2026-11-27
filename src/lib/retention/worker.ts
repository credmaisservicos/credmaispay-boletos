import "server-only";
import type { createSupabaseAdminClient } from "@/lib/supabase/admin";

type Admin = NonNullable<ReturnType<typeof createSupabaseAdminClient>>;
type Job = { id: string; bucket: "application-documents" | "customer-attachments"; object_path: string; object_present: boolean };

/** A timed-out remove may still complete. Its database gate stays until absence is proven. */
export async function processDocumentRetention(admin: Admin) {
  const { data, error } = await admin.rpc("claim_document_retention", { p_limit: 5 });
  if (error) return { done: 0, failed: 1, error: "claim_failed" };
  let done = 0;
  let failed = 0;
  for (const job of (data ?? []) as Job[]) {
    let failure: string | null = null;
    if (job.object_present) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const removed = await Promise.race([
          admin.storage.from(job.bucket).remove([job.object_path]),
          new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error("storage_timeout_unknown")), 20_000); }),
        ]);
        if (removed.error) failure = "storage_remove_unconfirmed";
      } catch { failure = "storage_remove_unknown"; }
      finally { if (timer) clearTimeout(timer); }
    }
    // This function checks storage.objects itself; the HTTP result alone never proves deletion.
    const { data: confirmed, error: finishError } = await admin.rpc("finish_document_retention", { p_id: job.id, p_error: failure });
    if (finishError || confirmed !== true) failed += 1;
    else done += 1;
  }
  return { done, failed, error: failed ? "storage_confirmation_pending" : null };
}

export async function processImportRowRetention(admin: Admin) {
  const { data, error } = await admin.rpc("purge_expired_import_rows");
  return error || typeof data !== "number" || !Number.isInteger(data) || data < 0
    ? { removed: 0, error: "import_rows_purge_failed" } : { removed: data, error: null };
}
