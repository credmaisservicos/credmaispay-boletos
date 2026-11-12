import Link from "next/link";
import { TUTORIAL_SECTIONS } from "@/lib/store/tutorial";

/** Section index of the tutorial: a sticky column on desktop, a collapsible block on phones. */
export function TutorialIndex({ currentSlug }: { currentSlug?: string }) {
  const list = (idPrefix: string) => <div className="tu-index">
    <h2 id={`${idPrefix}-titulo`}>Seções</h2>
    <ul aria-labelledby={`${idPrefix}-titulo`}>
      <li><Link href="/loja/tutorial" aria-current={currentSlug ? undefined : "page"}>Início do tutorial</Link></li>
      {TUTORIAL_SECTIONS.map(section => {
        const open = section.guides.some(guide => guide.slug === currentSlug);
        return <li key={section.id}>
          <Link href={`/loja/tutorial#${section.id}`} aria-current={open ? "true" : undefined}>{section.title}</Link>
          {open && <ul className="tu-sub">{section.guides.map(guide => <li key={guide.slug}><Link href={`/loja/tutorial/${guide.slug}`} aria-current={guide.slug === currentSlug ? "page" : undefined}>{guide.title}</Link></li>)}</ul>}
        </li>;
      })}
    </ul>
  </div>;
  return <>
    <nav className="tu-aside" aria-label="Seções do tutorial">{list("tu-desk")}</nav>
    <details className="tu-index-mobile">
      <summary>Seções do tutorial</summary>
      <nav aria-label="Seções do tutorial (celular)">{list("tu-mob")}</nav>
    </details>
  </>;
}
