import { Package } from "lucide-react";
import { saveProduct, toggleProduct } from "@/app/actions/store-tools";
import { ErrorNote } from "@/components/ui";
import { PAYMENT_FREQUENCY_LABELS, PAYMENT_FREQUENCIES } from "@/lib/billing/payment-terms";
import { requireStore } from "@/lib/store/context";
import { formatCents } from "@/lib/ui/labels";

type Product = { id: string; name: string; price_cents: number; entry_cents: number; installment_count: number; payment_frequency: string; active: boolean };

function ProductForm({ product, canEdit }: { product?: Product; canEdit: boolean }) {
  const money = (cents?: number) => cents === undefined ? "" : (cents / 100).toFixed(2).replace(".", ",");
  return <form action={saveProduct} className="product-form">
    {product && <input type="hidden" name="id" value={product.id} />}
    <div className="form-field"><label>Produto ou plano</label><input name="name" defaultValue={product?.name} required minLength={2} maxLength={120} placeholder="Ex.: óculos completo" disabled={!canEdit} /></div>
    <div className="form-field"><label>Preço (R$)</label><input name="price" defaultValue={money(product?.price_cents)} required inputMode="decimal" placeholder="1.200,00" disabled={!canEdit} /></div>
    <div className="form-field"><label>Entrada (R$)</label><input name="entry" defaultValue={money(product?.entry_cents ?? 0)} inputMode="decimal" disabled={!canEdit} /></div>
    <div className="form-field"><label>Parcelas</label><select name="installment_count" defaultValue={String(product?.installment_count ?? 6)} disabled={!canEdit}>{Array.from({ length: 48 }, (_, index) => <option key={index} value={index + 1}>{index + 1}x</option>)}</select></div>
    <div className="form-field"><label>Frequência</label><select name="payment_frequency" defaultValue={product?.payment_frequency ?? "monthly"} disabled={!canEdit}>{PAYMENT_FREQUENCIES.map((frequency) => <option key={frequency} value={frequency}>{PAYMENT_FREQUENCY_LABELS[frequency]}</option>)}</select></div>
    {canEdit && <button className="button-primary" type="submit">{product ? "Salvar" : "Adicionar"}</button>}
  </form>;
}

/** Products and plans the store sells often: one click fills the proposal in a new application. */
export default async function StoreProductsPage({ searchParams }: { searchParams: Promise<{ salvo?: string; erro?: string }> }) {
  const { client, membership } = await requireStore();
  const canEdit = membership.role === "store_admin";
  const params = await searchParams;
  const { data, error } = await client.from("store_products").select("id, name, price_cents, entry_cents, installment_count, payment_frequency, active").order("active", { ascending: false }).order("name").limit(300);
  const products = (data ?? []) as Product[];

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Área da loja</p><h1>Produtos e planos</h1><p>Cadastre o que você vende com frequência. Na nova solicitação, escolha o produto e a proposta é preenchida sozinha.</p></div></div>
    {params.salvo && <div className="info-banner" role="status">Produto salvo.</div>}
    {params.erro && <ErrorNote>Confira os dados: preço maior que zero e entrada menor que o preço.</ErrorNote>}
    {!canEdit && <div className="info-banner" role="status">Somente o responsável da loja cadastra produtos. Você pode usá-los na nova solicitação.</div>}
    {canEdit && <section className="detail-card"><h2>Novo produto</h2><ProductForm canEdit /></section>}
    {error && <ErrorNote>Não foi possível carregar os produtos.</ErrorNote>}
    {!error && products.length === 0 && <div className="empty-state"><Package size={20} /><p>Nenhum produto cadastrado ainda.</p></div>}
    <div className="grid gap-3 mt-3">{products.map((product) => <section key={product.id} className={`detail-card ${product.active ? "" : "is-muted"}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2>{product.name}</h2>
        <span className="text-[12px] text-muted">{formatCents(Number(product.price_cents))} · entrada {formatCents(Number(product.entry_cents))} · {product.installment_count}x {PAYMENT_FREQUENCY_LABELS[product.payment_frequency as keyof typeof PAYMENT_FREQUENCY_LABELS]?.toLowerCase()}</span>
        {!product.active && <span className="status-pill status-cancelled">Inativo</span>}
      </div>
      {canEdit && <details className="mt-2"><summary className="table-link cursor-pointer">Editar</summary><ProductForm product={product} canEdit /></details>}
      {canEdit && <form action={toggleProduct} className="mt-2"><input type="hidden" name="id" value={product.id} /><input type="hidden" name="active" value={product.active ? "false" : "true"} /><button className="table-link" type="submit">{product.active ? "Desativar" : "Reativar"}</button></form>}
    </section>)}</div>
  </div>;
}
