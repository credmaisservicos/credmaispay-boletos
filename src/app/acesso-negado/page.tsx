import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { signOut } from "@/app/actions/auth";

export default function AccessDeniedPage() {
  return <main className="status-page">
    <section className="status-page-card">
      <ShieldAlert className="mx-auto text-brand" size={34} />
      <h1>Acesso indisponível</h1>
      <p>Sua conta não está liberada no momento. Isso acontece quando ela ainda não foi vinculada a uma loja ou ao perfil de operador, quando o acesso foi desativado ou quando a loja está suspensa.</p>
      <p>Peça ao responsável da sua loja ou à equipe CredMaisPay para revisar o acesso.</p>
      <div className="status-page-actions">
        <form action={signOut}><button className="button-primary w-full" type="submit">Entrar com outra conta</button></form>
        <Link href="/entrar" className="button-secondary">Voltar ao acesso</Link>
      </div>
    </section>
  </main>;
}
