import Link from "next/link";
import { BureauHistory } from "@/components/bureau/history";
import { requireStore } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { redirect } from "next/navigation";
import { formatCents, formatDateTime } from "@/lib/ui/labels";

const KIND: Record<string, string> = { topup: "Recarga", consulta: "Consulta", estorno: "Estorno", ajuste: "Ajuste CredMaisPay" };

/** Consultations and balance movements of the store. */
export default async function StoreBureauHistoryPage() {
  const { client, storeId, membership } = await requireStore();
  if (!storeCan(membership, "vender") && !storeCan(membership, "financeiro")) redirect("/loja?permissao=1");
  const [{ data: rows }, { data: ledger }] = await Promise.all([
    client.from("bureau_consultations").select("id, document, document_type, items, status, charged_cents, refunded_cents, created_at").eq("store_id", storeId).order("created_at", { ascending: false }).limit(200),
    client.from("store_credit_ledger").select("id, kind, amount_cents, balance_after_cents, reason, created_at").eq("store_id", storeId).order("created_at", { ascending: false }).limit(100),
  ]);
  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Consultas de crédito</p><h1>Histórico</h1><p>Consultas feitas pela loja e movimentos do saldo.</p></div></div>
    <section className="panel mb-3"><div className="panel-header"><div><h2>Consultas</h2><p>Últimas 200</p></div><span className="count-pill">{rows?.length ?? 0}</span></div>
      <BureauHistory rows={rows ?? []} /></section>
    <section className="panel"><div className="panel-header"><div><h2>Extrato do saldo</h2><p>Últimos 100 movimentos</p></div></div>
      {(ledger ?? []).length === 0 ? <div className="empty-state"><p>Nenhum movimento ainda. O saldo entra pela recarga via Pix e sai a cada consulta feita; os estornos voltam para cá.</p><Link className="button-secondary mt-3" href="/loja/consultas/precos">Ver preços das consultas</Link></div> : <div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[520px]">
        <thead><tr><th>Data</th><th>Movimento</th><th>Valor</th><th>Saldo depois</th></tr></thead>
        <tbody>{ledger!.map((row) => <tr key={row.id}>
          <td>{formatDateTime(row.created_at)}</td><td>{KIND[row.kind] ?? row.kind}{row.reason ? <small className="block text-muted">{row.reason}</small> : null}</td>
          <td className={`font-bold ${Number(row.amount_cents) < 0 ? "text-[var(--bad)]" : ""}`}>{formatCents(Number(row.amount_cents))}</td>
          <td>{formatCents(Number(row.balance_after_cents))}</td>
        </tr>)}</tbody>
      </table></div>}
    </section>
  </div>;
}
