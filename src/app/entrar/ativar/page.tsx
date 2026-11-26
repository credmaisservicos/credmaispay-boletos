import { redirect } from "next/navigation";
import { signOut } from "@/app/actions/auth";
import { MessageFactorSettings } from "@/components/message-factor-settings";
import { TwoFactorSettings } from "@/components/two-factor-settings";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AuthCard } from "../auth-card";

export default async function EnrollOperatorSecondFactor() {
  const client = await createSupabaseServerClient();
  if (!client) redirect("/entrar");
  const { data: { user }, error } = await client.auth.getUser();
  if (error || !user) redirect("/entrar");
  const { data: membership } = await client.from("user_memberships").select("role,active").eq("user_id", user.id).maybeSingle();
  if (!membership?.active || membership.role !== "operator") redirect("/inicio");
  if ((user.factors ?? []).some(factor => factor.status === "verified")) redirect("/inicio");

  return <AuthCard title="Ative a verificação em duas etapas" description="Confirme um método para abrir seu painel de operador.">
    <div className="grid gap-3">
      <TwoFactorSettings initialFactor={null} />
      <MessageFactorSettings initialFactor={null} />
      <form action={signOut}><button type="submit" className="button-secondary">Sair</button></form>
    </div>
  </AuthCard>;
}
