import "./busca.css";
import Link from "next/link";
import { SearchResults } from "@/components/search-results";
import { requireStore } from "@/lib/store/context";

export default async function StoreSearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { client } = await requireStore();
  const { q } = await searchParams;
  return <div className="ls-search">
    <nav className="ls-search-quick" aria-label="Atalhos da busca">
      <Link className="ob-chip" href="/loja/consulta">Consultar CPF</Link>
      <Link className="ob-chip" href="/loja/solicitacoes">Solicitações</Link>
      <Link className="ob-chip" href="/loja/clientes">Clientes</Link>
      <Link className="ob-chip" href="/loja/solicitacoes/nova">Nova solicitação</Link>
    </nav>
    <SearchResults client={client} area="store" query={q ?? ""} />
  </div>;
}
