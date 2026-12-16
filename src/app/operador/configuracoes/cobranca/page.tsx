import Link from "next/link";
import { saveCollectionPolicy } from "@/app/actions/fees";
import { AdminAlert, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { AdminImpactSubmit, AdminRestoreDefaults, AdminSettingsForm } from "@/components/operator/admin-settings";
import { AdminSettingsHeading } from "@/components/operator/admin-settings-history";
import { requireOperatorPermission } from "@/lib/operator/context";
import type { SettingsSearchParams } from "../settings-page-heading";

const percent = (bps: number) => (bps / 100).toFixed(2).replace(".", ",");

export default async function CollectionSettings({ searchParams }: { searchParams: SettingsSearchParams }) {
  const { client } = await requireOperatorPermission("admin");
  const [{ data: settings, error }, params] = await Promise.all([
    client.from("platform_settings").select("late_fee_bps, late_interest_monthly_bps, reminder_days_before, overdue_reminder_days").eq("singleton", true).maybeSingle(),
    searchParams,
  ]);
  if (error || !settings) throw new Error("Não foi possível carregar as regras de cobrança.");
  return <AdminScreen width="readable">
    <AdminSettingsHeading section="cobranca" />
    {params.cobranca && <AdminAlert tone="success">Regras atualizadas. Novos contratos usarão esses encargos; contratos já apresentados preservam as condições anteriores.</AdminAlert>}
    {params.erro === "cobranca" && <AdminAlert tone="danger">Multa: 0% a 2%; juros: 0% a 1% ao mês; aviso antes: 0 a 10 dias; até cinco avisos depois: 1 a 60 dias.</AdminAlert>}
    <AdminPanel title="Encargos por atraso" description="Multa única e juros proporcionais ficam com a CredMaisPay. A antecipação da loja não é alterada.">
      <AdminSettingsForm formKey="collection-policy" action={saveCollectionPolicy} className="a2-form">
        <div className="a2-rate-fields"><label className="a2-field">Multa única (%)<span className="a2-input-suffix"><input name="late_fee_percent" inputMode="decimal" pattern="\d{1,3}([.,]\d{1,2})?" defaultValue={percent(settings.late_fee_bps ?? 200)} required /><b>%</b></span><small>Limite: 2%.</small></label><label className="a2-field">Juros ao mês (%)<span className="a2-input-suffix"><input name="late_interest_percent" inputMode="decimal" pattern="\d{1,3}([.,]\d{1,2})?" defaultValue={percent(settings.late_interest_monthly_bps ?? 100)} required /><b>%</b></span><small>Limite: 1% ao mês, proporcional aos dias.</small></label></div>
        <div className="a2-rate-fields"><label className="a2-field">Aviso antes do vencimento (dias)<input name="reminder_days_before" type="number" min={0} max={10} defaultValue={settings.reminder_days_before ?? 0} /><small>Zero mantém apenas o aviso do vencimento.</small></label><label className="a2-field">Avisos depois do vencimento<input name="overdue_reminder_days" defaultValue={((settings.overdue_reminder_days ?? [3, 7]) as number[]).join(", ")} placeholder="3, 7, 15" /><small>Até cinco dias, separados por vírgula.</small></label></div>
        <AdminAlert tone="info">O envio exige boleto com link válido. A emissão automática usa Asaas; WhatsApp e e-mail dependem da configuração de cada canal.</AdminAlert>
        <div className="a2-form-actions"><AdminImpactSubmit fields={{ late_fee_percent: "Multa (%)", late_interest_percent: "Juros ao mês (%)", reminder_days_before: "Aviso antes (dias)", overdue_reminder_days: "Avisos depois (dias)" }} impact="Multa e juros alteram o que o cliente paga em atraso. A regra também define os próximos avisos.">Salvar regras</AdminImpactSubmit><AdminRestoreDefaults values={{ late_fee_percent: "2,00", late_interest_percent: "1,00", reminder_days_before: "0", overdue_reminder_days: "3, 7" }} /></div>
      </AdminSettingsForm>
    </AdminPanel>
    <AdminPanel title="Acompanhar cobranças" description="Atalhos para conferir envios, parcelas e valores em atraso.">
      <div className="a2-link-list"><Link href="/operador/cobrancas/lembretes">Avisos automáticos</Link><Link href="/operador/vencidas">Parcelas vencidas</Link><Link href="/operador/financeiro">Financeiro</Link></div>
    </AdminPanel>
  </AdminScreen>;
}
