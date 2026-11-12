import "./busca.css";
import Link from "next/link";
import { SearchResults } from "@/components/search-results";
import { requireStore } from "@/lib/store/context";
import { TUTORIAL_GUIDES, guideMatches } from "@/lib/store/tutorial";
import { searchTerm } from "@/lib/security/document-ref.mjs";

export default async function StoreSearchPage({ searchParams }: { searchParams: Promise<{ q?: string; ref?: string }> }) {
  const { client } = await requireStore();
  const { term: query, ref } = searchTerm(await searchParams);
  const term = query.slice(0, 80);
  const guides = term.length >= 2 ? TUTORIAL_GUIDES.filter(guide => guideMatches(guide, term)).slice(0, 6) : [];
  return <div className="ls-search">
    <nav className="ls-search-quick om-stagger" aria-label="Atalhos da busca">
      <Link className="ob-chip" href="/loja/consulta">Consultar CPF</Link>
      <Link className="ob-chip" href="/loja/solicitacoes">Solicitações</Link>
      <Link className="ob-chip" href="/loja/clientes">Clientes</Link>
      <Link className="ob-chip" href="/loja/solicitacoes/nova">Nova solicitação</Link>
    </nav>
    <SearchResults client={client} area="store" query={query} />
    {guides.length > 0 && <section className="ob-card ls-search-guides om-rise" aria-labelledby="busca-tutorial">
      <div className="ob-head"><h2 id="busca-tutorial">No tutorial</h2><Link className="ob-chip" href={ref ? "/loja/tutorial" : `/loja/tutorial?q=${encodeURIComponent(term)}`}>Ver todos</Link></div>
      <ul className="ob-list om-stagger">{guides.map((guide, index) => <li key={guide.slug}><Link href={`/loja/tutorial/${guide.slug}`}><span className="ob-ico" aria-hidden>{index + 1}</span><span className="ob-txt"><strong>{guide.title}</strong><small>{guide.summary}</small></span></Link></li>)}</ul>
    </section>}
    {term.length < 2 && <section className="ob-card ls-search-guides om-rise" aria-labelledby="busca-dicas"><div className="ob-head"><div><h2 id="busca-dicas">O que dá para buscar</h2><p>Digite pelo menos 2 letras no campo acima.</p></div></div>
      <ul className="ls-search-tips om-stagger"><li><strong>Nome ou CPF</strong><small>Clientes e solicitações da loja</small></li><li><strong>Protocolo</strong><small>A solicitação certa, direto</small></li><li><strong>Uma dúvida</strong><small>Os guias do tutorial que falam disso</small></li></ul>
      <Link className="ob-chip" href="/loja/tutorial/buscar">Guia: buscar no painel</Link></section>}
  </div>;
}
