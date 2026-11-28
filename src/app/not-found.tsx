import Link from "next/link";
import { connection } from "next/server";
import { SearchX } from "lucide-react";

export default async function NotFound() {
  // The proxy issues a fresh CSP nonce for matched document requests, including 404s.
  await connection();
  return <main className="status-page">
    <section className="status-page-card">
      <SearchX className="mx-auto text-muted" size={34} aria-hidden />
      <h1>Página não encontrada</h1>
      <p>Este endereço ou registro não está disponível.</p>
      <div className="status-page-actions"><Link href="/inicio" className="button-primary">Voltar ao painel</Link><Link href="/cliente" className="button-secondary">Abrir app do cliente</Link></div>
    </section>
  </main>;
}
