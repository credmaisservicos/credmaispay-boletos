"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowRight, BadgeDollarSign, ChevronDown, Megaphone, Rocket, Search, ShieldCheck, ShoppingBag, X } from "lucide-react";

export type HelpItem = { q: string; a: string; href?: string; link?: string };
export type HelpTopic = { id: "comecar" | "vender" | "dinheiro" | "divulgar" | "equipe"; title: string; items: HelpItem[] };

const ICONS = { comecar: Rocket, vender: ShoppingBag, dinheiro: BadgeDollarSign, divulgar: Megaphone, equipe: ShieldCheck };
const normalize = (text: string) => text.toLocaleLowerCase("pt-BR").normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Searchable, topic-filtered questions of the store help center. Filtering happens as the person types. */
export function HelpCenterQuestions({ topics, initialTerm, newTicketHref }: { topics: HelpTopic[]; initialTerm: string; newTicketHref?: string }) {
  const [term, setTerm] = useState(initialTerm);
  const [topic, setTopic] = useState<HelpTopic["id"] | "todos">("todos");
  const needle = normalize(term.trim());
  const visible = useMemo(() => topics
    .filter(item => topic === "todos" || item.id === topic)
    .map(item => ({ ...item, items: needle ? item.items.filter(entry => normalize(`${entry.q} ${entry.a}`).includes(needle)) : item.items }))
    .filter(item => item.items.length > 0), [topics, topic, needle]);
  const total = visible.reduce((sum, item) => sum + item.items.length, 0);

  return <section className="chronicle-widget hc-faq" aria-labelledby="hc-faq-title">
    <div className="hc-search" role="search">
      <Search size={20} aria-hidden="true" />
      <label htmlFor="hc-search-input" className="screen-reader-only">Buscar uma dúvida</label>
      <input id="hc-search-input" type="search" value={term} onChange={event => setTerm(event.target.value.slice(0, 80))}
        placeholder="Busque: antecipação, contrato, mensalidade, entrada…" autoComplete="off" />
      {term && <button type="button" className="hc-clear" onClick={() => setTerm("")} aria-label="Limpar busca"><X size={16} aria-hidden="true" /></button>}
    </div>
    <div className="hc-topics" role="group" aria-label="Assuntos">
      <button type="button" aria-pressed={topic === "todos"} onClick={() => setTopic("todos")}>Todos</button>
      {topics.map(item => { const Icon = ICONS[item.id]; return <button key={item.id} type="button" aria-pressed={topic === item.id} onClick={() => setTopic(item.id)}>
        <Icon size={15} aria-hidden="true" />{item.title}
      </button>; })}
    </div>
    <h2 id="hc-faq-title" className="hc-section-title">{needle ? `${total} resultado${total === 1 ? "" : "s"} para “${term.trim()}”` : "Perguntas frequentes"}</h2>
    {visible.length === 0 ? <div className="hc-empty">
      <p><strong>Nada encontrado.</strong> Tente outra palavra, pergunte ao assistente ou fale com a gente.</p>
      <div className="hc-row">
        <button type="button" className="chronicle-button" onClick={() => { setTerm(""); setTopic("todos"); }}>Limpar busca</button>
        {newTicketHref && <Link className="chronicle-button" data-primary href={newTicketHref}>Abrir chamado</Link>}
      </div>
    </div> : visible.map(item => { const Icon = ICONS[item.id]; return <div key={item.id} className="hc-group">
      <h3><span className="hc-group-icon" aria-hidden="true"><Icon size={16} /></span>{item.title}</h3>
      <div className="hc-accordion">
        {item.items.map(entry => <details key={entry.q} open={Boolean(needle) && total <= 3}>
          <summary><span>{entry.q}</span><ChevronDown size={18} aria-hidden="true" /></summary>
          <div className="hc-answer">
            <p>{entry.a}</p>
            {entry.href && entry.link && <Link href={entry.href} className="hc-link">{entry.link}<ArrowRight size={15} aria-hidden="true" /></Link>}
          </div>
        </details>)}
      </div>
    </div>; })}
  </section>;
}

/** Opens the floating store assistant (it listens for this event). */
export function OpenAssistantButton({ className, children }: { className?: string; children: React.ReactNode }) {
  return <button type="button" className={className} onClick={() => window.dispatchEvent(new Event("cmp:assistant-open"))}>{children}</button>;
}
