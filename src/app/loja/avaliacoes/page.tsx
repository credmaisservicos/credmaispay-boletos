import { Star } from "lucide-react";
import { requireStore } from "@/lib/store/context";
import { formatDateTime } from "@/lib/ui/labels";

const stars = (value: number) => "★".repeat(value) + "☆".repeat(5 - value);

/** What customers said about the store in the customer app. */
export default async function StoreRatingsPage() {
  const { client } = await requireStore();
  const { data } = await client.from("customer_ratings").select("id, store_stars, comment, created_at").order("created_at", { ascending: false }).limit(200);
  const rows = data ?? [];
  const average = rows.length ? rows.reduce((sum, row) => sum + row.store_stars, 0) / rows.length : 0;
  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Clientes</p><h1>Avaliações da loja</h1><p>Notas e comentários que os clientes deixaram no app depois da compra.</p></div></div>
    <section className="metric-grid" aria-label="Resumo"><article className="metric-card"><div className="metric-label"><span>Nota média</span><Star size={16} /></div><strong className="metric-value">{rows.length ? average.toFixed(1).replace(".", ",") : "—"}</strong><span className="metric-caption">{rows.length} avaliação(ões)</span></article></section>
    {rows.length === 0 ? <p className="empty-state">Nenhuma avaliação ainda.</p> : <div className="grid gap-3">{rows.map((row) => <article key={row.id} className="detail-card"><p className="rating-stars" aria-label={`${row.store_stars} de 5`}>{stars(row.store_stars)}</p><p className="text-[11px] text-muted">{formatDateTime(row.created_at)}</p>{row.comment && <p className="mt-1 text-[14px]">{row.comment}</p>}</article>)}</div>}
  </div>;
}
