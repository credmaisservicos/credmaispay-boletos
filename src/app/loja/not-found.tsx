import Link from "next/link";
import { FileQuestion } from "lucide-react";

export default function StoreNotFound() {
  return <div className="chronicle-page store-route-state">
    <section className="chronicle-widget">
      <FileQuestion size={24} aria-hidden />
      <h1>Registro indisponível</h1>
      <p>Confira o endereço ou localize o registro pela busca do painel.</p>
      <div className="chronicle-header-actions">
        <Link className="chronicle-button" data-primary href="/loja/busca">Buscar no painel</Link>
        <Link className="chronicle-button" href="/loja">Voltar ao início</Link>
      </div>
    </section>
  </div>;
}
