import Link from "next/link";
import { CopyButton } from "@/components/copy-button";
import { ErrorNote } from "@/components/ui";
import { StoreCrumb } from "@/components/store/store-crumb";
import { requireStoreCan } from "@/lib/store/context";
import { publicStoreLink } from "@/lib/store/public-link";
import { PriceTagMaker } from "./price-tag-maker";
import "./etiquetas.css";

export default async function PriceTagsPage() {
  const { client, storeId, storeName } = await requireStoreCan("etiquetas_gerar");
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
    <header className="ob-hello no-print om-rise"><div><StoreCrumb parent="Produtos" href="/loja/produtos">Etiquetas</StoreCrumb><h1>Etiquetas de preço</h1><p>Prepare etiquetas ou cartazes de produto com a taxa atual do crediário.</p></div><div className="ob-acts"><Link className="ob-btn" href="/loja/divulgacao">Ver cartaz da loja</Link></div></header>
    {productsError && <ErrorNote retry>Os produtos salvos não puderam ser carregados. Você pode preencher uma etiqueta manualmente quando as taxas estiverem disponíveis.</ErrorNote>}
    {!validRates || !validMaximum ? <ErrorNote retry>Não foi possível conferir as taxas ou o limite de parcelas. A criação de etiquetas ficará indisponível até esses dados carregarem.</ErrorNote> : <PriceTagMaker storeName={storeName} rates={typedRates!} maxInstallments={max} products={(products ?? []).map(row => ({ ...row, price_cents: Number(row.price_cents), entry_cents: Number(row.entry_cents) }))} />}
    <details className="ob-card no-print"><summary className="disclosure-button cursor-pointer"><h2>Simulador público da loja</h2></summary>{simulator ? <div className="inline-actions"><CopyButton value={simulator} label="Copiar link do simulador" /><a className="ob-btn" href={simulator} target="_blank" rel="noreferrer">Abrir simulador</a></div> : <ErrorNote retry>Não foi possível confirmar o endereço público. Atualize antes de compartilhar.</ErrorNote>}</details>
  </div>;
}
