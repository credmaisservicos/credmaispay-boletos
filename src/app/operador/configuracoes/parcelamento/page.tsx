import { Save, ListOrdered } from "lucide-react";
import { saveInstallmentLimits } from "@/app/actions/settings-installments";
import { SettingsForm } from "@/components/operator/settings-form";
import { requireOperatorPermission } from "@/lib/operator/context";
import { STORE_SEGMENTS } from "@/lib/store/registration";
import { SettingsPageHeading, type SettingsSearchParams } from "../settings-page-heading";
import { ImpactSubmit } from "../settings-actions";
import { InstallmentsPreview } from "../live-previews";

export default async function InstallmentSettingsPage({ searchParams }: { searchParams: SettingsSearchParams }) {
  const { client } = await requireOperatorPermission("admin");
  const { data: settings, error } = await client.from("platform_settings")
    .select("max_installments, max_installments_by_segment, default_addon_rate_bps").eq("singleton", true).maybeSingle();
  const overrides: unknown = settings?.max_installments_by_segment;
  if (error || !settings || !Number.isInteger(settings.max_installments) || settings.max_installments < 1 || settings.max_installments > 48
    || !overrides || typeof overrides !== "object" || Array.isArray(overrides)
    || Object.values(overrides).some(value => typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 48)) {
    throw new Error("Não foi possível carregar os limites de parcelamento.");
  }
  const limits = overrides as Record<string, number>;
  const hasOtherSegments = Object.keys(limits).some(key => !Object.hasOwn(STORE_SEGMENTS, key));
  const params = await searchParams;
  return <>
    <SettingsPageHeading section="parcelamento" />
    {params.salvo === "1" && <div className="info-banner" role="status">Limites de parcelamento salvos.</div>}
    {params.erro && <div className="form-error" role="alert">{params.erro === "valores"
      ? "Informe números inteiros de 1 a 48. Deixe uma exceção vazia para usar o limite padrão."
      : "Não foi possível salvar os limites. Recarregue a página e tente novamente."}</div>}
    <div className="settings-section-body"><section className="detail-card">
      <div className="form-panel-heading"><span className="form-step"><ListOrdered size={15} aria-hidden="true" /></span><div>
        <h2>Limites para as lojas</h2><p>Defina o máximo de parcelas nas propostas e produtos. Cada segmento pode ter um limite próprio.</p>
      </div></div>
      <SettingsForm formKey="saveInstallmentLimits" action={saveInstallmentLimits} className="decision-form">
        <div className="form-field"><label htmlFor="max-installments">Limite padrão de parcelas</label>
          <input id="max-installments" name="max_installments" type="number" inputMode="numeric" autoComplete="off" min={1} max={48} step={1} defaultValue={settings.max_installments} required aria-describedby="installment-default-help" />
          <p id="installment-default-help" className="form-microcopy">De 1 a 48 parcelas. Usado quando o segmento não tem uma exceção.</p>
        </div>
        <fieldset className="settings-segment-limits"><legend>Exceções por segmento</legend>
          <p id="installment-segments-help" className="form-microcopy">Deixe vazio para herdar o limite padrão. Uma exceção substitui o padrão para aquele segmento.</p>
          <div className="rates-grid">{Object.entries(STORE_SEGMENTS).map(([key, label]) => <div className="form-field" key={key}>
            <label htmlFor={`limit-${key}`}>{label}</label>
            <input id={`limit-${key}`} name={`segment_${key}`} type="number" inputMode="numeric" autoComplete="off" min={1} max={48} step={1} defaultValue={limits[key] ?? ""} placeholder="Usar padrão" aria-describedby="installment-segments-help" />
          </div>)}</div>
        </fieldset>
        {hasOtherSegments && <p className="status-explainer">Há exceções de segmentos antigos. Elas serão preservadas ao salvar.</p>}
        <p className="status-explainer">A alteração vale para novas propostas e próximas decisões de crédito. Parcelas de vendas já registradas não são recalculadas. Acordos de renegociação seguem seus próprios limites.</p>
        <div className="settings-form-actions"><ImpactSubmit className="button-primary" impact="O limite vale para novas propostas e próximas decisões de crédito. Vendas já registradas não são recalculadas." fields={{ max_installments: "Limite padrão", ...Object.fromEntries(Object.entries(STORE_SEGMENTS).map(([key, label]) => [`segment_${key}`, `${label} (exceção)`])) }}><Save size={14} aria-hidden="true" /> Salvar limites</ImpactSubmit></div>
      </SettingsForm>
    </section>
    <InstallmentsPreview initialMax={settings.max_installments} monthlyRateBps={settings.default_addon_rate_bps ?? 1299} segments={Object.entries(STORE_SEGMENTS).map(([key, label]) => ({ key, label, value: limits[key] ?? null }))} />
    </div>
  </>;
}
