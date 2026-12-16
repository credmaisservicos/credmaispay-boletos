import Link from "next/link";
import { saveDualApprovalLimit, savePayoutAutoLimit, savePayoutBatching } from "@/app/actions/ux-payments";
import { AdminAlert, AdminMetric, AdminMetrics, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { AdminImpactSubmit, AdminRestoreDefaults, AdminSettingsForm } from "@/components/operator/admin-settings";
import { AdminSettingsHeading } from "@/components/operator/admin-settings-history";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { readPrivatePlatformSettings } from "@/lib/operator/private-settings";
import { formatCents } from "@/lib/ui/labels";
import type { SettingsSearchParams } from "../settings-page-heading";

const reais = (cents: number | null) => cents == null ? "Sem limite" : formatCents(cents);
const fieldValue = (cents: number | null) => cents == null ? "" : (cents / 100).toFixed(2).replace(".", ",");

export default async function PayoutSettingsPage({ searchParams }: { searchParams: SettingsSearchParams }) {
  const [settings, params] = await Promise.all([readPrivatePlatformSettings("payouts"), searchParams]);
  return <AdminScreen width="readable">
    <AdminSettingsHeading section="repasses" />
    {params.repasse && <AdminAlert tone="success">Agrupamento salvo e válido a partir da próxima rodada.</AdminAlert>}
    {params.limite && <AdminAlert tone="success">Limite de segunda aprovação salvo.</AdminAlert>}
    {params.automatico && <AdminAlert tone="success">Limite de repasse automático salvo.</AdminAlert>}
    {params.erro && <AdminAlert tone="danger">Confira o valor informado. A autenticação em duas etapas pode ser solicitada para salvar os limites financeiros.</AdminAlert>}
    <AdminMetrics><AdminMetric label="Envio atual" value={settings.payout_daily_batch ? "Agrupado por dia" : "Por antecipação"} /><AdminMetric label="Mínimo diário" value={settings.payout_daily_batch ? formatCents(Number(settings.payout_batch_min_cents)) : "Desativado"} /><AdminMetric label="Limite automático" value={reais(settings.payout_auto_limit_cents)} /></AdminMetrics>
    <AdminPanel title="Transferências agrupadas" description="O financeiro continua aprovando cada antecipação. Quando o total diário atingir o mínimo, o Asaas envia um Pix por loja.">
      <AdminSettingsForm formKey="payout-batching" action={savePayoutBatching} className="a2-form">
        <label className="a2-check-row"><input type="checkbox" name="enabled" defaultChecked={settings.payout_daily_batch ?? false} /><span><strong>Agrupar em uma transferência diária por loja</strong><small>Antecipações abaixo do mínimo permanecem para somar no próximo dia de envio.</small></span></label>
        <label className="a2-field">Valor mínimo por transferência<input name="min_reais" inputMode="decimal" defaultValue={fieldValue(Number(settings.payout_batch_min_cents ?? 0))} /><small>R$ 0,00 não aplica mínimo.</small></label>
        <div className="a2-form-actions"><AdminImpactSubmit fields={{ enabled: "Agrupamento diário", min_reais: "Mínimo por transferência" }} impact="Isso altera quando as antecipações aprovadas chegam às lojas. A mudança vale na próxima rodada de envio.">Salvar agrupamento</AdminImpactSubmit><AdminRestoreDefaults values={{ enabled: false, min_reais: "0,00" }} /></div>
      </AdminSettingsForm>
    </AdminPanel>
    <AdminPanel title="Repasse automático após o aceite" description="O financeiro pode aprovar cada antecipação individualmente. O envio automático ainda aguarda 24 horas e a confirmação da entrada, quando exigida.">
      <AdminSettingsForm formKey="payout-auto-limit" action={savePayoutAutoLimit} className="a2-form">
        <label className="a2-field">Valor máximo para aprovação automática<input name="payout_auto_limit" inputMode="decimal" maxLength={18} defaultValue={fieldValue(settings.payout_auto_limit_cents)} placeholder="Em branco: aprovação manual" /><small>Exige saldo e chave Pix validada, e respeita o limite de segunda aprovação. A regra só vale para envio individual.</small></label>
        <AdminImpactSubmit fields={{ payout_auto_limit: "Limite de repasse automático" }} impact="Limites financeiros exigem autenticação recente em duas etapas.">Salvar limite automático</AdminImpactSubmit>
      </AdminSettingsForm>
    </AdminPanel>
    <AdminPanel title="Segunda aprovação financeira" description="Exige uma segunda pessoa em antecipações, baixas por perda e mensalidades registradas manualmente.">
      <AdminSettingsForm formKey="dual-approval-limit" action={saveDualApprovalLimit} className="a2-form">
        <label className="a2-field">Exigir segundo aval acima de<input name="approval_limit" inputMode="decimal" maxLength={18} defaultValue={fieldValue(settings.dual_approval_limit_cents)} placeholder="Em branco: regra desativada" /><small>R$ 0,00 exige segundo aval em todas as operações. Campo vazio desativa a regra para novos pedidos.</small></label>
        <AdminSubmit>Salvar limite</AdminSubmit>
      </AdminSettingsForm>
    </AdminPanel>
    <AdminPanel title="Acompanhar repasses"><div className="a2-link-list"><Link href="/operador/repasses">Fila de antecipações e Pix</Link><Link href="/operador/financeiro">Financeiro</Link></div></AdminPanel>
  </AdminScreen>;
}
