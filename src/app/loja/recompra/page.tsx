import Link from "next/link";
import { FilePlus2, MessageCircle, Sparkles } from "lucide-react";
import { ErrorNote } from "@/components/ui";
import { PreapprovalBadge, type Preapproval } from "@/components/store/preapproval-badge";
import { requireStore } from "@/lib/store/context";
import { formatCents, formatDateTime } from "@/lib/ui/labels";

type Candidate = { customer_id: string; full_name: string; phone: string; purchases: number; paid: number; total: number; open_cents: number; last_sale_at: string };

/** Good payers to invite for a new purchase: nothing late, at least half of the installments paid. */
export default async function StoreRepurchasePage() {
  const { client, storeName } = await requireStore();
  const { data, error } = await client.rpc("store_repurchase_candidates");
  // Who already paid everything first, then by share paid.
  const rows = ((data ?? []) as Candidate[]).map((row) => ({ ...row, paid: Number(row.paid), total: Number(row.total), purchases: Number(row.purchases), open_cents: Number(row.open_cents) }))
    .sort((a, b) => b.paid / Math.max(1, b.total) - a.paid / Math.max(1, a.total));
  // Offers granted by the credit team (badge only). shortcut: first 500 candidates, page the list if it grows past that.
  const { data: offers } = rows.length ? await client.rpc("store_customer_preapprovals", { p_customer_ids: rows.slice(0, 500).map((row) => row.customer_id) }) : { data: [] };
  const offerByCustomer = new Map(((offers ?? []) as (Preapproval & { customer_id: string })[]).map((row) => [row.customer_id, row]));
  const message = (name: string, done: boolean) => `Olá, ${name.split(" ")[0]}! Aqui é da ${storeName}. ${done ? "Obrigado por quitar seu crediário em dia!" : "Obrigado por pagar seu crediário em dia!"} Temos novidades e condições especiais para você comprar de novo no carnê. Quer saber mais?`;

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Vendas</p><h1>Clientes para nova compra</h1><p>Bons pagadores: sem parcela em atraso e com pelo menos metade das parcelas pagas. Chame no WhatsApp com um clique.</p></div></div>
    {error && <ErrorNote>Não foi possível carregar a lista.</ErrorNote>}
    {!error && rows.length === 0 && <div className="empty-state"><Sparkles size={20} /><p>Ainda não há clientes elegíveis. Eles aparecem aqui conforme pagam as parcelas em dia.</p></div>}
    <div className="grid gap-3">{rows.map((row) => {
      const phone = row.phone.replace(/\D/g, "");
      const done = row.paid >= row.total;
      return <section key={row.customer_id} className="detail-card">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div><h2>{row.full_name}</h2><p className="mt-1 text-[12px] text-muted">{row.purchases} compra(s) · {row.paid} de {row.total} parcelas pagas · última compra em {formatDateTime(row.last_sale_at)}{row.open_cents ? ` · ${formatCents(row.open_cents)} em aberto` : ""}</p></div>
          <div className="flex flex-wrap gap-1"><PreapprovalBadge preapproval={offerByCustomer.get(row.customer_id)} /><span className={`status-pill ${done ? "status-approved" : "status-review"}`}>{done ? "Quitou tudo" : `${Math.round(row.paid / Math.max(1, row.total) * 100)}% pago`}</span></div>
        </div>
        <div className="progress-line mt-2"><span style={{ width: `${Math.round(row.paid / Math.max(1, row.total) * 100)}%` }} /></div>
        <div className="inline-actions mt-3">
          {phone.length >= 10 && <a className="button-primary" href={`https://wa.me/55${phone}?text=${encodeURIComponent(message(row.full_name, done))}`} target="_blank" rel="noreferrer"><MessageCircle size={14} /> Chamar no WhatsApp</a>}
          <Link className="button-secondary" href={`/loja/solicitacoes/nova?cliente=${row.customer_id}`}><FilePlus2 size={14} /> Nova solicitação</Link>
          <Link className="button-secondary" href={`/loja/clientes/${row.customer_id}`}>Ver cliente</Link>
        </div>
      </section>;
    })}</div>
  </div>;
}
