import "./busca.css";
import Link from "next/link";
import { Search } from "lucide-react";
import { SearchForm } from "@/components/search-form";
import { SearchResults } from "@/components/search-results";
import { requireStore } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { TUTORIAL_GUIDES, guideMatches } from "@/lib/store/tutorial";
import { searchTerm } from "@/lib/security/document-ref.mjs";

export default async function StoreSearchPage({ searchParams }: { searchParams: Promise<{ q?: string; ref?: string }> }) {
  const { client, membership } = await requireStore();
  const canSell = storeCan(membership, "vender");
  const { term: query, ref } = searchTerm(await searchParams);
  const term = query.slice(0, 80);
  const guides = term.length >= 2 ? TUTORIAL_GUIDES.filter(guide => guideMatches(guide, term)).slice(0, 6) : [];
  return <div className="ls-search">
    {term.length >= 2 ? <SearchResults client={client} area="store" query={query} /> : <div className="page-content ob-page">
      <header className="ob-hello"><div><h1>Buscar no painel</h1><p>Encontre um cliente da loja pelo nome, CPF ou telefone, ou uma solicitação pelo protocolo.</p></div></header>
      <section className="ob-card ob-dark">
        <SearchForm role="search" to="/loja/busca" className="ls-search-entry">
          <label htmlFor="search-page">Cliente ou solicitação</label>
          <div className="ob-acts">
            <input id="search-page" name="q" type="search" placeholder="Nome, CPF, telefone ou protocolo" defaultValue={query} minLength={2} maxLength={100} required aria-describedby="store-search-hint" />
            <button className="ob-btn is-dark" type="submit"><Search size={16} aria-hidden /> Buscar</button>
          </div>
          <p id="store-search-hint" className="ob-quiet">Digite pelo menos dois caracteres.</p>
        </SearchForm>
      </section>
    </div>}
    {guides.length > 0 && <section className="ob-card ls-search-guides" aria-labelledby="busca-tutorial">
      <div className="ob-head"><h2 id="busca-tutorial">No tutorial</h2><Link className="ob-chip" href={ref ? "/loja/tutorial" : `/loja/tutorial?q=${encodeURIComponent(term)}`}>Ver todos</Link></div>
      <ul className="ob-list [&_.ob-txt>*]:whitespace-normal">{guides.map(guide => <li key={guide.slug}><Link href={`/loja/tutorial/${guide.slug}`}><span className="ob-txt"><strong>{guide.title}</strong><small>{guide.summary}</small></span></Link></li>)}</ul>
    </section>}
    <nav className="ob-acts ls-search-quick" aria-label="Atalhos da busca">
      <Link className="ob-chip" href="/loja/clientes">Ver clientes</Link>
      <Link className="ob-chip" href="/loja/solicitacoes">Ver solicitações</Link>
      {canSell && <><Link className="ob-chip" href="/loja/consulta">Consultar CPF no crediário</Link><Link className="ob-chip" href="/loja/solicitacoes/nova">Nova solicitação</Link></>}
      {term.length < 2 && <Link className="ob-chip" href="/loja/tutorial/buscar">Aprender a usar a busca</Link>}
    </nav>
  </div>;
}
