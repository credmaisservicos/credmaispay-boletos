import { redirect } from "next/navigation";
import { signOut } from "@/app/actions/auth";
import { MessageFactorSettings } from "@/components/message-factor-settings";
import { TwoFactorSettings } from "@/components/two-factor-settings";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AuthCard } from "../auth-card";

export default async function EnrollRequiredSecondFactor({ searchParams }: { searchParams: Promise<{ senha?: string }> }) {
  const [params, client] = await Promise.all([searchParams, createSupabaseServerClient()]);
  const continuation = params.senha === "1" ? "/definir-senha" : "/inicio";
  if (!client) redirect("/entrar");
  const { data: { user }, error } = await client.auth.getUser();
  if (error || !user) redirect("/entrar");
  const { data: membership } = await client.from("user_memberships").select("role,active").eq("user_id", user.id).maybeSingle();
  if (!membership?.active) redirect("/acesso-negado");
  if ((user.factors ?? []).some(factor => factor.status === "verified")) redirect(continuation);
  const operator = membership.role === "operator" || membership.role === "operator_function";
  if (!operator) {
    if (membership.role !== "store_admin" && membership.role !== "store_staff") redirect("/inicio");
    const { data: required, error: policyError } = await client.rpc("store_owner_mfa_required");
    if (policyError || typeof required !== "boolean") redirect("/entrar?erro=configuracao");
    if (!required) redirect(continuation);
  }

  const description = params.senha === "1" ? "Confirme um método para continuar e definir sua senha."
    : operator ? "Confirme um método para abrir seu painel de operador."
    : "Confirme um método para acessar o painel da loja como responsável.";
  return <AuthCard title="Ative a verificação em duas etapas" description={description}>
    <div className="grid gap-3">
      <TwoFactorSettings initialFactor={null} />
      <MessageFactorSettings initialFactor={null} />
      <form action={signOut}><button type="submit" className="button-secondary">Sair</button></form>
    </div>
  </AuthCard>;
}
