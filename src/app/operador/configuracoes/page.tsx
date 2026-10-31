import { Percent, Save } from "lucide-react";
import { saveDefaultAddonRate } from "@/app/actions/applications";
import { calculateInstallmentTerms, DEFAULT_PAYMENT_RATES_BPS, PAYMENT_FREQUENCIES, PAYMENT_FREQUENCY_LABELS, type PaymentFrequency } from "@/lib/billing/payment-terms";
import { requireOperator } from "@/lib/operator/context";
import { formatCents, formatDateTime } from "@/lib/ui/labels";

const EXAMPLE = { saleAmountCents: 100_000, entryCents: 0, count: 10 };
const percent = (bps: number) => (bps / 100).toFixed(2).replace(".", ",");

export default async function OperatorSettingsPage({ searchParams }: { searchParams: Promise<{ erro?: string; salvo?: string }> }) {
  const { client } = await requireOperator();
  const [{ data: settings }, params] = await Promise.all([
    client.from("platform_settings").select("default_addon_rate_bps, default_weekly_rate_bps, default_fortnightly_rate_bps, updated_at").eq("singleton", true).maybeSingle(),
    searchParams,
  ]);
  const rates: Record<PaymentFrequency, number> = {
    monthly: settings?.default_addon_rate_bps ?? DEFAULT_PAYMENT_RATES_BPS.monthly,
    weekly: settings?.default_weekly_rate_bps ?? DEFAULT_PAYMENT_RATES_BPS.weekly,
    fortnightly: settings?.default_fortnightly_rate_bps ?? DEFAULT_PAYMENT_RATES_BPS.fortnightly,
  };
  const fields: Record<PaymentFrequency, string> = { monthly: "monthly_percent", weekly: "weekly_percent", fortnightly: "fortnightly_percent" };

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Painel do operador</p><h1>Política de crédito</h1><p>Taxas sugeridas em cada aprovação, conforme a frequência escolhida pela loja.</p></div></div>
    {params.salvo && <div className="info-banner">Taxas padrão atualizadas. Os novos valores serão sugeridos nas análises daqui em diante.</div>}
    {params.erro && <div className="form-error mb-4">Informe percentuais entre 0% e 100%, com até duas casas decimais.</div>}

    <div className="detail-main">
      <section className="detail-card">
        <div className="form-panel-heading"><span className="form-step"><Percent size={15} /></span><div><h2>Taxas padrão por frequência</h2><p>Acréscimo por parcela sobre o valor integral aprovado.</p></div></div>
        <form action={saveDefaultAddonRate} className="decision-form">
          <div className="rates-grid">
            {PAYMENT_FREQUENCIES.map((frequency) => <div className="form-field" key={frequency}>
              <label htmlFor={fields[frequency]}>{PAYMENT_FREQUENCY_LABELS[frequency]}</label>
              <div className="percent-input"><input id={fields[frequency]} name={fields[frequency]} inputMode="decimal" pattern="\d{1,3}([.,]\d{1,2})?" defaultValue={percent(rates[frequency])} required /><span>%</span></div>
            </div>)}
          </div>
          <p className="form-microcopy">O operador pode ajustar a taxa em cada análise. A decisão guarda uma cópia da taxa e do total aprovados.</p>
          <div><button className="button-primary" type="submit"><Save size={14} /> Salvar taxas</button></div>
        </form>
        <p className="status-explainer">Última atualização: {settings?.updated_at ? formatDateTime(settings.updated_at) : "ainda não atualizada"}.</p>
      </section>

      <section className="detail-card">
        <h2>Simulação com as taxas atuais</h2>
        <p>Venda de {formatCents(EXAMPLE.saleAmountCents)}, sem entrada, em {EXAMPLE.count} parcelas. A entrada reduz só o principal; o acréscimo usa o valor integral.</p>
        <table className="installment-table">
          <thead><tr><th>Frequência</th><th>Taxa</th><th>Parcela</th><th>Total</th></tr></thead>
          <tbody>{PAYMENT_FREQUENCIES.map((frequency) => {
            const terms = calculateInstallmentTerms({ ...EXAMPLE, rateBps: rates[frequency] });
            return <tr key={frequency}><td>{PAYMENT_FREQUENCY_LABELS[frequency]}</td><td>{percent(rates[frequency])}%</td><td className="font-bold">{formatCents(terms.installmentCents)}</td><td>{formatCents(terms.totalCents)}</td></tr>;
          })}</tbody>
        </table>
      </section>
    </div>
  </div>;
}
