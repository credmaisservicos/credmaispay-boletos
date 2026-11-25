import Link from "next/link";
import { FinanceSummary } from "@/components/finance-workspace";
import { SettingsForm } from "@/components/operator/settings-form";
import { Percent, Save } from "lucide-react";
import { saveDefaultAddonRate } from "@/app/actions/applications";
import { DEFAULT_PAYMENT_RATES_BPS, PAYMENT_FREQUENCIES, PAYMENT_FREQUENCY_LABELS, type PaymentFrequency } from "@/lib/billing/payment-terms";
import { formatDateTime } from "@/lib/ui/labels";
import { requireOperatorPermission } from "@/lib/operator/context";
import { SettingsPageHeading, type SettingsSearchParams } from "../settings-page-heading";
import { ImpactSubmit, RestoreDefaults } from "../settings-actions";
import { RatesPreview } from "../live-previews";

const percent = (bps: number) => (bps / 100).toFixed(2).replace(".", ",");

export default async function SettingsPage({ searchParams }: { searchParams: SettingsSearchParams }) {
  const { client } = await requireOperatorPermission("admin");
  const { data: settings, error: loadError } = await client.from("platform_settings").select("updated_at, default_addon_rate_bps, default_weekly_rate_bps, default_fortnightly_rate_bps").eq("singleton", true).maybeSingle();
  if (loadError || !settings) throw new Error("Não foi possível carregar as configurações.");
  const params = await searchParams;
  const rates: Record<PaymentFrequency, number> = {
    monthly: settings?.default_addon_rate_bps ?? DEFAULT_PAYMENT_RATES_BPS.monthly,
    weekly: settings?.default_weekly_rate_bps ?? DEFAULT_PAYMENT_RATES_BPS.weekly,
    fortnightly: settings?.default_fortnightly_rate_bps ?? DEFAULT_PAYMENT_RATES_BPS.fortnightly,
  };
  const fields: Record<PaymentFrequency, string> = { monthly: "monthly_percent", weekly: "weekly_percent", fortnightly: "fortnightly_percent" };

  return <>
    <SettingsPageHeading section="taxas" />
    {params.salvo && <div className="info-banner" role="status">Taxas padrão atualizadas. Os novos valores serão sugeridos nas análises daqui em diante.</div>}
    {params.erro && <div className="form-error" role="alert">Não foi possível salvar as taxas. Informe percentuais entre 0% e 100%, com até duas casas decimais.</div>}
    <FinanceSummary label="Taxas padrão salvas" metrics={PAYMENT_FREQUENCIES.map((frequency) => ({ label: PAYMENT_FREQUENCY_LABELS[frequency], value: `${percent(rates[frequency])}%` }))} />
    <div className="settings-section-body">

      <section className="detail-card" id="taxas">
        <div className="form-panel-heading"><span className="form-step"><Percent size={15} aria-hidden="true" /></span><div><h2>Taxas padrão por frequência</h2><p>Percentual de acréscimo sobre o valor integral aprovado, aplicado conforme a frequência da proposta.</p></div></div>
        <SettingsForm formKey="saveDefaultAddonRate" action={saveDefaultAddonRate} className="decision-form">
          <div className="rates-grid">
            {PAYMENT_FREQUENCIES.map((frequency) => <div className="form-field" key={frequency}>
              <label htmlFor={fields[frequency]}>{PAYMENT_FREQUENCY_LABELS[frequency]} (%)</label>
              <div className="percent-input"><input id={fields[frequency]} name={fields[frequency]} inputMode="decimal" pattern="\d{1,3}([.,]\d{1,2})?" defaultValue={percent(rates[frequency])} required /><span>%</span></div>
            </div>)}
          </div>
          <p className="form-microcopy">A alteração passa a ser sugerida nas próximas análises. As decisões já registradas e os contratos preservam a taxa e o total aprovados.</p>
          <div className="settings-form-actions"><ImpactSubmit className="button-primary" impact="A taxa muda o valor das parcelas sugeridas nas próximas análises. Vendas já decididas guardam a taxa que tinham." fields={{ monthly_percent: "Taxa mensal (%)", weekly_percent: "Taxa semanal (%)", fortnightly_percent: "Taxa quinzenal (%)" }}><Save size={14} /> Salvar taxas</ImpactSubmit><RestoreDefaults values={{ monthly_percent: percent(DEFAULT_PAYMENT_RATES_BPS.monthly), weekly_percent: percent(DEFAULT_PAYMENT_RATES_BPS.weekly), fortnightly_percent: percent(DEFAULT_PAYMENT_RATES_BPS.fortnightly) }} /></div>
        </SettingsForm>
        <p className="status-explainer">Última atualização: {settings?.updated_at ? formatDateTime(settings.updated_at) : "ainda não atualizada"}.</p>
      </section>

      <RatesPreview initial={{ monthly: percent(rates.monthly), weekly: percent(rates.weekly), fortnightly: percent(rates.fortnightly) }} />
    </div>
    <nav className="ob-acts" aria-label="Navegação financeira"><Link className="ob-chip" href="/operador/financeiro">Voltar ao Financeiro</Link></nav>
  </>;
}
