import Link from "next/link";
import { BureauPoller } from "@/components/bureau/poller";
import { StoreBureauStatus } from "@/components/store/store-status";
import { maskDocument } from "@/lib/bureau/items";
import { formatCents, formatDateTime } from "@/lib/ui/labels";
import { isPreviewMode } from "@/lib/preview/client";
import { requireStore } from "@/lib/store/context";

export type BureauRow = { id: string; document: string; document_type: string; items: string[]; status: string; charged_cents: number; refunded_cents: number; created_at: string };

/** Store list of consultations: document masked except the last digits, net cost, status (pending ones refresh). */
export async function BureauHistory({ rows, historyQuery }: { rows: BureauRow[]; historyQuery?: string }) {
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
  const query = historyQuery === undefined ? "" : `?${new URLSearchParams({ historico: historyQuery })}`;
  return <div className="queue-records overflow-x-auto" role="region" aria-label="Histórico de consultas" tabIndex={0}>
    {!preview && <BureauPoller ids={rows.filter((row) => row.status === "processando").map((row) => row.id)} />}
    <table className="queue-table data-table store-cards" role="table" aria-label="Consultas realizadas">
      <thead className="store-card-table-head" role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Data</th><th scope="col" role="columnheader">Documento</th><th scope="col" role="columnheader">Itens</th><th scope="col" role="columnheader">Custo líquido</th><th scope="col" role="columnheader">Situação</th><th scope="col" role="columnheader">Ações</th></tr></thead>
      <tbody role="rowgroup">{rows.map((row) => {
        const customerId = row.document_type === "cpf" ? customerByCpf.get(row.document) : undefined;
        return <tr key={row.id} role="row">
          <td role="cell" data-label="Data">{formatDateTime(row.created_at)}</td>
          <td role="cell" data-label="Documento">{row.document_type.toUpperCase()} {maskDocument(row.document)}</td>
          <td role="cell" data-label="Itens" className="text-muted">{row.items.length}</td>
          <td role="cell" data-label="Custo líquido" className="font-bold">{formatCents(Number(row.charged_cents) - Number(row.refunded_cents))}{Number(row.refunded_cents) > 0 && <small className="block text-muted">Estorno {formatCents(Number(row.refunded_cents))}</small>}</td>
          <td role="cell" data-label="Situação"><StoreBureauStatus status={row.status} /></td>
          <td role="cell" data-label="Ações"><div className="inline-actions"><Link className="chronicle-button" href={`/loja/consultas/${row.id}${query}`}>Abrir consulta</Link>{customerId && <Link className="chronicle-button" href={`/loja/clientes/${customerId}`}>Abrir cliente</Link>}</div></td>
        </tr>;
      })}</tbody>
    </table>
  </div>;
}
