"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, Search } from "lucide-react";
import type { HelpSection } from "@/components/help-page";
import { matchesQuery } from "@/lib/operator/system-module";

/** Help center: search across every answer, one chip per topic, shortcuts at hand. */
export function HelpCenter({ sections, shortcuts }: { sections: HelpSection[]; shortcuts: string[] }) {
  const [query, setQuery] = useState("");
  const [topic, setTopic] = useState("");
  const visible = useMemo(() => sections.filter((section) => !topic || section.title === topic)
    .map((section) => ({ ...section, items: section.items.filter((item) => matchesQuery(`${section.title} ${item.q} ${item.a}`, query)) }))
    .filter((section) => section.items.length > 0), [sections, query, topic]);
  const total = visible.reduce((sum, section) => sum + section.items.length, 0);
  return <div className="hp-layout">
    <div className="hp-main">
      <div className="hp-tools">
        <label className="ob-search"><Search size={16} aria-hidden="true" /><span className="screen-reader-only">Buscar na ajuda</span><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="O que você precisa fazer? Ex.: 2FA, repasse, baixa" /></label>
        <div className="ob-chips" role="group" aria-label="Filtrar por assunto">
          <button type="button" className={`ob-chip${topic === "" ? " is-on" : ""}`} aria-pressed={topic === ""} onClick={() => setTopic("")}>Tudo</button>
          {sections.map((section) => <button key={section.title} type="button" className={`ob-chip${topic === section.title ? " is-on" : ""}`} aria-pressed={topic === section.title} onClick={() => setTopic(section.title)}>{section.title}</button>)}
        </div>
        <p className="ob-quiet" role="status">{total} resposta(s){query ? ` para “${query}”` : ""}</p>
      </div>
      {total === 0 && <p className="ob-ghost">Nada encontrado. Tente outra palavra ou escolha “Tudo”.</p>}
      {visible.map((section) => <section key={section.title} className="ob-card" aria-labelledby={`hp-${section.title}`}>
        <div className="ob-head"><h2 id={`hp-${section.title}`}>{section.title}</h2><span className="ob-label">{section.items.length}</span></div>
        <div className="hp-items">{section.items.map((item) => <details key={item.q} className="hp-item" open={Boolean(query)}>
          <summary>{item.q}</summary>
          <p>{item.a}</p>
          {item.href && <Link className="ob-chip" href={item.href}>{item.link ?? "Abrir"} <ArrowRight size={13} aria-hidden="true" /></Link>}
        </details>)}</div>
      </section>)}
    </div>
    <aside className="ob-card ob-dark hp-shortcuts"><div className="ob-head"><h2>Atalhos e navegação</h2></div>
      <ul>{shortcuts.map((item) => <li key={item}>{item}</li>)}</ul></aside>
  </div>;
}
