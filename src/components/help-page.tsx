import Link from "next/link";

export type HelpSection = { title: string; items: { q: string; a: string; href?: string; link?: string }[] };

/** Static help: one card per topic with short answers and a link to the screen that does it. */
export function HelpPage({ eyebrow, title, intro, sections, shortcuts }: { eyebrow: string; title: string; intro: string; sections: HelpSection[]; shortcuts: string[] }) {
  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">{eyebrow}</p><h1>{title}</h1><p>{intro}</p></div></div>
    <div className="settings-columns">
      {sections.map((section) => <section key={section.title} className="detail-card">
        <h2>{section.title}</h2>
        <dl className="help-list">{section.items.map((item) => <div key={item.q}><dt>{item.q}</dt><dd>{item.a}{item.href && <> <Link className="table-link" href={item.href}>{item.link ?? "Abrir"}</Link></>}</dd></div>)}</dl>
      </section>)}
      <section className="detail-card"><h2>Atalhos de teclado</h2><ul className="help-shortcuts">{shortcuts.map((item) => <li key={item}>{item}</li>)}</ul></section>
    </div>
  </div>;
}
