import { formatDateTime } from "@/lib/ui/labels";

export type AdminHistoryEntry = { id: string; entity_id: string; operation: string; reason: string | null; before_data: Record<string, unknown> | null; after_data?: Record<string, unknown> | null; created_at: string; actor_id?: string | null };
const OPERATIONS: Record<string, string> = { returned: "Devolvido para correção", revision_received: "Nova versão recebida", reanalyzed: "Reanálise criada", updated: "Alterado", reopened: "Reaberto", resolved: "Encerrado", corrected: "Corrigido", deletion_started: "Exclusão solicitada", deleted: "Excluído" };
const FIELDS: Record<string, string> = { cpf: "CPF", kind: "Tipo", channel: "Canal", note: "Detalhes", status: "Situação", resolution: "Resposta", reason: "Motivo anterior", due_on: "Prazo inicial", name: "Nome", day: "Data" };

export function AdminManagementHistory({ entries }: { entries: AdminHistoryEntry[] }) {
  return <details><summary className="disclosure-button">Histórico de alterações e respostas</summary>
    {entries.length ? entries.map(entry => <div key={entry.id} className="status-explainer">
      <strong>{OPERATIONS[entry.operation] ?? "Alteração"} · {formatDateTime(entry.created_at)}</strong>
      {entry.actor_id && <p>Responsável: {entry.actor_id}</p>}
      {entry.reason && <p>Motivo: {entry.reason}</p>}
      {entry.before_data && <details><summary className="disclosure-button">Registro anterior</summary><dl>{Object.entries(FIELDS).flatMap(([key, label]) => {
        const value = entry.before_data?.[key];
        return typeof value === "string" && value ? [<div key={key}><dt>{label}</dt><dd className="whitespace-pre-wrap">{value}</dd></div>] : [];
      })}</dl></details>}
      {typeof entry.after_data?.revision_id === "string" && <p>Nova versão: {entry.after_data.revision_id}</p>}
      {typeof entry.after_data?.day === "string" && <p>Nova data: {entry.after_data.day}{typeof entry.after_data.name === "string" ? ` · ${entry.after_data.name}` : ""}</p>}
    </div>) : <p className="form-microcopy">Sem alterações desde a ativação do histórico.</p>}
  </details>;
}
