import Link from "next/link";
import { SearchX } from "lucide-react";

export default function NotFound() {
  return <main className="status-page">
    <section className="status-page-card">
      <SearchX className="mx-auto text-muted" size={34} />
      <h1>Página não encontrada</h1>
      <p>O endereço não existe ou o registro não está disponível para a sua conta.</p>
      <div className="status-page-actions"><Link href="/inicio" className="button-primary">Ir para o início</Link></div>
    </section>
  </main>;
}
