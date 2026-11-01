"use client";

export type ReplyVars = { nome?: string; loja?: string; protocolo?: string };

/** Fills {nome}, {primeiro_nome}, {loja} and {protocolo}; unknown or empty variables stay as written. */
function fill(body: string, vars: ReplyVars) {
  const values: Record<string, string | undefined> = { nome: vars.nome, primeiro_nome: vars.nome?.split(" ")[0], loja: vars.loja, protocolo: vars.protocolo };
  return body.replace(/\{(nome|primeiro_nome|loja|protocolo)\}/g, (match, key: string) => values[key] || match);
}

/** Inserts a saved reply into the textarea with the given id (operator forms). */
export function QuickReplies({ target, replies, vars = {} }: { target: string; replies: { id: string; title: string; body: string }[]; vars?: ReplyVars }) {
  if (!replies.length) return null;
  return <select className="quick-replies" aria-label="Inserir resposta pronta" defaultValue="" onChange={(event) => {
    const reply = replies.find((item) => item.id === event.target.value);
    const field = document.getElementById(target);
    if (reply && field instanceof HTMLTextAreaElement) {
      const text = fill(reply.body, vars);
      field.value = field.value ? `${field.value}\n${text}` : text;
      field.focus();
    }
    event.target.value = "";
  }}>
    <option value="">Inserir resposta pronta…</option>
    {replies.map((reply) => <option key={reply.id} value={reply.id}>{reply.title}</option>)}
  </select>;
}
