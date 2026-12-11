import { randomUUID } from "node:crypto";
import Link from "next/link";
import { ListToolbar } from "@/components/ui/list-toolbar";
import { ChevronRight, Download, Plus } from "lucide-react";
import { PageHeader } from "@/components/chronicle/page-header";
import { ListPagination } from "@/components/list-pagination";
import { ErrorNote } from "@/components/ui";
import { RetailSaleForm } from "@/components/store/retail-sale-form";
import { StoreCrumb } from "@/components/store/store-crumb";
import { requireStoreAny } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { storeListPage } from "@/lib/store/list-filters";
import { shiftDay } from "@/lib/store/daily-cash";
import { formatCents, formatDateTime } from "@/lib/ui/labels";
import { normalizeRetailSalesFilters } from "@/lib/store/retail-sales.mjs";
import "./retail-sales.css";

const paymentLabels: Record<string, string> = { cash: "Dinheiro", pix: "Pix", debit_card: "Cartão de débito", credit_card: "Cartão de crédito" };
type SaleRow = { id: string; paid_at: string; payment_method: string; total_cents: number | string; customer_name: string | null; customer_phone: string | null };

export default async function RetailSalesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { client, storeId, storeSegment, membership } = await requireStoreAny(["propostas_ler", "vendas_concluir", "caixa_lancar"]);
  const canRegister = storeSegment !== "celulares" && (storeCan(membership, "vendas_concluir") || storeCan(membership, "caixa_lancar"));
  const canExport = storeCan(membership, "financeiro_exportar");
  const params = await searchParams;
  const filters = normalizeRetailSalesFilters(params);
  const pageSize = 25;
  let page = storeListPage(Array.isArray(params.pagina) ? params.pagina[0] : params.pagina);
  const buildSalesPage = (requestedPage: number) => {
    let query = client.from("store_retail_sales").select("id,paid_at,payment_method,total_cents,customer_name,customer_phone", { count: "exact" }).eq("store_id", storeId);
    if (filters.method) query = query.eq("payment_method", filters.method);
    if (filters.phone) query = query.ilike("customer_phone", `%${filters.phone}%`);
    else if (filters.q) query = query.ilike("customer_name", `%${filters.q}%`);
    if (filters.from) query = query.gte("paid_at", `${filters.from}T00:00:00-03:00`);
    if (filters.until) query = query.lt("paid_at", `${shiftDay(filters.until, 1)}T00:00:00-03:00`);
    return query.order("paid_at", { ascending: false }).order("id", { ascending: false }).range((requestedPage - 1) * pageSize, requestedPage * pageSize - 1);
  };
  let salesResult = filters.invalidRange ? null : await buildSalesPage(page);
  const saleCount = salesResult?.count ?? 0;
  const lastPage = Math.max(1, Math.ceil(saleCount / pageSize));
  if (salesResult && !salesResult.error && page > lastPage) {
    page = lastPage;
    salesResult = await buildSalesPage(page);
  }
  const sales = (salesResult?.data ?? []) as SaleRow[];
  const filterParams = new URLSearchParams();
  if (filters.q) filterParams.set("q", filters.q);
  if (filters.method) filterParams.set("metodo", filters.method);
  if (filters.from) filterParams.set("de", filters.from);
  if (filters.until) filterParams.set("ate", filters.until);
  const filterQuery = filterParams.toString();
  const historyHref = (targetPage: number) => {
    const pageParams = new URLSearchParams(filterParams);
    pageParams.set("pagina", String(targetPage));
    return `/loja/vendas-pagas?${pageParams.toString()}#historico`;
  };
  const exportHref = `/loja/vendas-pagas/exportar${filterQuery ? `?${filterQuery}` : ""}`;

  const history = `/loja/vendas-pagas${filterQuery ? `?${filterQuery}` : ""}`;
  const registerQuery = new URLSearchParams(filterParams);
  registerQuery.set("registrar", "1");
  const registering = canRegister && params.registrar === "1";
  return <div className="chronicle-page chronicle-queue store-list-page retail-sales-page">
    <PageHeader title={registering ? "Registrar venda paga" : "Vendas pagas"}
      lead={<StoreCrumb parent="Vender" href="/loja">Vendas pagas</StoreCrumb>}
      description={registering ? "Selecione os itens e anote o pagamento recebido pela loja." : "Consulte as vendas à vista e os comprovantes dos pagamentos recebidos."}
      actions={registering ? <Link className="chronicle-button" href={history}>Voltar às vendas pagas</Link> : <>
        {storeCan(membership, "caixa_ler") && <Link className="chronicle-button" href="/loja/caixa">Ver movimento do dia</Link>}
        {canRegister && <Link className="chronicle-button" data-primary href={`/loja/vendas-pagas?${registerQuery}`}><Plus size={16} aria-hidden /> Registrar venda</Link>}
      </>} />
    {registering ? <section className="chronicle-widget retail-register" id="registrar" aria-labelledby="retail-register-title">
      <div className="chronicle-widget-header"><h2 id="retail-register-title">Venda à vista</h2></div>
      {storeCan(membership, "produtos_ler") ? <RetailSaleForm key={storeId} storeId={storeId} requestKey={randomUUID()} />
        : <p className="queue-empty">Solicite acesso ao catálogo para selecionar produtos da venda.</p>}
    </section> : <section className="chronicle-widget retail-recent-sales scroll-mt-24" id="historico" aria-labelledby="retail-recent-title">
      <div className="chronicle-widget-header"><div><h2 id="retail-recent-title">Histórico de vendas pagas</h2><p>{filters.invalidRange || salesResult?.error ? "Consulta indisponível." : `${saleCount} venda(s) no filtro, até ${pageSize} por página.`}</p></div>
        {!filters.invalidRange && storeCan(membership, "propostas_ler") && canExport && <a className="chronicle-button" href={exportHref}><Download size={16} aria-hidden /> Exportar CSV</a>}
      </div>
      <ListToolbar action="/loja/vendas-pagas#historico" label="Filtrar vendas pagas"
        search={{ name: "q", value: filters.q, maxLength: 80, placeholder: "Nome ou telefone" }}
        filterCount={[filters.method, filters.from, filters.until].filter(Boolean).length}
        filters={<>
          <label>Pagamento<select name="metodo" defaultValue={filters.method}><option value="">Todas as formas</option><option value="cash">Dinheiro</option><option value="pix">Pix</option><option value="debit_card">Cartão de débito</option><option value="credit_card">Cartão de crédito</option></select></label>
          <label>De<input name="de" type="date" defaultValue={filters.from} /></label>
          <label>Até<input name="ate" type="date" defaultValue={filters.until} /></label>
        </>}
        clearHref={filterQuery || filters.invalidRange ? "/loja/vendas-pagas#historico" : undefined} />
      {filters.invalidRange ? <ErrorNote>Confira as datas: use datas válidas e deixe a data inicial antes da final.</ErrorNote>
        : salesResult?.error ? <ErrorNote retry>Não foi possível consultar o histórico de vendas.</ErrorNote> : sales.length === 0
        ? <p className="queue-empty">{filterQuery ? "Nenhuma venda corresponde a estes filtros. Ajuste a busca ou o período." : "As vendas aparecem aqui depois que você registra o recebimento."}</p>
        : <ul className="retail-results">{sales.map(sale => <li key={sale.id}>
          <Link href={`/loja/vendas-pagas/${sale.id}`} className="retail-sale-row">
            <span><strong>{sale.customer_name || "Sem cliente identificado"}</strong><small>{formatDateTime(sale.paid_at)} · {paymentLabels[sale.payment_method] ?? "Forma registrada"}{sale.customer_phone ? ` · ${sale.customer_phone}` : ""}</small></span>
            <strong>{formatCents(Number(sale.total_cents))}</strong><ChevronRight size={16} aria-hidden />
          </Link>
        </li>)}</ul>}
      {!filters.invalidRange && !salesResult?.error && <ListPagination page={page} count={saleCount} pageSize={pageSize} href={historyHref} label="Paginação do histórico de vendas" />}
    </section>}
  </div>;
}
