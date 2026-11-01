import { Percent, ReceiptText, Save } from "lucide-react";
import { saveDefaultAddonRate } from "@/app/actions/applications";
import { saveBeneficiaryContact, savePlatformFees } from "@/app/actions/fees";
import { calculateInstallmentTerms, DEFAULT_PAYMENT_RATES_BPS, PAYMENT_FREQUENCIES, PAYMENT_FREQUENCY_LABELS, type PaymentFrequency } from "@/lib/billing/payment-terms";
import { requireOperator } from "@/lib/operator/context";
import { formatCents, formatDateTime } from "@/lib/ui/labels";

const EXAMPLE = { saleAmountCents: 100_000, entryCents: 0, count: 10 };
const percent = (bps: number) => (bps / 100).toFixed(2).replace(".", ",");

export default async function OperatorSettingsPage({ searchParams }: { searchParams: Promise<{ erro?: string; salvo?: string; tarifas?: string; contato?: string }> }) {
  const { client } = await requireOperator();
  const [{ data: settings }, params] = await Promise.all([
    client.from("platform_settings").select("default_addon_rate_bps, default_weekly_rate_bps, default_fortnightly_rate_bps, commission_rate_bps, monthly_fee_cents, setup_fee_cents, trial_days, setup_block_days, beneficiary_legal_name, beneficiary_cnpj, support_phone, support_email, updated_at").eq("singleton", true).maybeSingle(),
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
    {params.tarifas && <div className="info-banner">Comissão e mensalidade atualizadas. A comissão vale para as vendas concluídas daqui em diante; setup e mensalidade, para as próximas cobranças.</div>}
    {params.erro === "tarifas" && <div className="form-error mb-4">Confira a comissão (0% a 100%), os valores, os dias grátis (0 a 365) e os dias para bloqueio (0 a 90).</div>}
    {params.contato && <div className="info-banner" role="status">Contato da CredMaisPay atualizado. Os carnês já mostram os novos dados.</div>}
    {params.erro === "contato" && <div className="form-error mb-4" role="alert">Confira o CNPJ (14 dígitos válidos) e o e-mail de atendimento.</div>}
    {params.erro && !["tarifas", "contato"].includes(params.erro) && <div className="form-error mb-4">Informe percentuais entre 0% e 100%, com até duas casas decimais.</div>}

    <section className="detail-card mb-3">
      <div className="form-panel-heading"><span className="form-step"><Percent size={15} /></span><div><h2>Comissão e mensalidade das lojas</h2><p>Receitas da CredMaisPay sobre as lojas.</p></div></div>
      <form action={savePlatformFees} className="decision-form">
        <div className="rates-grid">
          <div className="form-field"><label htmlFor="commission_percent">Comissão sobre o valor do produto</label><div className="percent-input"><input id="commission_percent" name="commission_percent" inputMode="decimal" pattern="\d{1,3}([.,]\d{1,2})?" defaultValue={percent(settings?.commission_rate_bps ?? 500)} required /><span>%</span></div><small className="form-microcopy">Descontada dos repasses da venda. Ex.: venda de {formatCents(100_000)} → comissão de {formatCents(Math.round(100_000 * (settings?.commission_rate_bps ?? 500) / 10000))}.</small></div>
          <div className="form-field"><label htmlFor="trial_days">Dias grátis após o cadastro</label><input id="trial_days" name="trial_days" type="number" min={0} max={365} defaultValue={settings?.trial_days ?? 30} required /><small className="form-microcopy">Depois deles cobra o setup e começa a mensalidade.</small></div>
          <div className="form-field"><label htmlFor="setup_fee">Setup (R$, cobrado uma vez)</label><input id="setup_fee" name="setup_fee" inputMode="decimal" pattern="\d{1,7}([.,]\d{1,2})?" defaultValue={((settings?.setup_fee_cents ?? 9990) / 100).toFixed(2).replace(".", ",")} required /><small className="form-microcopy">Vence no fim do período grátis.</small></div>
          <div className="form-field"><label htmlFor="monthly_fee">Mensalidade (R$)</label><input id="monthly_fee" name="monthly_fee" inputMode="decimal" pattern="\d{1,7}([.,]\d{1,2})?" defaultValue={((settings?.monthly_fee_cents ?? 9990) / 100).toFixed(2).replace(".", ",")} required /><small className="form-microcopy">Todo mês no mesmo dia, a partir do fim do período grátis.</small></div>
          <div className="form-field"><label htmlFor="setup_block_days">Bloquear a loja após (dias de setup em atraso)</label><input id="setup_block_days" name="setup_block_days" type="number" min={0} max={90} defaultValue={settings?.setup_block_days ?? 7} required /><small className="form-microcopy">Bloqueada, a loja só acessa Mensalidade e Minha conta até pagar.</small></div>
        </div>
        <div><button className="button-primary" type="submit"><Save size={14} /> Salvar comissão e mensalidade</button></div>
      </form>
    </section>

    <section className="detail-card mb-3">
      <div className="form-panel-heading"><span className="form-step"><ReceiptText size={15} /></span><div><h2>Contato no carnê</h2><p>Dados da CredMaisPay (beneficiária dos boletos) impressos no carnê do cliente. Campos vazios não aparecem.</p></div></div>
      <form action={saveBeneficiaryContact} className="decision-form">
        <div className="rates-grid">
          <div className="form-field"><label htmlFor="beneficiary_legal_name">Razão social</label><input id="beneficiary_legal_name" name="legal_name" maxLength={180} defaultValue={settings?.beneficiary_legal_name ?? ""} /></div>
          <div className="form-field"><label htmlFor="beneficiary_cnpj">CNPJ</label><input id="beneficiary_cnpj" name="cnpj" inputMode="numeric" maxLength={18} placeholder="00.000.000/0000-00" defaultValue={settings?.beneficiary_cnpj ?? ""} /></div>
          <div className="form-field"><label htmlFor="support_phone">Telefone de atendimento</label><input id="support_phone" name="phone" type="tel" maxLength={30} defaultValue={settings?.support_phone ?? ""} /></div>
          <div className="form-field"><label htmlFor="support_email">E-mail de atendimento</label><input id="support_email" name="email" type="email" maxLength={254} defaultValue={settings?.support_email ?? ""} /></div>
        </div>
        <div><button className="button-primary" type="submit"><Save size={14} /> Salvar contato</button></div>
      </form>
    </section>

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
