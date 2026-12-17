import type { Metadata } from "next";
import Link from "next/link";
import { publishNetworkCatalog } from "@/app/actions/network-catalog";
import { PageHeader } from "@/components/chronicle/page-header";
import { PendingSubmit } from "@/components/pending-submit";
import { RetryButton } from "@/components/retry-button";
import { isPreviewMode } from "@/lib/preview/client";
import { requireStoreCan } from "@/lib/store/context";
import { storeListPage } from "@/lib/store/list-filters";
import { formatCents } from "@/lib/ui/labels";
import { queryText } from "@/lib/ui/search-params.mjs";
import { NetworkNavigation, networkUnitLabel, type NetworkUnit } from "../network-overview";

export const metadata: Metadata = { title: "Catálogo da rede · CredCompras" };

const errors: Record<string, string> = {
  previa: "A publicação está disponível no painel da Matriz após entrar na sua conta.",
  selecao: "Escolha uma filial, pelo menos um produto e quem pode editar o preço.",
  acesso: "O produto ou a filial já não está disponível para esta Matriz. Confira a seleção.",
  sku: "Um SKU já está em uso na filial. Confira o código antes de publicar os produtos novamente.",
  catalogo: "Pelo menos um produto tem categoria ou parcelamento incompatível com a filial. Confira os dados do produto.",
  publicar: "Não foi possível publicar a seleção. Atualize e tente de novo.",
};
const pageSize = 25;
const count = (value: unknown) => typeof value === "string" && /^\d{1,2}$/.test(value) ? Number(value) : null;

export default async function NetworkCatalogPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ client, storeId }, params, preview] = await Promise.all([requireStoreCan("produtos_editar"), searchParams, isPreviewMode()]);
  const { data: network, error: accessError } = await client.rpc("my_store_network");
  const units = (network ?? []) as NetworkUnit[];
  const matrix = units.find(unit => unit.active && unit.is_head_office && unit.store_id === storeId);
  const branches = units.filter(unit => unit.active && !unit.is_head_office);
  const search = queryText(params.q, 80);
  const currentPage = storeListPage(typeof params.pagina === "string" ? params.pagina : undefined);
  const errorText = typeof params.erro === "string" && Object.hasOwn(errors, params.erro) ? errors[params.erro] : null;
  const created = count(params.novos), updated = count(params.reaplicados);
  let products = null;
  if (matrix && branches.length) {
    let query = client.from("store_products").select("id,name,sku,price_cents", { count: "exact" }).eq("store_id", matrix.store_id)
      .eq("active", true).is("network_source_product_id", null);
    if (search) query = query.ilike("name", `%${search.replace(/[\\%_]/g, "\\$&")}%`);
    products = await query.order("name").order("id").range((currentPage - 1) * pageSize, currentPage * pageSize - 1);
  }
  const pageLink = (page: number) => `/unidades/catalogo?${new URLSearchParams({ ...(search ? { q: search } : {}), pagina: String(page) })}`;

  return <div className="chronicle-page units-main">
    <PageHeader title="Catálogo da rede" description="Publique produtos da Matriz no catálogo de uma filial." />
    {units.length > 0 && <NetworkNavigation current="catalogo" />}
    {accessError && <p className="panel-error" role="alert">Não foi possível confirmar a administração da rede. <RetryButton /></p>}
    {!accessError && !matrix && <p className="panel-error" role="alert">Entre na Matriz com a conta autorizada para publicar. <Link href="/unidades">Minhas unidades</Link></p>}
    {matrix && branches.length === 0 && <p className="panel-error" role="alert">A rede precisa de uma filial ativa para receber produtos.</p>}
    {errorText && <p className="panel-error" role="alert">{errorText}</p>}
    {created !== null && updated !== null && <p className="info-banner" role="status">{created} novas cópias e {updated} produtos já vinculados conferidos.</p>}
    {products && <section className="units-panel" aria-labelledby="catalog-title">
      <h2 id="catalog-title">Produtos ativos da Matriz</h2>
      <form className="unit-filter-form" role="search" method="get">
        <label>Buscar por nome<input type="search" name="q" defaultValue={search} maxLength={80} /></label>
        <button className="button-secondary" type="submit">Buscar</button>
      </form>
      {products.error && <p className="panel-error" role="alert">Não foi possível carregar os produtos da Matriz. <RetryButton /></p>}
      {products.data?.length === 0 && <p>Nenhum produto ativo nesta página.</p>}
      {Boolean(products.data?.length) && <form action={publishNetworkCatalog} className="grid gap-3 mt-3">
        <fieldset disabled={preview} className="grid gap-3">
          <legend>Selecione os produtos</legend>
          <ul className="units-list">
            {products.data?.map(product => <li key={product.id}><label className="flex items-center gap-2">
              <input type="checkbox" name="produto" value={product.id} />
              <span>{product.name}{product.sku ? ` · SKU ${product.sku}` : ""}</span>
            </label><strong>{formatCents(product.price_cents)}</strong></li>)}
          </ul>
          <div className="unit-filter-form">
            <label>Filial de destino<select name="filial" required defaultValue="">
              <option value="" disabled>Escolha uma filial</option>
              {branches.map(branch => <option key={branch.store_id} value={branch.store_id}>{networkUnitLabel(branch)}</option>)}
            </select></label>
            <label>Quem pode ajustar o preço<select name="preco" defaultValue="matrix">
              <option value="matrix">Somente a Matriz</option><option value="branch">A filial também pode ajustar</option>
            </select></label>
          </div>
          <p>A filial recebe cópias com estoque inicial zero. Custo, fotos e histórico ficam na unidade de origem.</p>
          <p>Para uma cópia existente, a publicação altera a permissão de preço. Ao escolher Somente a Matriz, a cópia passa a usar o preço e a entrada atuais da Matriz.</p>
          {preview ? <p>A prévia permite consultar o catálogo.</p> : <PendingSubmit className="button-primary" pendingLabel="Publicando…">Publicar seleção</PendingSubmit>}
        </fieldset>
      </form>}
      {(currentPage > 1 || (products.count ?? 0) > currentPage * pageSize) && <nav className="unit-periods" aria-label="Paginação do catálogo">
        {currentPage > 1 && <Link className="unit-period" href={pageLink(currentPage - 1)}>Anterior</Link>}
        <span className="unit-period" aria-current="page">Página {currentPage}</span>
        {(products.count ?? 0) > currentPage * pageSize && <Link className="unit-period" href={pageLink(currentPage + 1)}>Próxima</Link>}
      </nav>}
    </section>}
  </div>;
}
