import "./busca.css";
import Link from "next/link";
import { SearchResults } from "@/components/search-results";
import { requireStore } from "@/lib/store/context";
import { TUTORIAL_GUIDES, guideMatches } from "@/lib/store/tutorial";

export default async function StoreSearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { client } = await requireStore();
  const { q } = await searchParams;
  const term = String(q ?? "").trim().slice(0, 80);
  const guides = term.length >= 2 ? TUTORIAL_GUIDES.filter(guide => guideMatches(guide, term)).slice(0, 6) : [];
  return <div className="ls-search">
    <nav className="ls-search-quick" aria-label="Atalhos da busca">
      <Link className="ob-chip" href="/loja/consulta">Consultar CPF</Link>
      <Link className="ob-chip" href="/loja/solicitacoes">Solicitações</Link>
      <Link className="ob-chip" href="/loja/clientes">Clientes</Link>
      <Link className="ob-chip" href="/loja/solicitacoes/nova">Nova solicitação</Link>
    </nav>
    <SearchResults client={client} area="store" query={q ?? ""} />
    {guides.length > 0 && <section className="ob-card ls-search-guides" aria-labelledby="busca-tutorial">
      <div className="ob-head"><h2 id="busca-tutorial">No tutorial</h2><Link className="ob-chip" href={`/loja/tutorial?q=${encodeURIComponent(term)}`}>Ver todos</Link></div>
      <ul className="ob-list">{guides.map(guide => <li key={guide.slug}><Link href={`/loja/tutorial/${guide.slug}`}><span className="ob-txt"><strong>{guide.title}</strong><small>{guide.summary}</small></span></Link></li>)}</ul>
    </section>}
  </div>;
}
