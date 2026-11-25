import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { signOut } from "@/app/actions/auth";
import { getAccessContext } from "@/lib/auth/access";

export default async function AccessDeniedPage() {
  const context = await getAccessContext();
  const canReturnToPanel = context?.membership?.active === true;
  return <main className="status-page">
    <section className="status-page-card">
      <ShieldAlert className="mx-auto text-brand" size={34} aria-hidden />
      <h1>Acesso indisponível</h1>
      <p>{canReturnToPanel ? "Você pode voltar ao seu painel. Se precisar desta página, fale com o responsável pela conta ou unidade." : "Para pedir acesso, fale com o responsável pela conta ou unidade."}</p>
      <div className="status-page-actions">
        {canReturnToPanel && <Link href="/inicio" className="button-primary">Voltar ao meu painel</Link>}
        {context
          ? <form action={signOut}><button className={`${canReturnToPanel ? "button-secondary" : "button-primary"} w-full`} type="submit">Entrar com outra conta</button></form>
          : <Link href="/entrar" className="button-primary">Ir para entrar</Link>}
      </div>
    </section>
  </main>;
}
