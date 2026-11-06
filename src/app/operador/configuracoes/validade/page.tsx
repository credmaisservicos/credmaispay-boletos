import { Save, Clock3 } from "lucide-react";
import { saveApprovalValidity } from "@/app/actions/flow";
import { requireOperatorPermission } from "@/lib/operator/context";
import { SettingsPageHeading, type SettingsSearchParams } from "../settings-page-heading";

export default async function SettingsPage({ searchParams }: { searchParams: SettingsSearchParams }) {
  const { client } = await requireOperatorPermission("admin");
  const { data: settings } = await client.from("platform_settings").select("approval_valid_days").eq("singleton", true).maybeSingle();
  const params = await searchParams;
  return <>
    <SettingsPageHeading section="validade" />
    {params.validade && <div className="info-banner" role="status">Validade padrão da aprovação salva.</div>}
    {params.erro === "validade" && <div className="form-error" role="alert">Use de 1 a 30 dias.</div>}
    <div className="settings-section-body">
<section className="detail-card" id="validade">
      <div className="form-panel-heading"><span className="form-step"><Clock3 size={15} /></span><div><h2>Validade da aprovação</h2><p>Prazo padrão para a loja concluir a venda depois de aprovada. O analista pode mudar em cada decisão.</p></div></div>
      <form action={saveApprovalValidity} className="decision-form">
        <div className="form-field"><label htmlFor="approval-days">Dias</label><input id="approval-days" name="approval_valid_days" type="number" min={1} max={30} defaultValue={settings?.approval_valid_days ?? 7} required /></div>
        <div><button className="button-primary" type="submit"><Save size={14} /> Salvar validade</button></div>
      </form>
    </section>
    </div>
  </>;
}
