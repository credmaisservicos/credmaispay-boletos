import Link from "next/link";
import { LinkIcon } from "lucide-react";

export default async function AuthErrorPage({ searchParams }: { searchParams: Promise<{ motivo?: string }> }) {
  const { motivo } = await searchParams;
  return <main className="status-page">
    <section className="status-page-card">
      <LinkIcon className="mx-auto text-brand" size={32} />
      <h1>Link de acesso indisponível</h1>
      <p>{motivo === "convite" ? "Este link expirou ou já foi usado. Peça ao operador que envie um novo convite." : "Não foi possível confirmar o acesso. Peça ajuda ao administrador."}</p>
      <div className="status-page-actions"><Link href="/entrar" className="button-primary">Ir para entrar</Link></div>
    </section>
  </main>;
}
