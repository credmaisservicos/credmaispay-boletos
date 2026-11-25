import "../tutorial.css";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowUpRight } from "lucide-react";
import { requireStore } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { TUTORIAL_ACCESS, TUTORIAL_GUIDES, findGuide, sectionOf, type TutorialAccess } from "@/lib/store/tutorial";
import { TutorialIndex } from "../tutorial-index";
import { GuideReadButton } from "../guide-progress";

/** One tutorial guide: numbered steps, attention notes, buttons to the real screens, previous/next and related guides. */
export default async function StoreTutorialGuidePage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams?: Promise<{ busca?: string; ajuda?: string }> }) {
  const { membership } = await requireStore();
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const term = typeof query?.busca === "string" ? query.busca.trim().slice(0, 80) : "";
  const helpTerm = typeof query?.ajuda === "string" ? query.ajuda.trim().slice(0, 80) : "";
  const indexHref = term ? `/loja/tutorial?q=${encodeURIComponent(term)}` : "/loja/tutorial";
  const guide = findGuide(slug);
  if (!guide) notFound();
  const section = sectionOf(guide.slug);
  const index = TUTORIAL_GUIDES.findIndex(item => item.slug === guide.slug);
  const previous = TUTORIAL_GUIDES[index - 1];
  const next = TUTORIAL_GUIDES[index + 1];
  // Same rule as the menu: the store admin sees everything; staff by profile. Pages re-check on open.
  const can = (access: TutorialAccess) => access === "todos" || (access === "responsavel" ? membership.role === "store_admin" : storeCan(membership, access));
  const related = (guide.related ?? []).map(findGuide).filter(item => item !== undefined).filter(item => can(item.access));
  const links = guide.links.filter(link => can(link.access ?? guide.access));
  return <div className="page-content store-list-page ob-page tu-page">
    <div className="tu-layout">
      <TutorialIndex currentSlug={guide.slug} />
      <article className="tu-main" aria-labelledby="tu-guia-titulo">
        <header className="ob-card">
          <ol className="tu-crumbs" aria-label="Você está em"><li><Link href={helpTerm ? `/loja/ajuda?q=${encodeURIComponent(helpTerm)}#ajuda-resultados` : indexHref}>{helpTerm ? "Voltar à busca da ajuda" : term ? "Voltar à busca no tutorial" : "Tutorial"}</Link></li>{section && <li><Link href={`${indexHref}#${section.id}`}>{section.title}</Link></li>}</ol>
          <h1 id="tu-guia-titulo" className="ob-dark-title">{guide.title}</h1>
          <p className="tu-lead">{guide.summary}</p>
          <div className="ob-chips"><span className="ob-chip">Quem pode: {TUTORIAL_ACCESS[guide.access]}</span>{!can(guide.access) && <span className="ob-chip">Seu acesso não inclui esta tarefa</span>}<GuideReadButton slug={guide.slug} /></div>
        </header>
        <div className="tu-guide-grid">
          <section className="ob-card" aria-labelledby="tu-passos"><h2 id="tu-passos">Passo a passo</h2>
            <ol className="tu-steps">{guide.steps.map(step => <li key={step}><span>{step}</span></li>)}</ol>
          </section>
          <div className="tu-main">
            <section className="ob-card tu-start" aria-labelledby="tu-abrir"><h2 id="tu-abrir">Abrir esta tela</h2>
              {links.length
                ? <div className="tu-open">{links.map((link, position) => <Link key={link.href} className={`ob-btn${position === 0 ? " is-dark" : " tu-btn-line"}`} href={link.href}>{link.label}<ArrowUpRight size={15} aria-hidden="true" /></Link>)}</div>
                : <p className="ob-quiet">Seu acesso não abre esta tela. Peça ao responsável da loja.</p>}
            </section>
            {guide.notes.length > 0 && <section className="ob-card" aria-labelledby="tu-atencao"><h2 id="tu-atencao">Atenção</h2>
              <ul className="tu-notes">{guide.notes.map(note => <li key={note}>{note}</li>)}</ul>
            </section>}
            {related.length > 0 && <section className="ob-card" aria-labelledby="tu-relacionados"><h2 id="tu-relacionados">Guias relacionados</h2>
              <ul className="tu-guides">{related.map(item => <li key={item.slug}><Link href={`/loja/tutorial/${item.slug}`}><strong>{item.title}</strong><small>{item.summary}</small></Link></li>)}</ul>
            </section>}
          </div>
        </div>
        <nav className="tu-pager" aria-label="Guia anterior e próximo">
          {previous ? <Link href={`/loja/tutorial/${previous.slug}`}><small>Anterior</small><strong>{previous.title}</strong></Link> : null}
          {next && <Link className="is-next" href={`/loja/tutorial/${next.slug}`}><small>Próximo</small><strong>{next.title}</strong></Link>}
        </nav>
      </article>
    </div>
  </div>;
}
