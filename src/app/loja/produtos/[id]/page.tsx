import { storeCan } from "@/lib/store/permissions";
import { ActionMenu } from "@/components/action-menu";
import { ConfirmAction } from "@/components/confirm-action";
import { manageCatalogProduct } from "@/app/actions/catalog-management";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ProductForm, type EditableProduct, type EditableVariant } from "@/app/loja/produtos/product-form";
import { requireStoreCan } from "@/lib/store/context";
import { StoreCrumb } from "@/components/store/store-crumb";
import { ErrorNote } from "@/components/ui";
import { productFormNiches } from "@/lib/store/niches";

/** Edit a product or service (store admin). Stock is changed on the stock page, never here. */
export default async function EditProductPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ aviso?: string; duplicado?: string }> }) {
  const { client, membership, storeId } = await requireStoreCan("produtos_ler");
  if (!storeCan(membership, "produtos_editar")) redirect("/loja/produtos?permissao=1");
  const [{ id }, { aviso, duplicado }] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [{ data: product, error: productError }, { data: variants, error: variantError }, { data: maxInstallments, error: limitError }, { data: store, error: storeError }] = await Promise.all([
    client.from("store_products").select("id, kind, niche, category, name, brand, sku, barcode, unit, description, active, price_cents, cost_cents, entry_cents, installment_count, payment_frequency, attributes, track_stock, imei_tracked, stock_qty, min_stock, photo_paths, network_source_product_id, network_price_editable")
      .eq("id", id).eq("store_id", storeId).maybeSingle(),
    client.from("product_variants").select("id, attributes, sku, price_cents, stock_qty").eq("product_id", id).eq("active", true).order("created_at"),
    client.rpc("my_max_installments"),
    client.from("stores").select("segment").eq("id", storeId).maybeSingle(),
  ]);
  if (!product && !productError) notFound();
  if (!product || productError) return <div className="page-content ob-page">
    <header className="ob-hello"><div><StoreCrumb parent="Produtos" href="/loja/produtos">Editar item</StoreCrumb><h1>Editar item</h1></div></header>
    <ErrorNote retry>Não foi possível carregar este item. Atualize para editar o cadastro.</ErrorNote>
  </div>;
  const limit = Number(maxInstallments);
  const ready = !variantError && !storeError && store && !limitError && Number.isInteger(limit) && limit >= 1 && limit <= 48;
  const row = { ...product, price_cents: Number(product.price_cents), entry_cents: Number(product.entry_cents), cost_cents: product.cost_cents === null ? null : Number(product.cost_cents), attributes: product.attributes ?? {}, photo_paths: product.photo_paths ?? [] } as EditableProduct;
  return <div className="page-content ob-page">
    <header className="ob-hello om-rise"><div className="min-w-0 [overflow-wrap:anywhere]"><StoreCrumb parent="Produtos" href="/loja/produtos">Editar item</StoreCrumb><h1>{product.name}</h1><p>{product.active ? "Ativo · disponível no catálogo da unidade" : "Inativo · fora do catálogo de novas vendas"}</p></div>
      <div className="ob-acts">{product.track_stock && <Link className="ob-btn" href={`/loja/produtos/estoque?produto=${product.id}#movimentar`}>Movimentar estoque</Link>}{product.imei_tracked && <Link className="ob-btn" href={`/loja/produtos/${product.id}/imeis`}>Gerenciar IMEIs</Link>}<Link className="ob-btn" href={`/loja/solicitacoes/nova?produto=${product.id}&valor=${(Number(product.price_cents) / 100).toFixed(2)}&entrada=${(Number(product.entry_cents) / 100).toFixed(2)}&parcelas=${product.installment_count}&frequencia=${product.payment_frequency}`}>Iniciar solicitação</Link><ActionMenu label="Mais ações" title="Ações do produto"><ConfirmAction action={manageCatalogProduct} hidden={{id:product.id,operation:"duplicate"}} label="Duplicar produto" warning="Cria uma cópia inativa, sem estoque, movimentos, fotos, SKU ou código de barras." confirmLabel="Criar cópia deste produto"/><ConfirmAction action={manageCatalogProduct} hidden={{id:product.id,operation:"delete"}} label="Excluir produto nunca utilizado" warning="Exige ausência de propostas, movimentos e saldo. Produtos utilizados devem ser desativados." confirmLabel="Excluir definitivamente este produto"/></ActionMenu></div></header>
    {aviso === "estoque" && <div className="info-banner" role="status">O cadastro foi salvo. Uma entrada de estoque inicial falhou. <Link className="row-subtle-link" href={`/loja/produtos/estoque?produto=${product.id}#historico`}>Confira o histórico e lance somente a quantidade que faltar.</Link></div>}
    {duplicado && <p className="info-banner" role="status">Cópia criada inativa, sem estoque nem identificadores. Confira os dados e reative pela lista de produtos quando estiver pronta.</p>}
    {ready ? <ProductForm maxInstallments={limit} storeId={storeId} storeSegment={store.segment} product={row} variants={(variants ?? []).map((variant) => ({ ...variant, price_cents: variant.price_cents === null ? null : Number(variant.price_cents) })) as EditableVariant[]} defaultNiche={store.segment === "otica" ? "otica" : null}
      niches={productFormNiches(store.segment)}
      networkPriceLocked={Boolean(product.network_source_product_id && !product.network_price_editable)} />
      : <ErrorNote retry>Não foi possível conferir as variações ou as condições da loja. Atualize antes de editar o cadastro.</ErrorNote>}
  </div>;
}
