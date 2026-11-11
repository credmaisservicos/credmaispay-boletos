import { SettingsForm, SettingsSubmitButton } from "@/components/operator/settings-form";
import { Percent, Save } from "lucide-react";
import { saveDefaultAddonRate } from "@/app/actions/applications";
import { calculateInstallmentTerms, DEFAULT_PAYMENT_RATES_BPS, PAYMENT_FREQUENCIES, PAYMENT_FREQUENCY_LABELS, type PaymentFrequency } from "@/lib/billing/payment-terms";
import { LineChart } from "@/components/charts";
import { formatCents, formatDateTime } from "@/lib/ui/labels";
import { requireOperatorPermission } from "@/lib/operator/context";
import { SettingsPageHeading, type SettingsSearchParams } from "../settings-page-heading";

const EXAMPLE = { saleAmountCents: 100_000, entryCents: 0, count: 10 };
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
    <div className="settings-section-body">

      <section className="detail-card" id="taxas">
        <div className="form-panel-heading"><span className="form-step"><Percent size={15} /></span><div><h2>Taxas padrão por frequência</h2><p>Acréscimo por parcela sobre o valor integral aprovado.</p></div></div>
        <SettingsForm formKey="saveDefaultAddonRate" action={saveDefaultAddonRate} className="decision-form">
          <div className="rates-grid">
            {PAYMENT_FREQUENCIES.map((frequency) => <div className="form-field" key={frequency}>
              <label htmlFor={fields[frequency]}>{PAYMENT_FREQUENCY_LABELS[frequency]} (%)</label>
              <div className="percent-input"><input id={fields[frequency]} name={fields[frequency]} inputMode="decimal" pattern="\d{1,3}([.,]\d{1,2})?" defaultValue={percent(rates[frequency])} required /><span>%</span></div>
            </div>)}
          </div>
          <p className="form-microcopy">O operador pode ajustar a taxa em cada análise. A decisão guarda uma cópia da taxa e do total aprovados.</p>
          <div><SettingsSubmitButton className="button-primary"><Save size={14} /> Salvar taxas</SettingsSubmitButton></div>
        </SettingsForm>
        <p className="status-explainer">Última atualização: {settings?.updated_at ? formatDateTime(settings.updated_at) : "ainda não atualizada"}.</p>
      </section>

      <section className="detail-card">
        <h2>Simulação com as taxas salvas</h2>
        <p className="form-microcopy">Depois de ajustar os campos acima, salve as taxas para atualizar esta simulação.</p>
        <p>Venda de {formatCents(EXAMPLE.saleAmountCents)}, sem entrada, em {EXAMPLE.count} parcelas. A entrada reduz só o principal; o acréscimo usa o valor integral.</p>
        <LineChart title="Parcela mensal por quantidade" caption={`Taxa mensal de ${percent(rates.monthly)}%`} legend="Parcela" points={Array.from({ length: 12 }, (_, index) => {
          const terms = calculateInstallmentTerms({ ...EXAMPLE, count: index + 1, rateBps: rates.monthly });
          return { key: String(index + 1), label: `${index + 1}x`, value: terms.installmentCents, display: `${formatCents(terms.installmentCents)} · total ${formatCents(terms.totalCents)}` };
        })} />
        <table className="installment-table">
          <thead><tr><th>Frequência</th><th>Taxa</th><th>Parcela</th><th>Total</th></tr></thead>
          <tbody>{PAYMENT_FREQUENCIES.map((frequency) => {
            const terms = calculateInstallmentTerms({ ...EXAMPLE, rateBps: rates[frequency] });
            return <tr key={frequency}><td>{PAYMENT_FREQUENCY_LABELS[frequency]}</td><td>{percent(rates[frequency])}%</td><td className="font-bold">{formatCents(terms.installmentCents)}</td><td>{formatCents(terms.totalCents)}</td></tr>;
          })}</tbody>
        </table>
      </section>
    </div>
  </>;
}
