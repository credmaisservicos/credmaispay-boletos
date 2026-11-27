import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

export type AccessReviewArea = "operator" | "store";

const status = z.object({ reviewed_at: z.string().nullable(), due_at: z.string().nullable(), due: z.boolean() });

export async function loadAccessReview(client: SupabaseClient, area: AccessReviewArea) {
  try {
    const { data, error } = await client.rpc("access_review_status", { p_area: area });
    const parsed = status.safeParse(data);
    return !error && parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
