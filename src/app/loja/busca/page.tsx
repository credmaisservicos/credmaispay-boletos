import "./busca.css";
import Link from "next/link";
import { PageHeader } from "@/components/chronicle/page-header";
import { ArrowRight, Search } from "lucide-react";
import { SearchForm } from "@/components/search-form";
import { SearchResults } from "@/components/search-results";
import { requireStore } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { TUTORIAL_GUIDES, guideMatches } from "@/lib/store/tutorial";
import { searchTerm } from "@/lib/security/document-ref.mjs";

export default async function StoreSearchPage({ searchParams }: { searchParams: Promise<{ q?: string; ref?: string }> }) {
  const { client, membership } = await requireStore();
  const allowed = { sales: storeCan(membership, "propostas_ler"), payouts: storeCan(membership, "repasses_ler"), customers: storeCan(membership, "clientes_ler") };
  const { term: query, ref } = searchTerm(await searchParams);
  const term = query.slice(0, 80);
  const guides = !ref && term.length >= 2 ? TUTORIAL_GUIDES.filter(guide => guideMatches(guide, term)).slice(0, 6) : [];
  return <div className="chronicle-page chronicle-queue store-list-page ls-search">
    {term.length >= 2 ? <SearchResults client={client} area="store" query={query} allowed={allowed} /> : <>
      <PageHeader title="Buscar no painel" description="Encontre clientes, solicitações, vendas, boletos e antecipações disponíveis para seu perfil." />
      <section className="chronicle-widget">
        <SearchForm role="search" to="/loja/busca" className="ls-search-entry">
          <label htmlFor="search-page">Nome, CPF, telefone, protocolo ou referência do boleto</label>
          <div className="ls-search-controls">
            <input id="search-page" name="q" type="search" placeholder="Nome, CPF, telefone ou protocolo" defaultValue={query} minLength={2} maxLength={100} required aria-describedby="store-search-hint" />
            <button className="chronicle-button" data-primary type="submit"><Search size={16} aria-hidden /> Buscar</button>
          </div>
          <p id="store-search-hint" className="ob-quiet">Digite pelo menos dois caracteres.</p>
        </SearchForm>
      </section>
    </>}
    {guides.length > 0 && <section className="chronicle-widget ls-search-guides" aria-labelledby="busca-tutorial">
      <div className="chronicle-widget-header"><h2 id="busca-tutorial">No tutorial</h2><Link className="chronicle-button" href={ref ? "/loja/tutorial" : `/loja/tutorial?q=${encodeURIComponent(term)}`}>Ver todos</Link></div>
      <ul>{guides.map(guide => <li key={guide.slug}><Link href={`/loja/tutorial/${guide.slug}`}><span><strong>{guide.title}</strong><small>{guide.summary}</small></span><ArrowRight size={16} aria-hidden /></Link></li>)}</ul>
    </section>}
  </div>;
}
