import { SettingsForm, SettingsSubmitButton } from "@/components/operator/settings-form";
import { Percent, Save } from "lucide-react";
import { saveCollectionPolicy } from "@/app/actions/fees";
import { requireOperatorPermission } from "@/lib/operator/context";
import { Waterfall } from "@/components/charts";
import { formatCents } from "@/lib/ui/labels";
import { SettingsPageHeading, type SettingsSearchParams } from "../settings-page-heading";

const percent = (bps: number) => (bps / 100).toFixed(2).replace(".", ",");

export default async function SettingsPage({ searchParams }: { searchParams: SettingsSearchParams }) {
  const { client } = await requireOperatorPermission("admin");
  const { data: settings, error: loadError } = await client.from("platform_settings").select("late_fee_bps, late_interest_monthly_bps, reminder_days_before, overdue_reminder_days").eq("singleton", true).maybeSingle();
  if (loadError || !settings) throw new Error("Não foi possível carregar as configurações.");
  const params = await searchParams;
  const before = settings.reminder_days_before ?? 0, after = (settings.overdue_reminder_days ?? [3, 7]) as number[];
  const fee = Math.round(10_000 * (settings.late_fee_bps ?? 200) / 10000), interest = Math.round(10_000 * (settings.late_interest_monthly_bps ?? 100) / 10000);
  return <>
    <SettingsPageHeading section="cobranca" />
    {params.cobranca && <div className="info-banner" role="status">Régua de cobrança atualizada. Vale para os próximos lembretes e para as baixas daqui em diante.</div>}
    {params.erro === "cobranca" && <div className="form-error mb-4" role="alert">Confira a multa (0% a 2%), os juros (0% a 1% ao mês), o lembrete antes (0 a 10 dias) e até 5 lembretes após (1 a 60 dias).</div>}
    <div className="settings-section-body">
<section className="detail-card" id="cobranca">
      <div className="form-panel-heading"><span className="form-step"><Percent size={15} /></span><div><h2>Régua de cobrança, multa e juros</h2><p>Encargos de atraso ficam com a CredMaisPay; a antecipação da loja não muda.</p></div></div>
      <SettingsForm formKey="saveCollectionPolicy" action={saveCollectionPolicy} className="decision-form">
        <div className="rates-grid">
          <div className="form-field"><label htmlFor="late_fee_percent">Multa por atraso (uma vez) (%)</label><div className="percent-input"><input id="late_fee_percent" name="late_fee_percent" inputMode="decimal" pattern="\d{1,3}([.,]\d{1,2})?" defaultValue={percent(settings?.late_fee_bps ?? 200)} required aria-describedby="late_fee_percent-help" /><span>%</span></div><small className="form-microcopy" id="late_fee_percent-help">Até 2% (Código de Defesa do Consumidor).</small></div>
          <div className="form-field"><label htmlFor="late_interest_percent">Juros de mora ao mês (%)</label><div className="percent-input"><input id="late_interest_percent" name="late_interest_percent" inputMode="decimal" pattern="\d{1,3}([.,]\d{1,2})?" defaultValue={percent(settings?.late_interest_monthly_bps ?? 100)} required aria-describedby="late_interest_percent-help" /><span>%</span></div><small className="form-microcopy" id="late_interest_percent-help">Até 1% ao mês, proporcional aos dias de atraso.</small></div>
          <div className="form-field"><label htmlFor="reminder_days_before">Lembrete antes do vencimento (dias)</label><input id="reminder_days_before" name="reminder_days_before" type="number" min={0} max={10} defaultValue={settings?.reminder_days_before ?? 0} aria-describedby="reminder_days_before-help" /><small className="form-microcopy" id="reminder_days_before-help">0 = só no dia do vencimento.</small></div>
          <div className="form-field"><label htmlFor="overdue_reminder_days">Lembretes após o vencimento (dias)</label><input id="overdue_reminder_days" name="overdue_reminder_days" defaultValue={((settings?.overdue_reminder_days ?? [3, 7]) as number[]).join(", ")} placeholder="3, 7, 15" aria-describedby="overdue_reminder_days-help" /><small className="form-microcopy" id="overdue_reminder_days-help">Até 5 valores entre 1 e 60, separados por vírgula.</small></div>
        </div>
        <div><SettingsSubmitButton className="button-primary"><Save size={14} /> Salvar régua de cobrança</SettingsSubmitButton></div>
      </SettingsForm>
    </section>
    <div className="settings-visual-grid">
      <section className="detail-card ladder" aria-labelledby="ladder-title"><h2 id="ladder-title">Régua de uma parcela</h2>
        <ol className="ladder-track">
          {before > 0 && <li className="is-before"><i /><strong>{before} {before === 1 ? "dia" : "dias"} antes</strong><span>Lembrete do vencimento</span></li>}
          <li className="is-due"><i /><strong>Vencimento</strong><span>{before > 0 ? "Boleto vence" : "Lembrete no dia"}</span></li>
          {after.map((day) => <li key={day} className="is-after"><i /><strong>{day} {day === 1 ? "dia" : "dias"} depois</strong><span>Lembrete de atraso</span></li>)}
        </ol>
      </section>
      <section className="detail-card"><Waterfall title="Parcela paga com 30 dias de atraso" caption={`Parcela de ${formatCents(10_000)}`} format={formatCents} steps={[{ label: "Parcela", value: 10_000 }, { label: "Multa", value: fee }, { label: "Juros 30 dias", value: interest }, { label: "Cliente paga", value: 10_000 + fee + interest, total: true }]} /></section>
    </div>
    </div>
  </>;
}
