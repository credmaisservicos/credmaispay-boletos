import Link from "next/link";

export type HelpSection = { title: string; items: { q: string; a: string; href?: string; link?: string }[] };

/** Static help: one card per topic with short answers and a link to the screen that does it. */
export function HelpPage({ eyebrow, title, intro, sections, shortcuts, className = "", linkClassName = "table-link", embedded = false }: { eyebrow: string; title: string; intro: string; sections: HelpSection[]; shortcuts: string[]; className?: string; linkClassName?: string; embedded?: boolean }) {
  const Heading = embedded ? "h2" : "h1";
  const Topic = embedded ? "h3" : "h2";
  return <div className={`page-content ${className}`}>
    <div className="page-heading"><div>{eyebrow && <p className="eyebrow">{eyebrow}</p>}<Heading>{title}</Heading>{intro && <p>{intro}</p>}</div></div>
    <div className="settings-columns">
      {sections.map((section) => <section key={section.title} className="detail-card">
        <Topic>{section.title}</Topic>
        <dl className="help-list">{section.items.map((item) => <div key={item.q}><dt>{item.q}</dt><dd>{item.a}{item.href && <> <Link className={linkClassName} href={item.href}>{item.link ?? "Abrir"}</Link></>}</dd></div>)}</dl>
      </section>)}
      {shortcuts.length > 0 && <section className="detail-card"><Topic>Atalhos e navegação</Topic><ul className="help-shortcuts">{shortcuts.map((item) => <li key={item}>{item}</li>)}</ul></section>}
    </div>
  </div>;
}
