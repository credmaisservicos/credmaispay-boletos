import { CopyButton } from "@/components/copy-button";
import { requireStore } from "@/lib/store/context";
import { PriceTagMaker } from "./price-tag-maker";

/** Price tags and posters with the installment price, and the public simulator link of the store. */
export default async function PriceTagsPage() {
  const { client, storeId, storeName } = await requireStore();
  const [{ data: store }, { data: rates }, { data: products }] = await Promise.all([
    client.from("stores").select("slug").eq("id", storeId).maybeSingle(),
    client.rpc("public_simulation_rates"),
    client.from("store_products").select("name, price_cents, entry_cents, installment_count, payment_frequency").eq("active", true).order("name").limit(100),
  ]);
  const base = process.env.STORE_HOST ? `https://${process.env.STORE_HOST}` : "";
  const simulator = `${base}/simular/${store?.slug ?? ""}`;
  return <div className="page-content">
    <div className="page-heading no-print"><div><p className="eyebrow">Divulgação</p><h1>Etiquetas e cartazes de preço</h1><p>Mostre o preço a prazo no produto: “12x de R$ 99,90 no carnê”. Imprima várias etiquetas por folha.</p></div></div>
    <section className="detail-card no-print mb-3"><h2>Simulador público da loja</h2><p>O cliente simula as parcelas pelo celular antes de vir.</p>
      <div className="inline-actions"><CopyButton value={simulator} label="Copiar link do simulador" /><a className="button-secondary" href={simulator} target="_blank" rel="noreferrer">Abrir</a></div></section>
    <PriceTagMaker storeName={storeName} rates={rates as { monthly_bps: number; weekly_bps: number; fortnightly_bps: number }} products={(products ?? []).map((row) => ({ ...row, price_cents: Number(row.price_cents), entry_cents: Number(row.entry_cents) }))} />
  </div>;
}
