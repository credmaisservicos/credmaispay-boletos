"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { CheckCircle2 } from "lucide-react";

const categories = [
  { value: "todas", label: "Todas as pendências" },
  { value: "documentos", label: "Documentos e informações" },
  { value: "aprovadas", label: "Vendas aprovadas" },
  { value: "entradas", label: "Entradas pendentes" },
  { value: "contratos", label: "Aceite de contratos" },
  { value: "lembretes", label: "Lembretes" },
] as const;

export type StorePriorityItem = {
  key: string;
  kind: Exclude<(typeof categories)[number]["value"], "todas">;
  name: string;
  tone: "info" | "approved";
  title: string;
  owner: "Loja" | "Cliente" | "Cliente e loja";
  detail: string;
  href: string;
  cta: string;
};

export function StorePriorityList({ items }: { items: StorePriorityItem[] }) {
  const params = useSearchParams();
  const requested = params.get("pendencias");
  const category = categories.find((item) => item.value === requested)?.value ?? "todas";
  return <PriorityResults category={category} items={items} />;
}

function PriorityResults({ category, items }: { category: (typeof categories)[number]["value"]; items: StorePriorityItem[] }) {
  const [expansion, setExpansion] = useState({ category, limit: 3 });
  const limit = expansion.category === category ? expansion.limit : 3;
  const filtered = category === "todas" ? items : items.filter((item) => item.kind === category);
  const shown = filtered.slice(0, limit);

  function selectCategory(value: string) {
    const url = new URL(window.location.href);
    if (value === "todas") url.searchParams.delete("pendencias");
    else url.searchParams.set("pendencias", value);
    window.history.pushState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }

  return <>
    <div className="store-priority-filter">
      <label htmlFor="store-priority-kind">Tipo de pendência</label>
      <select id="store-priority-kind" value={category} onChange={(event) => selectCategory(event.target.value)}>
        {categories.map(({ value, label }) => <option key={value} value={value}>{label} ({value === "todas" ? items.length : items.filter((item) => item.kind === value).length})</option>)}
      </select>
      <p role="status">{filtered.length ? `${shown.length} de ${filtered.length} pendências carregadas` : "Nenhuma pendência deste tipo entre os registros carregados."}</p>
    </div>
    {filtered.length === 0 && <p className="side-empty"><CheckCircle2 size={18} aria-hidden /> Você pode escolher outro tipo de pendência.</p>}
    <ul id="store-priority-results" className="action-list">{shown.map(({ key, name, tone, title, owner, detail, href, cta }) => <li key={key} className={`action-item is-${tone}`}>
      <div className="min-w-0"><strong>{name}</strong><small>{title}</small><small>Quem precisa agir: {owner} · {detail}</small></div>
      <Link href={href} className="button-secondary shrink-0" aria-label={`${cta}: ${name}`}>{cta}</Link>
    </li>)}</ul>
    {filtered.length > limit && <div className="store-priority-more"><button className="button-secondary" type="button" aria-controls="store-priority-results" onClick={() => setExpansion({ category, limit: limit + 4 })}>Mostrar mais {Math.min(4, filtered.length - limit)} pendências</button></div>}
  </>;
}
