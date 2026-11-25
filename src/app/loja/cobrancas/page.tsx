import Link from "next/link";
import { storeCan } from "@/lib/store/permissions";
import { MessageCircle, Phone } from "lucide-react";
import "./cobrancas.css";
import { CountUp } from "@/components/operator/count-up";
import { ErrorNote } from "@/components/ui";
import { EmptyGuide } from "@/components/store/empty-guide";
import { ListPagination } from "@/components/list-pagination";
import { requireStore } from "@/lib/store/context";
import { storeContactPhone, storeListPage } from "@/lib/store/list-filters";
import { hideCpf, hidePhone } from "@/lib/ui/masks";
import { FinanceHeading } from "@/components/finance-workspace";

type LateRow = { id: string; full_name: string; cpf: string; phone: string; neighborhood: string | null; last_at: string | null; total_count: number };
const PAGE = 20;

/** Attention list: customers with an overdue installment. The store only guides them; CredMaisPay does the billing. */
export default async function StoreLateCustomersPage({ searchParams }: { searchParams: Promise<{ pagina?: string }> }) {
  const { client, storeId, storeName, membership } = await requireStore();
  const requested = storeListPage((await searchParams).pagina);
  // The caller's row-level security applies to the RPC, so only this store's customers come back.
  const load = (page: number) => client.rpc("store_customer_list", { p_store_id: storeId, p_query: "", p_neighborhood: "", p_min_spent_cents: null, p_filter: "atraso", p_page: page, p_page_size: PAGE });
  let page = requested;
  let result = await load(page);
  if (page > 1 && !result.error && Array.isArray(result.data) && !result.data.length) {
    page = 1;
    result = await load(page);
  }
  const unavailable = result.error || !Array.isArray(result.data);
  const rows = unavailable ? [] : result.data as LateRow[];
  const total = Number(rows[0]?.total_count ?? 0);
  const canSeeFinance = storeCan(membership, "financeiro");
  return <div className="page-content store-list-page ob-page cb-page">
    <FinanceHeading title="Clientes em atraso" backHref={canSeeFinance ? "/loja/financeiro" : undefined} description="Oriente quem tem parcela vencida a pagar ou pedir um acordo no app da CredMaisPay.">
      <Link className="button-secondary" href="/loja/clientes?filtro=atraso">Abrir carteira filtrada</Link>
    </FinanceHeading>
    <p className="info-banner"><strong>A cobrança é da CredMaisPay.</strong> A loja orienta o cliente pelo WhatsApp ou por telefone.</p>
    {unavailable ? <ErrorNote retry>Não foi possível carregar a lista de clientes em atraso.</ErrorNote> : <section className="ob-card cb-directory" aria-labelledby="cb-list-title">
      <div className="ob-head"><div><h2 id="cb-list-title">Com parcela vencida</h2><p>{rows.length ? `Página ${page} · clientes da unidade` : "A carteira está em dia."}</p></div><strong className="cb-total" aria-label={`${total} clientes`}><CountUp value={total} /></strong></div>
      {rows.length === 0 && <EmptyGuide title="Nenhum cliente em atraso" text="Quando houver uma parcela vencida, o contato do cliente aparece nesta lista." guide="cobrancas-da-carteira" />}
    {rows.length > 0 && <ul className="cb-list">{rows.map((customer) => {
      const phone = storeContactPhone(customer.phone), first = customer.full_name.split(" ")[0];
      const wa = phone ? `https://wa.me/${phone}?text=${encodeURIComponent(`Olá, ${first}! Aqui é da ${storeName}. Notamos uma parcela em aberto no seu crediário. Você pode pagar pelo app do cliente CredMaisPay ou pedir um acordo por lá. Qualquer dúvida, estamos aqui.`)}` : null;
      return <li key={customer.id}>
        <div className="cb-main"><Link href={`/loja/clientes/${customer.id}?origem=atraso&pagina=${page}`} className="row-title">{customer.full_name}</Link><small>CPF {hideCpf(customer.cpf)} · {hidePhone(customer.phone)}{customer.neighborhood ? ` · ${customer.neighborhood}` : ""}</small></div>
        <div className="cb-actions">
          {wa ? <a className="button-secondary" href={wa} target="_blank" rel="noreferrer"><MessageCircle size={14} aria-hidden /> Orientar no WhatsApp</a> : <small>Telefone inválido. Confira o cadastro antes de orientar.</small>}
          {phone && <a className="icon-action" href={`tel:+${phone}`} aria-label={`Ligar para ${customer.full_name}`} title="Ligar"><Phone size={17} aria-hidden /></a>}
        </div>
      </li>;
    })}</ul>}
      <ListPagination page={page} count={total} pageSize={PAGE} href={(n) => `/loja/cobrancas?pagina=${n}`} label="Páginas de clientes em atraso" />
    </section>}
    <details className="ob-card cb-help"><summary className="disclosure-button">Como orientar o cliente</summary>
      <ol className="cb-steps"><li><b>1</b><span>Mande a mensagem pronta pelo WhatsApp: ela lembra a parcela sem citar valores.</span></li><li><b>2</b><span>Explique que o pagamento é pelo app do cliente CredMaisPay, por Pix ou boleto.</span></li><li><b>3</b><span>Se o cliente não consegue pagar, ele pede um acordo pelo próprio app.</span></li></ol>
      <div className="inline-actions"><Link className="ob-chip" href="/loja/tutorial/cobrancas-da-carteira">Guia: cobranças da carteira</Link>{canSeeFinance && <Link className="ob-chip" href="/loja/relatorios#carteira">Ver saúde da carteira</Link>}</div></details>
  </div>;
}
