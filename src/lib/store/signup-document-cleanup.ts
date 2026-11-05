import { logger } from "@/lib/logger";
import type { createSupabaseAdminClient } from "@/lib/supabase/admin";

type SignupCleanupAdmin = NonNullable<ReturnType<typeof createSupabaseAdminClient>>;
const OBJECT_PATH = /^signup\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|pdf)$/i;

/** Remove unattached CNPJ files after their one-hour submission reservation expires. */
export async function cleanupExpiredStoreSignupDocuments(admin: SignupCleanupAdmin) {
  const { data, error } = await admin.rpc("claim_expired_store_signup_document_uploads", { p_limit: 25 });
  if (error) {
    logger.warn({ code: error.code }, "Store signup document cleanup claim failed");
    return { cleaned: 0, failed: 1 };
  }

  let cleaned = 0;
  let failed = 0;
  for (const upload of data ?? []) {
    if (typeof upload.upload_id !== "string" || (upload.object_path !== null && (typeof upload.object_path !== "string" || !OBJECT_PATH.test(upload.object_path)))) {
      failed += 1;
      logger.warn({}, "Store signup document cleanup received an invalid reservation");
      continue;
    }
    if (upload.object_path) {
      try {
        const { error: removeError } = await admin.storage.from("store-registration-documents").remove([upload.object_path]);
        if (removeError) {
          failed += 1;
          logger.warn({ code: removeError.name }, "Store signup orphan document removal failed");
          continue;
        }
      } catch {
        failed += 1;
        logger.warn({}, "Store signup orphan document removal failed");
        continue;
      }
    }
    const { error: finishError } = await admin.rpc("finish_store_signup_document_upload_cleanup", { p_upload_id: upload.upload_id });
    if (finishError) {
      failed += 1;
      logger.warn({ code: finishError.code }, "Store signup document cleanup confirmation failed");
      continue;
    }
    cleaned += 1;
  }
  return { cleaned, failed };
}
