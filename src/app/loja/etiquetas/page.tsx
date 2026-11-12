import Link from "next/link";
import { CopyButton } from "@/components/copy-button";
import { ErrorNote } from "@/components/ui";
import { requireStoreCan } from "@/lib/store/context";
import { publicStoreLink } from "@/lib/store/public-link";
import { PriceTagMaker } from "./price-tag-maker";
import "./etiquetas.css";

export default async function PriceTagsPage() {
  const { client, storeId, storeName } = await requireStoreCan("produtos");
  const [{ data: store, error: storeError }, { data: rates, error: ratesError }, { data: products, error: productsError }, { data: maximum, error: maximumError }] = await Promise.all([
    client.from("stores").select("slug").eq("id", storeId).maybeSingle(),
    client.rpc("public_simulation_rates"),
    client.from("store_products").select("name, price_cents, entry_cents, installment_count, payment_frequency").eq("store_id", storeId).eq("active", true).order("name").limit(100),
    client.rpc("my_max_installments"),
  ]);
  const typedRates = rates as { monthly_bps: number; weekly_bps: number; fortnightly_bps: number } | null;
  const validRates = !ratesError && typedRates && [typedRates.monthly_bps, typedRates.weekly_bps, typedRates.fortnightly_bps].every(value => Number.isSafeInteger(value) && value >= 0 && value <= 10_000);
  const max = Number(maximum), validMaximum = !maximumError && Number.isSafeInteger(max) && max >= 1 && max <= 48;
  const simulator = storeError ? null : publicStoreLink("simular", store?.slug);
  return <div className="page-content store-list-page store-complete store-price-tags ob-page tg-page">
    <header className="ob-hello no-print om-rise"><div><p>Produtos · Ponto de venda</p><h1>Etiquetas e cartazes de preço</h1><p>Monte etiquetas com a parcela do crediário calculada na taxa atual e imprima na hora.</p></div><div className="ob-acts"><Link className="ob-btn" href="/loja/produtos">Ver produtos</Link><Link className="ob-btn" href="/loja/divulgacao">Cartaz da loja</Link></div></header>
    <section className="ob-card no-print tg-link om-rise"><div className="ob-head"><div><h2><span className="om-live" aria-hidden /> Simulador público da loja</h2><p>O cliente simula as parcelas pelo celular antes de vir.</p></div></div>{simulator ? <div className="inline-actions"><CopyButton value={simulator} label="Copiar link do simulador" /><a className="ob-chip" href={simulator} target="_blank" rel="noreferrer">Abrir simulador</a></div> : <ErrorNote retry>O endereço público da loja não pôde ser confirmado. Não divulgue um link incompleto.</ErrorNote>}</section>
    {productsError && <ErrorNote retry>Os produtos salvos não puderam ser carregados. Você pode preencher uma etiqueta manualmente quando as taxas estiverem disponíveis.</ErrorNote>}
    {!validRates || !validMaximum ? <ErrorNote retry>Não foi possível conferir as taxas ou o limite de parcelas. A criação de etiquetas ficará indisponível até esses dados carregarem.</ErrorNote> : <PriceTagMaker storeName={storeName} rates={typedRates!} maxInstallments={max} products={(products ?? []).map(row => ({ ...row, price_cents: Number(row.price_cents), entry_cents: Number(row.entry_cents) }))} />}
  </div>;
}
