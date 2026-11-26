import { PendingSubmit } from "@/components/pending-submit";
import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import Link from "next/link";
import { Search } from "lucide-react";
import { ErrorNote } from "@/components/ui";
import { ModalAction } from "@/components/modal-action";
import { replyCustomerRating } from "@/app/actions/growth";
import { CsvButton } from "@/components/operator/csv-button";
import { requireOperator } from "@/lib/operator/context";
import { selectByIds } from "@/lib/queries/batch";
import type { Database } from "@/lib/supabase/database.types";
import { formatDateTime } from "@/lib/ui/labels";
import "./avaliacoes.css";

const stars = (value: number) => "★".repeat(value) + "☆".repeat(5 - value);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STAR_VALUES = [5, 4, 3, 2, 1];

/** Customer satisfaction: purchase ratings (store and CredMaisPay) and feedback on answered requests. Low scores and comments come first. */
export default async function OperatorRatingsPage({ searchParams }: { searchParams: Promise<{ loja?: string; nota?: string; comentario?: string; respondida?: string; erro?: string }> }) {
  const { client } = await requireOperator();
  const params = await searchParams;
  const storeFilter = UUID.test(params.loja ?? "") ? params.loja! : "";
  const scoreFilter = /^[1-5]$/.test(params.nota ?? "") ? params.nota! : "";
  const onlyComments = params.comentario === "1";
  let ratingsQuery = client.from("customer_ratings").select("id, store_id, sale_id, store_stars, service_stars, comment, created_at, reply, replied_at").order("created_at", { ascending: false }).limit(300);
  if (storeFilter) ratingsQuery = ratingsQuery.eq("store_id", storeFilter);
  // The score filter matches the store rating or the CredMaisPay rating.
  if (scoreFilter) ratingsQuery = ratingsQuery.or(`store_stars.eq.${scoreFilter},service_stars.eq.${scoreFilter}`);
  if (onlyComments) ratingsQuery = ratingsQuery.not("comment", "is", null).neq("comment", "");
  const [{ data: ratings, error }, { data: totalsData, error: totalsError }] = await Promise.all([
    ratingsQuery,
    client.rpc("operator_ratings_totals", { p_store_id: storeFilter || null, p_score: scoreFilter ? Number(scoreFilter) : null, p_comments: onlyComments }),
  ]);
  const totals = totalsData as Database["public"]["Functions"]["operator_ratings_totals"]["Returns"] | null;
  const { data: stores } = await selectByIds<{ id: string; name: string }>(client, "stores", "id, name", (ratings ?? []).map((row) => row.store_id));
  const storeName = new Map(stores.map((row) => [row.id, row.name]));
  const { data: allStores, error: storesError } = await loadOperatorStoreOptions(client);
  const { data: sales } = await selectByIds<{ id: string; application_id: string }>(client, "sales", "id, application_id", (ratings ?? []).map((row) => row.sale_id));
  const applicationBySale = new Map(sales.map((row) => [row.id, row.application_id]));
  const list = ratings ?? [];
  const isLow = (row: (typeof list)[number]) => row.store_stars <= 2 || row.service_stars <= 2;
  const low = totals?.find((row) => row.group_name === "low")?.total ?? 0;
  const ordered = [...list.filter(isLow), ...list.filter((row) => !isLow(row))];
  const groups = [["store", "Lojas", "nas compras"], ["service", "CredMaisPay", "nas compras"], ["support", "Atendimento", "em todos os pedidos respondidos"]].map(([key, title, note]) => {
    const rows = (totals ?? []).filter((row) => row.group_name === key);
    const buckets = STAR_VALUES.map((star) => ({ star, count: rows.find((row) => row.stars === star)?.total ?? 0 }));
    const count = buckets.reduce((sum, bucket) => sum + bucket.count, 0);
    const average = count ? buckets.reduce((sum, bucket) => sum + bucket.star * bucket.count, 0) / count : null;
    return { title, note, buckets, count, average };
  });
  const filtered = Boolean(storeFilter || scoreFilter || onlyComments);

  return <div className="page-content ob-page av-page">
    {storesError && <ErrorNote retry>Não foi possível carregar as opções de loja.</ErrorNote>}
    <header className="ob-hello">
      <div><p>O que os clientes acham das lojas e do atendimento da CredMaisPay.</p><h1>Avaliações</h1></div>
      <div className="ob-acts"><CsvButton filename="avaliacoes.csv" label="Exportar CSV" rows={[["Data", "Loja", "Nota da loja", "Nota CredMaisPay", "Comentário"], ...list.map((row) => [formatDateTime(row.created_at), storeName.get(row.store_id) ?? "Loja", String(row.store_stars), String(row.service_stars), row.comment ?? ""])]} /></div>
    </header>
    {params.respondida && <p className="info-banner" role="status">Resposta enviada. O cliente vê no app, na compra avaliada.</p>}
    {params.erro === "resposta" && <p className="form-error" role="alert">Não foi possível enviar a resposta. Escreva de 2 a 1.000 caracteres e tente de novo.</p>}
    <form method="get" className="ob-search av-filter" role="search">
      <Search size={16} aria-hidden="true" />
      <label className="screen-reader-only" htmlFor="ratings-store">Loja</label>
      <select id="ratings-store" name="loja" defaultValue={storeFilter}><option value="">Todas as lojas</option>{(allStores ?? []).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select>
      <label className="screen-reader-only" htmlFor="ratings-score">Nota (loja ou CredMaisPay)</label>
      <select id="ratings-score" name="nota" defaultValue={scoreFilter}><option value="">Todas as notas</option>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} {n === 1 ? "estrela" : "estrelas"}</option>)}</select>
      <label className="av-check"><input type="checkbox" name="comentario" value="1" defaultChecked={onlyComments} /> Só com comentário</label>
      <button className="ob-chip is-on" type="submit">Filtrar</button>{filtered && <Link className="ob-chip" href="/operador/avaliacoes">Limpar</Link>}
    </form>
    {!error && !totalsError && low > 0 && <p className="info-banner" role="status">{low} avaliação(ões) com nota 1 ou 2 (loja ou CredMaisPay) neste filtro. Na lista, as notas baixas aparecem primeiro.</p>}

    {totalsError || !totals ? <ErrorNote retry>Não foi possível carregar o resumo das avaliações.</ErrorNote> : <div className="av-top om-stagger">{groups.map(({ title, note, buckets, count, average }) => <section key={title} className="ob-card av-score" aria-label={title}>
      <div className="ob-head"><h2>{title}</h2><span className="av-stars" aria-hidden="true">{average === null ? "☆☆☆☆☆" : stars(Math.round(average))}</span></div>
      <span className="ob-big">{average === null ? "—" : average.toFixed(1).replace(".", ",")}</span>
      <p className="ob-quiet">{count} avaliação(ões) {note}</p>
      <ol className="ob-bars">{buckets.map(({ star, count: bucketCount }) => <li key={star}><div><span>{star} ★</span><span className="ob-track"><i className={`om-grow${star <= 2 ? " av-low" : ""}`} style={{ width: `${count ? bucketCount / count * 100 : 0}%` }} /></span><b>{bucketCount}</b></div></li>)}</ol>
    </section>)}</div>}

    {error && <ErrorNote retry>Não foi possível carregar as avaliações.</ErrorNote>}
    {!error && <section className="ob-card" aria-labelledby="av-list-title">
      <div className="ob-head"><div><h2 id="av-list-title">Avaliações das compras</h2><p>{list.length}{totalsError || !totals ? " neste recorte" : ` de ${groups[0].count}`} · lista e CSV com até 300 avaliações recentes</p></div></div>
      {ordered.length === 0 ? <div className="ob-ghost">{filtered ? "Nenhuma avaliação neste filtro. Tire um filtro para ver mais." : "Nenhuma avaliação ainda. Os clientes avaliam pelo app depois da compra."}</div> : <ul className="av-list om-stagger">{ordered.map((row) => <li key={row.id} className={isLow(row) ? "is-low" : undefined}>
        <div className="av-meta"><strong>{storeName.get(row.store_id) ?? "Loja"}</strong><small>{formatDateTime(row.created_at)}</small></div>
        <p className="av-stars">Loja {stars(row.store_stars)} · CredMaisPay {stars(row.service_stars)}</p>
        {row.comment && <blockquote>{row.comment}</blockquote>}
        {row.reply && <p className="av-reply"><strong>Resposta da CredMaisPay</strong>{row.reply}{row.replied_at ? <small>{formatDateTime(row.replied_at)}</small> : null}</p>}
        <div className="av-acts">{applicationBySale.get(row.sale_id) && <Link className="ob-chip" href={`/operador/solicitacoes/${applicationBySale.get(row.sale_id)}`}>Ver solicitação da compra</Link>}<Link className="ob-chip" href={`/operador/lojas/${row.store_id}`}>Abrir loja</Link>
          <ModalAction label={row.reply ? "Editar resposta" : "Responder"} title="Responder à avaliação" subtitle={storeName.get(row.store_id) ?? "Loja"} triggerClassName="ob-chip">
            <form action={replyCustomerRating} className="decision-form"><input type="hidden" name="id" value={row.id} />
              <label htmlFor={`reply-${row.id}`}>Resposta para o cliente</label><textarea id={`reply-${row.id}`} name="reply" required minLength={2} maxLength={1000} rows={4} defaultValue={row.reply ?? ""} />
              <PendingSubmit pendingLabel="Enviando?" className="ob-btn is-dark">Enviar resposta</PendingSubmit></form>
          </ModalAction></div>
      </li>)}</ul>}
    </section>}
  </div>;
}
