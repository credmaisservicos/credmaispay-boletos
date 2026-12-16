import Link from "next/link";
import { savePlatformFees } from "@/app/actions/fees";
import { AdminAlert, AdminMetric, AdminMetrics, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { AdminImpactSubmit, AdminRestoreDefaults, AdminSettingsForm } from "@/components/operator/admin-settings";
import { AdminSettingsHeading } from "@/components/operator/admin-settings-history";
import { requireOperatorPermission } from "@/lib/operator/context";
import { formatCents, formatDay, todayInBrazil } from "@/lib/ui/labels";
import type { SettingsSearchParams } from "../settings-page-heading";

const pct = (value: number) => (value / 100).toFixed(2).replace(".", ",");
const reais = (value: number) => (value / 100).toFixed(2).replace(".", ",");
const DEFAULT_MONTHLY_FEE_CENTS = 12900;

export default async function StoreFeesSettings({ searchParams }: { searchParams: SettingsSearchParams }) {
  const { client } = await requireOperatorPermission("admin");
  const [{ data: settings, error }, { data: schedules, error: scheduleError }, params] = await Promise.all([
    client.from("platform_settings").select("commission_rate_bps, trial_days, setup_fee_cents, monthly_fee_cents, setup_block_days").eq("singleton", true).maybeSingle(),
    client.rpc("platform_tariff_schedule", {}),
    searchParams,
  ]);
  if (error || !settings) throw new Error("Não foi possível carregar as tarifas.");
  const plan = Array.isArray(schedules) ? schedules[0] : null;
  const minDate = new Date(`${todayInBrazil()}T12:00:00Z`);
  minDate.setUTCDate(minDate.getUTCDate() + 30);
  const commission = settings.commission_rate_bps ?? 500;
  const monthly = settings.monthly_fee_cents ?? DEFAULT_MONTHLY_FEE_CENTS;
  const setup = settings.setup_fee_cents ?? 9990;
  const trial = settings.trial_days ?? 30;
  const block = settings.setup_block_days ?? 7;
  const net = 100000 - Math.round(100000 * commission / 10000);
  return <AdminScreen>
    <AdminSettingsHeading section="tarifas" />
    {params.tarifas && <AdminAlert tone="success">Solicitação de tarifa registrada.</AdminAlert>}
    {plan && (plan.blocked_reason ? <AdminAlert tone="danger">Mudança prevista para {formatDay(plan.effective_on)} suspensa. {plan.blocked_reason === "terms" ? "Confira as condições de credenciamento." : "A tarifa vigente mudou depois da aprovação."}</AdminAlert> : <AdminAlert tone="info">Nova tarifa prevista para {formatDay(plan.effective_on)}. As lojas afetadas receberam um comunicado.</AdminAlert>)}
    {scheduleError && <AdminAlert tone="danger">Não foi possível conferir as alterações agendadas.</AdminAlert>}
    {params.erro === "tarifas" && <AdminAlert tone="danger">Confira os valores, os prazos e a data, com pelo menos 30 dias de antecedência.</AdminAlert>}
    {params.erro === "protected_terms" && <AdminAlert tone="danger">Há lojas com condições de credenciamento que precisam ser tratadas antes da mudança.</AdminAlert>}
    {params.erro === "scheduled_exists" && <AdminAlert tone="danger">Já existe uma alteração aguardando vigência.</AdminAlert>}
    <AdminMetrics><AdminMetric label="Comissão" value={`${pct(commission)}%`} /><AdminMetric label="Mensalidade" value={formatCents(monthly)} /><AdminMetric label="Adesão" value={formatCents(setup)} /><AdminMetric label="Período grátis" value={`${trial} dias`} /></AdminMetrics>
    <AdminPanel title="Comissão, adesão e mensalidade" description="A comissão vale para vendas concluídas após a vigência. Adesão e mensalidade seguem a tarifa da data de vencimento.">
      <AdminSettingsForm formKey="platform-fees" action={savePlatformFees} className="a2-form a2-fees-form">
        <label className="a2-field">Comissão sobre o produto (%)<span className="a2-input-suffix"><input name="commission_percent" inputMode="decimal" pattern="\d{1,3}([.,]\d{1,2})?" defaultValue={pct(commission)} required /><b>%</b></span><small>Em uma venda de R$ 1.000,00, a loja recebe aproximadamente {formatCents(net)}.</small></label>
        <div className="a2-rate-fields"><label className="a2-field">Dias grátis<input name="trial_days" type="number" min={0} max={365} defaultValue={trial} required /><small>Ao fim, vence o setup e começa a mensalidade.</small></label><label className="a2-field">Setup (cobrado uma vez)<input name="setup_fee" inputMode="decimal" defaultValue={reais(setup)} required /><small>Vence ao fim do período grátis.</small></label><label className="a2-field">Mensalidade<input name="monthly_fee" inputMode="decimal" defaultValue={reais(monthly)} required /><small>Vence mensalmente após o período grátis.</small></label><label className="a2-field">Bloquear após atraso do setup (dias)<input name="setup_block_days" type="number" min={0} max={90} defaultValue={block} required /><small>Loja bloqueada acessa apenas mensalidade e conta.</small></label></div>
        <label className="a2-field">Data de vigência<input name="effective_on" type="date" min={minDate.toISOString().slice(0, 10)} required /><small>Escolha uma data com ao menos 30 dias de antecedência a partir do segundo aval.</small></label>
        <AdminAlert tone="info">A solicitação exige aprovação de outro administrador. Depois do segundo aval, as lojas afetadas recebem a data e os novos valores.</AdminAlert>
        <div className="a2-form-actions"><AdminImpactSubmit fields={{ commission_percent: "Comissão (%)", trial_days: "Dias grátis", setup_fee: "Setup", monthly_fee: "Mensalidade", setup_block_days: "Prazo para bloqueio", effective_on: "Vigência" }} impact="A alteração de tarifas exige segundo aval. Depois da aprovação, as lojas afetadas recebem a data e os valores.">Solicitar mudança</AdminImpactSubmit><AdminRestoreDefaults values={{ commission_percent: "5,00", trial_days: "30", setup_fee: "99,90", monthly_fee: reais(DEFAULT_MONTHLY_FEE_CENTS), setup_block_days: "7" }} /></div>
      </AdminSettingsForm>
    </AdminPanel>
    <AdminPanel title="Acompanhar cobranças das lojas"><div className="a2-link-list"><Link href="/operador/mensalidades">Mensalidades</Link><Link href="/operador/financeiro">Financeiro</Link></div></AdminPanel>
  </AdminScreen>;
}
