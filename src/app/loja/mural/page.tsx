import { ModalAction } from "@/components/modal-action";
import { PageHeader } from "@/components/chronicle/page-header";
import { ActionMenu } from "@/components/action-menu";
import { randomUUID } from "node:crypto";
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
  const composeHref = `${href(page)}&novo=1`;
  const posts = list.data ?? [];
  const groups = [
    { label: "Recados fixados", items: posts.filter(post => post.pinned) },
    { label: "Recados recentes", items: posts.filter(post => !post.pinned) },
  ].filter(group => group.items.length > 0);
  const returnQuery = new URLSearchParams({ q, filtro: filter, pagina: String(page) }).toString();
  return <div className="chronicle-page chronicle-queue store-list-page board-module">
    <PageHeader title="Mural da equipe" description="Leia e publique os recados da sua unidade."
      actions={<ModalAction key={randomUUID()} label="Escrever recado" triggerClassName="chronicle-button mu-primary" defaultOpen={params.novo === "1" || Boolean(params.erro)}>
        <StoreBoardForm key={`${storeId}:${user.id}:new`} canPin={membership.role === "store_admin"} preview={preview} returnQuery={returnQuery} />
      </ModalAction>} />
    {preview && <p className="info-banner">Demonstração: publicação e alterações de recados estão desativadas.</p>}
    <StoreToast message={params.salvo ? "Mural atualizado." : null} />
    {params.erro && <p className="form-error" role="alert">{params.erro === "permissao" ? "Não foi possível alterar o recado. Confira se ainda existe e se você tem permissão." : params.erro === "salvar" ? "Não foi possível publicar o recado. Tente novamente." : "Escreva um recado de até 1.000 caracteres."}</p>}
    <section className="chronicle-widget"><ListToolbar action="/loja/mural" label="Buscar nos recados" hidden={{ filtro: filter }}
      search={{ name: "q", value: q, maxLength: 100, placeholder: "Texto do recado" }}
      active={q ? [{ label: `Busca: ${q}`, removeHref: filter ? `/loja/mural?filtro=${filter}` : "/loja/mural" }] : []}
      tabs={[["", "Todos"], ["meus", "Escritos por mim"], ["fixados", "Fixados"]].map(([value, label]) => {
        const next = new URLSearchParams(); if (q) next.set("q", q); if (value) next.set("filtro", value);
        return { label, href: next.size ? `/loja/mural?${next}` : "/loja/mural", current: filter === value };
      })} tabsLabel="Mostrar" />{!list.error && <p className="store-result-summary" role="status">{list.count ?? 0} recado(s) neste filtro.</p>}</section>

    {members.error && <ErrorNote retry>Os nomes da equipe não puderam ser carregados. Os recados continuam disponíveis.</ErrorNote>}
    {list.error ? <ErrorNote retry>Não foi possível carregar o mural.</ErrorNote> : <>{!(list.data ?? []).length && <section className="queue-empty">{q || filter
      ? <EmptyGuide title="Nenhum recado neste filtro" text="Tente outra palavra ou mostre todos os recados." guide="mural-da-equipe"><Link className="chronicle-button" data-primary href="/loja/mural">Limpar filtros</Link></EmptyGuide>
      : <EmptyGuide title="O mural está em branco" text="Use o mural para combinar a escala, avisar sobre uma promoção ou lembrar a meta do mês. Todo mundo da loja vê." guide="mural-da-equipe" steps={[
        { label: "Escreva o primeiro recado", hint: "Até 1.000 caracteres", href: composeHref },
        { label: "Fixe o que é importante", hint: "O responsável fixa recados no topo" },
        { label: "Combine o treinamento da equipe", hint: "Três módulos rápidos com quiz", href: "/loja/treinamento" },
      ]} />}</section>}{groups.map(group => <section key={group.label} className="mu-group"><h2>{group.label}</h2><div className="mu-wall">{group.items.map(post => <article key={post.id} className={`chronicle-widget mu-note${post.pinned ? " is-pinned" : ""}`}><div className="mu-note-heading"><p>{post.created_by === user.id ? "Você" : emailOf.get(post.created_by) ?? "Equipe"} · <time dateTime={post.created_at}>{formatDateTime(post.created_at)}</time></p>{post.pinned && <span className="status-pill status-review"><Pin size={14} aria-hidden />Fixado</span>}</div><p className="mu-message">{post.body}</p>
      {(post.created_by === user.id || membership.role === "store_admin") && <ActionMenu key={`${post.body}:${post.pinned}`} label="Ações do recado" title="Organizar recado"><ModalAction key={post.body} label="Editar recado" title="Editar recado" triggerClassName="chronicle-button"><StoreBoardForm key={`${storeId}:${user.id}:${post.id}`} post={post} canPin={false} preview={preview} returnQuery={returnQuery} /></ModalAction>
        {membership.role === "store_admin" && <form action={setBoardPostPinned}><input type="hidden" name="id" value={post.id} /><input type="hidden" name="pinned" value={post.pinned ? "no" : "yes"} /><PendingSubmit className="chronicle-button" disabled={preview}>{post.pinned ? "Desafixar recado" : "Fixar no topo"}</PendingSubmit></form>}
        <ModalAction label="Apagar recado" title="Apagar recado" triggerClassName="chronicle-button" tone="danger"><form action={deleteBoardPost} className="complete-editor"><input type="hidden" name="id" value={post.id} /><p>Esta exclusão é permanente. Confirme somente para remover este recado.</p><label className="cancel-confirm"><input type="checkbox" required disabled={preview} />Confirmo a exclusão deste recado</label><PendingSubmit className="chronicle-button" pendingLabel="Apagando…" disabled={preview}>Confirmar exclusão</PendingSubmit></form></ModalAction></ActionMenu>}
    </article>)}</div></section>)}<ListPagination page={page} count={list.count ?? 0} pageSize={pageSize} href={href} label="Páginas de recados" /></>}
  </div>;
}
