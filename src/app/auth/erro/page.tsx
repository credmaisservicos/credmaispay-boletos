import Link from "next/link";
import { LinkIcon } from "lucide-react";

export default async function AuthErrorPage({ searchParams }: { searchParams: Promise<{ motivo?: string }> }) {
  const { motivo } = await searchParams;
  return <main className="status-page">
    <section className="status-page-card">
      <LinkIcon className="mx-auto text-brand" size={32} />
      <h1>Link de acesso indisponível</h1>
      <p>{motivo === "convite"
        ? "Este link expirou ou já foi usado. Peça um novo link com o seu e-mail para criar a senha; se não funcionar, peça ao operador um novo convite."
        : "Não foi possível confirmar o acesso. Peça ajuda ao administrador."}</p>
      <div className="status-page-actions">
        {motivo === "convite" && <Link href="/recuperar-senha" className="button-primary">Receber novo link</Link>}
        <Link href="/entrar" className={motivo === "convite" ? "button-secondary" : "button-primary"}>Ir para entrar</Link>
      </div>
    </section>
  </main>;
}
