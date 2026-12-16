"use client";

import { useMemo, useState } from "react";
import { Copy, Plus, Search } from "lucide-react";
import { deleteReplyTemplate, saveReplyTemplate } from "@/app/actions/operator-tools";
import { duplicateReplyTemplate } from "@/app/actions/system-module";
import { AdminCopyButton } from "@/components/operator/admin-copy-button";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { AdminEmpty } from "@/components/operator/admin-ui";
import { fillReplySample, matchesQuery, REPLY_FIELDS, replyFieldsIn } from "@/lib/operator/system-module";

type Reply = { id: string; title: string; body: string };
const FILTERS = [{ key: "todas", label: "Todas" }, { key: "{primeiro_nome}", label: "Primeiro nome" }, { key: "{nome}", label: "Nome completo" }, { key: "{loja}", label: "Loja" }, { key: "{protocolo}", label: "Protocolo" }, { key: "sem", label: "Sem campos" }] as const;

function ReplyForm({ reply, formId }: { reply?: Reply; formId: string }) {
  return <form action={saveReplyTemplate} className="a2-reply-form">
    {reply && <input type="hidden" name="id" value={reply.id} />}
    <label className="a2-field">Título<input id={`${formId}-title`} name="title" defaultValue={reply?.title} required minLength={2} maxLength={80} /></label>
    <label className="a2-field">Texto<textarea id={`${formId}-body`} name="body" defaultValue={reply?.body} rows={5} required minLength={2} maxLength={2000} /></label>
    <p className="a2-helptext">Campos automáticos: {REPLY_FIELDS.join(", ")}.</p>
    <AdminSubmit pendingLabel="Salvando…">{reply ? "Salvar alterações" : "Salvar resposta"}</AdminSubmit>
  </form>;
}

export function AdminReplyLibrary({ replies }: { replies: Reply[] }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["key"]>("todas");
  const [pickedId, setPickedId] = useState<string | null>(null);
  const visible = useMemo(() => replies.filter((reply) => matchesQuery(`${reply.title} ${reply.body}`, query)
    && (filter === "todas" || (filter === "sem" ? replyFieldsIn(reply.body).length === 0 : reply.body.includes(filter)))), [replies, query, filter]);
  const picked = visible.find((reply) => reply.id === pickedId) ?? visible[0];
  const sample = picked ? fillReplySample(picked.body) : "";
  const fields = picked ? replyFieldsIn(picked.body) : [];

  return <div className="a2-reply-library">
    <section className="a2-reply-browser" aria-label="Buscar e escolher resposta">
      <label className="a2-reply-search"><Search size={15} aria-hidden="true" /><span className="screen-reader-only">Buscar resposta</span><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar por título ou texto" /></label>
      <div className="a2-reply-filters" aria-label="Filtrar por campo">
        {FILTERS.map((item) => <button key={item.key} type="button" aria-pressed={filter === item.key} className={filter === item.key ? "is-active" : undefined} onClick={() => setFilter(item.key)}>{item.label}</button>)}
      </div>
      <ul className="a2-reply-list" aria-live="polite">{visible.map((reply) => <li key={reply.id}>
        <button type="button" aria-pressed={picked?.id === reply.id} className={picked?.id === reply.id ? "is-active" : undefined} onClick={() => setPickedId(reply.id)}><strong>{reply.title}</strong><span>{reply.body}</span></button>
      </li>)}</ul>
      {replies.length > 0 && visible.length === 0 && <AdminEmpty title="Nenhuma resposta encontrada" description="Tente outro termo ou remova o filtro." />}
      {replies.length === 0 && <AdminEmpty title="Nenhuma resposta pronta" description="Crie a primeira para disponibilizar um texto à equipe." />}
      <details className="a2-reply-disclosure"><summary><Plus size={14} aria-hidden="true" /> Nova resposta</summary><ReplyForm formId="reply-new" /></details>
    </section>

    {picked && <section className="a2-reply-preview" aria-label="Prévia da resposta">
      <header><div><h3>{picked.title}</h3><p>{picked.body.length} caracteres{fields.length ? ` · campos: ${fields.join(", ")}` : " · sem campos automáticos"}</p></div></header>
      <p className="a2-helptext">Exemplo de como a equipe e o cliente verão a mensagem</p>
      <blockquote>{sample}</blockquote>
      <div className="a2-option-row"><AdminCopyButton value={sample} label="Copiar texto" /><details className="a2-reply-disclosure"><summary>Editar</summary><ReplyForm key={picked.id} formId={`reply-${picked.id}`} reply={picked} /></details>
        <form action={duplicateReplyTemplate}><input type="hidden" name="id" value={picked.id} /><AdminSubmit className="is-secondary" pendingLabel="Duplicando…"><Copy size={14} aria-hidden="true" /> Duplicar</AdminSubmit></form>
        <details className="a2-reply-disclosure is-danger"><summary>Excluir</summary><form action={deleteReplyTemplate}><input type="hidden" name="id" value={picked.id} /><p>Esta resposta será removida do seletor de toda a equipe.</p><AdminSubmit className="is-secondary" name="confirm" value="1">Confirmar exclusão</AdminSubmit></form></details>
      </div>
    </section>}
  </div>;
}
