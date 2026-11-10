import Link from "next/link";
import { Star } from "lucide-react";
import { ErrorNote } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { selectByIds } from "@/lib/queries/batch";
import { formatDateTime } from "@/lib/ui/labels";

const stars = (value: number) => "★".repeat(value) + "☆".repeat(5 - value);

/** Customer satisfaction: purchase ratings (store and CredMaisPay) and feedback on answered requests. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function OperatorRatingsPage({ searchParams }: { searchParams: Promise<{ loja?: string; nota?: string }> }) {
  const { client } = await requireOperator();
  const params = await searchParams;
  const storeFilter = UUID.test(params.loja ?? "") ? params.loja! : "";
  const scoreFilter = /^[1-5]$/.test(params.nota ?? "") ? params.nota! : "";
  let ratingsQuery = client.from("customer_ratings").select("id, store_id, sale_id, store_stars, service_stars, comment, created_at").order("created_at", { ascending: false }).limit(300);
  if (storeFilter) ratingsQuery = ratingsQuery.eq("store_id", storeFilter);
  // The score filter matches the store rating or the CredMaisPay rating.
  if (scoreFilter) ratingsQuery = ratingsQuery.or(`store_stars.eq.${scoreFilter},service_stars.eq.${scoreFilter}`);
  const [{ data: ratings, error }, { data: feedback }] = await Promise.all([
    ratingsQuery,
    client.from("customer_requests").select("feedback").not("feedback", "is", null).order("created_at", { ascending: false }).limit(1000),
  ]);
  const { data: stores } = await selectByIds<{ id: string; name: string }>(client, "stores", "id, name", (ratings ?? []).map((row) => row.store_id));
  const storeName = new Map(stores.map((row) => [row.id, row.name]));
  const { data: allStores } = await client.from("stores").select("id, name").order("name").limit(1000);
  const { data: sales } = await selectByIds<{ id: string; application_id: string }>(client, "sales", "id, application_id", (ratings ?? []).map((row) => row.sale_id));
  const applicationBySale = new Map(sales.map((row) => [row.id, row.application_id]));
  const low = (ratings ?? []).filter((row) => row.store_stars <= 2 || row.service_stars <= 2).length;
  const avg = (values: number[]) => values.length ? (values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(1).replace(".", ",") : "—";
  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Resultados</p><h1>Avaliações</h1><p>O que os clientes acham das lojas e do atendimento da CredMaisPay.</p></div></div>
    <form method="get" className="search-form">
      <label className="screen-reader-only" htmlFor="ratings-store">Loja</label>
      <select id="ratings-store" name="loja" defaultValue={storeFilter}><option value="">Todas as lojas</option>{(allStores ?? []).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select>
      <label className="screen-reader-only" htmlFor="ratings-score">Nota (loja ou CredMaisPay)</label>
      <select id="ratings-score" name="nota" defaultValue={scoreFilter}><option value="">Todas as notas</option>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} {n === 1 ? "estrela" : "estrelas"}</option>)}</select>
      <button className="button-secondary" type="submit">Filtrar</button>{(storeFilter || scoreFilter) && <Link className="button-secondary" href="/operador/avaliacoes">Limpar</Link>}
    </form>
    {!error && low > 0 && <p className="info-banner" role="status">{low} avaliação(ões) com nota 1 ou 2 (loja ou CredMaisPay) neste filtro.</p>}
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
      {applicationBySale.get(row.sale_id) && <p className="mt-1"><Link className="table-link" href={`/operador/solicitacoes/${applicationBySale.get(row.sale_id)}`}>Ver solicitação da compra</Link></p>}
    </article>)}</div>}
  </div>;
}
