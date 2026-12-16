import Link from "next/link";
import { saveDefaultAddonRate } from "@/app/actions/applications";
import { AdminMetric, AdminMetrics, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { AdminImpactSubmit, AdminSettingsForm, AdminRestoreDefaults } from "@/components/operator/admin-settings";
import { AdminSettingsHeading } from "@/components/operator/admin-settings-history";
import { requireOperatorPermission } from "@/lib/operator/context";
import { calculateInstallmentTerms, DEFAULT_PAYMENT_RATES_BPS, PAYMENT_FREQUENCIES, PAYMENT_FREQUENCY_LABELS, type PaymentFrequency } from "@/lib/billing/payment-terms";
import { formatCents, formatDateTime } from "@/lib/ui/labels";
import type { SettingsSearchParams } from "../settings-page-heading";

const percent = (bps: number) => (bps / 100).toFixed(2).replace(".", ",");

export default async function CreditRatesSettings({ searchParams }: { searchParams: SettingsSearchParams }) {
  const { client } = await requireOperatorPermission("admin");
  const [{ data: settings, error }, params] = await Promise.all([
    client.from("platform_settings").select("updated_at, default_addon_rate_bps, default_weekly_rate_bps, default_fortnightly_rate_bps").eq("singleton", true).maybeSingle(),
    searchParams,
  ]);
  if (error || !settings) throw new Error("Não foi possível carregar as taxas.");
  const rates: Record<PaymentFrequency, number> = { monthly: settings.default_addon_rate_bps ?? DEFAULT_PAYMENT_RATES_BPS.monthly, weekly: settings.default_weekly_rate_bps ?? DEFAULT_PAYMENT_RATES_BPS.weekly, fortnightly: settings.default_fortnightly_rate_bps ?? DEFAULT_PAYMENT_RATES_BPS.fortnightly };
  const names: Record<PaymentFrequency, string> = { monthly: "monthly_percent", weekly: "weekly_percent", fortnightly: "fortnightly_percent" };
  const impactFields = Object.fromEntries(PAYMENT_FREQUENCIES.map((frequency) => [names[frequency], `${PAYMENT_FREQUENCY_LABELS[frequency]} (%)`])) as Record<string, string>;
  const monthly = calculateInstallmentTerms({ saleAmountCents: 100_000, entryCents: 0, count: 10, rateBps: rates.monthly });
  return <AdminScreen width="readable">
    <AdminSettingsHeading section="taxas" />
    {params.salvo && <div className="a2-alert is-success" role="status">Taxas salvas. Os novos valores serão sugeridos nas próximas análises.</div>}
    {params.erro && <div className="a2-alert is-danger" role="alert">Informe percentuais entre 0% e 100%, com até duas casas decimais.</div>}
    <AdminMetrics>{PAYMENT_FREQUENCIES.map((frequency) => <AdminMetric key={frequency} label={PAYMENT_FREQUENCY_LABELS[frequency]} value={`${percent(rates[frequency])}%`} />)}</AdminMetrics>
    <AdminPanel title="Taxas padrão por frequência" description="O acréscimo incide sobre o valor integral aprovado. Cada decisão registrada preserva a taxa e o total calculados naquele momento." actions={<Link className="a2-button is-secondary" href="/operador/financeiro">Financeiro</Link>}>
      <AdminSettingsForm formKey="credit-rates" action={saveDefaultAddonRate} className="a2-form">
        <div className="a2-rate-fields">{PAYMENT_FREQUENCIES.map((frequency) => <label className="a2-field" key={frequency}>{PAYMENT_FREQUENCY_LABELS[frequency]} (%)<span className="a2-input-suffix"><input name={names[frequency]} inputMode="decimal" pattern="\d{1,3}([.,]\d{1,2})?" defaultValue={percent(rates[frequency])} required /><b>%</b></span></label>)}</div>
        <div className="a2-settings-impact"><strong>Exemplo mensal</strong><span>Venda de R$ 1.000,00, sem entrada, em 10 parcelas: {formatCents(monthly.installmentCents)} por parcela, total de {formatCents(monthly.totalCents)}.</span><small>Última atualização: {settings.updated_at ? formatDateTime(settings.updated_at) : "sem registro"}.</small></div>
        <div className="a2-form-actions"><AdminImpactSubmit fields={impactFields} impact="As taxas alteram o valor sugerido nas próximas análises. Vendas já decididas mantêm as condições registradas.">Salvar taxas</AdminImpactSubmit><AdminRestoreDefaults values={Object.fromEntries(PAYMENT_FREQUENCIES.map((frequency) => [names[frequency], percent(DEFAULT_PAYMENT_RATES_BPS[frequency])]))} /></div>
      </AdminSettingsForm>
    </AdminPanel>
  </AdminScreen>;
}
