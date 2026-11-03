import Link from "next/link";
import { BureauPoller } from "@/components/bureau/poller";
import { BUREAU_STATUS, maskDocument } from "@/lib/bureau/items";
import { formatCents, formatDateTime } from "@/lib/ui/labels";

export type BureauRow = { id: string; document: string; document_type: string; items: string[]; status: string; charged_cents: number; refunded_cents: number; created_at: string };

/** Store list of consultations: document masked except the last digits, net cost, status (pending ones refresh). */
export function BureauHistory({ rows }: { rows: BureauRow[] }) {
  if (!rows.length) return <p className="empty-state">Nenhuma consulta ainda.</p>;
  return <div className="overflow-x-auto px-3 pb-3">
    <BureauPoller ids={rows.filter((row) => row.status === "processando").map((row) => row.id)} />
    <table className="data-table min-w-[600px]">
      <thead><tr><th>Data</th><th>Documento</th><th>Itens</th><th>Custo</th><th>Situação</th></tr></thead>
      <tbody>{rows.map((row) => {
        const [label, tone] = BUREAU_STATUS[row.status] ?? [row.status, "status-review"];
        return <tr key={row.id}>
          <td><Link className="table-link" href={`/loja/consultas/${row.id}`}>{formatDateTime(row.created_at)}</Link></td>
          <td>{row.document_type.toUpperCase()} {maskDocument(row.document)}</td>
          <td className="text-muted">{row.items.length}</td>
          <td className="font-bold">{formatCents(Number(row.charged_cents) - Number(row.refunded_cents))}{Number(row.refunded_cents) > 0 && <small className="block text-muted">estorno {formatCents(Number(row.refunded_cents))}</small>}</td>
          <td><span className={`status-pill ${tone}`}>{label}</span></td>
        </tr>;
      })}</tbody>
    </table>
  </div>;
}
