import Link from "next/link";
import { AuthCard } from "../entrar/auth-card";
import { RecoverPasswordForm } from "./recover-form";

export default function RecoverPasswordPage() {
  return <AuthCard title="Recuperar senha" description="Informe o e-mail que você usa para entrar. O link de recuperação vale por tempo limitado e pode ser usado uma vez.">
    <RecoverPasswordForm />
    <Link href="/entrar" className="auth-forgot-link">Voltar ao login</Link>
  </AuthCard>;
}
