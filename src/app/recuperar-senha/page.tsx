import Image from "next/image";
import Link from "next/link";
import { RecoverPasswordForm } from "./recover-form";

export default function RecoverPasswordPage() {
  return <main className="auth-page">
    <section className="auth-brand-panel">
      <Image src="/brand/credmaispay.png" alt="CredMaisPay" width={2170} height={725} priority />
      <div><h1>Recupere<br /><span>seu acesso.</span></h1><p>Enviaremos um link seguro para você definir uma nova senha.</p></div>
      <p className="!m-0 !text-xs !text-[var(--muted)]">O link expira em pouco tempo e só pode ser usado uma vez.</p>
    </section>
    <section className="auth-main"><div className="auth-card">
      <p className="eyebrow">CredMaisPay Boletos</p><h2>Esqueci minha senha</h2><p>Informe o e-mail que você usa para entrar.</p>
      <RecoverPasswordForm />
      <Link href="/entrar" className="auth-preview-link action-control">Voltar para entrar</Link>
    </div></section>
  </main>;
}
