import Link from "next/link";
import { COMMERCE_LABELS, type CommerceHit, type CommerceKind } from "@/lib/queries/search-commerce";
import { formatCents } from "@/lib/ui/labels";

export function CommerceSearchHits({ kind, hits }: { kind: CommerceKind; hits: CommerceHit[] }) {
  const heading = `search-${kind}`;
  return <section className="ob-card" aria-labelledby={heading}>
    <div className="ob-head"><h2 id={heading}>{COMMERCE_LABELS[kind]}</h2><span className="ob-label">{hits.length}</span></div>
    {hits.length ? <ul className="ob-list">{hits.map((item) => <li key={item.id}><Link href={item.href} data-search-hit>
      <span className="ob-txt"><strong>{item.label} · {formatCents(item.amountCents)}</strong>{item.detail && <small>{item.detail}</small>}</span><span className="ob-arrow" aria-hidden="true">→</span>
    </Link></li>)}</ul> : <p className="ob-ghost">Nenhum resultado deste tipo.</p>}
  </section>;
}
