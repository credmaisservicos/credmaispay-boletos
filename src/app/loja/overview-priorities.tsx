"use client";

import Link from "next/link";
import { useState } from "react";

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
export function OverviewPriorities({ items }: { items: StorePriorityItem[] }) {
  const [limit, setLimit] = useState(3);
  const shown = items.slice(0, limit);

  if (!items.length) return <p className="overview-muted"> Nenhuma pendência para acompanhar.</p>;

  return <>
    <ul id="store-priority-results" className="overview-priority-list">
      {shown.map(({ key, name, title, owner, detail, href, cta }) => <li key={key}>
        <div className="min-w-0"><strong>{name}</strong><small>{title}</small><small>Quem precisa agir: {owner} · {detail}</small></div>
        <Link href={href} className="chronicle-button" aria-label={`${cta}: ${name}`}>{cta}</Link>
      </li>)}
    </ul>
    {items.length > limit && <div className="pt-3"><button className="chronicle-button" type="button" aria-controls="store-priority-results" onClick={() => setLimit(limit + 4)}>Mostrar mais {Math.min(4, items.length - limit)} pendências</button></div>}
  </>;
}
