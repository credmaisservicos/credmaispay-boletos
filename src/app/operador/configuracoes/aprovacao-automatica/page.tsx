import { saveAutoApproval, saveCreditSecondReviewThreshold } from "@/app/actions/flow";
import { AdminAlert, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { AdminImpactSubmit, AdminRestoreDefaults, AdminSettingsForm } from "@/components/operator/admin-settings";
import { AdminSettingsHeading } from "@/components/operator/admin-settings-history";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { readPrivatePlatformSettings } from "@/lib/operator/private-settings";
import type { SettingsSearchParams } from "../settings-page-heading";

export default async function AutomaticApprovalSettings({ searchParams }: { searchParams: SettingsSearchParams }) {
  const [settings, params] = await Promise.all([readPrivatePlatformSettings("approval"), searchParams]);
  const max = (Number(settings?.auto_approve_max_cents ?? 50000) / 100).toFixed(2).replace(".", ",");
  const secondReview = (Number(settings?.credit_second_review_threshold_cents ?? 0) / 100).toFixed(2).replace(".", ",");
  return <AdminScreen width="readable">
    <AdminSettingsHeading section="aprovacao-automatica" />
    {params.automatica && <AdminAlert tone="success">Regras de aprovação automática salvas.</AdminAlert>}
    {params.revisao2 && <AdminAlert tone="success">Limite da segunda revisão salvo.</AdminAlert>}
    {params.erro === "automatica" && <AdminAlert tone="danger">Use um valor entre R$ 0,00 e R$ 100.000,00 e de 1 a 100 parcelas pagas.</AdminAlert>}
    {params.erro === "revisao2" && <AdminAlert tone="danger">Informe um valor de R$ 0,00 a R$ 1.000.000,00, sem separador de milhar.</AdminAlert>}
    <AdminPanel title="Aprovação automática de casos fáceis" description="Desligada por padrão. Só aprova quando a IA sugere aprovação e todas as regras fixas abaixo passam. Qualquer dúvida ou falha segue para decisão humana.">
      <AdminSettingsForm formKey="automatic-approval" action={saveAutoApproval} className="a2-form">
        <label className="a2-check-row"><input type="checkbox" name="auto_enabled" defaultChecked={settings?.auto_approve_enabled ?? false} /><span><strong>Ativar aprovação automática</strong><small>O parecer da IA continua consultivo; as regras fixas também precisam ser atendidas.</small></span></label>
        <label className="a2-field">Valor financiado máximo (sem entrada)<input name="auto_max_reais" inputMode="decimal" placeholder="500,00" defaultValue={max} required /></label>
        <label className="a2-field">Parcelas já pagas pelo CPF, no mínimo<input name="auto_min_paid" type="number" min={1} max={100} step={1} defaultValue={settings?.auto_approve_min_paid ?? 3} required /></label>
        <div className="a2-settings-impact"><strong>Também exige</strong><span>Extratos de três meses lidos; parcela até 30% da sobra; nenhuma parcela vencida, atrasada ou em acordo; nenhum sinal de atenção; nenhum documento marcado com problema.</span></div>
        <div className="a2-form-actions"><AdminImpactSubmit fields={{ auto_enabled: "Aprovação automática", auto_max_reais: "Valor financiado máximo", auto_min_paid: "Parcelas pagas mínimas" }} impact="Só aprova sem analista com parecer consultivo positivo e todas as regras fixas atendidas. Os demais casos seguem para decisão humana.">Salvar regras</AdminImpactSubmit><AdminRestoreDefaults values={{ auto_enabled: false, auto_max_reais: "500,00", auto_min_paid: "3" }} /></div>
      </AdminSettingsForm>
    </AdminPanel>
    <AdminPanel title="Segunda revisão de crédito" description="Um segundo analista pode registrar a conferência quando o valor financiado atingir esse limite. Use R$ 0,00 para desativar.">
      <AdminSettingsForm formKey="second-credit-review" action={saveCreditSecondReviewThreshold} className="a2-form">
        <label className="a2-field">Limite financiado (sem entrada)<input name="second_review_reais" inputMode="decimal" defaultValue={secondReview} required /></label>
        <AdminAlert tone="info">A ficha mostrará uma conferência pendente nas decisões humanas elegíveis.</AdminAlert>
        <AdminSubmit>Salvar limite</AdminSubmit>
      </AdminSettingsForm>
    </AdminPanel>
  </AdminScreen>;
}
