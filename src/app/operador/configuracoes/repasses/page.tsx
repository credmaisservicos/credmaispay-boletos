import { FinanceSummary, FinanceTools } from "@/components/finance-workspace";
import { formatCents } from "@/lib/ui/labels";
import { SettingsForm, SettingsSubmitButton } from "@/components/operator/settings-form";
import { Save, Banknote } from "lucide-react";
import { saveDualApprovalLimit, savePayoutAutoLimit, savePayoutBatching } from "@/app/actions/ux-payments";
import { readPrivatePlatformSettings } from "@/lib/operator/private-settings";
import { SettingsPageHeading, type SettingsSearchParams } from "../settings-page-heading";
import { ImpactSubmit, RestoreDefaults } from "../settings-actions";
import { PayoutPreview } from "../live-previews";

export default async function SettingsPage({ searchParams }: { searchParams: SettingsSearchParams }) {
  const settings = await readPrivatePlatformSettings("payouts");
  const params = await searchParams;
  return <>
    <SettingsPageHeading section="repasses" />
    {params.repasse && <div className="info-banner" role="status">Envio agrupado salvo. Vale a partir da próxima rodada de envios.</div>}
    {params.erro === "repasse" && <div className="form-error" role="alert">Informe um valor mínimo de R$ 0,00 a R$ 100.000,00.</div>}
    {params.limite && <div className="info-banner" role="status">Limite de segunda aprovação salvo.</div>}
    {params.erro === "limite-aprovacao" && <div className="form-error" role="alert">Não foi possível salvar o limite. Confira o valor e a confirmação de segurança.</div>}
    {params.automatico && <div className="info-banner" role="status">Limite de repasse automático salvo.</div>}
    {params.erro === "repasse-automatico" && <div className="form-error" role="alert">Confira o valor e a confirmação de seguran?a para salvar o limite.</div>}
    <FinanceSummary label="Configuração salva de antecipações" metrics={[
      { label: "Modo de envio", value: settings.payout_daily_batch ? "Diário agrupado" : "Por antecipação" },
      { label: "Mínimo por loja", value: settings.payout_daily_batch ? formatCents(Number(settings.payout_batch_min_cents)) : "Inativo", detail: "Aplicado quando o agrupamento está ligado" },
    ]} />
    <div className="settings-section-body">
    <section className="detail-card" id="repasse">
      <div className="form-panel-heading"><span className="form-step"><Banknote size={15} aria-hidden="true" /></span><div><h2>Envio diário agrupado das antecipações</h2><p>A aprovação do financeiro libera cada antecipação. Com o agrupamento ligado, o Asaas recebe uma transferência por loja com as antecipações aprovadas que alcançarem o mínimo diário.</p></div></div>
      <SettingsForm formKey="savePayoutBatching" action={savePayoutBatching} className="decision-form">
        <label className="cancel-confirm"><input type="checkbox" name="enabled" defaultChecked={settings?.payout_daily_batch ?? false} /> Agrupar as antecipações de cada loja em uma transferência por dia</label>
        <div className="form-field"><label htmlFor="batch-min">Valor mínimo da transferência (R$)</label><input id="batch-min" name="min_reais" inputMode="decimal" defaultValue={(Number(settings?.payout_batch_min_cents ?? 0) / 100).toFixed(2).replace(".", ",")} aria-describedby="batch-min-help" /><small className="form-microcopy" id="batch-min-help">Quando o total da loja fica abaixo do mínimo, o valor aprovado permanece para somar no próximo dia de envio. R$ 0,00 deixa o envio agrupado sem mínimo.</small></div>
        <div className="settings-form-actions"><ImpactSubmit className="button-primary" impact="Isto muda quando o dinheiro das antecipações chega às lojas. Vale a partir da próxima rodada de envios." fields={{ enabled: "Agrupar em uma transferência por dia", min_reais: "Valor mínimo (R$)" }}><Save size={14} /> Salvar envio agrupado</ImpactSubmit><RestoreDefaults values={{ enabled: false, min_reais: "0,00" }} /></div>
      </SettingsForm>
    </section>
    <details className="detail-card"><summary className="disclosure-button">Simular agrupamento</summary><PayoutPreview initial={{ enabled: settings?.payout_daily_batch ?? false, min: (Number(settings?.payout_batch_min_cents ?? 0) / 100).toFixed(2).replace(".", ",") }} /></details>
    <section className="detail-card">
      <h2>Repasse automático ap?s o aceite</h2>
      <SettingsForm formKey="payoutAutoLimit" action={savePayoutAutoLimit} className="decision-form">
        <div className="form-field">
          <label htmlFor="payout-auto-limit">Valor m?ximo por antecipação automática (R$)</label>
          <input id="payout-auto-limit" name="payout_auto_limit" inputMode="decimal" maxLength={18} aria-describedby="payout-auto-limit-help"
            defaultValue={settings.payout_auto_limit_cents == null ? "" : (settings.payout_auto_limit_cents / 100).toFixed(2).replace(".", ",")} />
          <small className="form-microcopy" id="payout-auto-limit-help">Em branco, o Financeiro aprova cada antecipação. O envio aguarda 24 horas do aceite e a confirmação da entrada quando exigida. A aprovação automática funciona no envio individual. Ela exige saldo, chave Pix validada e respeita o limite de segunda aprovação.</small>
        </div>
        <div><SettingsSubmitButton className="button-primary">Salvar limite automático</SettingsSubmitButton></div>
      </SettingsForm>
    </section>
    <section className="detail-card">
      <h2>Segunda aprovação de operações financeiras</h2>
      <SettingsForm formKey="dualApprovalLimit" action={saveDualApprovalLimit} className="decision-form">
        <div className="form-field">
          <label htmlFor="approval-limit">Exigir segunda aprovação acima de (R$)</label>
          <input id="approval-limit" name="approval_limit" inputMode="decimal" maxLength={18} aria-describedby="approval-limit-help"
            defaultValue={settings.dual_approval_limit_cents == null ? "" : (settings.dual_approval_limit_cents / 100).toFixed(2).replace(".", ",")} />
          <small className="form-microcopy" id="approval-limit-help">Vale para antecipações, baixas por perda e mensalidades registradas manualmente. R$ 0,00 exige um segundo aval em todas essas operações. Em branco, a regra fica desativada para novos pedidos.</small>
        </div>
        <div><SettingsSubmitButton className="button-primary">Salvar limite</SettingsSubmitButton></div>
      </SettingsForm>
    </section>
    </div>
    <FinanceTools title="Acompanhamento" items={[
      { label: "Antecipações", description: "Confira aprovações, fila de envio e Pix confirmados.", href: "/operador/repasses" },
      { label: "Financeiro", description: "Volte às ferramentas de conferência, cobrança e fechamento.", href: "/operador/financeiro" },
    ]} />
  </>;
}
