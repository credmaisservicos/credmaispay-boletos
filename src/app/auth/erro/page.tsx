import Link from "next/link";
import { AuthCard } from "../../entrar/auth-card";

export default async function AuthErrorPage({ searchParams }: { searchParams: Promise<{ motivo?: string }> }) {
  const { motivo } = await searchParams;
  const isInviteLink = motivo === "convite";
  return <AuthCard title="Link de acesso indisponível" description={isInviteLink ? "Solicite outro link para definir sua senha com o e-mail que recebeu o convite." : "Confira se você abriu o link mais recente. Para ajuda, fale com a CredMaisPay."}>
    <div className="status-page-actions">
      {isInviteLink && <Link href="/recuperar-senha" className="button-primary">Solicitar link de recuperação</Link>}
      <Link href="/entrar" className={isInviteLink ? "button-secondary" : "button-primary"}>Ir para entrar</Link>
    </div>
    {isInviteLink && <p>Se o link não chegar ou seu acesso ainda não estiver liberado, fale com a CredMaisPay.</p>}
  </AuthCard>;
}
