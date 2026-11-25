import { randomUUID } from "node:crypto";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { ListPagination } from "@/components/list-pagination";
import { ErrorNote } from "@/components/ui";
import { RetailSaleForm, type RetailProduct } from "@/components/store/retail-sale-form";
import { StoreCrumb } from "@/components/store/store-crumb";
import { requireStoreAny } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { selectAllPages } from "@/lib/queries/batch";
import { storeListPage } from "@/lib/store/list-filters";
import { shiftDay } from "@/lib/store/daily-cash";
import { formatCents, formatDateTime } from "@/lib/ui/labels";
import { normalizeRetailSalesFilters } from "@/lib/store/retail-sales.mjs";
import "./retail-sales.css";

const paymentLabels: Record<string, string> = { cash: "Dinheiro", pix: "Pix", debit_card: "Cartão de débito", credit_card: "Cartão de crédito" };
type ProductRow = Omit<RetailProduct, "variants">;
type VariantRow = RetailProduct["variants"][number] & { product_id: string };
type SaleRow = { id: string; paid_at: string; payment_method: string; total_cents: number | string; customer_name: string | null; customer_phone: string | null };

export default async function RetailSalesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { client, storeId, membership } = await requireStoreAny(["propostas_ler", "vendas_concluir", "caixa_lancar"]);
  const canRegister = storeCan(membership, "vendas_concluir") || storeCan(membership, "caixa_lancar");
  const exportOverride = "staff_permissions" in membership ? membership.staff_permissions?.financeiro_exportar : undefined;
  const canExport = exportOverride ?? storeCan(membership, "propostas_exportar");
  const params = await searchParams;
  const filters = normalizeRetailSalesFilters(params);
  const pageSize = 25;
  let page = storeListPage(Array.isArray(params.pagina) ? params.pagina[0] : params.pagina);
  const [productResult, variantResult] = await Promise.all([
    selectAllPages((from, to) => client.from("store_products").select("id,name,sku,barcode,price_cents,track_stock,stock_qty,kind")
      .eq("store_id", storeId).eq("active", true).order("id").range(from, to)),
    selectAllPages((from, to) => client.from("product_variants").select("id,product_id,sku,attributes,price_cents,stock_qty")
      .eq("store_id", storeId).eq("active", true).order("id").range(from, to)),
  ]);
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
  const products = productResult.data as unknown as ProductRow[];
  const variants = variantResult.data as unknown as VariantRow[];
  const variantMap = new Map<string, VariantRow[]>();
  for (const variant of variants) variantMap.set(variant.product_id, [...(variantMap.get(variant.product_id) ?? []), variant]);
  const catalog = products.map(product => ({ ...product, variants: variantMap.get(product.id) ?? [] })) satisfies RetailProduct[];
  const sales = (salesResult?.data ?? []) as SaleRow[];
  const loadError = productResult.error || variantResult.error;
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

  return <div className="page-content store-list-page ob-page retail-sales-page">
    <header className="ob-hello"><div><StoreCrumb parent="Vender" href="/loja">Vendas pagas</StoreCrumb><h1>Vendas pagas</h1></div>
      <div className="ob-acts"><a className="ob-btn" href="#historico">Ver histórico</a>{storeCan(membership, "caixa_ler") && <Link className="ob-btn" href="/loja/caixa">Ver movimento do dia</Link>}</div>
    </header>
    {canRegister && loadError && <ErrorNote retry>Não foi possível carregar todo o catálogo. Atualize antes de registrar uma venda.</ErrorNote>}
    {canRegister && <section className="ob-card retail-register scroll-mt-24" id="registrar" aria-labelledby="retail-register-title">
      <div className="ob-head"><h2 id="retail-register-title">Registrar venda à vista recebida</h2></div>
      {!loadError && (catalog.length ? <RetailSaleForm products={catalog} requestKey={randomUUID()} /> : <div className="ob-ghost"><p>Ative um produto no catálogo para registrar a primeira venda paga.</p><Link className="ob-btn" href="/loja/produtos">Abrir catálogo</Link></div>)}
    </section>}
    <section className="ob-card retail-recent-sales scroll-mt-24" id="historico" aria-labelledby="retail-recent-title">
      <div className="ob-head"><div><h2 id="retail-recent-title">Histórico de vendas pagas</h2><p>{filters.invalidRange || salesResult?.error ? "Consulta indisponível." : `${saleCount} venda(s) no filtro, até ${pageSize} por página.`}</p></div>
        {!filters.invalidRange && storeCan(membership, "propostas_ler") && canExport && <a className="button-secondary" href={exportHref}>Exportar CSV</a>}
      </div>
      <form className="ob-work-filters" method="get" action="/loja/vendas-pagas#historico" role="search" aria-label="Filtrar vendas pagas">
        <div className="ob-list-tools">
          <label className="ob-list-field ob-list-search">Buscar venda<input name="q" type="search" maxLength={80} defaultValue={filters.q} placeholder="Nome ou telefone" /></label>
          <label className="ob-list-field">Pagamento
            <select name="metodo" defaultValue={filters.method}><option value="">Todas as formas</option><option value="cash">Dinheiro</option><option value="pix">Pix</option><option value="debit_card">Cartão de débito</option><option value="credit_card">Cartão de crédito</option></select>
          </label>
          <button className="ob-btn is-dark" type="submit">Aplicar</button>
          {(filterQuery || filters.invalidRange) && <Link className="ob-btn" href="/loja/vendas-pagas#historico">Limpar</Link>}
        </div>
        <details open={Boolean(filters.from || filters.until || filters.invalidRange)}>
          <summary className="disclosure-button">Período da venda</summary>
          <div className="ob-list-tools">
            <label className="ob-list-field">De<input name="de" type="date" defaultValue={filters.from} /></label>
            <label className="ob-list-field">Até<input name="ate" type="date" defaultValue={filters.until} /></label>
          </div>
        </details>
      </form>
      {filters.invalidRange ? <ErrorNote>Confira as datas: use datas válidas e deixe a data inicial antes da final.</ErrorNote>
        : salesResult?.error ? <ErrorNote retry>Não foi possível consultar o histórico de vendas.</ErrorNote> : sales.length === 0
        ? <p className="ob-ghost">{filterQuery ? "Nenhuma venda corresponde a estes filtros. Ajuste a busca ou o período." : "As vendas aparecem aqui depois que você registra o recebimento."}</p>
        : <ul className="ob-list">{sales.map(sale => <li key={sale.id}>
          <Link href={`/loja/vendas-pagas/${sale.id}`} className="retail-sale-row">
            <span><strong>{sale.customer_name || "Sem cliente identificado"}</strong><small>{formatDateTime(sale.paid_at)} · {paymentLabels[sale.payment_method] ?? "Forma registrada"}{sale.customer_phone ? ` · ${sale.customer_phone}` : ""}</small></span>
            <strong>{formatCents(Number(sale.total_cents))}</strong><ChevronRight size={16} aria-hidden />
          </Link>
        </li>)}</ul>}
      {!filters.invalidRange && !salesResult?.error && <ListPagination page={page} count={saleCount} pageSize={pageSize} href={historyHref} label="Paginação do histórico de vendas" />}
    </section>
  </div>;
}
