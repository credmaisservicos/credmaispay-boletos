import Link from "next/link";

export type HelpSection = { title: string; items: { q: string; a: string; href?: string; link?: string }[] };

/** Static help: one card per topic with short answers and a link to the screen that does it. */
export function HelpPage({ eyebrow, title, intro, sections, shortcuts, className = "", linkClassName = "table-link" }: { eyebrow: string; title: string; intro: string; sections: HelpSection[]; shortcuts: string[]; className?: string; linkClassName?: string }) {
  return <div className={`page-content ${className}`}>
    <div className="page-heading"><div><p className="eyebrow">{eyebrow}</p><h1>{title}</h1><p>{intro}</p></div></div>
    <div className="settings-columns">
      {sections.map((section) => <section key={section.title} className="detail-card">
        <h2>{section.title}</h2>
        <dl className="help-list">{section.items.map((item) => <div key={item.q}><dt>{item.q}</dt><dd>{item.a}{item.href && <> <Link className={linkClassName} href={item.href}>{item.link ?? "Abrir"}</Link></>}</dd></div>)}</dl>
      </section>)}
      <section className="detail-card"><h2>Atalhos e navegação</h2><ul className="help-shortcuts">{shortcuts.map((item) => <li key={item}>{item}</li>)}</ul></section>
    </div>
  </div>;
}
