"use client";

import { useState } from "react";
import { FileCheck2, FileText, Receipt } from "lucide-react";
import Link from "next/link";

export type DocGroup = { id: string; title: string; meta: string; docs: { href: string; label: string; kind: "contract" | "payoff" | "receipt" }[] };

const plain = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const ICONS = { contract: FileText, payoff: FileCheck2, receipt: Receipt };
const TYPES = [{ id: "all", label: "Todos" }, { id: "contract", label: "Contratos" }, { id: "receipt", label: "Recibos" }, { id: "payoff", label: "Quitação" }] as const;

/** Per-purchase documents with a search box over product, store, protocol and document name (done on the device). */
export function DocSearch({ groups }: { groups: DocGroup[] }) {
  const [query, setQuery] = useState("");
  const [type, setType] = useState<(typeof TYPES)[number]["id"]>("all");
  const words = plain(query).split(/\s+/).filter(Boolean);
  const matches = (text: string) => words.every((word) => plain(text).includes(word));
  const shown = groups.flatMap((group) => {
    if (type === "all" && matches(`${group.title} ${group.meta}`)) return [group];
    const docs = group.docs.filter((doc) => (type === "all" || type === doc.kind) && matches(`${group.title} ${group.meta} ${doc.label}`));
    return docs.length ? [{ ...group, docs }] : [];
  });
  return <>
    {groups.length === 0 && <p className="capp-muted">Os contratos e recibos das suas compras aparecerão aqui.</p>}
    {groups.length > 0 && <section className="capp-card capp-form" aria-label="Filtrar documentos">
      <label htmlFor="doc-search">Buscar documento</label>
      <input id="doc-search" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Produto, loja ou protocolo" />
      <div className="capp-finance-toolbar" role="group" aria-label="Tipo de documento">
        {TYPES.map((item) => <button key={item.id} type="button" className={`capp-button${item.id === type ? "" : " is-secondary"}`} aria-pressed={item.id === type} onClick={() => setType(item.id)}>{item.label}</button>)}
      </div>
    </section>}
    {(words.length > 0 || type !== "all") && shown.length === 0 && <div className="capp-empty"><strong role="status">Nenhum documento encontrado</strong><small>{type === "receipt" ? "Os recibos ficam disponíveis quando o pagamento é confirmado." : "Tente outro tipo de documento, produto, loja ou protocolo."}</small><button type="button" className="capp-button is-secondary" onClick={() => { setQuery(""); setType("all"); }}>Limpar filtros</button></div>}
    {shown.map((group) => <section key={group.id} className="capp-card">
      <div className="capp-card-head"><FileText size={18} aria-hidden /><h2>{group.title}</h2></div>
      <p className="capp-muted">{group.meta}</p>
      <div className="capp-doc-list">{group.docs.map((doc) => {
        const Icon = ICONS[doc.kind];
        return <a className="action-control" key={doc.href} href={doc.href}><Icon size={16} aria-hidden /> {doc.label}</a>;
      })}</div>
      {!group.docs.length && <p className="capp-muted">Os documentos desta compra ainda não estão disponíveis. <Link className="capp-back-link action-control" href={`/cliente/compras/${group.id}`}>Ver situação da compra</Link></p>}
    </section>)}
  </>;
}
