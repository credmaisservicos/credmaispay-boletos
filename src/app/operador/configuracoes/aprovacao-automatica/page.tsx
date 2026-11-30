import { SettingsForm } from "@/components/operator/settings-form";
import { Save, ShieldCheck } from "lucide-react";
import { saveAutoApproval, saveCreditSecondReviewThreshold } from "@/app/actions/flow";
import { readPrivatePlatformSettings } from "@/lib/operator/private-settings";
import { SettingsPageHeading, type SettingsSearchParams } from "../settings-page-heading";
import { ImpactSubmit, RestoreDefaults } from "../settings-actions";
import { AutoApprovalPreview } from "../live-previews";

export default async function SettingsPage({ searchParams }: { searchParams: SettingsSearchParams }) {
  const settings = await readPrivatePlatformSettings("approval");
  const params = await searchParams;
  return <>
    <SettingsPageHeading section="aprovacao-automatica" />
    {params.automatica && <div className="info-banner" role="status">Aprovação automática salva.</div>}
    {params.erro === "automatica" && <div className="form-error" role="alert">Use um valor de R$ 0,00 a R$ 100.000,00 e de 1 a 100 parcelas pagas.</div>}
    <div className="settings-section-body">
<section className="detail-card" id="automatica">
      <div className="form-panel-heading"><span className="form-step"><ShieldCheck size={15} /></span><div><h2>Aprovação automática por regras</h2><p>O parecer da IA é só uma sugestão. A aprovação sem analista acontece apenas quando a IA recomenda aprovar e todas as regras fixas abaixo passam. Se o parecer for diferente, estiver indisponível ou qualquer regra falhar, a proposta segue para decisão humana.</p></div></div>
      <SettingsForm formKey="saveAutoApproval" action={saveAutoApproval} className="decision-form">
        <label className="cancel-confirm"><input type="checkbox" name="auto_enabled" defaultChecked={settings?.auto_approve_enabled ?? false} /> Aprovar automaticamente os casos fáceis</label>
        <div className="form-field"><label htmlFor="auto-max">Valor financiado máximo (R$, sem a entrada)</label><input id="auto-max" name="auto_max_reais" inputMode="decimal" placeholder="ex.: 500,00" defaultValue={(Number(settings?.auto_approve_max_cents ?? 50000) / 100).toFixed(2).replace(".", ",")} required /></div>
        <div className="form-field"><label htmlFor="auto-paid">Parcelas já pagas pelo CPF, no mínimo</label><input id="auto-paid" name="auto_min_paid" type="number" min={1} max={100} step={1} defaultValue={settings?.auto_approve_min_paid ?? 3} required aria-describedby="auto-paid-help" /></div>
        <small className="form-microcopy" id="auto-paid-help">Também precisa: extratos dos 3 meses lidos e a parcela cabendo em 30% da sobra do cliente (renda menos todas as despesas), contando o mês com mais parcelas; nenhuma parcela paga com atraso, vencida, em acordo ou baixada; nenhum sinal de atenção (restrição, renda comprometida acima de 30%, outras lojas, menor de idade); nenhum documento marcado com problema.</small>
        <div className="settings-form-actions"><ImpactSubmit className="button-primary" impact="A aprovação sem analista só ocorre com parecer consultivo positivo e todas as regras fixas aprovadas. As demais propostas seguem para decisão humana." fields={{ auto_enabled: "Aprovar casos fáceis", auto_max_reais: "Valor máximo (R$)", auto_min_paid: "Parcelas pagas no mínimo" }}><Save size={14} /> Salvar aprovação automática</ImpactSubmit><RestoreDefaults values={{ auto_enabled: false, auto_max_reais: "500,00", auto_min_paid: "3" }} /></div>
      </SettingsForm>
    </section>
    <AutoApprovalPreview initial={{ enabled: settings?.auto_approve_enabled ?? false, max: (Number(settings?.auto_approve_max_cents ?? 50000) / 100).toFixed(2).replace(".", ","), paid: String(settings?.auto_approve_min_paid ?? 3) }} />
      <section className="detail-card" id="revisao2">
        <div className="form-panel-heading"><span className="form-step"><ShieldCheck size={15} /></span><div>
          <h2>Segunda revisão de crédito</h2>
          <p>Nas decisões humanas, um segundo analista pode registrar a conferência quando o valor financiado atingir o limite abaixo. Use R$ 0,00 para desativar.</p>
        </div></div>
        {params.revisao2 && <p className="info-banner" role="status">Limite de segunda revisão salvo.</p>}
        {params.erro === "revisao2" && <p className="form-error" role="alert">Não foi possível salvar. Informe um valor de R$ 0,00 a R$ 1.000.000,00 sem separador de milhar.</p>}
        <SettingsForm formKey="saveCreditSecondReviewThreshold" action={saveCreditSecondReviewThreshold} className="decision-form">
          <div className="form-field">
            <label htmlFor="second-review-reais">Limite para segunda revisão (R$, sem a entrada)</label>
            <input id="second-review-reais" name="second_review_reais" inputMode="decimal" required
              defaultValue={(Number(settings?.credit_second_review_threshold_cents ?? 0) / 100).toFixed(2).replace(".", ",")} />
          </div>
          <div className="settings-form-actions">
            <ImpactSubmit className="button-primary" impact="A ficha mostra a conferência pendente para decisões elegíveis." fields={{ second_review_reais: "Limite de segunda revisão (R$)" }}>
              <Save size={14} /> Salvar limite
            </ImpactSubmit>
          </div>
        </SettingsForm>
      </section>
    </div>
  </>;
}
