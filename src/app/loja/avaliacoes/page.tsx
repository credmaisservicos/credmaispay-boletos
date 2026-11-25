import Link from "next/link";
import { Star } from "lucide-react";
import "../loja-mais.css";
import "./avaliacoes.css";
import { CountUp } from "@/components/operator/count-up";
import { EmptyGuide } from "@/components/store/empty-guide";
import { ErrorNote } from "@/components/ui";
import { ListPagination } from "@/components/list-pagination";
import { requireStoreCan } from "@/lib/store/context";
import { storeListPage } from "@/lib/store/list-filters";
import { formatDateTime } from "@/lib/ui/labels";
import { StoreCrumb } from "@/components/store/store-crumb";

const stars = (value: number) => "★".repeat(Math.min(5, Math.max(0, value))) + "☆".repeat(Math.max(0, 5 - value));
type Params = { nota?: string; comentario?: string; ordem?: string; pagina?: string };

export default async function StoreRatingsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const { client, storeId } = await requireStoreCan("clientes_ler");
  const params = await searchParams, note = /^[1-5]$/.test(params.nota ?? "") ? params.nota! : "", comments = params.comentario === "sim", oldest = params.ordem === "antigas", pageSize = 25;
  let page = storeListPage(params.pagina);
  const load = (at: number) => {
    let query = client.from("customer_ratings").select("id, store_stars, comment, created_at", { count: "exact" }).eq("store_id", storeId);
    if (note) query = query.eq("store_stars", Number(note));
    if (comments) query = query.not("comment", "is", null).neq("comment", "");
    return query.order("created_at", { ascending: oldest }).order("id", { ascending: oldest }).range((at - 1) * pageSize, at * pageSize - 1);
  };
  const [initial, distribution] = await Promise.all([load(page), Promise.all([1, 2, 3, 4, 5].map(value => client.from("customer_ratings").select("id", { count: "exact", head: true }).eq("store_id", storeId).eq("store_stars", value)))]);
  let list = initial;
  if (page > 1 && (list.error?.code === "PGRST103" || (!list.error && page > Math.max(1, Math.ceil((list.count ?? 0) / pageSize))))) { page = list.error ? 1 : Math.max(1, Math.ceil((list.count ?? 0) / pageSize)); list = await load(page); }
  const summaryError = distribution.some(item => item.error), total = distribution.reduce((sum, item) => sum + (item.count ?? 0), 0), average = total ? distribution.reduce((sum, item, index) => sum + (item.count ?? 0) * (index + 1), 0) / total : 0;
  const href = (next: number, selectedNote = note) => `/loja/avaliacoes?${new URLSearchParams({ nota: selectedNote, comentario: comments ? "sim" : "", ordem: oldest ? "antigas" : "recentes", pagina: String(next) })}`;
  return <div className="page-content store-list-page store-complete store-ratings ob-page lm-page">
    <header className="ob-hello om-rise"><div><StoreCrumb parent="Clientes" href="/loja/clientes">Avaliações</StoreCrumb><h1>Avaliações da loja</h1><p>Notas e comentários que os clientes enviam depois da compra.</p></div><div className="ob-acts"><Link className="ob-btn" href="/loja/suporte?novo=1#novo">Pedir ajuda</Link></div></header>
    <section className="ob-card om-rise" aria-labelledby="av-notas"><div className="ob-head"><div><h2 id="av-notas"><Star size={16} className="mr-1 inline" aria-hidden />Notas dos clientes</h2><p>O resumo considera todas as avaliações. Selecione uma nota para filtrar a lista.</p></div></div>
      {summaryError ? <ErrorNote retry>Não foi possível calcular o resumo. Use o filtro de nota na lista.</ErrorNote> : <div className="lm-rating">
        <div><strong className="lm-score">{total ? new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(average) : "—"}</strong><p className="av-score-stars" aria-hidden><span style={{ width: `${average / 5 * 100}%` }}>★★★★★</span>☆☆☆☆☆</p><p className="lm-when">{total ? "de 5 · " : ""}<CountUp value={total} /> {total === 1 ? "avaliação" : "avaliações"}</p></div>
        <ul className="lm-dist av-dist" aria-label="Distribuição das notas">{[...distribution].map((item, index) => ({ item, stars: index + 1 })).reverse().map(({ item, stars: value }) => <li key={value}>
          <Link href={`${href(1, String(value))}#lista-avaliacoes`} aria-current={note === String(value) ? "true" : undefined} aria-label={`Filtrar por ${value} ${value === 1 ? "estrela" : "estrelas"}. ${item.count ?? 0} avaliações.`}>
            <span>{value} {value === 1 ? "estrela" : "estrelas"}</span><span className="av-track" aria-hidden><i style={{ width: `${Math.round((item.count ?? 0) / Math.max(1, total) * 100)}%` }} /></span><b>{item.count ?? 0}</b>
          </Link>
        </li>)}</ul>
      </div>}
    </section>
    <section className="ob-card av-list-filters" id="lista-avaliacoes" aria-labelledby="av-lista">
      <h2 id="av-lista" className="text-base font-bold">Lista de avaliações</h2>
      <form className="store-filter-grid" method="get">
        {summaryError ? <label className="store-filter-field">Nota<select name="nota" defaultValue={note}><option value="">Todas</option>{[5, 4, 3, 2, 1].map(value => <option key={value} value={value}>{value} {value === 1 ? "estrela" : "estrelas"}</option>)}</select></label> : <input type="hidden" name="nota" value={note} />}
        <label className="store-filter-field">Comentário<select name="comentario" defaultValue={comments ? "sim" : ""}><option value="">Com ou sem comentário</option><option value="sim">Somente com comentário</option></select></label>
        <label className="store-filter-field">Ordenar por<select name="ordem" defaultValue={oldest ? "antigas" : "recentes"}><option value="recentes">Mais recentes</option><option value="antigas">Mais antigas</option></select></label>
        <div className="ob-acts"><button className="ob-btn is-dark" type="submit">Aplicar filtros</button>{(note || comments || oldest) && <Link className="ob-btn" href="/loja/avaliacoes">Limpar filtros</Link>}</div>
      </form>
      {!list.error && <p className="store-result-summary" role="status">{list.count ?? 0} {list.count === 1 ? "avaliação" : "avaliações"}{note ? ` com nota ${note}` : ""}.</p>}
    </section>
    {list.error ? <ErrorNote retry>Não foi possível carregar as avaliações.</ErrorNote> : <>{!(list.data ?? []).length && <section className="ob-card">{note || comments
      ? <EmptyGuide title="Nenhuma avaliação neste filtro" text="Mude a nota ou inclua as avaliações sem comentário." guide="avaliacoes"><Link className="ob-btn" href="/loja/avaliacoes#lista-avaliacoes">Ver todas as avaliações</Link></EmptyGuide>
      : <EmptyGuide title="Nenhuma avaliação recebida" text="Os clientes podem avaliar o atendimento pelo app depois da compra." guide="avaliacoes"><Link className="ob-btn" href="/loja/pos-venda">Abrir pós-venda</Link></EmptyGuide>}</section>}
      <div className="av-wall">{(list.data ?? []).map(row => <article key={row.id} className="detail-card complete-card av-quote"><p className="rating-stars"><span aria-hidden>{stars(row.store_stars)}</span><span className="screen-reader-only">{row.store_stars} de 5 estrelas</span></p><time dateTime={row.created_at}>{formatDateTime(row.created_at)}</time><p className="complete-comment">{row.comment || "Sem comentário."}</p></article>)}</div>
      <ListPagination page={page} count={list.count ?? 0} pageSize={pageSize} href={(next) => `${href(next)}#lista-avaliacoes`} label="Páginas de avaliações" />
    </>}
  </div>;
}
