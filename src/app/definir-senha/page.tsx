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

  return <AuthCard title="Definir senha" description="Use pelo menos 12 caracteres. Depois de salvar, seu painel abre direto.">
    <SetPasswordForm email={email} /><Link href="/entrar" className="auth-preview-link action-control">Voltar para entrar</Link>
  </AuthCard>;
}
