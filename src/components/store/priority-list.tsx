"use client";

import Link from "next/link";
import { useState } from "react";
import { CheckCircle2 } from "lucide-react";

export type StorePriorityItem = {
  key: string;
  kind: "documentos" | "aprovadas" | "entradas" | "contratos" | "lembretes";
  name: string;
  tone: "info" | "approved";
  title: string;
  owner: "Loja" | "Cliente" | "Cliente e loja";
  detail: string;
  href: string;
  cta: string;
};

/** Home overview: show the first three actionable items and expand only when needed. */
export function StorePriorityList({ items }: { items: StorePriorityItem[] }) {
  const [limit, setLimit] = useState(3);
  const shown = items.slice(0, limit);

  if (!items.length) return <p className="side-empty"><CheckCircle2 size={18} aria-hidden /> Nenhuma pendência para acompanhar.</p>;

  return <>
    <ul id="store-priority-results" className="action-list">
      {shown.map(({ key, name, tone, title, owner, detail, href, cta }) => <li key={key} className={`action-item is-${tone}`}>
        <div className="min-w-0"><strong>{name}</strong><small>{title}</small><small>Quem precisa agir: {owner} · {detail}</small></div>
        <Link href={href} className="button-secondary shrink-0" aria-label={`${cta}: ${name}`}>{cta}</Link>
      </li>)}
    </ul>
    {items.length > limit && <div className="store-priority-more"><button className="button-secondary" type="button" aria-controls="store-priority-results" onClick={() => setLimit(limit + 4)}>Mostrar mais {Math.min(4, items.length - limit)} pendências</button></div>}
  </>;
}
