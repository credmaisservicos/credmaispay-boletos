import Link from "next/link";
import { MessageCircle, Phone } from "lucide-react";
import "./cobrancas.css";
import { CountUp } from "@/components/operator/count-up";
import { ErrorNote } from "@/components/ui";
import { ListPagination } from "@/components/list-pagination";
import { requireStore } from "@/lib/store/context";
import { storeContactPhone, storeListPage } from "@/lib/store/list-filters";
import { hideCpf, hidePhone } from "@/lib/ui/masks";

type LateRow = { id: string; full_name: string; cpf: string; phone: string; neighborhood: string | null; last_at: string | null; total_count: number };
const PAGE = 20;

/** Attention list: customers with an overdue installment. The store only guides them; CredMaisPay does the billing. */
export default async function StoreLateCustomersPage({ searchParams }: { searchParams: Promise<{ pagina?: string }> }) {
  const { client, storeId, storeName } = await requireStore();
  const requested = storeListPage((await searchParams).pagina);
  // The caller's row-level security applies to the RPC, so only this store's customers come back.
  const { data, error } = await client.rpc("store_customer_list", { p_store_id: storeId, p_query: "", p_neighborhood: "", p_min_spent_cents: null, p_filter: "atraso", p_page: requested, p_page_size: PAGE });
  const rows = (data ?? []) as LateRow[];
  const total = Number(rows[0]?.total_count ?? 0);
  const page = Math.min(requested, Math.max(1, Math.ceil(total / PAGE)));
  return <div className="page-content store-list-page ob-page cb-page">
    <header className="ob-hello"><div><p>Acompanhamento</p><h1>Clientes em atraso</h1></div><div className="ob-acts"><Link className="ob-btn" href="/loja/clientes?filtro=atraso">Abrir em Clientes</Link></div></header>
    <section className="ob-card cb-hero om-rise"><div className="ob-head"><h2>Precisam de atenção</h2></div><div className="ob-kpi"><div><strong className="ob-big">{error ? "—" : <CountUp value={total} />}</strong><small>{total ? "cliente(s) com parcela vencida" : "ninguém em atraso agora"}</small></div></div>
      <p className="ob-quiet">Quem cobra é a CredMaisPay. Sua loja só orienta: lembre o cliente de pagar pelo app do cliente ou de pedir um acordo, sem enviar boletos próprios.</p></section>
    {error && <ErrorNote retry>Não foi possível carregar os clientes em atraso. Tente novamente.</ErrorNote>}
    {!error && rows.length === 0 && <div className="empty-state"><p>Nenhum cliente com parcela em atraso. Quando alguém atrasar, aparece aqui com um botão para orientar pelo WhatsApp.</p><Link className="button-secondary mt-3" href="/loja/clientes">Ver todos os clientes</Link></div>}
    {rows.length > 0 && <ul className="ob-card cb-list">{rows.map((customer) => {
      const phone = storeContactPhone(customer.phone), first = customer.full_name.split(" ")[0];
      const wa = phone ? `https://wa.me/${phone}?text=${encodeURIComponent(`Olá, ${first}! Aqui é da ${storeName}. Notamos uma parcela em aberto no seu crediário. Você pode pagar pelo app do cliente CredMaisPay ou pedir um acordo por lá. Qualquer dúvida, estamos aqui.`)}` : null;
      return <li key={customer.id}>
        <span className="cb-dot" aria-hidden />
        <div className="cb-main"><Link href={`/loja/clientes/${customer.id}`} className="row-title">{customer.full_name}</Link><small>CPF {hideCpf(customer.cpf)} · {hidePhone(customer.phone)}{customer.neighborhood ? ` · ${customer.neighborhood}` : ""}</small></div>
        <div className="cb-actions">
          {wa ? <a className="ob-chip is-on" href={wa} target="_blank" rel="noreferrer"><MessageCircle size={14} aria-hidden /> Orientar no WhatsApp</a> : <small>Sem telefone válido</small>}
          {phone && <a className="icon-action" href={`tel:+${phone}`} aria-label={`Ligar para ${customer.full_name}`} title="Ligar"><Phone size={17} aria-hidden /></a>}
        </div>
      </li>;
    })}</ul>}
    {!error && <ListPagination page={page} count={total} pageSize={PAGE} href={(n) => `/loja/cobrancas?pagina=${n}`} label="Páginas de clientes em atraso" />}
  </div>;
}
