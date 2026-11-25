import Link from "next/link";
import { AuthCard } from "../../entrar/auth-card";

export default async function AuthErrorPage({ searchParams }: { searchParams: Promise<{ motivo?: string }> }) {
  const { motivo } = await searchParams;
  const isInviteLink = motivo === "convite";
  return <AuthCard title="Link de acesso indisponível" description={isInviteLink ? "Já tem acesso? Solicite outro link para definir sua senha." : "Confira se você abriu o link mais recente. Para ajuda, procure o responsável pela conta."}>
    <div className="status-page-actions">
      {isInviteLink && <Link href="/recuperar-senha" className="button-primary">Solicitar link de recuperação</Link>}
      <Link href="/entrar" className={isInviteLink ? "button-secondary" : "button-primary"}>Ir para entrar</Link>
    </div>
    {isInviteLink && <p>Ainda não tem acesso? Peça um novo convite ao responsável pela conta.</p>}
  </AuthCard>;
}
