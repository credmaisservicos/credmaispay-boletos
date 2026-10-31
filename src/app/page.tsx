import { redirect } from "next/navigation";
import { getPublicSupabaseConfig } from "@/lib/supabase/env";

export const dynamic = "force-dynamic";

export default function Home() {
  redirect(getPublicSupabaseConfig() ? "/entrar" : "/demo");
}
