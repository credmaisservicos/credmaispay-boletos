import Link from "next/link";
import { MessageCircle } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorNote } from "@/components/ui";
import { requireStoreCan } from "@/lib/store/context";
import { storeContactPhone } from "@/lib/store/list-filters";
import { storeCan } from "@/lib/store/permissions";
import { formatCents, formatDay } from "@/lib/ui/labels";
import "../recompra/recompra.css";

type Offer = { customer_id: string; full_name: string; phone: string; amount_cents: number; max_installments: number | null; valid_until: string };

/** Customers of the unit with a pre-approved offer in force. An offer never approves a sale: the analysis stays the same. */
export default async function StorePreapprovalsPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const { client, storeName, membership } = await requireStoreCan("clientes_ler");
  const { q } = await searchParams;
  const query = typeof q === "string" ? q.trim().slice(0, 100) : "";
  const { data, error } = await client.rpc("store_preapproval_list");
  const all = (data ?? []) as Offer[];
  const plain = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  const offers = all.filter((row) => plain(row.full_name).includes(plain(query)));
  const canSell = storeCan(membership, "propostas_criar");

  return <div className="page-content ob-page rc-page">
    <header className="ob-hello om-rise"><div><h1>Crédito pré-aprovado</h1>
      <p>Clientes desta loja com oferta de crédito da CredMaisPay. Cada compra ainda passa pela análise.</p></div></header>
    {error ? <ErrorNote retry>Não foi possível carregar os clientes com crédito pré-aprovado.</ErrorNote> : <>
      <dl className="ob-card rc-kpis" aria-label="Resumo das ofertas">
        <div><dt>Clientes com crédito</dt><dd>{all.length}</dd></div>
        <div><dt>Total em ofertas</dt><dd>{formatCents(all.reduce((sum, row) => sum + Number(row.amount_cents), 0))}</dd></div>
      </dl>
      {all.length >= 500 && <p className="ob-quiet">Mostrando as 500 maiores ofertas.</p>}
      {all.length > 0 && <form method="get" role="search" className="flex flex-wrap items-end gap-3">
        <label className="form-field">Buscar cliente<input name="q" type="search" maxLength={100} defaultValue={query} placeholder="Nome" /></label>
        <button className="ob-btn" type="submit">Buscar</button>
      </form>}
      {!offers.length ? <section className="ob-card"><EmptyState>{query ? "Nenhum cliente com esse nome tem crédito pré-aprovado." : "Nenhum cliente desta loja tem crédito pré-aprovado agora."}</EmptyState></section>
        : <ul className="rc-grid">{offers.map((row) => {
          const phone = storeContactPhone(row.phone);
          const text = `Olá, ${row.full_name.split(" ")[0]}! Aqui é da ${storeName}. Você tem crédito pré-aprovado de até ${formatCents(Number(row.amount_cents))} para comprar no crediário, válido até ${formatDay(row.valid_until)}. A compra passa por análise.`;
          return <li key={row.customer_id} className="ob-card rc-coupon">
            <div className="rc-top"><Link href={`/loja/clientes/${row.customer_id}`} className="row-title">{row.full_name}</Link></div>
            <div className="rc-mid"><div><small>Válido até {formatDay(row.valid_until)}{row.max_installments ? ` · em até ${row.max_installments}x` : ""}</small></div>
              <strong><small>Crédito de até</small>{formatCents(Number(row.amount_cents))}</strong></div>
            {!phone && <p className="ob-quiet">Sem telefone no cadastro. <Link className="table-link" href={`/loja/clientes/${row.customer_id}`}>Abrir a ficha</Link></p>}
            <div className="rc-actions">
              {canSell && <Link className="ob-btn is-dark" href={`/loja/solicitacoes/nova?cliente=${row.customer_id}`} aria-label={`Nova solicitação para ${row.full_name}`}>Nova solicitação</Link>}
              {phone && <a className="ob-btn" href={`https://wa.me/${phone}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" aria-label={`Abrir conversa com ${row.full_name} no WhatsApp`}><MessageCircle size={16} aria-hidden /> WhatsApp</a>}
            </div>
          </li>;
        })}</ul>}
    </>}
  </div>;
}
