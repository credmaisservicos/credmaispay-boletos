"use client";

/** Inserts a saved reply into the textarea with the given id (operator forms). */
export function QuickReplies({ target, replies }: { target: string; replies: { id: string; title: string; body: string }[] }) {
  if (!replies.length) return null;
  return <select className="quick-replies" aria-label="Inserir resposta pronta" defaultValue="" onChange={(event) => {
    const reply = replies.find((item) => item.id === event.target.value);
    const field = document.getElementById(target);
    if (reply && field instanceof HTMLTextAreaElement) {
      field.value = field.value ? `${field.value}\n${reply.body}` : reply.body;
      field.focus();
    }
    event.target.value = "";
  }}>
    <option value="">Inserir resposta pronta…</option>
    {replies.map((reply) => <option key={reply.id} value={reply.id}>{reply.title}</option>)}
  </select>;
}
