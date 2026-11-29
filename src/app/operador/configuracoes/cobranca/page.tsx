import { FinanceTools } from "@/components/finance-workspace";
import { SettingsForm } from "@/components/operator/settings-form";
import { Percent, Save } from "lucide-react";
import { saveCollectionPolicy } from "@/app/actions/fees";
import { requireOperatorPermission } from "@/lib/operator/context";
import { SettingsPageHeading, type SettingsSearchParams } from "../settings-page-heading";
import { ImpactSubmit, RestoreDefaults } from "../settings-actions";
import { CollectionPreview } from "../live-previews";

const percent = (bps: number) => (bps / 100).toFixed(2).replace(".", ",");

export default async function SettingsPage({ searchParams }: { searchParams: SettingsSearchParams }) {
  const { client } = await requireOperatorPermission("admin");
  const { data: settings, error: loadError } = await client.from("platform_settings").select("late_fee_bps, late_interest_monthly_bps, reminder_days_before, overdue_reminder_days").eq("singleton", true).maybeSingle();
  if (loadError || !settings) throw new Error("Não foi possível carregar as configurações.");
  const params = await searchParams;
  return <>
    <SettingsPageHeading section="cobranca" />
    {params.cobranca && <div className="info-banner" role="status">Régua de cobrança atualizada. Os próximos contratos usam as novas taxas. Contratos já apresentados ao cliente conservam os encargos do texto.</div>}
    {params.erro === "cobranca" && <div className="form-error mb-4" role="alert">Confira a multa (0% a 2%), os juros (0% a 1% ao mês), o lembrete antes (0 a 10 dias) e até 5 lembretes após (1 a 60 dias).</div>}
    <div className="settings-section-body">
    <section className="detail-card" id="cobranca">
      <div className="form-panel-heading"><span className="form-step"><Percent size={15} aria-hidden="true" /></span><div><h2>Encargos e prazos de aviso</h2><p>Encargos por atraso ficam com a CredMaisPay. O valor da antecipação da loja é preservado.</p></div></div>
      <SettingsForm formKey="saveCollectionPolicy" action={saveCollectionPolicy} className="decision-form">
        <fieldset className="settings-finance-fields"><legend>Encargos sobre parcelas vencidas</legend><div className="rates-grid">
          <div className="form-field"><label htmlFor="late_fee_percent">Multa por atraso (uma vez) (%)</label><div className="percent-input"><input id="late_fee_percent" name="late_fee_percent" inputMode="decimal" pattern="\d{1,3}([.,]\d{1,2})?" defaultValue={percent(settings?.late_fee_bps ?? 200)} required aria-describedby="late_fee_percent-help" /><span>%</span></div><small className="form-microcopy" id="late_fee_percent-help">Até 2% (Código de Defesa do Consumidor).</small></div>
          <div className="form-field"><label htmlFor="late_interest_percent">Juros de mora ao mês (%)</label><div className="percent-input"><input id="late_interest_percent" name="late_interest_percent" inputMode="decimal" pattern="\d{1,3}([.,]\d{1,2})?" defaultValue={percent(settings?.late_interest_monthly_bps ?? 100)} required aria-describedby="late_interest_percent-help" /><span>%</span></div><small className="form-microcopy" id="late_interest_percent-help">Até 1% ao mês, proporcional aos dias de atraso.</small></div>
        </div></fieldset>
        <fieldset className="settings-finance-fields"><legend>Prazos de avisos automáticos</legend><div className="rates-grid">
          <div className="form-field"><label htmlFor="reminder_days_before">Lembrete antes do vencimento (dias)</label><input id="reminder_days_before" name="reminder_days_before" type="number" min={0} max={10} defaultValue={settings?.reminder_days_before ?? 0} aria-describedby="reminder_days_before-help" /><small className="form-microcopy" id="reminder_days_before-help">Acima de 1, o cliente também recebe um aviso na véspera. 0 mantém só o aviso do vencimento.</small></div>
          <div className="form-field"><label htmlFor="overdue_reminder_days">Lembretes após o vencimento (dias)</label><input id="overdue_reminder_days" name="overdue_reminder_days" defaultValue={((settings?.overdue_reminder_days ?? [3, 7]) as number[]).join(", ")} placeholder="3, 7, 15" aria-describedby="overdue_reminder_days-help" /><small className="form-microcopy" id="overdue_reminder_days-help">Até 5 valores entre 1 e 60, separados por vírgula.</small></div>
        </div><p className="form-microcopy">O aviso de cobrança exige boleto com link válido. A emissão automática usa o Asaas. WhatsApp e e-mail dependem da configuração de cada canal.</p></fieldset>
        <div className="settings-form-actions"><ImpactSubmit className="button-primary" impact="Multa e juros mudam o que o cliente paga em parcelas atrasadas. Vale para os próximos lembretes e para as baixas daqui em diante." fields={{ late_fee_percent: "Multa (%)", late_interest_percent: "Juros ao mês (%)", reminder_days_before: "Lembrete antes (dias)", overdue_reminder_days: "Lembretes após (dias)" }}><Save size={14} /> Salvar régua de cobrança</ImpactSubmit><RestoreDefaults values={{ late_fee_percent: "2,00", late_interest_percent: "1,00", reminder_days_before: "0", overdue_reminder_days: "3, 7" }} /></div>
      </SettingsForm>
    </section>
    <CollectionPreview initial={{ fee: percent(settings.late_fee_bps ?? 200), interest: percent(settings.late_interest_monthly_bps ?? 100), before: String(settings.reminder_days_before ?? 0), after: ((settings.overdue_reminder_days ?? [3, 7]) as number[]).join(", ") }} />
    </div>
    <FinanceTools title="Acompanhamento" items={[
      { label: "Avisos automáticos", description: "Confira programações, canais e falhas.", href: "/operador/cobrancas/lembretes" },
      { label: "Parcelas vencidas", description: "Consulte os encargos no registro da parcela.", href: "/operador/vencidas" },
      { label: "Financeiro", description: "Volte às ferramentas de conferência, cobrança e fechamento.", href: "/operador/financeiro" },
    ]} />
  </>;
}
