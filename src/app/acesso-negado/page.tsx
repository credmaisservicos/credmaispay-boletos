import Link from "next/link";
import { signOut } from "@/app/actions/auth";
import { getAccessContext } from "@/lib/auth/access";
import { AuthCard } from "../entrar/auth-card";

export default async function AccessDeniedPage() {
  const context = await getAccessContext();
  const canReturnToPanel = context?.membership?.active === true;
  return <AuthCard title="Acesso indisponível" description={canReturnToPanel ? "Você pode voltar ao seu painel. Se precisar desta página, fale com o responsável pela conta ou unidade." : "Para pedir acesso, fale com o responsável pela conta ou unidade."}>
    <div className="status-page-actions">
      {canReturnToPanel && <Link href="/inicio" className="button-primary">Voltar ao meu painel</Link>}
      {context
        ? <form action={signOut}><button className={`${canReturnToPanel ? "button-secondary" : "button-primary"} w-full`} type="submit">Entrar com outra conta</button></form>
        : <Link href="/entrar" className="button-primary">Ir para entrar</Link>}
    </div>
  </AuthCard>;
}
