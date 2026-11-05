import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const BUCKET = "store-registration-documents";
const OBJECT_PATH = /^signup\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|pdf)$/i;

/** Remove only UUID-named files from the private store-signup bucket. */
export async function deleteStoreSignupDocument(path: unknown): Promise<boolean> {
  if (typeof path !== "string" || !OBJECT_PATH.test(path)) return false;
  const admin = createSupabaseAdminClient();
  if (!admin) return false;
  try {
    const { error } = await admin.storage.from(BUCKET).remove([path]);
    return !error;
  } catch {
    return false;
  }
}
