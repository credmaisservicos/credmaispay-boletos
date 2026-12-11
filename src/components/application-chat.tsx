import { Suspense } from "react";
import { FileText, ImageIcon, MessagesSquare, Paperclip } from "lucide-react";
import { postApplicationMessage } from "@/app/actions/store-tools";
import { formatDateTime } from "@/lib/ui/labels";
import { QuickReplies, type ReplyVars } from "@/components/operator/quick-replies";
import { PendingSubmit } from "@/components/pending-submit";
import { ModalAction } from "@/components/modal-action";
import { ApplicationChatNotice } from "@/components/application-chat-notice";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type ApplicationMessage = { id: string; author_side: "store" | "operator"; body: string; created_at: string };
type ChatFile = { id: string; message_id: string; mime_type: string; file_size_bytes: number };

const UPLOAD_MESSAGES = { tipo: "Arquivo não aceito. Envie PDF, JPG ou PNG.", tamanho: "O arquivo passa de 10 MB.", erro: "Não foi possível enviar o arquivo. Tente de novo." };
const fileSize = (bytes: number) => bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

/** Files of the chat, read with the user session (RLS); without them the conversation still shows. */
async function chatFiles(applicationId: string) {
  const client = await createSupabaseServerClient();
  if (!client) return new Map<string, ChatFile[]>();
  const { data } = await client.from("application_message_attachments").select("id, message_id, mime_type, file_size_bytes").eq("application_id", applicationId).order("created_at").limit(200);
  const files = new Map<string, ChatFile[]>();
  for (const file of (data ?? []) as ChatFile[]) files.set(file.message_id, [...(files.get(file.message_id) ?? []), file]);
  return files;
}

/** Conversation between the store and the CredMaisPay analyst inside one application. */
export async function ApplicationChat({ applicationId, messages, side, back, error, replies = [], replyVars, filesAllowed = true }: {
  applicationId: string; messages: ApplicationMessage[]; side: "store" | "operator"; back: string; error?: boolean;
  replies?: { id: string; title: string; body: string }[]; replyVars?: ReplyVars; filesAllowed?: boolean;
}) {
  const files = filesAllowed && messages.length ? await chatFiles(applicationId) : new Map<string, ChatFile[]>();
  const uploadQuery = new URLSearchParams({ application_id: applicationId });
  if (side === "store") {
    const returnQuery = new URLSearchParams(back.split("?")[1]);
    for (const name of ["voltar", "voltarFichas"]) {
      const value = returnQuery.get(name);
      if (value) uploadQuery.set(name, value);
    }
  }
  const attached = (message: ApplicationMessage) => (files.get(message.id) ?? []).map((file) => {
    const pdf = file.mime_type === "application/pdf";
    return <a key={file.id} className="chat-file" href={`/api/solicitacoes/anexo/${file.id}`} target="_blank" rel="noreferrer">
      {pdf ? <FileText size={16} aria-hidden /> : <ImageIcon size={16} aria-hidden />}<span>{pdf ? "Abrir PDF" : "Abrir imagem"}</span><small>{fileSize(file.file_size_bytes)}</small>
    </a>;
  });
  const store = side === "store";
  const attachment = <form action={`/api/solicitacoes/anexo?${uploadQuery}`} method="post" encType="multipart/form-data" className={store ? "request-attachment-form" : "chat-attach"}>
    <input type="hidden" name="application_id" value={applicationId} />
    <label htmlFor={`chat-file-${applicationId}`}>{store ? "Arquivo" : <><Paperclip size={14} aria-hidden /> Anexar arquivo</>} <small>PDF, JPG ou PNG, até 10 MB</small></label>
    <input id={`chat-file-${applicationId}`} name="file" type="file" required accept="application/pdf,image/png,image/jpeg" />
    <PendingSubmit className={store ? "button-primary" : "button-secondary"} pendingLabel="Enviando…">Enviar arquivo</PendingSubmit>
  </form>;
  return <section className={store ? "chronicle-widget request-card request-chat app-chat" : "detail-card app-chat"} id="conversa">
    {store ? <header className="chronicle-widget-header">
      <div><h2><MessagesSquare size={16} aria-hidden /> Conversa com o analista</h2><p>Tire dúvidas sobre esta solicitação.</p></div>
      {filesAllowed && <ModalAction label={<><Paperclip size={16} aria-hidden /> Anexar arquivo</>} title="Anexar arquivo à solicitação" triggerClassName="chronicle-button">{attachment}</ModalAction>}
    </header> : <div className="form-panel-heading"><span className="form-step"><MessagesSquare size={15} /></span><div><h2>Conversa com a loja</h2><p>A loja recebe na hora, com aviso no painel.</p></div></div>}
    {messages.length === 0 ? <p className="text-[12px] text-muted">Nenhuma mensagem ainda.</p> : <ol className="chat-list">
      {messages.map((message) => <li key={message.id} className={message.author_side === side ? "is-mine" : "is-theirs"}>
        {/* Store panel: bubble with the sent time at its foot (the operator keeps author and time on top). */}
        {side === "store" ? <>
          <span className="chat-author">{message.author_side === "store" ? "Loja" : "CredMaisPay"}</span>
          <p>{message.body}</p>
          {attached(message)}
          <time className="chat-time" dateTime={message.created_at}>{formatDateTime(message.created_at)}</time>
        </> : <>
          <span className="chat-author">{message.author_side === "store" ? "Loja" : "CredMaisPay"} · {formatDateTime(message.created_at)}</span>
          <p>{message.body}</p>
          {attached(message)}
        </>}
      </li>)}
    </ol>}
    {error && <p className="form-error" role="alert">Não foi possível enviar a mensagem.</p>}
    <form action={postApplicationMessage} className="chat-form">
      <input type="hidden" name="application_id" value={applicationId} />
      <input type="hidden" name="back" value={back} />
      <label className="screen-reader-only" htmlFor={`chat-${applicationId}`}>Mensagem</label>
      {side === "operator" && <QuickReplies target={`chat-${applicationId}`} replies={replies} vars={replyVars} />}
      <textarea id={`chat-${applicationId}`} name="body" rows={2} required maxLength={2000} placeholder="Escreva uma mensagem…" />
      <PendingSubmit pendingLabel="Enviando…" className="button-primary">Enviar</PendingSubmit>
    </form>
    {filesAllowed && <>
      <Suspense><ApplicationChatNotice messages={UPLOAD_MESSAGES} /></Suspense>
      {!store && attachment}
    </>}
  </section>;
}
