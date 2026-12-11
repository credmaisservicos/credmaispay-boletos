import Link from "next/link";
import { MessageCircle } from "lucide-react";
import { PageHeader } from "@/components/chronicle/page-header";
import { ListToolbar } from "@/components/ui/list-toolbar";
import { TableScroll } from "@/components/ui/data-table";
import { ErrorNote } from "@/components/ui";
import { requireStoreCan } from "@/lib/store/context";
import { storeContactPhone } from "@/lib/store/list-filters";
import { formatCents, formatDay } from "@/lib/ui/labels";
import { formatCnpj } from "@/lib/validation/cnpj";
import type React from "react";
import "./offers.css";

type CompanyOffer = { id: string; name: string; cnpj: string; phone: string | null; amount_cents: number; valid_until: string };
type Offer = { customer_id: string; full_name: string; phone: string; amount_cents: number; max_installments: number | null; valid_until: string };

type OfferRow = { id: string; name: string; href?: string; detail?: string; amount: number; validUntil: string; phone: string | null };

function OfferList({ title, plural, rows, storeName, query, failed }: {
  title: string;
  plural: string;
  rows: OfferRow[];
  storeName: string;
  query: string;
  failed?: boolean;
}) {
  return <section className="offer-list" aria-label={title}>
    <div className="offer-list-heading"><h2>{title}</h2>{!failed && <span>{rows.length} {rows.length === 1 ? "oferta" : "ofertas"}</span>}</div>
    {failed ? <ErrorNote retry>Não foi possível carregar as {plural} com crédito pré-aprovado.</ErrorNote>
      : rows.length === 0 ? <div className="queue-empty"><p>{query ? `Nenhuma oferta encontrada para ${plural} com esse nome.` : `Nenhuma oferta vigente para ${plural} desta loja.`}</p></div>
      : <TableScroll className="queue-records" label={`Ofertas para ${plural}`}><table className="queue-table data-table store-cards" role="table" aria-label={`Crédito pré-aprovado para ${plural}`}>
        <thead className="store-card-table-head" role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Cliente</th><th scope="col" role="columnheader">Crédito de até</th><th scope="col" role="columnheader">Válido até</th><th scope="col" role="columnheader">Contato</th></tr></thead>
        <tbody role="rowgroup">{rows.map((row) => {
          const amount = formatCents(row.amount);
          const expiration = formatDay(row.validUntil);
          const phone = storeContactPhone(row.phone ?? "");
          const text = `Olá! Aqui é da ${storeName}. ${row.name} tem crédito pré-aprovado de até ${amount} para comprar no crediário, válido até ${expiration}. A compra passa por análise.`;
          return <tr key={row.id} role="row">
            <td role="cell">{row.href ? <Link href={row.href} className="row-title">{row.name}</Link> : <strong>{row.name}</strong>}{row.detail && <small>{row.detail}</small>}</td>
            <td role="cell" data-label="Crédito de até"><strong className="offer-amount">{amount}</strong></td>
            <td role="cell" data-label="Válido até">{expiration}</td>
            <td role="cell">{phone ? <a className="chronicle-button" href={`https://wa.me/${phone}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" aria-label={`Abrir conversa com ${row.name} no WhatsApp`}><MessageCircle size={16} aria-hidden /> WhatsApp</a> : <small>Sem telefone no cadastro</small>}</td>
          </tr>;
        })}</tbody>
      </table></TableScroll>}
  </section>;
}

/** The offers are visible to the authorized unit. Each purchase still goes through the existing analysis. */
export default async function StorePreapprovalsPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const { client, storeName } = await requireStoreCan("clientes_ler");
  const { q } = await searchParams;
  const query = typeof q === "string" ? q.trim().slice(0, 100) : "";
  const [{ data, error }, companies] = await Promise.all([client.rpc("store_preapproval_list"), client.rpc("store_company_preapproval_list")]);
  const people = (data ?? []) as Offer[];
  const businesses = (companies.data ?? []) as CompanyOffer[];
  const plain = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  const needle = plain(query);
  const offers = people.filter((row) => plain(row.full_name).includes(needle));
  const companyOffers = businesses.filter((row) => plain(row.name).includes(needle));
  return <div className="chronicle-page chronicle-queue credit-offers store-list-page">
    <PageHeader title="Crédito pré-aprovado" description="Consulte os valores e as validades das ofertas. Cada compra ainda passa pela análise." />
    {error ? <ErrorNote retry>Não foi possível carregar os clientes com crédito pré-aprovado.</ErrorNote> : <>
      <dl className="chronicle-widget queue-summary" aria-label="Resumo das ofertas">
        <div><dt>Pessoas com crédito</dt><dd>{people.length}</dd></div>
        <div><dt>Empresas com crédito</dt><dd>{companies.error ? "—" : businesses.length}</dd></div>
        <div><dt>{companies.error ? "Total em ofertas para pessoas" : "Total em ofertas"}</dt><dd>{formatCents([...people, ...businesses].reduce((sum, row) => sum + Number(row.amount_cents), 0))}</dd></div>
      </dl>
      {(people.length > 0 || businesses.length > 0 || query) && <ListToolbar action="/loja/pre-aprovados" label="Buscar ofertas de crédito"
        search={{ name: "q", value: query, maxLength: 100, placeholder: "Nome da pessoa ou empresa" }}
        clearHref={query ? "/loja/pre-aprovados" : undefined} />}
      {people.length >= 500 && <p className="offer-caption">Mostrando as 500 maiores ofertas para pessoas.</p>}
      <OfferList title="Pessoas" plural="pessoas" storeName={storeName} query={query} rows={offers.map((row) => ({
        id: row.customer_id, name: row.full_name, href: `/loja/clientes/${row.customer_id}`, amount: Number(row.amount_cents),
        validUntil: row.valid_until, phone: row.phone, detail: row.max_installments ? `Até ${row.max_installments} parcelas` : undefined,
      }))} />
      <OfferList title="Empresas" plural="empresas" storeName={storeName} query={query} failed={Boolean(companies.error)} rows={companyOffers.map((row) => ({
        id: row.id, name: row.name, amount: Number(row.amount_cents), validUntil: row.valid_until, phone: row.phone, detail: `CNPJ ${formatCnpj(row.cnpj)}`,
      }))} />
    </>}
  </div>;
}
