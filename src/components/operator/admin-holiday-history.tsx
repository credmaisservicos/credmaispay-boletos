import { AdminEmpty, AdminPanel } from "@/components/operator/admin-ui";
import { formatDateTime } from "@/lib/ui/labels";

type Entry = { id: string; entity_id: string; operation: string; reason: string | null; before_data: Record<string, unknown> | null; after_data?: Record<string, unknown> | null; actor_id?: string | null; created_at: string };
const operations: Record<string, string> = { created: "Adicionado", updated: "Editado", deleted: "Removido" };

export function AdminManagementHistory({ entries }: { entries: Entry[] }) {
  return <AdminPanel title="Histórico" description="Alterações recentes no calendário de feriados.">
    {!entries.length ? <AdminEmpty title="Nenhuma alteração registrada" /> : <ol className="a2-holiday-history">{entries.map((entry) => <li key={entry.id}><div><strong>{operations[entry.operation] ?? "Feriado alterado"}</strong><time dateTime={entry.created_at}>{formatDateTime(entry.created_at)}</time></div>{entry.reason && <p>{entry.reason}</p>}{entry.after_data && <small>{typeof entry.after_data.day === "string" ? entry.after_data.day : ""}{typeof entry.after_data.name === "string" ? ` · ${entry.after_data.name}` : ""}</small>}</li>)}</ol>}
  </AdminPanel>;
}
