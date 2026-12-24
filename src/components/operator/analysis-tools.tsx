import { ClipboardCheck, MessageSquareText, RotateCcw, UserCheck } from "lucide-react";
import { addApplicationNote, assignApplication, reopenApplication, saveChecklist } from "@/app/actions/improvements";
import { formatDateTime } from "@/lib/ui/labels";

export const CHECKLIST_ITEMS = [
  { key: "identidade", label: "Documento de identidade confere com a ficha" },
  { key: "endereco", label: "Comprovante de endereço recente e em nome do cliente" },
  { key: "extratos", label: "Três extratos conferidos (meses e titular)" },
  { key: "renda", label: "Renda compatível com as parcelas" },
  { key: "telefone", label: "Telefone e e-mail parecem válidos" },
  { key: "historico", label: "Histórico do CPF nas lojas verificado" },
] as const;

export const COMPANY_CHECKLIST_ITEMS = [
  { key: "empresa", label: "Razão social, CNPJ e endereço da compradora conferidos" },
  { key: "identidade_representante", label: "Documento de identidade do representante conferido" },
  { key: "representacao", label: "Documento que autoriza o representante a assinar pela empresa conferido" },
  { key: "extratos_empresa", label: "Extratos em nome da empresa e meses de referência conferidos" },
  { key: "contato_representante", label: "Telefone e e-mail cadastrados para o representante conferidos" },
] as const;

/** Manual analysis checklist: items the analyst checked, saved with the application. */
export function ChecklistCard({ applicationId, checked, updatedAt, canEdit, company = false }: { applicationId: string; checked: string[]; updatedAt: string | null; canEdit: boolean; company?: boolean }) {
  const items = company ? COMPANY_CHECKLIST_ITEMS : CHECKLIST_ITEMS;
  const done = items.filter((item) => checked.includes(item.key)).length;
  return <section className="detail-card" id="checklist">
    <h2><ClipboardCheck size={15} className="mr-1 inline" />Checklist da análise</h2>
    <p>{done} de {items.length} conferidos{updatedAt ? ` · salvo em ${formatDateTime(updatedAt)}` : ""}. O checklist apoia a decisão do analista.</p>
    <form action={saveChecklist} className="decision-form">
      <input type="hidden" name="application_id" value={applicationId} />
      <div className="checklist-grid">{items.map((item) => <label key={item.key} className="checklist-item">
        <input type="checkbox" name="items" value={item.key} defaultChecked={checked.includes(item.key)} disabled={!canEdit} /> {item.label}
      </label>)}</div>
      {canEdit && <div><button className="button-secondary" type="submit">Salvar checklist</button></div>}
    </form>
  </section>;
}

/** Internal comments between operators (never shown to the store). */
export function NotesCard({ applicationId, notes }: { applicationId: string; notes: { id: string; body: string; created_at: string; mine: boolean }[] }) {
  return <section className="detail-card" id="notas">
    <h2><MessageSquareText size={15} className="mr-1 inline" />Notas internas</h2>
    <p>Visíveis só para a equipe CredCompras.</p>
    {notes.length > 0 && <ol className="timeline mb-3">{notes.map((note) => <li key={note.id}><strong>{note.mine ? "Você" : "Operador"}</strong><small>{formatDateTime(note.created_at)}</small><span>{note.body}</span></li>)}</ol>}
    <form action={addApplicationNote} className="decision-form">
      <input type="hidden" name="application_id" value={applicationId} />
      <div className="form-field"><label htmlFor="note-body" className="screen-reader-only">Nova nota</label><textarea id="note-body" name="body" rows={2} maxLength={2000} required placeholder="Ex.: liguei para a loja, cliente confirmou a renda." /></div>
      <div><button className="button-secondary" type="submit">Adicionar nota</button></div>
    </form>
  </section>;
}

/** Who is handling the request; any credit operator can take it or release it. */
export function AssignmentCard({ applicationId, assignedToMe, assignedToOther, assignedAt, canEdit, userId }: {
  applicationId: string; assignedToMe: boolean; assignedToOther: boolean; assignedAt: string | null; canEdit: boolean; userId: string;
}) {
  return <section className="detail-card">
    <h2><UserCheck size={15} className="mr-1 inline" />Responsável</h2>
    <p>{assignedToMe ? "Com você" : assignedToOther ? "Com outro operador" : "Ninguém atribuído"}{assignedAt ? ` desde ${formatDateTime(assignedAt)}` : ""}.</p>
    {canEdit && <form action={assignApplication} className="inline-actions">
      <input type="hidden" name="application_id" value={applicationId} />
      <input type="hidden" name="assignment_action" value="remove" />
      {!assignedToMe && <button className="button-secondary" type="submit" name="user_id" value={userId}>Atribuir a mim</button>}
      {(assignedToMe || assignedToOther) && <button className="button-secondary" type="submit" name="user_id" value="">Remover atribuição</button>}
    </form>}
  </section>;
}

/** Reopens a rejection made by mistake (up to 30 days), with the reason in the audit trail. */
export function ReopenCard({ applicationId }: { applicationId: string }) {
  return <section className="detail-card">
    <h2><RotateCcw size={15} className="mr-1 inline" />Recusada por engano?</h2>
    <p>Reabre a análise (até 30 dias após a recusa). O motivo fica na auditoria.</p>
    <form action={reopenApplication} className="decision-form">
      <input type="hidden" name="application_id" value={applicationId} />
      <div className="form-field"><label htmlFor="reopen-reason">Motivo da reabertura</label><input id="reopen-reason" name="reason" minLength={5} maxLength={500} required /></div>
      <div><button className="button-secondary" type="submit">Reabrir análise</button></div>
    </form>
  </section>;
}
