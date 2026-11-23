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
import { StoreCrumb } from "@/components/store/store-crumb";

type LateRow = { id: string; full_name: string; cpf: string; phone: string; neighborhood: string | null; last_at: string | null; total_count: number };
const PAGE = 20;

/** Attention list: customers with an overdue installment. The store only guides them; CredMaisPay does the billing. */
export default async function StoreLateCustomersPage({ searchParams }: { searchParams: Promise<{ pagina?: string }> }) {
  const { client, storeId, storeName, membership } = await requireStore();
  const requested = storeListPage((await searchParams).pagina);
  // The caller's row-level security applies to the RPC, so only this store's customers come back.
  const { data, error } = await client.rpc("store_customer_list", { p_store_id: storeId, p_query: "", p_neighborhood: "", p_min_spent_cents: null, p_filter: "atraso", p_page: requested, p_page_size: PAGE });
  const rows = (data ?? []) as LateRow[];
  const total = Number(rows[0]?.total_count ?? 0);
  const page = Math.min(requested, Math.max(1, Math.ceil(total / PAGE)));
  return <div className="page-content store-list-page ob-page cb-page">
    <header className="ob-hello om-rise"><div><StoreCrumb parent="Clientes" href="/loja/clientes">Em atraso</StoreCrumb><h1>Clientes em atraso</h1><p>Quem tem parcela vencida, com a mensagem pronta para orientar o pagamento pelo WhatsApp.</p></div><div className="ob-acts"><Link className="ob-btn" href="/loja/clientes?filtro=atraso">Abrir em Clientes</Link></div></header>
    <p className="info-banner"><strong>A cobrança é da CredMaisPay.</strong> Sua loja pode orientar o cliente a pagar pelo app ou a pedir um acordo.</p>
    <div className="cb-layout">
    <div className="cb-main-col">
    {error && <ErrorNote retry>Não foi possível carregar os clientes em atraso. Tente novamente.</ErrorNote>}
    {!error && rows.length === 0 && <section className="ob-card"><EmptyGuide title="Ninguém em atraso agora" text="Quando um cliente atrasar uma parcela, ele aparece aqui com o botão para orientar pelo WhatsApp e ligar." guide="cobrancas-da-carteira" steps={[
      { label: "Confira quem paga em dia", hint: "Clientes recorrentes são os melhores para uma nova compra", href: "/loja/clientes?filtro=recorrentes" },
      ...(storeCan(membership, "financeiro") ? [{ label: "Veja a saúde da carteira", hint: "Atraso, recebimentos e tendência por mês", href: "/loja/relatorios" }] : []),
    ]}><Link className="ob-btn" href="/loja/clientes">Ver todos os clientes</Link></EmptyGuide></section>}
    {rows.length > 0 && <ul className="ob-card cb-list om-stagger">{rows.map((customer) => {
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
    </div>
    <aside className="cb-rail">
    <section className="ob-card cb-hero om-rise"><div className="ob-head"><h2>{total > 0 && <span className="cb-dot om-breathe" aria-hidden />} Precisam de atenção</h2></div><div className="ob-kpi"><div><strong className="ob-big">{error ? "—" : <CountUp value={total} />}</strong><small>{total ? "cliente(s) com parcela vencida" : "ninguém em atraso agora"}</small></div></div>
</section>
    <section className="ob-card om-rise" aria-labelledby="cb-how"><h2 id="cb-how">Como orientar sem cobrar</h2>
      <ol className="cb-steps"><li><b>1</b><span>Mande a mensagem pronta pelo WhatsApp: ela lembra a parcela sem citar valores.</span></li><li><b>2</b><span>Explique que o pagamento é pelo app do cliente CredMaisPay, por Pix ou boleto.</span></li><li><b>3</b><span>Se o cliente não consegue pagar, ele pede um acordo pelo próprio app.</span></li></ol>
      <Link className="ob-chip" href="/loja/tutorial/cobrancas-da-carteira">Guia: cobranças da carteira</Link></section>
    </aside>
    </div>
  </div>;
}
