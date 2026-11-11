import { SettingsForm, SettingsSubmitButton } from "@/components/operator/settings-form";
import { Percent, Save } from "lucide-react";
import { savePlatformFees } from "@/app/actions/fees";
import { formatCents } from "@/lib/ui/labels";
import { Waterfall } from "@/components/charts";
import { requireOperatorPermission } from "@/lib/operator/context";
import { SettingsPageHeading, type SettingsSearchParams } from "../settings-page-heading";

const percent = (bps: number) => (bps / 100).toFixed(2).replace(".", ",");

export default async function SettingsPage({ searchParams }: { searchParams: SettingsSearchParams }) {
  const { client } = await requireOperatorPermission("admin");
  const { data: settings, error: loadError } = await client.from("platform_settings").select("commission_rate_bps, trial_days, setup_fee_cents, monthly_fee_cents, setup_block_days").eq("singleton", true).maybeSingle();
  if (loadError || !settings) throw new Error("Não foi possível carregar as configurações.");
  const params = await searchParams;
  const commission = Math.round(100_000 * (settings.commission_rate_bps ?? 500) / 10000);
  const trial = settings.trial_days ?? 30, monthly = settings.monthly_fee_cents ?? 9990;
  return <>
    <SettingsPageHeading section="tarifas" />
    {params.tarifas && <div className="info-banner" role="status">Comissão e mensalidade atualizadas. A comissão vale para as vendas concluídas daqui em diante; setup e mensalidade, para as próximas cobranças.</div>}
    {params.erro === "tarifas" && <div className="form-error mb-4" role="alert">Confira a comissão (0% a 100%), os valores em reais (ex.: 99,90), os dias grátis (0 a 365) e os dias para bloqueio (0 a 90).</div>}
    <div className="settings-section-body">
<section className="detail-card" id="tarifas">
      <div className="form-panel-heading"><span className="form-step"><Percent size={15} /></span><div><h2>Comissão e mensalidade das lojas</h2><p>Receitas da CredMaisPay sobre as lojas.</p></div></div>
      <SettingsForm formKey="savePlatformFees" action={savePlatformFees} className="decision-form">
        <div className="rates-grid">
          <div className="form-field"><label htmlFor="commission_percent">Comissão sobre o valor do produto (%)</label><div className="percent-input"><input id="commission_percent" name="commission_percent" inputMode="decimal" pattern="\d{1,3}([.,]\d{1,2})?" defaultValue={percent(settings?.commission_rate_bps ?? 500)} required aria-describedby="commission_percent-help" /><span>%</span></div><small className="form-microcopy" id="commission_percent-help">Descontada da antecipação da venda (ex.: {formatCents(100_000)} → loja recebe {formatCents(100_000 - Math.round(100_000 * (settings?.commission_rate_bps ?? 500) / 10000))}).</small></div>
          <div className="form-field"><label htmlFor="trial_days">Dias grátis após o cadastro</label><input id="trial_days" name="trial_days" type="number" min={0} max={365} defaultValue={settings?.trial_days ?? 30} required aria-describedby="trial_days-help" /><small className="form-microcopy" id="trial_days-help">Depois deles cobra o setup e começa a mensalidade.</small></div>
          <div className="form-field"><label htmlFor="setup_fee">Setup (R$, cobrado uma vez)</label><input id="setup_fee" name="setup_fee" inputMode="decimal" placeholder="ex.: 99,90" defaultValue={((settings?.setup_fee_cents ?? 9990) / 100).toFixed(2).replace(".", ",")} required aria-describedby="setup_fee-help" /><small className="form-microcopy" id="setup_fee-help">Vence no fim do período grátis.</small></div>
          <div className="form-field"><label htmlFor="monthly_fee">Mensalidade (R$)</label><input id="monthly_fee" name="monthly_fee" inputMode="decimal" placeholder="ex.: 99,90" defaultValue={((settings?.monthly_fee_cents ?? 9990) / 100).toFixed(2).replace(".", ",")} required aria-describedby="monthly_fee-help" /><small className="form-microcopy" id="monthly_fee-help">Todo mês no mesmo dia, a partir do fim do período grátis.</small></div>
          <div className="form-field"><label htmlFor="setup_block_days">Bloquear a loja após (dias de setup em atraso)</label><input id="setup_block_days" name="setup_block_days" type="number" min={0} max={90} defaultValue={settings?.setup_block_days ?? 7} required aria-describedby="setup_block_days-help" /><small className="form-microcopy" id="setup_block_days-help">Bloqueada, a loja só acessa Mensalidade e Minha conta até pagar.</small></div>
        </div>
        <div><SettingsSubmitButton className="button-primary"><Save size={14} /> Salvar comissão e mensalidade</SettingsSubmitButton></div>
      </SettingsForm>
    </section>
    <div className="settings-visual-grid">
      <section className="detail-card"><Waterfall title="Antecipação de uma venda" caption={`Produto de ${formatCents(100_000)}`} format={formatCents} steps={[{ label: "Produto", value: 100_000 }, { label: `Comissão ${percent(settings.commission_rate_bps ?? 500)}%`, value: -commission }, { label: "Loja recebe", value: 100_000 - commission, total: true }]} /></section>
      <section className="detail-card ladder" aria-labelledby="fee-cycle-title"><h2 id="fee-cycle-title">Ciclo de cobrança da loja</h2>
        <ol className="ladder-track">
          <li className="is-before"><i /><strong>Dia 0</strong><span>Cadastro aprovado, começa o período grátis</span></li>
          <li className="is-due"><i /><strong>Dia {trial}</strong><span>Setup de {formatCents(settings.setup_fee_cents ?? 9990)} e 1ª mensalidade de {formatCents(monthly)}</span></li>
          <li className="is-after"><i /><strong>Dia {trial + (settings.setup_block_days ?? 7)}</strong><span>Bloqueio se o setup seguir em atraso</span></li>
          <li className="is-due"><i /><strong>Todo mês</strong><span>Mensalidade de {formatCents(monthly)} no mesmo dia</span></li>
        </ol>
      </section>
    </div>
    </div>
  </>;
}
