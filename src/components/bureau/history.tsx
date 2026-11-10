import Link from "next/link";
import { BureauPoller } from "@/components/bureau/poller";
import { BUREAU_STATUS, maskDocument } from "@/lib/bureau/items";
import { formatCents, formatDateTime } from "@/lib/ui/labels";
import { isPreviewMode } from "@/lib/preview/client";
import { requireStore } from "@/lib/store/context";

export type BureauRow = { id: string; document: string; document_type: string; items: string[]; status: string; charged_cents: number; refunded_cents: number; created_at: string };

/** Store list of consultations: document masked except the last digits, net cost, status (pending ones refresh). */
export async function BureauHistory({ rows }: { rows: BureauRow[] }) {
  if (!rows.length) return <p className="empty-state">Nenhuma consulta ainda.</p>;
  const preview = await isPreviewMode();
  const documents = new Set(rows.filter(row => row.document_type === "cpf" && /^\d{11}$/.test(row.document)).map(row => row.document));
  const customerByCpf = new Map<string, string>();
  if (documents.size) {
    const { client, storeId } = await requireStore();
    const { data: customers, error } = await client.from("customers").select("id, cpf, store_id").eq("store_id", storeId).in("cpf", [...documents]);
    if (!error) for (const customer of customers ?? []) {
      if (customer.store_id === storeId && documents.has(customer.cpf)) customerByCpf.set(customer.cpf, customer.id);
    }
  }
  return <div className="overflow-x-auto px-3 pb-3">
    {!preview && <BureauPoller ids={rows.filter((row) => row.status === "processando").map((row) => row.id)} />}
    <table className="data-table store-cards">
      <thead><tr><th>Data</th><th>Documento</th><th>Itens</th><th>Custo líquido</th><th>Situação</th><th>Ações</th></tr></thead>
      <tbody>{rows.map((row) => {
        const [label, tone] = BUREAU_STATUS[row.status] ?? [row.status, "status-review"];
        const customerId = row.document_type === "cpf" ? customerByCpf.get(row.document) : undefined;
        return <tr key={row.id}>
          <td data-label="Data">{formatDateTime(row.created_at)}</td>
          <td data-label="Documento">{row.document_type.toUpperCase()} {maskDocument(row.document)}</td>
          <td data-label="Itens" className="text-muted">{row.items.length}</td>
          <td data-label="Custo líquido" className="font-bold">{formatCents(Number(row.charged_cents) - Number(row.refunded_cents))}{Number(row.refunded_cents) > 0 && <small className="block text-muted">Estorno {formatCents(Number(row.refunded_cents))}</small>}</td>
          <td data-label="Situação"><span className={`status-pill ${tone}`}>{label}</span></td>
          <td data-label="Ações"><div className="inline-actions"><Link className="button-secondary" href={`/loja/consultas/${row.id}`}>Abrir consulta</Link>{customerId && <Link className="button-secondary" href={`/loja/clientes/${customerId}`}>Abrir cliente</Link>}</div></td>
        </tr>;
      })}</tbody>
    </table>
  </div>;
}
