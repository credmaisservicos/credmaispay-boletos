import { MessagesSquare } from "lucide-react";
import { postApplicationMessage } from "@/app/actions/store-tools";
import { formatDateTime } from "@/lib/ui/labels";
import { QuickReplies, type ReplyVars } from "@/components/operator/quick-replies";

export type ApplicationMessage = { id: string; author_side: "store" | "operator"; body: string; created_at: string };

/** Conversation between the store and the CredMaisPay analyst inside one application. */
export function ApplicationChat({ applicationId, messages, side, back, error, replies = [], replyVars }: {
  applicationId: string; messages: ApplicationMessage[]; side: "store" | "operator"; back: string; error?: boolean;
  replies?: { id: string; title: string; body: string }[]; replyVars?: ReplyVars;
}) {
  return <section className="detail-card app-chat" id="conversa">
    <div className="form-panel-heading"><span className="form-step"><MessagesSquare size={15} /></span><div><h2>Conversa {side === "store" ? "com o analista" : "com a loja"}</h2><p>{side === "store" ? "Tire dúvidas sobre esta solicitação. O analista recebe na hora." : "A loja recebe na hora, com aviso no painel."}</p></div></div>
    {messages.length === 0 ? <p className="text-[12px] text-muted">Nenhuma mensagem ainda.</p> : <ol className="chat-list">
      {messages.map((message) => <li key={message.id} className={message.author_side === side ? "is-mine" : "is-theirs"}>
        {/* Store panel: bubble with the sent time at its foot (the operator keeps author and time on top). */}
        {side === "store" ? <>
          <span className="chat-author">{message.author_side === "store" ? "Loja" : "CredMaisPay"}</span>
          <p>{message.body}</p>
          <time className="chat-time" dateTime={message.created_at}>{formatDateTime(message.created_at)}</time>
        </> : <>
          <span className="chat-author">{message.author_side === "store" ? "Loja" : "CredMaisPay"} · {formatDateTime(message.created_at)}</span>
          <p>{message.body}</p>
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
      <button className="button-primary" type="submit">Enviar</button>
    </form>
  </section>;
}
