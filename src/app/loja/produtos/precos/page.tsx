import { PageHeader } from "@/components/chronicle/page-header";
import type { Metadata } from "next";
import { ListPagination } from "@/components/list-pagination";
import { ListToolbar } from "@/components/ui/list-toolbar";
import { StoreCrumb } from "@/components/store/store-crumb";
import { ErrorNote } from "@/components/ui";
import { isPreviewMode } from "@/lib/preview/client";
import { requireStoreCan } from "@/lib/store/context";
import { storeListPage } from "@/lib/store/list-filters";
import type { PriceAdjustmentProduct } from "@/lib/store/product-price-adjustment";
import { queryText } from "@/lib/ui/search-params.mjs";
import { BulkPriceAdjustmentForm } from "./price-adjustment-form";

export const metadata: Metadata = { title: "Ajustar preços em lote · CredMaisPay" };

const pageSize = 25;
const errors: Record<string, string> = {
  previa: "Entre no painel da loja para aplicar o ajuste.", selecao: "Escolha produtos e informe um percentual válido.",
  acesso: "Pelo menos um produto saiu do seu catálogo ou a permissão mudou. Confira a seleção.",
  matriz: "A Matriz bloqueou a edição de um dos preços. Revise a seleção.",
  atualizar: "Um dos preços mudou desde a prévia. Confira os preços atuais antes de reaplicar o ajuste.",
  limite: "O novo preço precisa superar a entrada e respeitar o limite do catálogo. Confira o percentual e os produtos.",
  salvar: "Não foi possível aplicar o ajuste. Atualize a página e tente novamente.",
};

type Row = { id: string; name: string; price_cents: number; entry_cents: number; network_source_product_id: string | null; network_price_editable: boolean };

export default async function BulkPriceAdjustmentPage({ searchParams }: { searchParams: Promise<{ q?: string; pagina?: string; erro?: string; atualizados?: string }> }) {
  const [{ client, storeId, storeName }, params, preview] = await Promise.all([requireStoreCan(["produtos_ler", "produtos_editar"]), searchParams, isPreviewMode()]);
  const search = queryText(params.q, 80);
  const page = storeListPage(typeof params.pagina === "string" ? params.pagina : undefined);
  let query = client.from("store_products").select("id, name, price_cents, entry_cents, network_source_product_id, network_price_editable", { count: "exact" }).eq("store_id", storeId)
    .gt("price_cents", 1); // One cent marks an item loaded without a price: a percentage makes no sense there.
  if (search) query = query.ilike("name", `%${search.replace(/[\\%_]/g, "\\$&")}%`);
  const { data, error, count } = await query.order("name").order("id").range((page - 1) * pageSize, page * pageSize - 1);
  const products: PriceAdjustmentProduct[] = ((data ?? []) as Row[]).map(row => ({
    id: row.id, name: row.name, price_cents: row.price_cents, entry_cents: row.entry_cents, locked: Boolean(row.network_source_product_id && !row.network_price_editable),
  }));
  const pageLink = (next: number) => `/loja/produtos/precos?${new URLSearchParams({ ...(search ? { q: search } : {}), pagina: String(next) })}`;
  const message = params.erro && Object.hasOwn(errors, params.erro) ? errors[params.erro] : null;
  const updated = typeof params.atualizados === "string" && /^\d{1,2}$/.test(params.atualizados) ? Number(params.atualizados) : null;
  return <div className="chronicle-page chronicle-queue product-module store-list-page">
    <PageHeader title="Ajustar preços em lote" description={`${storeName} · Confira os valores antes de aplicar o ajuste.`}
      lead={<StoreCrumb parent="Produtos" href="/loja/produtos">Preços em lote</StoreCrumb>} />
    {message && <ErrorNote>{message}</ErrorNote>}
    {updated !== null && <p className="info-banner" role="status">{updated === 0 ? "O ajuste não mudou nenhum preço em centavos." : updated === 1 ? "Um preço atualizado." : `${updated} preços atualizados.`}</p>}
    <ListToolbar action="/loja/produtos/precos" label="Buscar produtos" search={{ name: "q", value: search, maxLength: 80, placeholder: "Buscar produto pelo nome" }} />
    {error ? <ErrorNote retry>Não foi possível carregar os preços da unidade.</ErrorNote> : products.length > 0 ?
      <BulkPriceAdjustmentForm key={`${storeId}:${search}:${page}`} products={products} preview={preview} /> : <div className="queue-empty"><p>Nenhum produto nesta página.</p></div>}
    <ListPagination page={page} count={count ?? 0} pageSize={pageSize} href={pageLink} label="Páginas de produtos" />
  </div>;
}
