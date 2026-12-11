import type { PaymentFrequency } from "@/lib/billing/payment-terms";
import { requireStoreCan } from "@/lib/store/context";
import { ErrorNote } from "@/components/ui";
import { PageHeader } from "@/components/chronicle/page-header";
import "./simulator.css";
import { StoreCrumb } from "@/components/store/store-crumb";
import { Simulator, type SimProduct } from "./simulator";

export default async function StoreSimulatorPage() {
  const { client, storeId, storeName } = await requireStoreCan("propostas_criar");
  const [{ data: settings, error: settingsError }, { data: storeFees, error: feesError }, { data: products, error: productsError }, { data: maxInstallments, error: limitError }] = await Promise.all([
    client.from("platform_settings").select("default_addon_rate_bps, default_weekly_rate_bps, default_fortnightly_rate_bps, commission_rate_bps").eq("singleton", true).maybeSingle(),
    client.rpc("store_effective_fees").maybeSingle<{ commission_rate_bps: number | null }>(),
    client.from("store_products").select("id, name, price_cents, entry_cents, payment_frequency").eq("store_id", storeId).eq("active", true).order("name").limit(300),
    client.rpc("my_max_installments"),
  ]);
  const rates: Record<PaymentFrequency, number> | null = settings ? { monthly: settings.default_addon_rate_bps, weekly: settings.default_weekly_rate_bps, fortnightly: settings.default_fortnightly_rate_bps } : null;
  const commission = Number(storeFees?.commission_rate_bps ?? settings?.commission_rate_bps), maximum = Number(maxInstallments);
  const ready = !settingsError && !feesError && !limitError && rates && Object.values(rates).every(rate => Number.isSafeInteger(rate) && rate >= 0 && rate <= 10000)
    && Number.isSafeInteger(commission) && commission >= 0 && commission <= 10000 && Number.isSafeInteger(maximum) && maximum >= 1 && maximum <= 48;
  return <div className="chronicle-page store-list-page simulator-module">
    <PageHeader title="Simular parcelas" description={ready ? `Até ${maximum} parcelas, sem CPF ou documentos.` : "Condições da loja indisponíveis"}
      lead={<StoreCrumb parent="Solicitações" href="/loja/solicitacoes">Simulador</StoreCrumb>} />
    {!ready ? <ErrorNote retry>Não foi possível carregar as taxas, a comissão ou o limite de parcelas. Tente novamente para simular com as condições da loja.</ErrorNote> : <>
      {productsError && <ErrorNote retry>Os produtos salvos não puderam ser carregados. Você pode simular preenchendo os valores manualmente.</ErrorNote>}
      <Simulator maxInstallments={maximum} rates={rates!} commissionRateBps={commission} storeName={storeName} products={(productsError ? [] : products ?? []) as SimProduct[]} />
    </>}
  </div>;
}
