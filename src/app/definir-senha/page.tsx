import { redirect } from "next/navigation";
import Link from "next/link";
import { SetPasswordForm } from "@/components/set-password-form";
import { getAccessContext } from "@/lib/auth/access";
import { AuthCard } from "../entrar/auth-card";

export default async function SetPasswordPage() {
  const context = await getAccessContext();
  if (!context) redirect("/entrar?erro=convite");
  if (!context.membership?.active) redirect("/acesso-negado");
  const email = context.user.email ?? "";

  return <AuthCard title="Defina sua senha" description="Depois de salvar a senha, você seguirá para seu painel.">
    <SetPasswordForm email={email} />
    <Link href="/entrar" className="auth-forgot-link">Voltar ao login</Link>
  </AuthCard>;
}
