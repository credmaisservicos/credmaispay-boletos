"use client";

import { useMemo, useState } from "react";
import { Copy, Search } from "lucide-react";
import { deleteReplyTemplate, saveReplyTemplate } from "@/app/actions/operator-tools";
import { duplicateReplyTemplate } from "@/app/actions/system-module";
import { ConfirmAction } from "@/components/confirm-action";
import { ModalAction } from "@/components/modal-action";
import { PendingSubmit } from "@/components/pending-submit";
import { fillReplySample, matchesQuery, REPLY_FIELDS, replyFieldsIn } from "@/lib/operator/system-module";

type Reply = { id: string; title: string; body: string };
const FILTERS = [{ key: "todas", label: "Todas" }, { key: "{primeiro_nome}", label: "Com primeiro nome" }, { key: "{nome}", label: "Com nome completo" }, { key: "{loja}", label: "Com loja" }, { key: "{protocolo}", label: "Com protocolo" }, { key: "sem", label: "Sem campos" }] as const;

function ReplyForm({ reply }: { reply?: Reply }) {
  const idPrefix = reply ? `reply-${reply.id}` : "reply-new";
  return <form action={saveReplyTemplate} className="decision-form">
    {reply && <input type="hidden" name="id" value={reply.id} />}
    <div className="form-field"><label htmlFor={`${idPrefix}-title`}>Título</label><input id={`${idPrefix}-title`} name="title" defaultValue={reply?.title} required minLength={2} maxLength={80} /></div>
    <div className="form-field"><label htmlFor={`${idPrefix}-body`}>Texto</label><textarea id={`${idPrefix}-body`} name="body" defaultValue={reply?.body} rows={5} required minLength={2} maxLength={2000} /></div>
    <p className="form-microcopy !m-0">Campos que se preenchem ao inserir: {REPLY_FIELDS.join(", ")}.</p>
    <PendingSubmit className="button-primary" pendingLabel="Salvando…">{reply ? "Salvar alterações" : "Salvar resposta"}</PendingSubmit>
  </form>;
}

/** Library of saved replies: search and filters on the left, the chosen reply as the team will see it on the right. */
export function ReplyLibrary({ replies }: { replies: Reply[] }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["key"]>("todas");
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const visible = useMemo(() => replies.filter((reply) => matchesQuery(`${reply.title} ${reply.body}`, query)
    && (filter === "todas" || (filter === "sem" ? replyFieldsIn(reply.body).length === 0 : reply.body.includes(filter)))), [replies, query, filter]);
  const picked = visible.find((reply) => reply.id === pickedId) ?? visible[0];
  const copy = async (text: string) => { try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* clipboard blocked: the text stays selectable */ } };

  return <section className="ob-card ob-split rsp-library" aria-label="Biblioteca de respostas prontas">
    <div>
      <div className="ob-head"><h2>Biblioteca</h2><ModalAction label="Nova resposta" title="Nova resposta pronta" triggerClassName="ob-btn is-dark"><ReplyForm /></ModalAction></div>
      <label className="ob-search"><Search size={16} aria-hidden="true" /><span className="screen-reader-only">Buscar resposta</span><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar por título ou texto" /></label>
      <div className="ob-chips" role="group" aria-label="Filtrar por campo">{FILTERS.map((item) => <button key={item.key} type="button" className={`ob-chip${filter === item.key ? " is-on" : ""}`} aria-pressed={filter === item.key} onClick={() => setFilter(item.key)}>{item.label}</button>)}</div>
      <ul className="ob-list" aria-live="polite">{visible.map((reply) => <li key={reply.id}><button type="button" className={`rsp-row${picked?.id === reply.id ? " is-on" : ""}`} aria-pressed={picked?.id === reply.id} onClick={() => setPickedId(reply.id)}>
        <span className="ob-txt"><strong>{reply.title}</strong><small>{reply.body}</small></span></button></li>)}</ul>
      {replies.length > 0 && visible.length === 0 && <p className="ob-ghost">Nenhuma resposta com esse filtro.</p>}
    </div>
    {picked ? <div>
      <div className="ob-head"><div><h2>{picked.title}</h2><p>{picked.body.length} caracteres{replyFieldsIn(picked.body).length ? ` · usa ${replyFieldsIn(picked.body).join(", ")}` : " · sem campos"}</p></div></div>
      <p className="ob-quiet"><span className="ob-dot" aria-hidden="true" /> Como aparece depois de inserida, com dados de exemplo</p>
      <div className="ob-bubble rsp-preview">{fillReplySample(picked.body)}</div>
      <div className="inline-actions">
        <button type="button" className="button-secondary" onClick={() => copy(fillReplySample(picked.body))}><Copy size={14} aria-hidden="true" /> {copied ? "Texto copiado" : "Copiar texto"}</button>
        <ModalAction label="Editar" title="Editar resposta pronta" subtitle={picked.title}><ReplyForm key={picked.id} reply={picked} /></ModalAction>
        <form action={duplicateReplyTemplate}><input type="hidden" name="id" value={picked.id} /><PendingSubmit className="disclosure-button" pendingLabel="Duplicando…">Duplicar</PendingSubmit></form>
        <ConfirmAction action={deleteReplyTemplate} hidden={{ id: picked.id }} label="Excluir" warning="A resposta pronta sai do seletor de toda a equipe." confirmLabel="Confirmo a exclusão da resposta" />
      </div>
    </div> : <div className="ob-pane-empty">
      <p className="ob-label">{replies.length ? "Nenhuma resposta para mostrar." : "Nenhuma resposta pronta ainda. Crie a primeira; ela aparece para toda a equipe."}</p>
    </div>}
  </section>;
}
