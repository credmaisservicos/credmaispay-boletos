import Image from "next/image";
import Link from "next/link";
import { RecoverPasswordForm } from "./recover-form";

export default function RecoverPasswordPage() {
  return <main className="auth-page">
    <section className="auth-brand-panel">
      <Image src="/brand/credmaispay.png" alt="CredMaisPay" width={2170} height={725} priority />
    </section>
    <section className="auth-main"><div className="auth-card">
      <h1>Recuperar senha</h1><p>Informe o e-mail de acesso para receber um link de recuperação.</p>
      <RecoverPasswordForm />
      <Link href="/entrar" className="auth-preview-link action-control">Voltar para entrar</Link>
    </div></section>
  </main>;
}
