import Link from "next/link";
import { RecoverPasswordForm } from "./recover-form";
import { AuthCard } from "../entrar/auth-card";

export default function RecoverPasswordPage() {
  return <AuthCard title="Recuperar senha" description="Informe o e-mail de acesso para receber um link de recuperação.">
    <RecoverPasswordForm />
    <Link href="/entrar" className="auth-preview-link action-control">Voltar para entrar</Link>
  </AuthCard>;
}
