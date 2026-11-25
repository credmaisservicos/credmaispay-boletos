import Image from "next/image";
import { redirect } from "next/navigation";
import Link from "next/link";
import { SetPasswordForm } from "@/components/set-password-form";
import { getAccessContext } from "@/lib/auth/access";

export default async function SetPasswordPage() {
  const context = await getAccessContext();
  if (!context) redirect("/entrar?erro=convite");
  if (!context.membership?.active) redirect("/acesso-negado");
  const email = context.user.email ?? "";

  return <main className="auth-page">
    <section className="auth-brand-panel">
      <Image src="/brand/credmaispay.png" alt="CredMaisPay" width={2170} height={725} priority />
    </section>
    <section className="auth-main"><div className="auth-card">
      <h1>Definir senha</h1><p>Use pelo menos 12 caracteres. Depois de salvar, seu painel abre direto.</p>
      <SetPasswordForm email={email} /><Link href="/entrar" className="auth-preview-link action-control">Voltar para entrar</Link>
    </div></section>
  </main>;
}
