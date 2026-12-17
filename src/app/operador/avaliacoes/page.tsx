import Link from "next/link";
import { MessageSquareText, Store } from "lucide-react";
import { replyCustomerRating } from "@/app/actions/growth";
import { AdminAlert, AdminEmpty, AdminHeading, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { AdminCsvButton } from "@/components/operator/admin-csv-button";
import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import { requireOperator } from "@/lib/operator/context";
import { selectByIds } from "@/lib/queries/batch";
import type { Database } from "@/lib/supabase/database.types";
import { formatDateTime } from "@/lib/ui/labels";

const stars = (value: number) => "\u2605".repeat(value) + "\u2606".repeat(5 - value);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STAR_VALUES = [5, 4, 3, 2, 1];

export default async function OperatorRatingsPage({ searchParams }: { searchParams: Promise<{ loja?: string; nota?: string; comentario?: string; respondida?: string; erro?: string }> }) {
  const { client } = await requireOperator();
  const params = await searchParams;
  const storeFilter = UUID.test(params.loja ?? "") ? params.loja! : "";
  const scoreFilter = /^[1-5]$/.test(params.nota ?? "") ? params.nota! : "";
  const onlyComments = params.comentario === "1";
  let ratingsQuery = client.from("customer_ratings").select("id, store_id, sale_id, store_stars, service_stars, comment, created_at, reply, replied_at").order("created_at", { ascending: false }).limit(300);
  if (storeFilter) ratingsQuery = ratingsQuery.eq("store_id", storeFilter);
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
  const groups = [["store", "Lojas", "nas compras"], ["service", "CredCompras", "nas compras"], ["support", "Atendimento", "nos pedidos respondidos"]].map(([key, title, note]) => {
    const rows = (totals ?? []).filter((row) => row.group_name === key);
    const buckets = STAR_VALUES.map((star) => ({ star, count: rows.find((row) => row.stars === star)?.total ?? 0 }));
    const count = buckets.reduce((sum, bucket) => sum + bucket.count, 0);
    const average = count ? buckets.reduce((sum, bucket) => sum + bucket.star * bucket.count, 0) / count : null;
    return { title, note, buckets, count, average };
  });
  const filtered = Boolean(storeFilter || scoreFilter || onlyComments);
  const csvRows = [["Data", "Loja", "Nota da loja", "Nota CredCompras", "Comentário"], ...list.map((row) => [formatDateTime(row.created_at), storeName.get(row.store_id) ?? "Loja", String(row.store_stars), String(row.service_stars), row.comment ?? ""])];

  return <AdminScreen>
    <AdminHeading title="Avaliações" description="Notas e comentários enviados pelos clientes depois da compra." actions={<AdminCsvButton filename="avaliacoes.csv" rows={csvRows} label="Exportar CSV" />} />
    {storesError && <AdminAlert tone="warning">Não foi possível carregar as opções de loja.</AdminAlert>}
    {params.respondida && <AdminAlert tone="success">Resposta enviada. O cliente vê no app, junto à compra avaliada.</AdminAlert>}
    {params.erro === "resposta" && <AdminAlert tone="danger">Não foi possível enviar a resposta. Use de 2 a 1.000 caracteres.</AdminAlert>}
    <AdminPanel title="Filtrar avaliações">
      <form method="get" className="a2-rating-filters">
        <label className="a2-field">Loja<select name="loja" defaultValue={storeFilter}><option value="">Todas as lojas</option>{(allStores ?? []).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>
        <label className="a2-field">Nota<select name="nota" defaultValue={scoreFilter}><option value="">Todas as notas</option>{STAR_VALUES.map((n) => <option key={n} value={n}>{n} {n === 1 ? "estrela" : "estrelas"}</option>)}</select></label>
        <label className="a2-rating-check"><input type="checkbox" name="comentario" value="1" defaultChecked={onlyComments} /> Só com comentário</label>
        <button className="a2-button is-secondary" type="submit">Aplicar</button>
        {filtered && <Link className="a2-text-link" href="/operador/avaliacoes">Limpar filtros</Link>}
      </form>
    </AdminPanel>

    {!error && !totalsError && low > 0 && <AdminAlert tone="warning">{low} avaliações com nota 1 ou 2 neste filtro. Elas aparecem primeiro na lista.</AdminAlert>}
    {totalsError || !totals ? <AdminAlert tone="warning">Não foi possível carregar o resumo das avaliações.</AdminAlert> : <div className="a2-rating-summaries">{groups.map(({ title, note, buckets, count, average }) => <section key={title}>
      <header><div><h2>{title}</h2><small>{count} avaliações {note}</small></div><strong>{average === null ? "—" : average.toFixed(1).replace(".", ",")}</strong></header>
      <ol>{buckets.map(({ star, count: bucketCount }) => <li key={star}><span>{star} <span aria-hidden="true">★</span></span><span className="a2-rating-bar"><i className={star <= 2 ? "is-low" : undefined} style={{ width: `${count ? bucketCount / count * 100 : 0}%` }} /></span><b>{bucketCount}</b></li>)}</ol>
    </section>)}</div>}
    {error && <AdminAlert tone="danger">Não foi possível carregar as avaliações.</AdminAlert>}
    {!error && <AdminPanel title="Compras avaliadas" description={`${list.length}${totalsError || !totals ? " avaliações neste recorte" : ` de ${groups[0].count}`} · até 300 avaliações recentes`}>
      {ordered.length === 0 ? <AdminEmpty title="Nenhuma avaliação encontrada" description={filtered ? "Remova algum filtro para ver outras avaliações." : "As avaliações enviadas pelos clientes aparecerão aqui."} /> : <ul className="a2-rating-list">{ordered.map((row) => <li key={row.id} className={isLow(row) ? "is-low" : undefined}>
        <div className="a2-rating-main"><div className="a2-rating-meta"><strong>{storeName.get(row.store_id) ?? "Loja"}</strong><time dateTime={row.created_at}>{formatDateTime(row.created_at)}</time></div>
          <div className="a2-rating-scores"><span>Loja <b>{stars(row.store_stars)}</b></span><span>CredCompras <b>{stars(row.service_stars)}</b></span></div>
          {row.comment && <blockquote>{row.comment}</blockquote>}
          {row.reply && <p className="a2-rating-reply"><strong>Resposta enviada</strong>{row.reply}{row.replied_at && <small>{formatDateTime(row.replied_at)}</small>}</p>}
          <div className="a2-option-row">{applicationBySale.get(row.sale_id) && <Link className="a2-button is-secondary" href={`/operador/solicitacoes/${applicationBySale.get(row.sale_id)}`}>Ver compra</Link>}<Link className="a2-button is-secondary" href={`/operador/lojas/${row.store_id}`}><Store size={14} /> Abrir loja</Link></div>
        </div>
        <details className="a2-rating-response"><summary><MessageSquareText size={14} /> {row.reply ? "Editar resposta" : "Responder"}</summary><form action={replyCustomerRating}>
          <input type="hidden" name="id" value={row.id} /><label className="a2-field">Resposta para o cliente<textarea name="reply" required minLength={2} maxLength={1000} rows={4} defaultValue={row.reply ?? ""} /></label>
          <AdminSubmit pendingLabel="Enviando…">Enviar resposta</AdminSubmit>
        </form></details>
      </li>)}</ul>}
    </AdminPanel>}
  </AdminScreen>;
}
