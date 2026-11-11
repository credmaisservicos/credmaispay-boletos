import { SettingsForm, SettingsSubmitButton } from "@/components/operator/settings-form";
import { Save, Banknote } from "lucide-react";
import { savePayoutBatching } from "@/app/actions/ux-payments";
import { readPrivatePlatformSettings } from "@/lib/operator/private-settings";
import { SettingsPageHeading, type SettingsSearchParams } from "../settings-page-heading";

export default async function SettingsPage({ searchParams }: { searchParams: SettingsSearchParams }) {
  const settings = await readPrivatePlatformSettings("payouts");
  const params = await searchParams;
  return <>
    <SettingsPageHeading section="repasses" />
    {params.repasse && <div className="info-banner" role="status">Envio agrupado salvo. Vale a partir da próxima rodada de envios.</div>}
    {params.erro === "repasse" && <div className="form-error" role="alert">Informe um valor mínimo de R$ 0,00 a R$ 100.000,00.</div>}
    <div className="settings-section-body">
<section className="detail-card" id="repasse">
      <div className="form-panel-heading"><span className="form-step"><Banknote size={15} /></span><div><h2>Envio diário agrupado das antecipações</h2><p>Ligado, cada loja recebe uma transferência por dia com a soma das antecipações aprovadas, em vez de uma por venda. O agrupamento só atrasa o envio: a aprovação do financeiro continua necessária e o prazo é de até 24 horas. Desligado, o Pix sai logo depois da aprovação.</p></div></div>
      <SettingsForm formKey="savePayoutBatching" action={savePayoutBatching} className="decision-form">
        <label className="cancel-confirm"><input type="checkbox" name="enabled" defaultChecked={settings?.payout_daily_batch ?? false} /> Agrupar as antecipações de cada loja em uma transferência por dia</label>
        <div className="form-field"><label htmlFor="batch-min">Valor mínimo da transferência (R$)</label><input id="batch-min" name="min_reais" inputMode="decimal" defaultValue={(Number(settings?.payout_batch_min_cents ?? 0) / 100).toFixed(2).replace(".", ",")} aria-describedby="batch-min-help" /><small className="form-microcopy" id="batch-min-help">Abaixo do mínimo as antecipações esperam e somam no dia seguinte. R$ 0,00 = sem mínimo.</small></div>
        <div><SettingsSubmitButton className="button-primary"><Save size={14} /> Salvar envio agrupado</SettingsSubmitButton></div>
      </SettingsForm>
    </section>
    </div>
  </>;
}
