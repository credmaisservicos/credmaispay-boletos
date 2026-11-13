"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ACTIVE_UNIT_COOKIE } from "@/lib/store/active-unit.mjs";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function signOut() {
  const client = await createSupabaseServerClient();
  await client?.auth.signOut();
  // The next login on this browser picks the unit again.
  (await cookies()).delete(ACTIVE_UNIT_COOKIE);
  redirect("/entrar");
}
