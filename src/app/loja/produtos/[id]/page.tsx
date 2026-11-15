import { ActionMenu } from "@/components/action-menu";
import { ConfirmAction } from "@/components/confirm-action";
import { manageCatalogProduct } from "@/app/actions/catalog-management";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ProductForm, type EditableProduct, type EditableVariant } from "@/app/loja/produtos/product-form";
import { requireStore } from "@/lib/store/context";

/** Edit a product or service (store admin). Stock is changed on the stock page, never here. */
export default async function EditProductPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ aviso?: string; duplicado?: string }> }) {
  const { client, membership, storeId } = await requireStore();
  if (membership.role !== "store_admin") redirect("/loja/produtos?permissao=1");
  const [{ id }, { aviso, duplicado }] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [{ data: product }, { data: variants }, { data: maxInstallments }, { data: store }] = await Promise.all([
    client.from("store_products").select("id, kind, niche, category, name, brand, sku, barcode, unit, description, price_cents, cost_cents, entry_cents, installment_count, payment_frequency, attributes, track_stock, stock_qty, min_stock, photo_paths")
      .eq("id", id).eq("store_id", storeId).maybeSingle(),
    client.from("product_variants").select("id, attributes, sku, price_cents, stock_qty").eq("product_id", id).eq("active", true).order("created_at"),
    client.rpc("my_max_installments"),
    client.from("stores").select("segment").eq("id", storeId).maybeSingle(),
  ]);
  if (!product) notFound();
  const row = { ...product, price_cents: Number(product.price_cents), entry_cents: Number(product.entry_cents), cost_cents: product.cost_cents === null ? null : Number(product.cost_cents), attributes: product.attributes ?? {}, photo_paths: product.photo_paths ?? [] } as EditableProduct;
  return <div className="page-content ob-page">
    <header className="ob-hello om-rise"><div><p>Produtos e planos{product.track_stock ? ` · ${product.stock_qty} em estoque` : ""}</p><h1>{product.name}</h1></div>
      <div className="ob-acts"><ActionMenu title="Ações do produto"><ConfirmAction action={manageCatalogProduct} hidden={{id:product.id,operation:"duplicate"}} label="Duplicar produto" warning="Cria uma cópia inativa, sem estoque, movimentos, fotos, SKU ou código de barras." confirmLabel="Criar cópia deste produto"/><ConfirmAction action={manageCatalogProduct} hidden={{id:product.id,operation:"delete"}} label="Excluir produto nunca utilizado" warning="Exige ausência de propostas, movimentos e saldo. Produtos utilizados devem ser desativados." confirmLabel="Excluir definitivamente este produto"/></ActionMenu>{product.track_stock && <Link className="ob-btn" href={`/loja/produtos/estoque?produto=${product.id}`}>Movimentar estoque</Link>}<Link className="ob-btn" href={`/loja/solicitacoes/nova?produto=${product.id}&valor=${(Number(product.price_cents) / 100).toFixed(2)}&entrada=${(Number(product.entry_cents) / 100).toFixed(2)}&parcelas=${product.installment_count}&frequencia=${product.payment_frequency}`}>Vender este</Link><Link className="ob-btn" href="/loja/produtos">Voltar</Link></div></header>
    {aviso === "estoque" && <div className="info-banner" role="status">Produto salvo, mas o estoque inicial não entrou. Lance a entrada em Movimentar estoque.</div>}
    {duplicado && <p className="info-banner" role="status">Cópia criada inativa, sem estoque nem identificadores. Confira os dados e reative pela lista de produtos quando estiver pronta.</p>}
    <ProductForm maxInstallments={Number(maxInstallments ?? 12) || 12} storeId={storeId} product={row} variants={(variants ?? []).map((variant) => ({ ...variant, price_cents: variant.price_cents === null ? null : Number(variant.price_cents) })) as EditableVariant[]} defaultNiche={store?.segment === "otica" ? "otica" : null} />
  </div>;
}
