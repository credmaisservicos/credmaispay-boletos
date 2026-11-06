import { Pencil, Pin, PinOff, Trash2 } from "lucide-react";
import { deleteBoardPost, setBoardPostPinned, updateBoardPost } from "@/app/actions/store-edits";
import { postBoard } from "@/app/actions/wave2";
import { requireStore } from "@/lib/store/context";
import { formatDateTime } from "@/lib/ui/labels";

/** Team board: notices between the store's people (only this store sees). */
export default async function StoreBoardPage({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  const { client, membership, user } = await requireStore();
  const error = (await searchParams).erro;
  const [{ data: posts }, { data: members }] = await Promise.all([
    client.from("store_board_posts").select("id, body, pinned, created_by, created_at").order("pinned", { ascending: false }).order("created_at", { ascending: false }).limit(100),
    membership.role === "store_admin" ? client.rpc("store_member_emails", { p_store_id: membership.store_id! }) : Promise.resolve({ data: [] }),
  ]);
  const emailOf = new Map(((members ?? []) as { user_id: string; email: string }[]).map((row) => [row.user_id, row.email]));
  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Equipe</p><h1>Mural da equipe</h1><p>Recados para todos da loja: metas do dia, campanhas, avisos. Só a sua loja vê.</p></div></div>
    {error && <p className="form-error mb-3" role="alert">{error === "permissao" ? "Não foi possível alterar o recado. Só quem escreveu ou o responsável da loja pode mudar." : "Escreva o recado."}</p>}
    <form action={postBoard} className="detail-card decision-form mb-3">
      <textarea name="body" rows={3} required maxLength={1000} placeholder="Escreva um recado para a equipe…" />
      <div className="inline-actions">{membership.role === "store_admin" && <label className="cancel-confirm"><input type="checkbox" name="pinned" value="yes" /> Fixar no topo</label>}<button className="button-primary" type="submit">Publicar</button></div>
    </form>
    {(posts ?? []).length === 0 ? <p className="empty-state">Nenhum recado ainda.</p> : <div className="grid gap-3">{(posts ?? []).map((post) => <article key={post.id} className={`detail-card ${post.pinned ? "board-pinned" : ""}`}>
      <p className="text-[11px] text-muted">{post.pinned ? <Pin size={12} className="mr-1 inline" /> : null}{post.created_by === user.id ? "Você" : emailOf.get(post.created_by) ?? "Equipe"} · {formatDateTime(post.created_at)}</p>
      <p className="mt-1 whitespace-pre-wrap text-[14px]">{post.body}</p>
      {(post.created_by === user.id || membership.role === "store_admin") && <div className="inline-actions mt-1">
        <details><summary className="table-link cursor-pointer disclosure-button"><Pencil size={12} className="mr-1 inline" />Editar</summary>
          <form action={updateBoardPost} className="decision-form mt-1"><input type="hidden" name="id" value={post.id} /><textarea name="body" rows={3} required maxLength={1000} defaultValue={post.body} aria-label="Texto do recado" /><button className="button-secondary" type="submit">Salvar</button></form></details>
        {membership.role === "store_admin" && <form action={setBoardPostPinned}><input type="hidden" name="id" value={post.id} /><input type="hidden" name="pinned" value={post.pinned ? "no" : "yes"} /><button className="table-link" type="submit">{post.pinned ? <PinOff size={12} className="mr-1 inline" /> : <Pin size={12} className="mr-1 inline" />}{post.pinned ? "Desafixar" : "Fixar no topo"}</button></form>}
        <details><summary className="table-link cursor-pointer disclosure-button"><Trash2 size={12} className="mr-1 inline" />Apagar</summary>
          <form action={deleteBoardPost} className="mt-1"><input type="hidden" name="id" value={post.id} /><button className="table-link" type="submit">Confirmar exclusão</button></form></details>
      </div>}
    </article>)}</div>}
  </div>;
}
