import Link from "next/link";
import { storeCan } from "@/lib/store/permissions";
import { MessageCircle, Phone } from "lucide-react";
import "./cobrancas.css";
import { ErrorNote } from "@/components/ui";
import { ListPagination } from "@/components/list-pagination";
import { requireStoreCan } from "@/lib/store/context";
import { storeContactPhone, storeListPage } from "@/lib/store/list-filters";
import { hideCpf, hidePhone } from "@/lib/ui/masks";
import { StoreCrumb } from "@/components/store/store-crumb";

type LateRow = { id: string; full_name: string; cpf: string; phone: string; neighborhood: string | null; last_at: string | null; total_count: number };
const PAGE = 20;

/** Attention list: customers with an overdue installment. The store only guides them; CredMaisPay does the billing. */
export default async function StoreLateCustomersPage({ searchParams }: { searchParams: Promise<{ pagina?: string }> }) {
  const { client, storeId, storeName, membership } = await requireStoreCan("financeiro_ler");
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
  const canSeeFinance = storeCan(membership, "financeiro_ler");
  return <div className="page-content store-list-page ob-page cb-page">
    <header className="ob-hello"><div><StoreCrumb parent="Dinheiro" href="/loja/modulos#dinheiro">Em atraso</StoreCrumb><h1>Clientes em atraso</h1></div>
      <div className="ob-acts"><Link className="ob-btn" href="/loja/clientes?filtro=atraso">Buscar em Clientes</Link></div>
    </header>
    <section className="ob-card" aria-labelledby="store-overdue-title">
      <div className="ob-head"><h2 id="store-overdue-title">Orientar pagamento</h2>{!unavailable && <span className="ob-chip">{total}</span>}</div>
      <p className="ob-quiet">A CredMaisPay faz a cobrança. Oriente o cliente a pagar ou pedir um acordo pelo app.</p>
      {unavailable && <ErrorNote retry>Não foi possível carregar os clientes em atraso.</ErrorNote>}
      {!unavailable && rows.length === 0 && <p className="ob-ghost">Nenhum cliente com parcelas vencidas.</p>}
      {rows.length > 0 && <ul className="cb-list">{rows.map((customer) => {
        const phone = storeContactPhone(customer.phone), first = customer.full_name.split(" ")[0];
        const wa = phone ? `https://wa.me/${phone}?text=${encodeURIComponent(`Olá, ${first}! Aqui é da ${storeName}. Notamos uma parcela em aberto no seu crediário. Você pode pagar pelo app do cliente CredMaisPay ou pedir um acordo por lá. Qualquer dúvida, estamos aqui.`)}` : null;
        return <li key={customer.id}>
          <div className="cb-main"><Link href={`/loja/clientes/${customer.id}?origem=atraso&pagina=${page}`} className="row-title">{customer.full_name}</Link><small>CPF {hideCpf(customer.cpf)} · {hidePhone(customer.phone)}{customer.neighborhood ? ` · ${customer.neighborhood}` : ""}</small></div>
          <div className="cb-actions">
            {wa ? <a className="ob-chip is-on" href={wa} target="_blank" rel="noreferrer"><MessageCircle size={14} aria-hidden /> Orientar no WhatsApp</a> : <small>Telefone inválido. Confira o cadastro antes de orientar.</small>}
            {phone && <a className="icon-action" href={`tel:+${phone}`} aria-label={`Ligar para ${customer.full_name}`} title="Ligar"><Phone size={17} aria-hidden /></a>}
          </div>
        </li>;
      })}</ul>}
      {!unavailable && <ListPagination page={page} count={total} pageSize={PAGE} href={(n) => `/loja/cobrancas?pagina=${n}`} label="Páginas de clientes em atraso" />}
    </section>
    <details className="ob-card ob-fold">
      <summary className="disclosure-button">Como orientar o cliente</summary>
      <div className="ob-fold-content">
        <p className="ob-quiet">A mensagem pronta lembra o cliente da parcela em aberto. No app, ele pode pagar por Pix ou boleto e consultar as opções de acordo.</p>
        <div className="inline-actions"><Link className="ob-chip" href="/loja/tutorial/cobrancas-da-carteira">Guia de cobranças da carteira</Link>{canSeeFinance && <Link className="ob-chip" href="/loja/relatorios#carteira">Ver saúde da carteira</Link>}</div>
      </div>
    </details>
  </div>;
}
