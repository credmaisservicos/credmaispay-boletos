import Image from "next/image";
import { redirect } from "next/navigation";
import Link from "next/link";
import { SetPasswordForm } from "@/components/set-password-form";
import { getAccessContext } from "@/lib/auth/access";

export default async function SetPasswordPage() {
  const context = await getAccessContext();
  if (!context) redirect("/entrar?erro=convite");
  if (!context.membership?.active) redirect("/acesso-negado");

  return <main className="auth-page">
    <section className="auth-brand-panel">
      <Image src="/brand/credmaispay.png" alt="CredMaisPay" width={2170} height={725} priority />
      <div><h1>Seu acesso.<br /><span>Sua loja.</span></h1><p>Defina uma senha para acessar o CredMaisPay Boletos com segurança.</p></div>
      <p className="!m-0 !text-xs !text-[var(--muted)]">Use pelo menos 12 caracteres.</p>
    </section>
    <section className="auth-main"><div className="auth-card">
      <p className="eyebrow">Acesso CredMaisPay</p><h2>Defina sua senha</h2><p>Depois de salvar, você poderá entrar no painel da sua loja.</p>
      <SetPasswordForm /><Link href="/entrar" className="auth-preview-link action-control">Voltar para entrar</Link>
    </div></section>
  </main>;
}
