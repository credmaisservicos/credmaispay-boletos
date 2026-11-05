import Link from "next/link";
import { FileSignature, Send } from "lucide-react";
import { remindContract } from "@/app/actions/wave3";
import { ErrorNote } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { loadSaleContexts } from "@/lib/queries/billing";
import { selectByIds } from "@/lib/queries/batch";
import { formatDateTime } from "@/lib/ui/labels";

/** Sales whose contract is still waiting for the customer's acceptance. */
export default async function PendingContractsPage({ searchParams }: { searchParams: Promise<{ enviado?: string; erro?: string }> }) {
  const { client } = await requireOperator();
  const params = await searchParams;
  const { data, error } = await client.from("sale_contracts").select("sale_id, store_id, created_at").eq("status", "pending").order("created_at").limit(300);
  const rows = data ?? [];
  const [sales, { data: stores }] = await Promise.all([
    loadSaleContexts(client, rows.map((row) => row.sale_id)),
    selectByIds<{ id: string; name: string }>(client, "stores", "id, name", rows.map((row) => row.store_id)),
  ]);
  const storeName = new Map(stores.map((row) => [row.id, row.name]));
  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Vendas</p><h1>Contratos aguardando aceite</h1><p>O sistema já lembra o cliente sozinho (até 3 vezes, a cada 2 dias). Aqui você pode lembrar na hora: o cliente recebe o link do app por WhatsApp ou e-mail.</p></div></div>
    {params.enviado && <div className="info-banner" role="status">Lembrete enviado ao cliente.</div>}
    {params.erro && <ErrorNote>{params.erro === "canal" ? "Não foi possível enviar: sem canal disponível ou o cliente pediu para não ser contatado." : "Não foi possível enviar."}</ErrorNote>}
    {error && <ErrorNote retry>Não foi possível carregar os contratos.</ErrorNote>}
    {!error && rows.length === 0 && <p className="empty-state">Nenhum contrato aguardando aceite. Todos os clientes já aceitaram.</p>}
    {rows.length === 300 && <p className="form-microcopy">Mostrando os 300 contratos mais antigos.</p>}
    <ul className="action-list">{rows.map((row) => {
      const sale = sales.get(row.sale_id);
      return <li key={row.sale_id} className="action-item">
        <div className="min-w-0"><FileSignature size={14} className="mr-1 inline" />{sale ? <Link className="row-title" href={`/operador/solicitacoes/${sale.applicationId}`}>{sale.customerName}</Link> : <strong>Cliente</strong>}<small>{storeName.get(row.store_id) ?? "Loja"} · {sale?.protocol} · contrato gerado em {formatDateTime(row.created_at)}</small></div>
        <form action={remindContract}><input type="hidden" name="sale_id" value={row.sale_id} /><button className="button-secondary" type="submit"><Send size={14} /> Enviar lembrete ao cliente</button></form>
      </li>;
    })}</ul>
  </div>;
}
