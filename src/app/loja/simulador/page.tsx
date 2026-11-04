import { DEFAULT_PAYMENT_RATES_BPS, type PaymentFrequency } from "@/lib/billing/payment-terms";
import { requireStore } from "@/lib/store/context";
import { Simulator, type SimProduct } from "./simulator";

export default async function StoreSimulatorPage({ searchParams }: { searchParams: Promise<{ valor?: string; entrada?: string; frequencia?: string; cliente?: string }> }) {
  const { client, storeName } = await requireStore();
  const params = await searchParams;
  const [{ data: settings }, { data: storeFees }, { data: products }, { data: maxInstallments }] = await Promise.all([
    client.from("platform_settings").select("default_addon_rate_bps, default_weekly_rate_bps, default_fortnightly_rate_bps, commission_rate_bps").eq("singleton", true).maybeSingle(),
    client.rpc("store_effective_fees").maybeSingle<{ commission_rate_bps: number | null }>(),
    client.from("store_products").select("id, name, price_cents, entry_cents, payment_frequency").eq("active", true).order("name").limit(300),
    client.rpc("my_max_installments"),
  ]);
  const rates: Record<PaymentFrequency, number> = settings
    ? { monthly: settings.default_addon_rate_bps, weekly: settings.default_weekly_rate_bps, fortnightly: settings.default_fortnightly_rate_bps }
    : DEFAULT_PAYMENT_RATES_BPS;
  // Values come from the products page ("Simular") as plain decimals (1200.00).
  // From the customer page: the request opened from the table keeps the customer's data.
  const customerId = /^[0-9a-f-]{36}$/i.test(params.cliente ?? "") ? params.cliente : undefined;
  const fromUrl = (value?: string) => value && /^\d{1,9}(\.\d{1,2})?$/.test(value) ? Number(value).toFixed(2).replace(".", ",") : undefined;
  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Área da loja</p><h1>Simular parcelas</h1><p>Mostre ao cliente as opções antes de preencher a ficha. Escolha uma linha para abrir a solicitação já com os valores.</p></div></div>
    <Simulator maxInstallments={Number(maxInstallments ?? 12) || 12} rates={rates} commissionRateBps={Number(storeFees?.commission_rate_bps ?? settings?.commission_rate_bps ?? 0)} storeName={storeName}
      products={(products ?? []) as SimProduct[]} initial={{ amount: fromUrl(params.valor), entry: fromUrl(params.entrada), frequency: params.frequencia }} customerId={customerId} />
  </div>;
}
