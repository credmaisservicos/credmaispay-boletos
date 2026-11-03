import Link from "next/link";
import { Calculator, FilePlus2, Package } from "lucide-react";
import { saveProduct, toggleProduct } from "@/app/actions/store-tools";
import { ErrorNote } from "@/components/ui";
import { calculateInstallmentTerms, DEFAULT_PAYMENT_RATES_BPS, PAYMENT_FREQUENCY_LABELS, PAYMENT_FREQUENCIES, type PaymentFrequency } from "@/lib/billing/payment-terms";
import { requireStore } from "@/lib/store/context";
import { formatCents } from "@/lib/ui/labels";

type Product = { id: string; name: string; price_cents: number; entry_cents: number; installment_count: number; payment_frequency: string; active: boolean };

function ProductForm({ product, canEdit }: { product?: Product; canEdit: boolean }) {
  const money = (cents?: number) => cents === undefined ? "" : (cents / 100).toFixed(2).replace(".", ",");
  const id = (name: string) => `${name}-${product?.id ?? "new"}`;
  return <form action={saveProduct} className="product-form">
    {product && <input type="hidden" name="id" value={product.id} />}
    <div className="form-field"><label htmlFor={id("name")}>Produto ou plano</label><input id={id("name")} name="name" defaultValue={product?.name} required minLength={2} maxLength={120} placeholder="Ex.: óculos completo" disabled={!canEdit} /></div>
    <div className="form-field"><label htmlFor={id("price")}>Preço (R$)</label><input id={id("price")} name="price" defaultValue={money(product?.price_cents)} required inputMode="decimal" placeholder="1.200,00" disabled={!canEdit} /></div>
    <div className="form-field"><label htmlFor={id("entry")}>Entrada (R$)</label><input id={id("entry")} name="entry" defaultValue={money(product?.entry_cents ?? 0)} inputMode="decimal" disabled={!canEdit} /></div>
    <div className="form-field"><label htmlFor={id("count")}>Parcelas</label><select id={id("count")} name="installment_count" defaultValue={String(product?.installment_count ?? 6)} disabled={!canEdit}>{Array.from({ length: 48 }, (_, index) => <option key={index} value={index + 1}>{index + 1}x</option>)}</select></div>
    <div className="form-field"><label htmlFor={id("freq")}>Frequência</label><select id={id("freq")} name="payment_frequency" defaultValue={product?.payment_frequency ?? "monthly"} disabled={!canEdit}>{PAYMENT_FREQUENCIES.map((frequency) => <option key={frequency} value={frequency}>{PAYMENT_FREQUENCY_LABELS[frequency]}</option>)}</select></div>
    {canEdit && <button className="button-primary" type="submit">{product ? "Salvar" : "Adicionar"}</button>}
  </form>;
}

/** Products and plans the store sells often: one click fills the proposal in a new application. */
export default async function StoreProductsPage({ searchParams }: { searchParams: Promise<{ salvo?: string; erro?: string }> }) {
  const { client, membership } = await requireStore();
  const canEdit = membership.role === "store_admin";
  const params = await searchParams;
  const { data: settings } = await client.from("platform_settings").select("default_addon_rate_bps, default_weekly_rate_bps, default_fortnightly_rate_bps").eq("singleton", true).maybeSingle();
  const rates: Record<PaymentFrequency, number> = settings
    ? { monthly: settings.default_addon_rate_bps, weekly: settings.default_weekly_rate_bps, fortnightly: settings.default_fortnightly_rate_bps }
    : DEFAULT_PAYMENT_RATES_BPS;
  const estimate = (product: Product) => {
    const frequency = (PAYMENT_FREQUENCIES as readonly string[]).includes(product.payment_frequency) ? product.payment_frequency as PaymentFrequency : "monthly";
    if (Number(product.entry_cents) >= Number(product.price_cents)) return null;
    return calculateInstallmentTerms({ saleAmountCents: Number(product.price_cents), entryCents: Number(product.entry_cents), count: product.installment_count, rateBps: rates[frequency] }).installmentCents;
  };
  const { data, error } = await client.from("store_products").select("id, name, price_cents, entry_cents, installment_count, payment_frequency, active").order("active", { ascending: false }).order("name").limit(300);
  const products = (data ?? []) as Product[];

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Área da loja</p><h1>Produtos e planos</h1><p>Cadastre o que você vende com frequência. Na nova solicitação, escolha o produto e a proposta é preenchida sozinha.</p></div></div>
    {params.salvo && <div className="info-banner" role="status">Produto salvo.</div>}
    {params.erro && <ErrorNote>Confira os dados: preço maior que zero e entrada menor que o preço.</ErrorNote>}
    {!canEdit && <div className="info-banner" role="status">Somente o responsável da loja cadastra produtos. Você pode usá-los na nova solicitação.</div>}
    {canEdit && <section className="detail-card"><h2>Novo produto</h2><ProductForm canEdit /></section>}
    {error && <ErrorNote>Não foi possível carregar os produtos.</ErrorNote>}
    {!error && products.length === 0 && <div className="empty-state"><Package size={20} /><p>Nenhum produto cadastrado ainda.{canEdit ? " Cadastre acima o que você mais vende." : ""}</p></div>}
    <div className="grid gap-3 mt-3">{products.map((product) => <section key={product.id} className={`detail-card ${product.active ? "" : "is-muted"}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2>{product.name}</h2>
        <span className="text-[12px] text-muted">{formatCents(Number(product.price_cents))} · entrada {formatCents(Number(product.entry_cents))} · {product.installment_count}x {estimate(product) !== null ? `de cerca de ${formatCents(estimate(product)!)} ` : ""}{PAYMENT_FREQUENCY_LABELS[product.payment_frequency as keyof typeof PAYMENT_FREQUENCY_LABELS]?.toLowerCase()}</span>
        {!product.active && <span className="status-pill status-cancelled">Inativo</span>}
      </div>
      {product.active && <div className="inline-actions mt-2">
        <Link className="button-secondary" href={`/loja/simulador?valor=${(Number(product.price_cents) / 100).toFixed(2)}&entrada=${(Number(product.entry_cents) / 100).toFixed(2)}&frequencia=${product.payment_frequency}`}><Calculator size={14} /> Simular</Link>
        <Link className="button-secondary" href={`/loja/solicitacoes/nova?valor=${(Number(product.price_cents) / 100).toFixed(2)}&entrada=${(Number(product.entry_cents) / 100).toFixed(2)}&parcelas=${product.installment_count}&frequencia=${product.payment_frequency}`}><FilePlus2 size={14} /> Vender este</Link>
      </div>}
      {canEdit && <details className="mt-2"><summary className="table-link cursor-pointer">Editar</summary><ProductForm product={product} canEdit /></details>}
      {canEdit && <form action={toggleProduct} className="mt-2"><input type="hidden" name="id" value={product.id} /><input type="hidden" name="active" value={product.active ? "false" : "true"} /><button className="table-link" type="submit">{product.active ? "Desativar" : "Reativar"}</button></form>}
    </section>)}</div>
  </div>;
}
