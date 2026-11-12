import { SettingsForm, SettingsSubmitButton } from "@/components/operator/settings-form";
import { Save, Clock3 } from "lucide-react";
import { saveApprovalValidity } from "@/app/actions/flow";
import { requireOperatorPermission } from "@/lib/operator/context";
import { todayInBrazil } from "@/lib/ui/labels";
import { SettingsPageHeading, type SettingsSearchParams } from "../settings-page-heading";
import { RestoreDefaults } from "../settings-actions";
import { ValidityPreview } from "../live-previews";

export default async function SettingsPage({ searchParams }: { searchParams: SettingsSearchParams }) {
  const { client } = await requireOperatorPermission("admin");
  const { data: settings, error: loadError } = await client.from("platform_settings").select("approval_valid_days").eq("singleton", true).maybeSingle();
  if (loadError || !settings) throw new Error("Não foi possível carregar as configurações.");
  const params = await searchParams;
  const days = settings.approval_valid_days ?? 7;
  return <>
    <SettingsPageHeading section="validade" />
    {params.validade && <div className="info-banner" role="status">Validade padrão da aprovação salva.</div>}
    {params.erro === "validade" && <div className="form-error" role="alert">Use de 1 a 30 dias.</div>}
    <div className="settings-section-body">
<section className="detail-card" id="validade">
      <div className="form-panel-heading"><span className="form-step"><Clock3 size={15} /></span><div><h2>Validade da aprovação</h2><p>Prazo padrão para a loja concluir a venda depois de aprovada. O analista pode mudar em cada decisão.</p></div></div>
      <SettingsForm formKey="saveApprovalValidity" action={saveApprovalValidity} className="decision-form">
        <div className="form-field"><label htmlFor="approval-days">Dias</label><input id="approval-days" name="approval_valid_days" type="number" min={1} max={30} defaultValue={settings?.approval_valid_days ?? 7} required /></div>
        <div className="settings-form-actions"><SettingsSubmitButton className="button-primary"><Save size={14} /> Salvar validade</SettingsSubmitButton><RestoreDefaults values={{ approval_valid_days: "7" }} /></div>
      </SettingsForm>
    </section>
    <ValidityPreview initialDays={days} today={todayInBrazil()} />
    </div>
  </>;
}
