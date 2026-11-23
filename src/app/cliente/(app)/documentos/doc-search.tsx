"use client";

import { useState } from "react";
import { FileCheck2, FileText, Receipt } from "lucide-react";

export type DocGroup = { id: string; title: string; meta: string; docs: { href: string; label: string; kind: "contract" | "payoff" | "receipt" }[] };

const plain = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const ICONS = { contract: FileText, payoff: FileCheck2, receipt: Receipt };

/** Per-purchase documents with a search box over product, store, protocol and document name (done on the device). */
export function DocSearch({ groups }: { groups: DocGroup[] }) {
  const [query, setQuery] = useState("");
  const words = plain(query).split(/\s+/).filter(Boolean);
  const matches = (text: string) => words.every((word) => plain(text).includes(word));
  const shown = groups.flatMap((group) => {
    if (matches(`${group.title} ${group.meta}`)) return [group];
    const docs = group.docs.filter((doc) => matches(`${group.title} ${group.meta} ${doc.label}`));
    return docs.length ? [{ ...group, docs }] : [];
  });
  return <>
    {groups.length === 0 && <p className="capp-muted">Os contratos e recibos das suas compras aparecerão aqui.</p>}
    {groups.length > 0 && <div className="capp-form">
      <label htmlFor="doc-search">Buscar documento</label>
      <input id="doc-search" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Ex. contrato, loja ou produto" />
    </div>}
    {words.length > 0 && shown.length === 0 && <p className="capp-muted" role="status">Nenhum documento encontrado. Tente o nome do produto, da loja ou o protocolo.</p>}
    {shown.map((group) => <section key={group.id} className="capp-card">
      <div className="capp-card-head"><FileText size={18} /><h2>{group.title}</h2></div>
      <p className="capp-muted">{group.meta}</p>
      <div className="capp-doc-list">{group.docs.map((doc) => {
        const Icon = ICONS[doc.kind];
        return <a className="action-control" key={doc.href} href={doc.href}><Icon size={16} aria-hidden /> {doc.label}</a>;
      })}</div>
      {!group.docs.length && <p className="capp-muted">Os documentos desta compra ainda não estão disponíveis.</p>}
    </section>)}
  </>;
}
