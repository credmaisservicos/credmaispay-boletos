import { DEFAULT_PAYMENT_RATES_BPS, type PaymentFrequency } from "@/lib/billing/payment-terms";
import { requireStore } from "@/lib/store/context";
import { Simulator } from "./simulator";

export default async function StoreSimulatorPage() {
  const { client } = await requireStore();
  const [{ data: settings }, { data: storeFees }] = await Promise.all([
    client.from("platform_settings").select("default_addon_rate_bps, default_weekly_rate_bps, default_fortnightly_rate_bps, commission_rate_bps").eq("singleton", true).maybeSingle(),
    client.rpc("store_effective_fees").maybeSingle<{ commission_rate_bps: number | null }>(),
  ]);
  const rates: Record<PaymentFrequency, number> = settings
    ? { monthly: settings.default_addon_rate_bps, weekly: settings.default_weekly_rate_bps, fortnightly: settings.default_fortnightly_rate_bps }
    : DEFAULT_PAYMENT_RATES_BPS;
  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Área da loja</p><h1>Simulador de parcelas</h1><p>Mostre ao cliente as opções antes de preencher a ficha. Escolha uma linha para abrir a solicitação já com os valores.</p></div></div>
    <Simulator rates={rates} commissionRateBps={Number(storeFees?.commission_rate_bps ?? settings?.commission_rate_bps ?? 0)} />
  </div>;
}
