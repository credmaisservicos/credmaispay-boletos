import { Percent, Save } from "lucide-react";
import { savePlatformFees } from "@/app/actions/fees";
import { formatCents } from "@/lib/ui/labels";
import { requireOperatorPermission } from "@/lib/operator/context";
import { SettingsPageHeading, type SettingsSearchParams } from "../settings-page-heading";

const percent = (bps: number) => (bps / 100).toFixed(2).replace(".", ",");

export default async function SettingsPage({ searchParams }: { searchParams: SettingsSearchParams }) {
  const { client } = await requireOperatorPermission("admin");
  const { data: settings } = await client.from("platform_settings").select("commission_rate_bps, trial_days, setup_fee_cents, monthly_fee_cents, setup_block_days").eq("singleton", true).maybeSingle();
  const params = await searchParams;
  return <>
    <SettingsPageHeading section="tarifas" />
    {params.tarifas && <div className="info-banner" role="status">Comissão e mensalidade atualizadas. A comissão vale para as vendas concluídas daqui em diante; setup e mensalidade, para as próximas cobranças.</div>}
    {params.erro === "tarifas" && <div className="form-error mb-4" role="alert">Confira a comissão (0% a 100%), os valores em reais (ex.: 99,90), os dias grátis (0 a 365) e os dias para bloqueio (0 a 90).</div>}
    <div className="settings-section-body">
<section className="detail-card" id="tarifas">
      <div className="form-panel-heading"><span className="form-step"><Percent size={15} /></span><div><h2>Comissão e mensalidade das lojas</h2><p>Receitas da CredMaisPay sobre as lojas.</p></div></div>
      <form action={savePlatformFees} className="decision-form">
        <div className="rates-grid">
          <div className="form-field"><label htmlFor="commission_percent">Comissão sobre o valor do produto</label><div className="percent-input"><input id="commission_percent" name="commission_percent" inputMode="decimal" pattern="\d{1,3}([.,]\d{1,2})?" defaultValue={percent(settings?.commission_rate_bps ?? 500)} required /><span>%</span></div><small className="form-microcopy">Descontada dos repasses da venda. Ex.: venda de {formatCents(100_000)} → comissão de {formatCents(Math.round(100_000 * (settings?.commission_rate_bps ?? 500) / 10000))}.</small></div>
          <div className="form-field"><label htmlFor="trial_days">Dias grátis após o cadastro</label><input id="trial_days" name="trial_days" type="number" min={0} max={365} defaultValue={settings?.trial_days ?? 30} required /><small className="form-microcopy">Depois deles cobra o setup e começa a mensalidade.</small></div>
          <div className="form-field"><label htmlFor="setup_fee">Setup (R$, cobrado uma vez)</label><input id="setup_fee" name="setup_fee" inputMode="decimal" placeholder="ex.: 99,90" defaultValue={((settings?.setup_fee_cents ?? 9990) / 100).toFixed(2).replace(".", ",")} required /><small className="form-microcopy">Vence no fim do período grátis.</small></div>
          <div className="form-field"><label htmlFor="monthly_fee">Mensalidade (R$)</label><input id="monthly_fee" name="monthly_fee" inputMode="decimal" placeholder="ex.: 99,90" defaultValue={((settings?.monthly_fee_cents ?? 9990) / 100).toFixed(2).replace(".", ",")} required /><small className="form-microcopy">Todo mês no mesmo dia, a partir do fim do período grátis.</small></div>
          <div className="form-field"><label htmlFor="setup_block_days">Bloquear a loja após (dias de setup em atraso)</label><input id="setup_block_days" name="setup_block_days" type="number" min={0} max={90} defaultValue={settings?.setup_block_days ?? 7} required /><small className="form-microcopy">Bloqueada, a loja só acessa Mensalidade e Minha conta até pagar.</small></div>
        </div>
        <div><button className="button-primary" type="submit"><Save size={14} /> Salvar comissão e mensalidade</button></div>
      </form>
    </section>
    </div>
  </>;
}
