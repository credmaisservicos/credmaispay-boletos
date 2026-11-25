import type { ReactNode } from "react";
import { addInternalNote } from "@/app/actions/operations";
import { PendingSubmit } from "@/components/pending-submit";
import { formatDateTime } from "@/lib/ui/labels";
import "./service-panels.css";

export type TeamOperator = { user_id: string; display_name: string | null };
export type InternalNote = { id: string; body: string; created_at: string; author_id: string };

/** Select of active operators plus "take it" button; `children` adds the fields of the screen (kind, category...). */
export function TeamAssign({ action, hidden, current, operators, children, legend }: {
  action: (data: FormData) => void | Promise<void>; hidden: Record<string, string>;
  /** undefined: the workflow columns could not be read (migration pending). */
  current: string | null | undefined; operators: TeamOperator[]; children?: ReactNode; legend: string;
}) {
  if (current === undefined) return <section className="svc-panel" aria-label={legend}><h3>{legend}</h3><p className="form-microcopy">Responsável: — (indisponível no momento)</p></section>;
  const idSuffix = hidden.id ?? hidden.ticket_id;
  return <section className="svc-panel" aria-label={legend}>
    <h3>{legend}</h3>
    <form action={action} className="svc-row">
      {Object.entries(hidden).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      <label htmlFor={`assignee-${idSuffix}`}>Responsável<select id={`assignee-${idSuffix}`} name="assignee" defaultValue={current ?? ""}><option value="">Sem responsável</option>{operators.map((item) => <option key={item.user_id} value={item.user_id}>{item.display_name || "Operador"}</option>)}</select></label>
      {children}
      <PendingSubmit className="button-secondary" pendingLabel="Salvando…">Salvar</PendingSubmit>
      <PendingSubmit className="button-primary" name="mine" value="1" pendingLabel="Salvando…">Pegar para mim</PendingSubmit>
    </form>
  </section>;
}

/** Internal notes: only operators read and write them. `notes` null means they could not be loaded. */
export function InternalNotes({ entity, entityId, notes, authors, hidden }: {
  entity: "customer_request" | "support_ticket"; entityId: string; notes: InternalNote[] | null; authors: Map<string, string>; hidden: Record<string, string>;
}) {
  return <section className="svc-panel" id="notas" aria-labelledby={`notes-${entityId}`}>
    <h3 id={`notes-${entityId}`}>Notas internas</h3>
    <p className="form-microcopy"><strong>Só a equipe vê.</strong> A loja e o cliente não recebem estas notas.</p>
    {notes === null ? <p className="form-microcopy">Notas indisponíveis no momento.</p> : <>
      {notes.length > 0 && <ul className="svc-notes">{notes.map((note) => <li key={note.id}><small>{authors.get(note.author_id) ?? "Equipe"} · {formatDateTime(note.created_at)}</small><p>{note.body}</p></li>)}</ul>}
      <form action={addInternalNote} className="decision-form">
        <input type="hidden" name="entity" value={entity} /><input type="hidden" name="entity_id" value={entityId} />
        {Object.entries(hidden).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
        <div className="form-field"><label htmlFor={`note-${entityId}`}>Nova nota (só a equipe vê)</label><textarea id={`note-${entityId}`} name="body" rows={3} required maxLength={2000} /></div>
        <PendingSubmit className="button-secondary" pendingLabel="Salvando…">Salvar nota</PendingSubmit>
      </form></>}
  </section>;
}

/** Multipart form to the upload route; PDF, JPG or PNG up to 10 MB. */
export function AttachmentUpload({ action, field, id, label, returnQuery }: { action: string; field: "request_id" | "ticket_id"; id: string; label: string; returnQuery?: string }) {
  // The id also goes in the URL so an oversized upload (body not read) still returns to the same item.
  const params = new URLSearchParams({ [field]: id });
  if (returnQuery) params.set("retorno", returnQuery);
  return <form action={`${action}?${params}`} method="post" encType="multipart/form-data" className="svc-panel">
    <input type="hidden" name={field} value={id} />
    <div className="form-field"><label htmlFor={`file-${id}`}>{label}</label><input id={`file-${id}`} name="file" type="file" required accept="application/pdf,image/png,image/jpeg" /><small className="form-microcopy">PDF, JPG ou PNG, até 10 MB.</small></div>
    <PendingSubmit className="button-secondary" pendingLabel="Enviando…">Enviar arquivo</PendingSubmit>
  </form>;
}

export const UPLOAD_FLAGS: Record<string, string> = { tipo: "Arquivo não aceito. Envie PDF, JPG ou PNG.", tamanho: "O arquivo passa de 10 MB.", erro: "Não foi possível enviar o arquivo. Tente de novo." };
