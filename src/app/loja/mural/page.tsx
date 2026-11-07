import Link from "next/link";
import { Pin } from "lucide-react";
import { deleteBoardPost, setBoardPostPinned, updateBoardPost } from "@/app/actions/store-edits";
import { postBoard } from "@/app/actions/wave2";
import { PendingSubmit } from "@/components/pending-submit";
import { ErrorNote } from "@/components/ui";
import { ListPagination } from "@/components/list-pagination";
import { requireStore } from "@/lib/store/context";
import { storeListPage, storeQueryText } from "@/lib/store/list-filters";
import { isPreviewMode } from "@/lib/preview/client";
import { formatDateTime } from "@/lib/ui/labels";

type Params = { erro?: string; salvo?: string; q?: string; filtro?: string; pagina?: string };
export default async function StoreBoardPage({ searchParams }: { searchParams: Promise<Params> }) {
  const { client, membership, user, storeId } = await requireStore();
  const [params, preview] = await Promise.all([searchParams, isPreviewMode()]);
  const q = storeQueryText(params.q), filter = ["meus", "fixados"].includes(params.filtro ?? "") ? params.filtro! : "", pageSize = 20;
  let page = storeListPage(params.pagina);
  const load = (at: number) => {
    let query = client.from("store_board_posts").select("id, body, pinned, created_by, created_at", { count: "exact" }).eq("store_id", storeId);
    if (q) query = query.ilike("body", `%${q.replace(/[%_*\\]/g, "")}%`);
    if (filter === "meus") query = query.eq("created_by", user.id);
    if (filter === "fixados") query = query.eq("pinned", true);
    return query.order("pinned", { ascending: false }).order("created_at", { ascending: false }).order("id", { ascending: false }).range((at - 1) * pageSize, at * pageSize - 1);
  };
  const [initial, members] = await Promise.all([load(page), membership.role === "store_admin" ? client.rpc("store_member_emails", { p_store_id: storeId }) : Promise.resolve({ data: [], error: null })]);
  let list = initial;
  if (page > 1 && (list.error?.code === "PGRST103" || (!list.error && page > Math.max(1, Math.ceil((list.count ?? 0) / pageSize))))) { page = list.error ? 1 : Math.max(1, Math.ceil((list.count ?? 0) / pageSize)); list = await load(page); }
  const emailOf = new Map(((members.data ?? []) as { user_id: string; email: string }[]).map(row => [row.user_id, row.email]));
  const href = (next: number) => `/loja/mural?${new URLSearchParams({ q, filtro: filter, pagina: String(next) })}`;
  return <div className="page-content store-list-page store-complete store-board">
    <div className="page-heading"><div><p className="eyebrow">Equipe</p><h1>Mural da equipe</h1><p>Recados para as pessoas da sua loja. Avisos fixados aparecem primeiro. Você pode editar os seus recados; o responsável gerencia todos.</p></div><div className="inline-actions"><Link className="button-primary" href="#novo-recado">Escrever recado</Link><Link className="button-secondary" href="/loja/treinamento">Treinamento</Link></div></div>
    {preview && <p className="info-banner">Demonstração: publicação e alterações de recados estão desativadas.</p>}
    {params.salvo && <p className="info-banner" role="status">Mural atualizado.</p>}
    {params.erro && <p className="form-error" role="alert">{params.erro === "permissao" ? "Não foi possível alterar o recado. Confira se ainda existe e se você tem permissão." : params.erro === "salvar" ? "Não foi possível publicar o recado. Tente novamente." : "Escreva um recado de até 1.000 caracteres."}</p>}
    <form action={postBoard} className="detail-card complete-card complete-editor" id="novo-recado"><h2>Novo recado</h2><label className="store-filter-field" htmlFor="board-body">Mensagem para a equipe<textarea id="board-body" name="body" rows={4} required maxLength={1000} disabled={preview} placeholder="Escreva um recado para a equipe…" /></label><p className="form-microcopy">Até 1.000 caracteres. Não inclua documentos ou dados sigilosos de clientes.</p><div className="inline-actions">{membership.role === "store_admin" && <label className="cancel-confirm"><input type="checkbox" name="pinned" value="yes" disabled={preview} />Fixar no topo</label>}<PendingSubmit className="button-primary" pendingLabel="Publicando…" disabled={preview}>Publicar recado</PendingSubmit></div></form>
    <section className="panel"><form method="get" className="store-filter-grid complete-filters"><label className="store-filter-field">Buscar nos recados<input name="q" type="search" maxLength={100} defaultValue={q} placeholder="Texto do recado…" /></label><label className="store-filter-field">Mostrar<select name="filtro" defaultValue={filter}><option value="">Todos os recados</option><option value="meus">Escritos por mim</option><option value="fixados">Fixados</option></select></label><div className="inline-actions"><button className="button-secondary" type="submit">Aplicar filtros</button>{(q || filter) && <Link className="button-secondary" href="/loja/mural">Limpar filtros</Link>}</div></form>{!list.error && <p className="store-result-summary" role="status">{list.count ?? 0} recado(s) neste filtro.</p>}</section>
    {members.error && <ErrorNote retry>Os nomes da equipe não puderam ser carregados. Os recados continuam disponíveis.</ErrorNote>}
    {list.error ? <ErrorNote retry>Não foi possível carregar o mural.</ErrorNote> : <>{!(list.data ?? []).length && <div className="empty-state"><p>{q || filter ? "Nenhum recado corresponde aos filtros." : "Nenhum recado publicado ainda."}</p><Link className="button-secondary" href={q || filter ? "/loja/mural" : "#novo-recado"}>{q || filter ? "Limpar filtros" : "Escrever primeiro recado"}</Link></div>}<div className="complete-card-list">{(list.data ?? []).map(post => <article key={post.id} className={`detail-card complete-card ${post.pinned ? "board-pinned" : ""}`}><div className="complete-card-heading"><p>{post.created_by === user.id ? "Você" : emailOf.get(post.created_by) ?? "Equipe"} · <time dateTime={post.created_at}>{formatDateTime(post.created_at)}</time></p>{post.pinned && <span className="status-pill status-review"><Pin size={14} aria-hidden />Fixado</span>}</div><p className="complete-comment">{post.body}</p>
      {(post.created_by === user.id || membership.role === "store_admin") && <div className="complete-post-actions"><details><summary className="disclosure-button">Editar recado</summary><form action={updateBoardPost} className="complete-editor"><input type="hidden" name="id" value={post.id} /><label className="store-filter-field">Mensagem<textarea name="body" rows={4} required maxLength={1000} defaultValue={post.body} disabled={preview} /></label><PendingSubmit className="button-secondary" disabled={preview}>Salvar alterações</PendingSubmit></form></details>
        {membership.role === "store_admin" && <form action={setBoardPostPinned}><input type="hidden" name="id" value={post.id} /><input type="hidden" name="pinned" value={post.pinned ? "no" : "yes"} /><PendingSubmit className="button-secondary" disabled={preview}>{post.pinned ? "Desafixar recado" : "Fixar no topo"}</PendingSubmit></form>}
        <details><summary className="disclosure-button">Apagar recado</summary><form action={deleteBoardPost} className="complete-editor"><input type="hidden" name="id" value={post.id} /><p>Esta exclusão é permanente. Confirme somente para remover este recado.</p><label className="cancel-confirm"><input type="checkbox" required disabled={preview} />Confirmo a exclusão deste recado</label><PendingSubmit className="button-secondary" pendingLabel="Apagando…" disabled={preview}>Confirmar exclusão</PendingSubmit></form></details></div>}
    </article>)}</div><ListPagination page={page} count={list.count ?? 0} pageSize={pageSize} href={href} label="Páginas de recados" /></>}
  </div>;
}
