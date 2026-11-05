import { Star } from "lucide-react";
import { ErrorNote } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { selectByIds } from "@/lib/queries/batch";
import { formatDateTime } from "@/lib/ui/labels";

const stars = (value: number) => "★".repeat(value) + "☆".repeat(5 - value);

/** Customer satisfaction: purchase ratings (store and CredMaisPay) and feedback on answered requests. */
export default async function OperatorRatingsPage() {
  const { client } = await requireOperator();
  const [{ data: ratings, error }, { data: feedback }] = await Promise.all([
    client.from("customer_ratings").select("id, store_id, store_stars, service_stars, comment, created_at").order("created_at", { ascending: false }).limit(300),
    client.from("customer_requests").select("feedback").not("feedback", "is", null).order("created_at", { ascending: false }).limit(1000),
  ]);
  const { data: stores } = await selectByIds<{ id: string; name: string }>(client, "stores", "id, name", (ratings ?? []).map((row) => row.store_id));
  const storeName = new Map(stores.map((row) => [row.id, row.name]));
  const avg = (values: number[]) => values.length ? (values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(1).replace(".", ",") : "—";
  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Clientes</p><h1>Avaliações</h1><p>O que os clientes acham das lojas e do atendimento da CredMaisPay.</p></div></div>
    <section className="metric-grid" aria-label="Resumo">
      <article className="metric-card"><div className="metric-label"><span>Lojas</span><Star size={16} /></div><strong className="metric-value">{avg((ratings ?? []).map((row) => row.store_stars))}</strong><span className="metric-caption">{(ratings ?? []).length === 300 ? "últimas 300 avaliações" : `${(ratings ?? []).length} avaliação(ões)`}</span></article>
      <article className="metric-card"><div className="metric-label"><span>CredMaisPay</span><Star size={16} /></div><strong className="metric-value">{avg((ratings ?? []).map((row) => row.service_stars))}</strong><span className="metric-caption">nas compras</span></article>
      <article className="metric-card"><div className="metric-label"><span>Atendimento</span><Star size={16} /></div><strong className="metric-value">{avg((feedback ?? []).map((row) => Number(row.feedback)))}</strong><span className="metric-caption">{(feedback ?? []).length === 1000 ? "últimas 1000 respostas avaliadas" : `${(feedback ?? []).length} resposta(s) avaliada(s)`}</span></article>
    </section>
    {error && <ErrorNote retry>Não foi possível carregar as avaliações.</ErrorNote>}
    {error ? null : (ratings ?? []).length === 0 ? <p className="empty-state">Nenhuma avaliação ainda. Os clientes avaliam pelo app depois da compra.</p> : <div className="grid gap-3">{(ratings ?? []).map((row) => <article key={row.id} className="detail-card">
      <p className="text-[12px] text-muted">{storeName.get(row.store_id) ?? "Loja"} · {formatDateTime(row.created_at)}</p>
      <p className="rating-stars">Loja {stars(row.store_stars)} · CredMaisPay {stars(row.service_stars)}</p>
      {row.comment && <p className="mt-1 text-[14px]">{row.comment}</p>}
    </article>)}</div>}
  </div>;
}
