import { saveInstallmentLimits } from "@/app/actions/settings-installments";
import { AdminAlert, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { AdminImpactSubmit, AdminSettingsForm } from "@/components/operator/admin-settings";
import { AdminSettingsHeading } from "@/components/operator/admin-settings-history";
import { requireOperatorPermission } from "@/lib/operator/context";
import { STORE_SEGMENTS } from "@/lib/store/registration";
import type { SettingsSearchParams } from "../settings-page-heading";

export default async function InstallmentSettingsPage({ searchParams }: { searchParams: SettingsSearchParams }) {
  const { client } = await requireOperatorPermission("admin");
  const [{ data: settings, error }, params] = await Promise.all([
    client.from("platform_settings").select("max_installments, max_installments_by_segment").eq("singleton", true).maybeSingle(),
    searchParams,
  ]);
  const overrides: unknown = settings?.max_installments_by_segment;
  if (error || !settings || !Number.isInteger(settings.max_installments) || settings.max_installments < 1 || settings.max_installments > 48 || !overrides || typeof overrides !== "object" || Array.isArray(overrides) || Object.values(overrides).some((value) => typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 48)) throw new Error("Não foi possível carregar os limites de parcelamento.");
  const limits = overrides as Record<string, number>;
  const legacy = Object.keys(limits).some((key) => !Object.hasOwn(STORE_SEGMENTS, key));
  const fields = { max_installments: "Limite padrão", ...Object.fromEntries(Object.entries(STORE_SEGMENTS).map(([key, label]) => [`segment_${key}`, `${label} (exceção)`])) };
  return <AdminScreen width="readable">
    <AdminSettingsHeading section="parcelamento" />
    {params.salvo === "1" && <AdminAlert tone="success">Limites salvos.</AdminAlert>}
    {params.erro && <AdminAlert tone="danger">{params.erro === "valores" ? "Use números inteiros de 1 a 48. Deixe uma exceção vazia para herdar o padrão." : "Não foi possível salvar os limites. Atualize a tela e tente novamente."}</AdminAlert>}
    <AdminPanel title="Limite de parcelas por loja" description="O padrão vale para todos os segmentos. Uma exceção substitui o padrão apenas para o segmento escolhido.">
      <AdminSettingsForm formKey="installment-limits" action={saveInstallmentLimits} className="a2-form a2-installment-settings">
        <label className="a2-field">Limite padrão<input name="max_installments" type="number" min={1} max={48} step={1} defaultValue={settings.max_installments} required /><small>De 1 a 48 parcelas.</small></label>
        <fieldset className="a2-segment-limits"><legend>Exceções por segmento</legend><p>Deixe em branco para usar o limite padrão.</p><div>{Object.entries(STORE_SEGMENTS).map(([key, label]) => <label className="a2-field" key={key}>{label}<input name={`segment_${key}`} type="number" min={1} max={48} step={1} defaultValue={limits[key] ?? ""} placeholder="Padrão" /></label>)}</div></fieldset>
        {legacy && <AdminAlert tone="warning">Ao salvar, os limites dos segmentos antigos serão preservados.</AdminAlert>}
        <AdminAlert tone="info">A mudança vale para novas propostas e decisões. Vendas registradas não são recalculadas.</AdminAlert>
        <AdminImpactSubmit fields={fields} impact="Os limites novos alteram as próximas propostas e decisões de crédito. Vendas registradas mantêm suas condições atuais.">Salvar limites</AdminImpactSubmit>
      </AdminSettingsForm>
    </AdminPanel>
  </AdminScreen>;
}
