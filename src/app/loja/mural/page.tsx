import { ModalAction } from "@/components/modal-action";
import Link from "next/link";
import { ListToolbar } from "@/components/ui/list-toolbar";
import { Pin } from "lucide-react";
import { deleteBoardPost, setBoardPostPinned } from "@/app/actions/store-edits";
import { StoreBoardForm } from "@/components/store-draft-forms";
import { PendingSubmit } from "@/components/pending-submit";
import { ErrorNote } from "@/components/ui";
import { StoreToast } from "@/components/store/store-toast";
import { ListPagination } from "@/components/list-pagination";
import "../loja-mais.css";
import "./mural.css";
import { EmptyGuide } from "@/components/store/empty-guide";
import { requireStore } from "@/lib/store/context";
import { storeListPage, storeQueryText } from "@/lib/store/list-filters";
import { isPreviewMode } from "@/lib/preview/client";
import { formatDateTime } from "@/lib/ui/labels";

type Params = { erro?: string; salvo?: string; q?: string; filtro?: string; pagina?: string; novo?: string };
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
  const composeHref = `${href(page)}&novo=1#novo-recado`;
  const posts = list.data ?? [];
  const groups = [
    { label: "Recados fixados", items: posts.filter(post => post.pinned) },
    { label: "Recados recentes", items: posts.filter(post => !post.pinned) },
  ].filter(group => group.items.length > 0);
  return <div className="page-content store-list-page store-complete store-board ob-page lm-page">
    <header className="ob-hello om-rise"><div><p>Equipe · Recados</p><h1>Mural da equipe</h1><p>Recados entre a equipe da loja. Os fixados pelo responsável aparecem primeiro.</p></div><div className="ob-acts"><Link className="ob-btn" href="/loja/treinamento">Treinamento</Link><Link className="ob-btn is-dark" href={composeHref}>Escrever recado</Link></div></header>
    {preview && <p className="info-banner">Demonstração: publicação e alterações de recados estão desativadas.</p>}
    <StoreToast message={params.salvo ? "Mural atualizado." : null} />
    {params.erro && <p className="form-error" role="alert">{params.erro === "permissao" ? "Não foi possível alterar o recado. Confira se ainda existe e se você tem permissão." : params.erro === "salvar" ? "Não foi possível publicar o recado. Tente novamente." : "Escreva um recado de até 1.000 caracteres."}</p>}
    <div className="mu-layout">
    <aside className="mu-side">
    <details id="novo-recado" className="panel board-new om-rise scroll-mt-24" open={params.novo === "1" || Boolean(params.erro)}><summary className="cursor-pointer disclosure-button"><h2 className="inline">Escrever recado</h2></summary><StoreBoardForm key={`${storeId}:${user.id}:new`} canPin={membership.role === "store_admin"} preview={preview} returnQuery={new URLSearchParams({ q, filtro: filter, pagina: String(page) }).toString()} /></details>
    <section className="panel om-rise"><ListToolbar action="/loja/mural" label="Buscar nos recados" hidden={{ filtro: filter }}
      search={{ name: "q", value: q, maxLength: 100, placeholder: "Texto do recado" }}
      active={q ? [{ label: `Busca: ${q}`, removeHref: filter ? `/loja/mural?filtro=${filter}` : "/loja/mural" }] : []}
      tabs={[["", "Todos"], ["meus", "Escritos por mim"], ["fixados", "Fixados"]].map(([value, label]) => {
        const next = new URLSearchParams(); if (q) next.set("q", q); if (value) next.set("filtro", value);
        return { label, href: next.size ? `/loja/mural?${next}` : "/loja/mural", current: filter === value };
      })} tabsLabel="Mostrar" />{!list.error && <p className="store-result-summary" role="status">{list.count ?? 0} recado(s) neste filtro.</p>}</section>
    </aside>
    <div className="mu-wall-col">
    {members.error && <ErrorNote retry>Os nomes da equipe não puderam ser carregados. Os recados continuam disponíveis.</ErrorNote>}
    {list.error ? <ErrorNote retry>Não foi possível carregar o mural.</ErrorNote> : <>{!(list.data ?? []).length && <section className="ob-card">{q || filter
      ? <EmptyGuide title="Nenhum recado neste filtro" text="Tente outra palavra ou mostre todos os recados." guide="mural-da-equipe"><Link className="ob-btn is-dark" href="/loja/mural">Limpar filtros</Link></EmptyGuide>
      : <EmptyGuide title="O mural está em branco" text="Use o mural para combinar a escala, avisar sobre uma promoção ou lembrar a meta do mês. Todo mundo da loja vê." guide="mural-da-equipe" steps={[
        { label: "Escreva o primeiro recado", hint: "Até 1.000 caracteres", href: composeHref },
        { label: "Fixe o que é importante", hint: "O responsável fixa recados no topo" },
        { label: "Combine o treinamento da equipe", hint: "Três módulos rápidos com quiz", href: "/loja/treinamento" },
      ]} />}</section>}{groups.map(group => <section key={group.label} className="complete-card-list"><h2>{group.label}</h2><div className="mu-wall om-stagger">{group.items.map(post => <article key={post.id} className={`detail-card complete-card mu-note ${post.pinned ? "board-pinned is-pinned" : ""}`}><div className="complete-card-heading"><p>{post.created_by === user.id ? "Você" : emailOf.get(post.created_by) ?? "Equipe"} · <time dateTime={post.created_at}>{formatDateTime(post.created_at)}</time></p>{post.pinned && <span className="status-pill status-review"><Pin size={14} aria-hidden />Fixado</span>}</div><p className="complete-comment">{post.body}</p>
      {(post.created_by === user.id || membership.role === "store_admin") && <div className="complete-post-actions"><ModalAction label="Editar recado" title="Editar recado"><StoreBoardForm key={`${storeId}:${user.id}:${post.id}`} post={post} canPin={false} preview={preview} returnQuery={new URLSearchParams({ q, filtro: filter, pagina: String(page) }).toString()} /></ModalAction>
        {membership.role === "store_admin" && <form action={setBoardPostPinned}><input type="hidden" name="id" value={post.id} /><input type="hidden" name="pinned" value={post.pinned ? "no" : "yes"} /><PendingSubmit className="button-secondary" disabled={preview}>{post.pinned ? "Desafixar recado" : "Fixar no topo"}</PendingSubmit></form>}
        <ModalAction label="Apagar recado" title="Apagar recado" tone="danger"><form action={deleteBoardPost} className="complete-editor"><input type="hidden" name="id" value={post.id} /><p>Esta exclusão é permanente. Confirme somente para remover este recado.</p><label className="cancel-confirm"><input type="checkbox" required disabled={preview} />Confirmo a exclusão deste recado</label><PendingSubmit className="button-secondary" pendingLabel="Apagando…" disabled={preview}>Confirmar exclusão</PendingSubmit></form></ModalAction></div>}
    </article>)}</div></section>)}<ListPagination page={page} count={list.count ?? 0} pageSize={pageSize} href={href} label="Páginas de recados" /></>}
    </div>
    </div>
  </div>;
}
