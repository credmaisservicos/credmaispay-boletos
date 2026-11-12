import { ModalAction } from "@/components/modal-action";
import { MessageSquareText } from "lucide-react";
import { deleteReplyTemplate, saveReplyTemplate } from "@/app/actions/operator-tools";
import { ConfirmAction } from "@/components/confirm-action";
import { ErrorNote } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";

/** Saved replies used in the application chat, customer requests and store support. */
export default async function ReplyTemplatesPage({ searchParams }: { searchParams: Promise<{ salvo?: string; excluido?: string; erro?: string }> }) {
  const { client } = await requireOperator();
  const params = await searchParams;
  const { data, error } = await client.from("reply_templates").select("id, title, body").order("title").limit(200);
  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Sistema</p><h1>Respostas prontas</h1><p>Textos que você usa sempre. Aparecem num seletor na conversa da solicitação, no atendimento ao cliente e no suporte das lojas.</p></div></div>
    {params.salvo && <div className="info-banner" role="status">Resposta salva.</div>}
    {params.excluido && <div className="info-banner" role="status">Resposta excluída.</div>}
    {params.erro === "excluir" && <ErrorNote>Não foi possível excluir esta resposta. Atualize a página e tente de novo.</ErrorNote>}
    {params.erro && params.erro !== "excluir" && <ErrorNote>Não foi possível salvar. Use um título de 2 a 80 caracteres e um texto de 2 a 2000.</ErrorNote>}
    {error && <ErrorNote retry>Não foi possível carregar as respostas prontas.</ErrorNote>}
    <section className="detail-card">
      <div className="form-panel-heading"><span className="form-step"><MessageSquareText size={15} /></span><div><h2>Nova resposta</h2><p>Ex.: “Documento ilegível”, “Aprovação concluída”, “Segunda via enviada”. Use {"{primeiro_nome}"}, {"{nome}"}, {"{loja}"} e {"{protocolo}"}: são preenchidos ao inserir.</p></div></div>
      <form action={saveReplyTemplate} className="decision-form">
        <div className="form-field"><label htmlFor="reply-title">Título</label><input id="reply-title" name="title" required minLength={2} maxLength={80} /></div>
        <div className="form-field"><label htmlFor="reply-body">Texto</label><textarea id="reply-body" name="body" rows={3} required minLength={2} maxLength={2000} /></div>
        <button className="button-primary" type="submit">Salvar</button>
      </form>
    </section>
    {!error && !data?.length && <p className="empty-state mt-3">Nenhuma resposta pronta ainda. Crie a primeira acima; ela aparece para toda a equipe.</p>}
    {(data ?? []).length > 0 && <div className="reply-summary"><span><b>{data!.length}</b> resposta(s) prontas</span>{["{primeiro_nome}", "{nome}", "{loja}", "{protocolo}"].map((field) => <span key={field} className="reply-field">{field} <b>{data!.filter((reply) => reply.body.includes(field)).length}</b></span>)}</div>}
    <div className="reply-grid">{(data ?? []).map((reply) => <section key={reply.id} className="detail-card reply-card">
      <strong>{reply.title}</strong><p className="mt-1 text-[12px] text-muted whitespace-pre-wrap">{reply.body}</p><span className="reply-meta">{reply.body.length} caracteres{["{primeiro_nome}", "{nome}", "{loja}", "{protocolo}"].filter((field) => reply.body.includes(field)).map((field) => <i key={field}>{field}</i>)}</span>
      <div className="inline-actions mt-2"><ModalAction label="Editar" title="Editar resposta pronta" subtitle={reply.title}>
        <form action={saveReplyTemplate} className="decision-form">
          <input type="hidden" name="id" value={reply.id} />
          <div className="form-field"><label>Título</label><input name="title" defaultValue={reply.title} required minLength={2} maxLength={80} /></div>
          <div className="form-field"><label>Texto</label><textarea name="body" defaultValue={reply.body} rows={5} required minLength={2} maxLength={2000} /></div>
          <div className="inline-actions"><button className="button-primary" type="submit">Salvar alterações</button></div>
        </form>
      </ModalAction><ConfirmAction action={deleteReplyTemplate} hidden={{ id: reply.id }} label="Excluir" warning="A resposta pronta sai do seletor de toda a equipe." confirmLabel="Confirmo a exclusão da resposta" /></div>
    </section>)}</div>
  </div>;
}
