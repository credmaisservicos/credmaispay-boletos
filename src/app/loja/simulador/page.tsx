import Link from "next/link";
import type { PaymentFrequency } from "@/lib/billing/payment-terms";
import { requireStoreCan } from "@/lib/store/context";
import { ErrorNote } from "@/components/ui";
import { Simulator, type SimProduct } from "./simulator";

export default async function StoreSimulatorPage({ searchParams }: { searchParams: Promise<{ valor?: string; entrada?: string; frequencia?: string; cliente?: string }> }) {
  const { client, storeId, storeName } = await requireStoreCan("vender");
  const params = await searchParams;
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
  const customerId = typeof params.cliente === "string" && /^[0-9a-f-]{36}$/i.test(params.cliente) ? params.cliente : undefined;
  // Phone of the customer being served (RLS limits it to this store), so "Mandar ao cliente" opens their chat.
  const { data: customer } = customerId ? await client.from("customers").select("phone").eq("id", customerId).eq("store_id", storeId).maybeSingle() : { data: null };
  const fromUrl = (value?: string) => typeof value === "string" && /^\d{1,9}(\.\d{1,2})?$/.test(value) ? Number(value).toFixed(2).replace(".", ",") : undefined;
  return <div className="page-content store-list-page store-complete store-simulator">
    <div className="page-heading"><div><p className="eyebrow">Vendas</p><h1>Simular parcelas</h1><p>Confira as opções antes de preencher a ficha. A simulação usa as condições atuais da loja e continua sujeita à análise de crédito.</p></div><div className="inline-actions"><Link className="button-secondary" href="/loja/solicitacoes">Ver solicitações</Link><Link className="button-secondary" href="/loja/produtos">Ver produtos</Link></div></div>
    {!ready ? <ErrorNote retry>Não foi possível conferir as taxas, a comissão ou o limite de parcelas. A simulação ficará indisponível até os dados carregarem; nenhum valor padrão foi presumido.</ErrorNote> : <>
      {productsError && <ErrorNote retry>Os produtos salvos não puderam ser carregados. Você pode simular preenchendo os valores manualmente.</ErrorNote>}
      <Simulator maxInstallments={maximum} rates={rates!} commissionRateBps={commission} storeName={storeName} products={(productsError ? [] : products ?? []) as SimProduct[]} initial={{ amount: fromUrl(params.valor), entry: fromUrl(params.entrada), frequency: params.frequencia }} customerId={customerId} customerPhone={customer?.phone?.replace(/\D/g, "")} />
    </>}
  </div>;
}
