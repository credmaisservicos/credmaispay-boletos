import { FinanceTools } from "@/components/finance-workspace";
import { SettingsForm } from "@/components/operator/settings-form";
import { Percent, Save } from "lucide-react";
import { savePlatformFees } from "@/app/actions/fees";
import { requireOperatorPermission } from "@/lib/operator/context";
import { SettingsPageHeading, type SettingsSearchParams } from "../settings-page-heading";
import { ImpactSubmit, RestoreDefaults } from "../settings-actions";
import { FeesPreview } from "../live-previews";
import { formatCents, formatDay, todayInBrazil } from "@/lib/ui/labels";

const percent = (bps: number) => (bps / 100).toFixed(2).replace(".", ",");
const reais = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");
const DEFAULT_MONTHLY_FEE_CENTS = 12_900;
const DEFAULT_MONTHLY_FEE = reais(DEFAULT_MONTHLY_FEE_CENTS);

export default async function SettingsPage({ searchParams }: { searchParams: SettingsSearchParams }) {
  const { client } = await requireOperatorPermission("admin");
  const [{ data: settings, error: loadError }, schedule] = await Promise.all([
    client.from("platform_settings").select("commission_rate_bps, trial_days, setup_fee_cents, monthly_fee_cents, setup_block_days").eq("singleton", true).maybeSingle(),
    client.rpc("platform_tariff_schedule", {}),
  ]);
  if (loadError || !settings) throw new Error("Não foi possível carregar as configurações.");
  const params = await searchParams;
  const plan = Array.isArray(schedule.data) ? schedule.data[0] : null;
  const minimum = new Date(`${todayInBrazil()}T12:00:00Z`);
  minimum.setUTCDate(minimum.getUTCDate() + 30);
  const monthlyFee = reais(settings.monthly_fee_cents ?? DEFAULT_MONTHLY_FEE_CENTS);
  return <>
    <SettingsPageHeading section="tarifas" />
    {params.tarifas && <div className="info-banner" role="status">Tarifas mantidas.</div>}
    {plan && (plan.blocked_reason
      ? <div className="form-error mb-4" role="alert">A mudança prevista para {formatDay(plan.effective_on)} foi suspensa. {plan.blocked_reason === "terms" ? "Confira os termos das lojas." : "A tarifa vigente mudou depois da aprovação."}</div>
      : <div className="info-banner" role="status">Nova tarifa agendada para {formatDay(plan.effective_on)}. O painel das lojas afetadas já recebeu o comunicado.</div>)}
    {schedule.error && <div className="form-error mb-4" role="alert">Não foi possível conferir os agendamentos.</div>}
    {params.erro === "tarifas" && <div className="form-error mb-4" role="alert">Confira os valores, os prazos e a data de vigência. O aviso exige antecedência de 30 dias.</div>}
    {params.erro === "protected_terms" && <div className="form-error mb-4" role="alert">Há unidades com condições de credenciamento que precisam ser tratadas antes de alterar a tarifa padrão.</div>}
    {params.erro === "scheduled_exists" && <div className="form-error mb-4" role="alert">Já existe uma alteração de tarifa aguardando a vigência.</div>}
    <div className="settings-section-body">
    <section className="detail-card" id="tarifas">
      <div className="form-panel-heading"><span className="form-step"><Percent size={15} aria-hidden="true" /></span><div><h2>Comissão e mensalidade das lojas</h2><p>A nova comissão vale para vendas concluídas a partir da vigência. Adesão e mensalidade seguem a tarifa da data de vencimento.</p></div></div>
      <SettingsForm formKey="savePlatformFees" action={savePlatformFees} className="decision-form">
        <fieldset className="settings-finance-fields"><legend>Comissão sobre cada venda</legend><div className="rates-grid">
          <div className="form-field"><label htmlFor="commission_percent">Comissão sobre o valor do produto (%)</label><div className="percent-input"><input id="commission_percent" name="commission_percent" inputMode="decimal" pattern="\d{1,3}([.,]\d{1,2})?" defaultValue={percent(settings?.commission_rate_bps ?? 500)} required aria-describedby="commission_percent-help" /><span>%</span></div><small className="form-microcopy" id="commission_percent-help">Descontada da antecipação da venda (ex.: {formatCents(100_000)} → loja recebe {formatCents(100_000 - Math.round(100_000 * (settings?.commission_rate_bps ?? 500) / 10000))}).</small></div>
        </div></fieldset>
        <fieldset className="settings-finance-fields"><legend>Adesão, mensalidade e prazo</legend><div className="rates-grid">
          <div className="form-field"><label htmlFor="trial_days">Dias grátis após o cadastro</label><input id="trial_days" name="trial_days" type="number" min={0} max={365} defaultValue={settings?.trial_days ?? 30} required aria-describedby="trial_days-help" /><small className="form-microcopy" id="trial_days-help">Depois deles cobra o setup e começa a mensalidade.</small></div>
          <div className="form-field"><label htmlFor="setup_fee">Setup (R$, cobrado uma vez)</label><input id="setup_fee" name="setup_fee" inputMode="decimal" placeholder="ex.: 99,90" defaultValue={((settings?.setup_fee_cents ?? 9990) / 100).toFixed(2).replace(".", ",")} required aria-describedby="setup_fee-help" /><small className="form-microcopy" id="setup_fee-help">Vence no fim do período grátis.</small></div>
          <div className="form-field"><label htmlFor="monthly_fee">Mensalidade (R$)</label><input id="monthly_fee" name="monthly_fee" inputMode="decimal" placeholder={`ex.: ${DEFAULT_MONTHLY_FEE}`} defaultValue={monthlyFee} required aria-describedby="monthly_fee-help" /><small className="form-microcopy" id="monthly_fee-help">Todo mês no mesmo dia, a partir do fim do período grátis.</small></div>
          <div className="form-field"><label htmlFor="setup_block_days">Bloquear a loja após (dias de setup em atraso)</label><input id="setup_block_days" name="setup_block_days" type="number" min={0} max={90} defaultValue={settings?.setup_block_days ?? 7} required aria-describedby="setup_block_days-help" /><small className="form-microcopy" id="setup_block_days-help">Bloqueada, a loja só acessa Mensalidade e Minha conta até pagar.</small></div>
        </div></fieldset>
        <div className="form-field"><label htmlFor="effective_on">Data de vigência</label><input id="effective_on" name="effective_on" type="date" min={minimum.toISOString().slice(0, 10)} required aria-describedby="effective_on-help" /><small className="form-microcopy" id="effective_on-help">Escolha uma data com pelo menos 30 dias de antecedência a partir do segundo aval.</small></div>
        <div className="settings-form-actions"><ImpactSubmit className="button-primary" impact="Outro administrador precisa aprovar. Após o segundo aval, o painel das lojas afetadas recebe a data e os novos valores." fields={{ commission_percent: "Comissão (%)", trial_days: "Dias grátis", setup_fee: "Setup (R$)", monthly_fee: "Mensalidade (R$)", setup_block_days: "Dias para bloquear", effective_on: "Vigência" }}><Save size={14} /> Solicitar alteração de tarifas</ImpactSubmit><RestoreDefaults values={{ commission_percent: "5,00", trial_days: "30", setup_fee: "99,90", monthly_fee: DEFAULT_MONTHLY_FEE, setup_block_days: "7" }} /></div>
      </SettingsForm>
    </section>
    <FeesPreview initial={{ commission: percent(settings.commission_rate_bps ?? 500), trial: String(settings.trial_days ?? 30), setup: reais(settings.setup_fee_cents ?? 9990), monthly: monthlyFee, block: String(settings.setup_block_days ?? 7) }} />
    </div>
    <FinanceTools title="Acompanhamento" items={[
      { label: "Mensalidades", description: "Confira faturas, vencimentos e baixas das lojas.", href: "/operador/mensalidades" },
      { label: "Financeiro", description: "Volte às ferramentas de conferência, cobrança e fechamento.", href: "/operador/financeiro" },
    ]} />
  </>;
}
