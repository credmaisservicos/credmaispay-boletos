import { PageHeader } from "@/components/chronicle/page-header";
import { storeCan } from "@/lib/store/permissions";
import "./tutorial.css";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Search } from "lucide-react";
import { requireStore } from "@/lib/store/context";
import { START_HERE, TUTORIAL_SECTIONS, findGuide, guideForPath, guideMatches } from "@/lib/store/tutorial";
import { TutorialIndex } from "./tutorial-index";
import { GuideReadMark, SectionProgress } from "./guide-progress";

/** Store tutorial: documentation of every store screen, static content from src/lib/store/tutorial.ts. */
export default async function StoreTutorialPage({ searchParams }: { searchParams: Promise<{ q?: string; tela?: string }> }) {
  const { membership } = await requireStore();
  const canOpenTicket = storeCan(membership, "suporte_editar");
  const params = await searchParams;
  // Preserve contextual tutorial links. The slug comes from our guides.
  if (params.tela) {
    const guide = guideForPath(String(params.tela).slice(0, 200));
    redirect(guide ? `/loja/tutorial/${guide.slug}` : "/loja/tutorial");
  }
  const term = typeof params.q === "string" ? params.q.trim().slice(0, 80) : "";
  const sections = TUTORIAL_SECTIONS.map(section => ({ ...section, guides: section.guides.filter(guide => guideMatches(guide, term)) })).filter(section => section.guides.length > 0);
  const found = sections.reduce((total, section) => total + section.guides.length, 0);
  const start = START_HERE.map(findGuide).filter(guide => guide !== undefined);
  return <div className="chronicle-page chronicle-queue store-list-page tu-page">
    <PageHeader title="Tutorial" description="Encontre o passo a passo das tarefas da loja."
      actions={<><Link className="chronicle-button" href="/loja/treinamento">Treinamento</Link>{canOpenTicket && <Link className="chronicle-button" href="/loja/suporte?novo=1#novo">Abrir chamado</Link>}</>} />
    <div className="tu-layout">
      <TutorialIndex />
      <div className="tu-main">
        <form role="search" className="tu-search" action="/loja/tutorial">
          <Search size={16} aria-hidden="true" />
          <label className="screen-reader-only" htmlFor="tutorial-busca">Buscar no tutorial</label>
          <input id="tutorial-busca" name="q" type="search" defaultValue={term} maxLength={80} placeholder="Ex.: aceite, repasse, estoque, equipe" />
          <button className="chronicle-button" data-primary type="submit">Buscar</button>
        </form>
        {term
          ? <p className="form-microcopy" role="status">{found === 0 ? `Nenhum guia para “${term}”.` : `${found} ${found === 1 ? "guia encontrado" : "guias encontrados"} para “${term}”.`} <Link href="/loja/tutorial">Limpar busca</Link></p>
          : <section className="chronicle-widget tu-start" aria-labelledby="tu-comece">
            <div className="chronicle-widget-header"><div><h2 id="tu-comece">Comece por aqui</h2><p>O caminho de uma loja nova, da primeira venda ao primeiro repasse.</p></div></div>
            <ol className="tu-path">{start.map(guide => <li key={guide.slug}><Link href={`/loja/tutorial/${guide.slug}`}>{guide.title}</Link></li>)}</ol>
          </section>}
        {term && found === 0 && <section className="chronicle-widget tu-empty" aria-label="Sem resultados"><p>Tente outra palavra ou abra a lista de seções do tutorial.</p></section>}
        <div className="tu-sections">{sections.map(section => <section key={section.id} id={section.id} className="chronicle-widget tu-section" aria-labelledby={`${section.id}-titulo`}>
          <div className="chronicle-widget-header"><div><h2 id={`${section.id}-titulo`}>{section.title}</h2><p>{section.summary}</p></div></div>
          {!term && <SectionProgress slugs={section.guides.map(guide => guide.slug)} />}
          <ul className="tu-guides">{section.guides.map(guide => <li key={guide.slug}><Link href={`/loja/tutorial/${guide.slug}${term ? `?busca=${encodeURIComponent(term)}` : ""}`}><strong>{guide.title}<GuideReadMark slug={guide.slug} /></strong><small>{guide.summary}</small></Link></li>)}</ul>
        </section>)}</div>
      </div>
    </div>
  </div>;
}
