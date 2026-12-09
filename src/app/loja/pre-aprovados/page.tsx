import Link from "next/link";
import { MessageCircle } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorNote } from "@/components/ui";
import { requireStoreCan } from "@/lib/store/context";
import { storeContactPhone } from "@/lib/store/list-filters";
import { storeCan } from "@/lib/store/permissions";
import { formatCents, formatDay } from "@/lib/ui/labels";
import { formatCnpj } from "@/lib/validation/cnpj";
import type React from "react";
import "../recompra/recompra.css";

type CompanyOffer = { id: string; name: string; cnpj: string; phone: string | null; amount_cents: number; valid_until: string };
type Offer = { customer_id: string; full_name: string; phone: string; amount_cents: number; max_installments: number | null; valid_until: string };

/** Customers of the unit with a pre-approved offer in force. An offer never approves a sale: the analysis stays the same. */
export default async function StorePreapprovalsPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const { client, storeName, membership } = await requireStoreCan("clientes_ler");
  const { q } = await searchParams;
  const query = typeof q === "string" ? q.trim().slice(0, 100) : "";
  const [{ data, error }, companies] = await Promise.all([client.rpc("store_preapproval_list"), client.rpc("store_company_preapproval_list")]);
  const all = (data ?? []) as Offer[];
  const plain = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  const offers = all.filter((row) => plain(row.full_name).includes(plain(query)));
  const canSell = storeCan(membership, "propostas_criar");
  const companyOffers = ((companies.data ?? []) as CompanyOffer[]).filter((row) => plain(row.name).includes(plain(query)));
  const offerCard = (key: string, name: string, title: React.ReactNode, cents: number, validUntil: string, rawPhone: string | null, detail: string | null, saleHref: string) => {
    const phone = storeContactPhone(rawPhone ?? "");
    const text = `Olá! Aqui é da ${storeName}. ${name} tem crédito pré-aprovado de até ${formatCents(cents)} para comprar no crediário, válido até ${formatDay(validUntil)}. A compra passa por análise.`;
    return <li key={key} className="ob-card rc-coupon">
      <div className="rc-top">{title}</div>
      <div className="rc-mid"><div><small>{detail ? `${detail} · ` : ""}Válido até {formatDay(validUntil)}</small></div>
        <strong><small>Crédito de até</small>{formatCents(cents)}</strong></div>
      {!phone && <p className="ob-quiet">Sem telefone no cadastro.</p>}
      <div className="rc-actions">
        {canSell && <Link className="ob-btn is-dark" href={saleHref} aria-label={`Nova solicitação para ${name}`}>Nova solicitação</Link>}
        {phone && <a className="ob-btn" href={`https://wa.me/${phone}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" aria-label={`Abrir conversa com ${name} no WhatsApp`}><MessageCircle size={16} aria-hidden /> WhatsApp</a>}
      </div>
    </li>;
  };

  return <div className="page-content ob-page rc-page">
    <header className="ob-hello om-rise"><div><h1>Crédito pré-aprovado</h1>
      <p>Clientes desta loja com oferta de crédito da CredMaisPay. Cada compra ainda passa pela análise.</p></div></header>
    {error ? <ErrorNote retry>Não foi possível carregar os clientes com crédito pré-aprovado.</ErrorNote> : <>
      <dl className="ob-card rc-kpis" aria-label="Resumo das ofertas">
        <div><dt>Pessoas com crédito</dt><dd>{all.length}</dd></div>
        <div><dt>Empresas com crédito</dt><dd>{companies.error ? "—" : (companies.data ?? []).length}</dd></div>
        <div><dt>Total em ofertas</dt><dd>{formatCents([...all, ...((companies.data ?? []) as CompanyOffer[])].reduce((sum, row) => sum + Number(row.amount_cents), 0))}</dd></div>
      </dl>
      {all.length >= 500 && <p className="ob-quiet">Mostrando as 500 maiores ofertas.</p>}
      {(all.length > 0 || Boolean(companies.data?.length)) && <form method="get" role="search" className="flex flex-wrap items-end gap-3">
        <label className="form-field">Buscar cliente<input name="q" type="search" maxLength={100} defaultValue={query} placeholder="Nome" /></label>
        <button className="ob-btn" type="submit">Buscar</button>
      </form>}
      <h2>Pessoas</h2>
      {!offers.length ? <section className="ob-card"><EmptyState>{query ? "Nenhuma pessoa com esse nome tem crédito pré-aprovado." : "Nenhuma pessoa desta loja tem crédito pré-aprovado agora."}</EmptyState></section>
        : <ul className="rc-grid">{offers.map((row) => offerCard(row.customer_id, row.full_name,
          <Link href={`/loja/clientes/${row.customer_id}`} className="row-title">{row.full_name}</Link>, Number(row.amount_cents), row.valid_until, row.phone,
          row.max_installments ? `em até ${row.max_installments}x` : null, `/loja/solicitacoes/nova?cliente=${row.customer_id}`))}</ul>}
      <h2>Empresas</h2>
      {companies.error ? <ErrorNote retry>Não foi possível carregar as empresas com crédito pré-aprovado.</ErrorNote>
        : !companyOffers.length ? <section className="ob-card"><EmptyState>{query ? "Nenhuma empresa com esse nome tem crédito pré-aprovado." : "Nenhuma empresa desta loja tem crédito pré-aprovado agora."}</EmptyState></section>
        : <ul className="rc-grid">{companyOffers.map((row) => offerCard(row.id, row.name, <strong className="row-title">{row.name}</strong>, Number(row.amount_cents), row.valid_until, row.phone,
          `CNPJ ${formatCnpj(row.cnpj)}`, "/loja/solicitacoes/nova"))}</ul>}
    </>}
  </div>;
}
