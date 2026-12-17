"use client";

import { useState } from "react";

const plain = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** FAQ with a search box; every word typed must appear in the question or the answer (accents ignored). */
export function FaqSearch({ items }: { items: [string, string][] }) {
  const [query, setQuery] = useState("");
  const words = plain(query).split(/\s+/).filter(Boolean);
  const shown = items.filter(([question, answer]) => words.every((word) => plain(`${question} ${answer}`).includes(word)));
  return <>
    <div className="capp-form">
      <label htmlFor="faq-search">Buscar na ajuda</label>
      <input id="faq-search" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Ex.: boleto, vencimento, contrato" />
    </div>
    {shown.length === 0 && <p className="capp-muted" role="status">Nada encontrado. Abra um pedido no Atendimento que a CredCompras responde.</p>}
    {shown.map(([question, answer]) => <details key={question} className="capp-faq"><summary>{question}</summary><p>{answer}</p></details>)}
  </>;
}
